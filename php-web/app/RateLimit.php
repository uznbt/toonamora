<?php
declare(strict_types=1);

/**
 * Pembatas laju sederhana berbasis file per-IP, memakai pola locking yang
 * sama dengan cooldown PDF di Api.php. Tidak butuh tabel DB baru, cukup
 * untuk menahan flood dasar pada endpoint murah seperti push register.
 */
final class RateLimit
{
    /**
     * @return bool true bila request masih dalam batas, false bila melebihi.
     */
    public static function allow(string $bucket, string $ip, int $maxRequests, int $windowSeconds): bool
    {
        $dir = Config::storageDir('tmp');
        Config::ensureDir($dir);
        $safeBucket = preg_replace('/[^a-z0-9_-]/', '', strtolower($bucket)) ?? 'default';
        $path = $dir . '/ratelimit-' . $safeBucket . '.json';
        // Satu pelanggan IPv6 biasanya punya seluruh /64: hitung sebagai satu klien.
        $packed = @inet_pton($ip);
        if ($packed !== false && strlen($packed) === 16 && !str_starts_with($packed, str_repeat("\0", 10) . "\xff\xff")) {
            $ip = bin2hex(substr($packed, 0, 8));
        }
        $key = hash('sha256', $ip);
        $now = time();

        $handle = @fopen($path, 'c+');
        if ($handle === false) {
            // Gagal buka file jangan sampai mematikan endpoint (fail-open).
            return true;
        }

        $allowed = true;
        if (@flock($handle, LOCK_EX)) {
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

            // Buang entri yang sudah lama kedaluwarsa supaya file tidak membesar terus.
            foreach ($data as $k => $v) {
                if (!is_array($v) || (int)($v['reset'] ?? 0) < $now - 3600) {
                    unset($data[$k]);
                }
            }

            @ftruncate($handle, 0);
            @rewind($handle);
            @fwrite($handle, json_encode($data, JSON_UNESCAPED_SLASHES));
            @fflush($handle);
            @flock($handle, LOCK_UN);
        }
        fclose($handle);
        return $allowed;
    }
}
