<?php
declare(strict_types=1);

/**
 * Pembatas laju sederhana berbasis file per-IP, memakai pola locking yang
 * sama dengan cooldown PDF di Api.php. Tidak butuh tabel DB baru, cukup
 * untuk menahan flood dasar pada endpoint murah seperti push register.
 *
 * File dipecah per prefix hash IP (256 shard per bucket) supaya lock dan
 * ukuran JSON tetap kecil. Bucket sensitif bersifat fail-closed: bila file
 * lock tidak bisa dibuka, request ditolak agar pembatasan tidak bisa
 * dilewati hanya dengan membuat storage penuh/rusak.
 */
final class RateLimit
{
    /** @var array<int,string> */
    private const FAIL_CLOSED_BUCKETS = ['pdf_attempt', 'share_render', 'tool', 'push_admin_fail'];

    /**
     * @return bool true bila request masih dalam batas, false bila melebihi.
     */
    public static function allow(string $bucket, string $ip, int $maxRequests, int $windowSeconds): bool
    {
        $safeBucket = preg_replace('/[^a-z0-9_-]/', '', strtolower($bucket)) ?? 'default';
        $failClosed = in_array($safeBucket, self::FAIL_CLOSED_BUCKETS, true);
        if ($maxRequests <= 0 || $windowSeconds <= 0) {
            return false;
        }
        $dir = Config::storageDir('tmp/ratelimit');
        if (!Config::ensureDir($dir)) {
            return !$failClosed;
        }
        // Satu pelanggan IPv6 biasanya punya seluruh /64: hitung sebagai satu klien.
        $packed = @inet_pton($ip);
        if ($packed !== false && strlen($packed) === 16 && !str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
            $ip = bin2hex(substr($packed, 0, 8));
        }
        $key = hash('sha256', $ip);
        $path = $dir . '/' . $safeBucket . '-' . substr($key, 0, 2) . '.json';
        $now = time();

        $handle = @fopen($path, 'c+');
        if ($handle === false) {
            return !$failClosed;
        }
        if (!@flock($handle, LOCK_EX)) {
            fclose($handle);
            return !$failClosed;
        }

        $raw = (string)stream_get_contents($handle);
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            $data = [];
        }

        $entry = is_array($data[$key] ?? null) ? $data[$key] : null;
        if ($entry === null || (int)($entry['reset'] ?? 0) <= $now) {
            $entry = ['count' => 0, 'reset' => $now + $windowSeconds];
        }
        $entry['count'] = (int)$entry['count'] + 1;
        $allowed = $entry['count'] <= $maxRequests;
        $data[$key] = $entry;

        // Shard sudah kecil; buang entri kedaluwarsa hanya saat ukurannya membesar.
        if (count($data) > 64) {
            foreach ($data as $k => $v) {
                if (!is_array($v) || (int)($v['reset'] ?? 0) < $now - 3600) {
                    unset($data[$k]);
                }
            }
        }

        $truncated = @ftruncate($handle, 0);
        @rewind($handle);
        $encoded = json_encode($data, JSON_UNESCAPED_SLASHES);
        if (!is_string($encoded)) {
            $encoded = '{}';
        }
        $written = $truncated ? @fwrite($handle, $encoded) : false;
        $flushed = $written === strlen($encoded) && @fflush($handle);
        @flock($handle, LOCK_UN);
        fclose($handle);
        if (!$flushed) {
            error_log('[TOONAMORA] ratelimit: gagal menulis ledger ' . $safeBucket);
            return !$failClosed;
        }
        return $allowed;
    }
}
