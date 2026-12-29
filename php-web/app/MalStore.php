<?php
declare(strict_types=1);

final class MalBusyException extends RuntimeException {}

final class MalStore
{
    private static bool $schemaReady = false;

    public static function ensureSchema(): void
    {
        if (self::$schemaReady) {
            return;
        }
        try {
            $ready = true;
            foreach (['web_mal_accounts', 'web_mal_oauth_states', 'web_mal_mappings', 'web_mal_sync_state'] as $table) {
                Db::query('SELECT 1 FROM ' . $table . ' LIMIT 0');
            }
            if ($ready) {
                self::$schemaReady = true;
                return;
            }
        } catch (Throwable) {
            // Tabel dibuat otomatis saat pertama kali fitur MyAnimeList dipakai.
        }

        $pdo = Db::pdo();
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS web_mal_accounts (
                user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                mal_user_id BIGINT NOT NULL,
                mal_username VARCHAR(191) NOT NULL DEFAULT \'\',
                access_token_enc TEXT NOT NULL,
                refresh_token_enc TEXT NOT NULL,
                expires_at BIGINT NOT NULL DEFAULT 0,
                needs_reauth TINYINT NOT NULL DEFAULT 0,
                connected_at BIGINT NOT NULL,
                updated_at BIGINT NOT NULL,
                last_sync_at BIGINT NULL DEFAULT NULL,
                last_sync_error VARCHAR(255) NULL DEFAULT NULL,
                PRIMARY KEY (user_id),
                KEY idx_web_mal_accounts_mal (mal_user_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS web_mal_oauth_states (
                state_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                code_verifier VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                created_at BIGINT NOT NULL,
                expires_at BIGINT NOT NULL,
                PRIMARY KEY (state_hash),
                KEY idx_web_mal_states_expires (expires_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS web_mal_mappings (
                slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
                mal_manga_id INT NOT NULL DEFAULT 0,
                mal_title VARCHAR(512) NULL DEFAULT NULL,
                matched_title VARCHAR(512) NULL DEFAULT NULL,
                score DECIMAL(5,4) NOT NULL DEFAULT 0,
                num_chapters INT NOT NULL DEFAULT 0,
                updated_at BIGINT NOT NULL,
                PRIMARY KEY (slug),
                KEY idx_web_mal_mappings_id (mal_manga_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS web_mal_sync_state (
                user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
                mal_manga_id INT NOT NULL,
                last_progress INT NOT NULL DEFAULT 0,
                last_status VARCHAR(24) NOT NULL DEFAULT \'\',
                updated_at BIGINT NOT NULL,
                PRIMARY KEY (user_id, slug),
                KEY idx_web_mal_sync_mal (user_id, mal_manga_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        self::$schemaReady = true;
    }

    private static function encryptionKey(): string
    {
        $raw = trim((string)Config::get('mal_token_key', ''));
        if ($raw === '') {
            throw new RuntimeException('mal_token_key belum diatur.');
        }
        $key = base64_decode($raw, true);
        if ($key === false || strlen($key) !== 32) {
            $key = hash('sha256', $raw, true);
        }
        return $key;
    }

    public static function encryptToken(string $plain): string
    {
        if ($plain === '') {
            return '';
        }
        if (!function_exists('openssl_encrypt')) {
            throw new RuntimeException('Ekstensi OpenSSL tidak tersedia.');
        }
        $iv = random_bytes(12);
        $tag = '';
        $cipher = openssl_encrypt(
            $plain,
            'aes-256-gcm',
            self::encryptionKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            'toonamora-mal-v1'
        );
        if ($cipher === false) {
            throw new RuntimeException('Gagal mengenkripsi token MyAnimeList.');
        }
        return base64_encode($iv . $tag . $cipher);
    }

    public static function decryptToken(string $encoded): string
    {
        if ($encoded === '') {
            return '';
        }
        $raw = base64_decode($encoded, true);
        if ($raw === false || strlen($raw) < 28) {
            throw new RuntimeException('Token MyAnimeList rusak.');
        }
        $iv = substr($raw, 0, 12);
        $tag = substr($raw, 12, 16);
        $cipher = substr($raw, 28);
        $plain = openssl_decrypt(
            $cipher,
            'aes-256-gcm',
            self::encryptionKey(),
            OPENSSL_RAW_DATA,
            $iv,
            $tag,
            'toonamora-mal-v1'
        );
        if (!is_string($plain)) {
            throw new RuntimeException('Gagal membaca token MyAnimeList.');
        }
        return $plain;
    }

    /** @return array<string,mixed>|null */
    public static function getAccount(string $userId): ?array
    {
        return Db::one(
            'SELECT user_id, mal_user_id, mal_username, access_token_enc, refresh_token_enc,
                    expires_at, needs_reauth, connected_at, updated_at, last_sync_at, last_sync_error
             FROM web_mal_accounts WHERE user_id = ? LIMIT 1',
            [$userId]
        );
    }

    /** @param array<string,mixed> $tokens */
    public static function saveAccount(
        string $userId,
        int $malUserId,
        string $malUsername,
        string $accessToken,
        string $refreshToken,
        int $expiresAt
    ): void {
        $now = time();
        Db::execute(
            'INSERT INTO web_mal_accounts
                (user_id, mal_user_id, mal_username, access_token_enc, refresh_token_enc,
                 expires_at, needs_reauth, connected_at, updated_at, last_sync_at, last_sync_error)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, NULL, NULL)
             ON DUPLICATE KEY UPDATE
                mal_user_id = VALUES(mal_user_id),
                mal_username = VALUES(mal_username),
                access_token_enc = VALUES(access_token_enc),
                refresh_token_enc = VALUES(refresh_token_enc),
                expires_at = VALUES(expires_at),
                needs_reauth = 0,
                connected_at = VALUES(connected_at),
                updated_at = VALUES(updated_at),
                last_sync_at = NULL,
                last_sync_error = NULL',
            [
                $userId,
                $malUserId,
                $malUsername,
                self::encryptToken($accessToken),
                self::encryptToken($refreshToken),
                $expiresAt,
                $now,
                $now,
            ]
        );
        self::clearSyncState($userId);
    }

    public static function updateTokens(
        string $userId,
        string $accessToken,
        string $refreshToken,
        int $expiresAt
    ): void {
        Db::execute(
            'UPDATE web_mal_accounts
             SET access_token_enc = ?, refresh_token_enc = ?, expires_at = ?,
                 needs_reauth = 0, updated_at = ?
             WHERE user_id = ?',
            [
                self::encryptToken($accessToken),
                self::encryptToken($refreshToken),
                $expiresAt,
                time(),
                $userId,
            ]
        );
    }

    public static function markReauth(string $userId): void
    {
        Db::execute(
            'UPDATE web_mal_accounts
             SET needs_reauth = 1, access_token_enc = \'\', refresh_token_enc = \'\', updated_at = ?
             WHERE user_id = ?',
            [time(), $userId]
        );
    }

    public static function deleteAccount(string $userId): void
    {
        Db::execute('DELETE FROM web_mal_accounts WHERE user_id = ?', [$userId]);
        Db::execute('DELETE FROM web_mal_oauth_states WHERE user_id = ?', [$userId]);
        self::clearSyncState($userId);
    }

    public static function touchSync(string $userId, ?string $error): void
    {
        $message = $error === null ? null : substr($error, 0, 255);
        Db::execute(
            'UPDATE web_mal_accounts SET last_sync_at = ?, last_sync_error = ? WHERE user_id = ?',
            [time(), $message, $userId]
        );
    }

    public static function createState(
        string $stateHash,
        string $userId,
        string $verifier,
        int $ttlSeconds = 600
    ): void {
        $now = time();
        Db::execute('DELETE FROM web_mal_oauth_states WHERE expires_at < ?', [$now]);
        Db::execute(
            'INSERT INTO web_mal_oauth_states
                (state_hash, user_id, code_verifier, created_at, expires_at)
             VALUES (?, ?, ?, ?, ?)',
            [$stateHash, $userId, $verifier, $now, $now + max(60, $ttlSeconds)]
        );
    }

    /** @return array{user_id:string,code_verifier:string}|null */
    public static function getActiveState(string $stateHash): ?array
    {
        $now = time();
        $row = Db::one(
            'SELECT user_id, code_verifier, expires_at
             FROM web_mal_oauth_states WHERE state_hash = ? LIMIT 1',
            [$stateHash]
        );
        if ($row === null) {
            return null;
        }
        if ((int)$row['expires_at'] < $now) {
            Db::execute('DELETE FROM web_mal_oauth_states WHERE state_hash = ?', [$stateHash]);
            return null;
        }
        return [
            'user_id' => (string)$row['user_id'],
            'code_verifier' => (string)$row['code_verifier'],
        ];
    }

    /** @return array{user_id:string,code_verifier:string}|null */
    public static function consumeState(string $stateHash): ?array
    {
        $now = time();
        Db::begin();
        try {
            $row = Db::one(
                'SELECT user_id, code_verifier, expires_at
                 FROM web_mal_oauth_states WHERE state_hash = ? LIMIT 1 FOR UPDATE',
                [$stateHash]
            );
            if ($row === null || (int)$row['expires_at'] < $now) {
                if ($row !== null) {
                    Db::execute('DELETE FROM web_mal_oauth_states WHERE state_hash = ?', [$stateHash]);
                }
                Db::commit();
                return null;
            }
            Db::execute('DELETE FROM web_mal_oauth_states WHERE state_hash = ?', [$stateHash]);
            Db::commit();
            return [
                'user_id' => (string)$row['user_id'],
                'code_verifier' => (string)$row['code_verifier'],
            ];
        } catch (Throwable $e) {
            Db::rollBack();
            throw $e;
        }
    }

    /** @return array<string,mixed>|null */
    public static function getMapping(string $slug): ?array
    {
        return Db::one(
            'SELECT slug, mal_manga_id, mal_title, matched_title, score, num_chapters, updated_at
             FROM web_mal_mappings WHERE slug = ? LIMIT 1',
            [$slug]
        );
    }

    public static function saveMapping(
        string $slug,
        int $malMangaId,
        string $malTitle,
        string $matchedTitle,
        float $score,
        int $numChapters
    ): void {
        Db::execute(
            'INSERT INTO web_mal_mappings
                (slug, mal_manga_id, mal_title, matched_title, score, num_chapters, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                mal_manga_id = VALUES(mal_manga_id),
                mal_title = VALUES(mal_title),
                matched_title = VALUES(matched_title),
                score = VALUES(score),
                num_chapters = VALUES(num_chapters),
                updated_at = VALUES(updated_at)',
            [
                $slug,
                $malMangaId,
                substr($malTitle, 0, 512),
                substr($matchedTitle, 0, 512),
                max(0.0, min(1.0, $score)),
                max(0, $numChapters),
                time(),
            ]
        );
    }

    public static function deleteMapping(string $slug): void
    {
        Db::execute('DELETE FROM web_mal_mappings WHERE slug = ?', [$slug]);
    }

    /** @return array<string,mixed>|null */
    public static function getSyncState(string $userId, string $slug): ?array
    {
        return Db::one(
            'SELECT mal_manga_id, last_progress, last_status, updated_at
             FROM web_mal_sync_state WHERE user_id = ? AND slug = ? LIMIT 1',
            [$userId, $slug]
        );
    }

    public static function saveSyncState(
        string $userId,
        string $slug,
        int $malMangaId,
        int $progress,
        string $status
    ): void {
        Db::execute(
            'INSERT INTO web_mal_sync_state
                (user_id, slug, mal_manga_id, last_progress, last_status, updated_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                mal_manga_id = VALUES(mal_manga_id),
                last_progress = VALUES(last_progress),
                last_status = VALUES(last_status),
                updated_at = VALUES(updated_at)',
            [$userId, $slug, $malMangaId, max(0, $progress), substr($status, 0, 24), time()]
        );
    }

    public static function clearSyncState(string $userId): void
    {
        Db::execute('DELETE FROM web_mal_sync_state WHERE user_id = ?', [$userId]);
    }

    /**
     * Serialisasi refresh token dan sinkronisasi per pengguna.
     *
     * @template T
     * @param callable():T $callback
     * @return T
     */
    public static function withUserLock(string $userId, callable $callback): mixed
    {
        $dir = Config::storageDir('tmp/mal-locks');
        if (!Config::ensureDir($dir)) {
            return $callback();
        }
        $path = $dir . '/' . hash('sha256', $userId) . '.lock';
        $handle = @fopen($path, 'c');
        if ($handle === false) {
            return $callback();
        }
        $locked = false;
        try {
            for ($attempt = 0; $attempt < 100; $attempt++) {
                if (@flock($handle, LOCK_EX | LOCK_NB)) {
                    $locked = true;
                    break;
                }
                usleep(100_000);
            }
            if (!$locked) {
                throw new MalBusyException('Sinkronisasi MyAnimeList lain sedang berjalan.');
            }
            return $callback();
        } finally {
            if ($locked) {
                @flock($handle, LOCK_UN);
            }
            fclose($handle);
        }
    }
}
