<?php
declare(strict_types=1);

final class WebPush
{
    public const RELEASE_TOPIC = 'toonamora-release';
    public const NEW_SERIES_TOPIC = 'toonamora-new-series';

    private const DEFAULT_ADMIN_PUBLIC_KEY = 'uHNhd0f7dnhdPgztxRy//e0VKOetdqKxJwOeQkalZeo=';
    private const MIN_FID_LEN = 16;
    private const MAX_FID_LEN = 512;
    private const MAX_TOPICS = 400;
    private const MAX_PRUNE_FIDS = 2000;
    private const MAX_CLOCK_SKEW_SECS = 300;
    private const NONCE_TTL_SECS = 600;
    private const ED25519_SPKI_PREFIX = '302a300506032b6570032100';

    public static function normalizeFid(mixed $raw): ?string
    {
        if (!is_string($raw)) {
            return null;
        }
        $fid = trim($raw);
        $len = strlen($fid);
        if ($len < self::MIN_FID_LEN || $len > self::MAX_FID_LEN) {
            return null;
        }
        if (!preg_match('/^[A-Za-z0-9:_-]+$/', $fid)) {
            return null;
        }
        return $fid;
    }

    public static function validTopic(string $topic): bool
    {
        if ($topic === self::RELEASE_TOPIC || $topic === self::NEW_SERIES_TOPIC) {
            return true;
        }
        if (!str_starts_with($topic, 'm-')) {
            return false;
        }
        $slug = substr($topic, 2);
        $len = strlen($slug);
        return $len > 0 && $len <= 160 && preg_match('/^[A-Za-z0-9._~-]+$/', $slug) === 1;
    }

    /** @param array<int,mixed> $raw */
    public static function normalizeTopics(array $raw): array
    {
        $topics = [];
        foreach ($raw as $entry) {
            if (!is_string($entry)) {
                continue;
            }
            $value = trim($entry);
            $topic = str_starts_with($value, 'm-') ? strtolower($value) : $value;
            if (!self::validTopic($topic) || in_array($topic, $topics, true)) {
                continue;
            }
            $topics[] = $topic;
            if (count($topics) >= self::MAX_TOPICS) {
                break;
            }
        }
        return $topics;
    }

    /** @param array<int,string> $topics */
    public static function storeSubscription(string $fid, array $topics): void
    {
        try {
            if ($topics === []) {
                Db::execute('DELETE FROM web_push_subscriptions WHERE fid = ?', [$fid]);
                return;
            }
            $encoded = Util::jsonEncode(array_values($topics));
            Db::execute(
                'INSERT INTO web_push_subscriptions (fid, topics, updated_at)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE topics = VALUES(topics), updated_at = VALUES(updated_at)',
                [$fid, $encoded, time()]
            );
        } catch (Throwable $e) {
            throw new RuntimeException('gagal menyimpan langganan push: ' . $e->getMessage(), 0, $e);
        }
    }

    public static function removeSubscription(string $fid): int
    {
        try {
            return Db::execute('DELETE FROM web_push_subscriptions WHERE fid = ?', [$fid]);
        } catch (Throwable $e) {
            throw new RuntimeException('gagal menghapus langganan push: ' . $e->getMessage(), 0, $e);
        }
    }

    /** @return array<int,array{fid:string,topics:array<int,string>}> */
    public static function listSubscriptions(): array
    {
        try {
            $rows = Db::all('SELECT fid, topics FROM web_push_subscriptions ORDER BY updated_at DESC');
        } catch (Throwable $e) {
            throw new RuntimeException('gagal membaca langganan push: ' . $e->getMessage(), 0, $e);
        }
        $out = [];
        foreach ($rows as $row) {
            $decoded = json_decode((string)($row['topics'] ?? ''), true);
            $topics = is_array($decoded) ? self::normalizeTopics($decoded) : [];
            if ($topics === []) {
                continue;
            }
            $out[] = ['fid' => (string)$row['fid'], 'topics' => $topics];
        }
        return $out;
    }

    /** @param array<int,string> $fids */
    public static function removeSubscriptions(array $fids): int
    {
        if ($fids === []) {
            return 0;
        }
        try {
            $unique = array_values(array_unique(array_slice($fids, 0, self::MAX_PRUNE_FIDS)));
            Db::begin();
            $removed = 0;
            foreach (array_chunk($unique, 500) as $chunk) {
                $placeholders = implode(',', array_fill(0, count($chunk), '?'));
                $removed += Db::execute(
                    'DELETE FROM web_push_subscriptions WHERE fid IN (' . $placeholders . ')',
                    $chunk
                );
            }
            Db::commit();
            return $removed;
        } catch (Throwable $e) {
            Db::rollBack();
            throw new RuntimeException('gagal menghapus langganan push: ' . $e->getMessage(), 0, $e);
        }
    }

    private static function adminPublicKey(): string
    {
        $configured = Config::get('push_public_key', '');
        if (!is_string($configured) || trim($configured) === '') {
            $env = getenv('TOONAMORA_PUSH_PUBLIC_KEY');
            $configured = ($env !== false && trim($env) !== '') ? $env : self::DEFAULT_ADMIN_PUBLIC_KEY;
        }
        $bytes = base64_decode(trim($configured), true);
        if (!is_string($bytes)) {
            throw new RuntimeException('kunci publik admin push tidak valid');
        }
        if (strlen($bytes) !== 32) {
            throw new RuntimeException('panjang kunci publik admin push tidak valid');
        }
        return $bytes;
    }

    private static function verifyEd25519(string $publicKey, string $message, string $signature): bool
    {
        // ext-sodium sudah tersedia sejak PHP 7.2 dan bisa memverifikasi
        // Ed25519 di semua versi yang didukung. openssl_verify() baru
        // mendukung Ed25519 sejak PHP 8.4 dengan OpenSSL 3.0+, jadi jalur
        // openssl hanya menjadi fallback untuk PHP 8.4+ tanpa sodium.
        if (function_exists('sodium_crypto_sign_verify_detached')) {
            try {
                return sodium_crypto_sign_verify_detached($signature, $message, $publicKey);
            } catch (Throwable) {
                return false;
            }
        }
        if (
            PHP_VERSION_ID < 80400
            || !defined('OPENSSL_VERSION_NUMBER')
            || OPENSSL_VERSION_NUMBER < 0x30000000
        ) {
            throw new RuntimeException(
                'verifikasi admin push membutuhkan ekstensi sodium atau PHP 8.4+ dengan OpenSSL 3.0+'
            );
        }
        $spki = hex2bin(self::ED25519_SPKI_PREFIX) . $publicKey;
        $pem = "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode($spki), 64, "\n") . "-----END PUBLIC KEY-----\n";
        $key = @openssl_pkey_get_public($pem);
        if ($key === false) {
            return false;
        }
        $result = @openssl_verify($message, $signature, $key, 0);
        return $result === 1;
    }

    private static function checkNonce(string $nonce, int $now): void
    {
        try {
            Db::execute('DELETE FROM web_push_nonces WHERE seen_at < ?', [$now - self::NONCE_TTL_SECS]);
            $existing = Db::value('SELECT seen_at FROM web_push_nonces WHERE nonce = ?', [$nonce]);
            if ($existing !== null && $now - (int)$existing <= self::NONCE_TTL_SECS) {
                throw new RuntimeException('nonce permintaan admin sudah dipakai');
            }
            // INSERT polos: PRIMARY KEY menolak pemakaian ganda walau dua request bersamaan.
            Db::execute(
                'INSERT INTO web_push_nonces (nonce, seen_at) VALUES (?, ?)',
                [$nonce, $now]
            );
        } catch (RuntimeException $e) {
            throw $e;
        } catch (Throwable $e) {
            throw new RuntimeException('gagal memeriksa nonce admin push: ' . $e->getMessage(), 0, $e);
        }
    }

    /** @param array<string,string> $headers */
    public static function authorizeAdmin(
        array $headers,
        string $method,
        string $path,
        string $body = '',
        ?int $now = null
    ): void {
        $publicKey = self::adminPublicKey();
        $now ??= time();
        $lower = [];
        foreach ($headers as $key => $value) {
            $lower[strtolower((string)$key)] = trim((string)$value);
        }
        $timestampRaw = $lower['x-toonamora-timestamp'] ?? '';
        if ($timestampRaw === '' || !preg_match('/^\d+$/', $timestampRaw)) {
            throw new RuntimeException('timestamp admin push tidak valid');
        }
        $timestamp = (int)$timestampRaw;
        if (abs($now - $timestamp) > self::MAX_CLOCK_SKEW_SECS) {
            throw new RuntimeException('timestamp admin push di luar jendela');
        }
        $nonce = $lower['x-toonamora-nonce'] ?? '';
        $nonceLen = strlen($nonce);
        if ($nonceLen < 16 || $nonceLen > 128 || !preg_match('/^[A-Za-z0-9_-]+$/', $nonce)) {
            throw new RuntimeException('nonce admin push tidak valid');
        }
        $signatureRaw = $lower['x-toonamora-signature'] ?? '';
        $signature = $signatureRaw === '' ? false : base64_decode($signatureRaw, true);
        if (!is_string($signature) || strlen($signature) !== 64) {
            throw new RuntimeException('tanda tangan admin push tidak valid');
        }
        // Body ikut ditandatangani agar daftar `fids` pada prune tidak bisa
        // diubah di perjalanan tanpa merusak tanda tangan.
        $message = $timestampRaw . "\n" . $nonce . "\n" . strtoupper($method) . "\n" . $path
            . "\n" . hash('sha256', $body);
        if (!self::verifyEd25519($publicKey, $message, $signature)) {
            throw new RuntimeException('tanda tangan admin push salah');
        }
        self::checkNonce($nonce, $now);
    }

    /** @return array<string,string> */
    public static function requestHeaders(): array
    {
        $headers = [];
        foreach ($_SERVER as $key => $value) {
            if (!is_string($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $name = strtolower(str_replace('_', '-', substr($key, 5)));
                $headers[$name] = $value;
            }
        }
        return $headers;
    }
}
