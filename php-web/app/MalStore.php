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
        // Jalan cepat: semua tabel dan kolom baru sudah ada.
        try {
            foreach (['web_mal_accounts', 'web_mal_oauth_states', 'web_mal_mappings', 'web_mal_sync_state'] as $table) {
                Db::query('SELECT 1 FROM ' . $table . ' LIMIT 0');
            }
            $columns = (int)Db::value(
                "SELECT COUNT(*) FROM information_schema.columns
                 WHERE table_schema = DATABASE()
                   AND ((table_name = 'web_mal_mappings'
                         AND column_name IN ('mapping_status', 'candidates_json'))
                     OR (table_name = 'web_mal_sync_state'
                         AND column_name IN ('local_title', 'last_result', 'last_reason',
                                             'bookmarked', 'imported_progress')))"
            );
            if ($columns === 7) {
                self::$schemaReady = true;
                return;
            }
        } catch (Throwable) {
            // Tabel/kolom belum lengkap; lanjut membuat atau menambahkannya.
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
                mapping_status VARCHAR(24) NOT NULL DEFAULT \'\',
                candidates_json MEDIUMTEXT NULL,
                updated_at BIGINT NOT NULL,
                PRIMARY KEY (slug),
                KEY idx_web_mal_mappings_id (mal_manga_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        $pdo->exec(
            'CREATE TABLE IF NOT EXISTS web_mal_sync_state (
                user_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
                slug VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
                mal_manga_id INT NOT NULL DEFAULT 0,
                last_progress INT NOT NULL DEFAULT 0,
                last_status VARCHAR(24) NOT NULL DEFAULT \'\',
                local_title VARCHAR(512) NULL DEFAULT NULL,
                last_result VARCHAR(24) NOT NULL DEFAULT \'\',
                last_reason VARCHAR(64) NOT NULL DEFAULT \'\',
                bookmarked TINYINT NOT NULL DEFAULT 0,
                imported_progress INT NOT NULL DEFAULT 0,
                updated_at BIGINT NOT NULL,
                PRIMARY KEY (user_id, slug),
                KEY idx_web_mal_sync_mal (user_id, mal_manga_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci ROW_FORMAT=DYNAMIC'
        );
        // Migrasi ringan untuk database yang dibuat sebelum kolom-kolom baru ada.
        self::ensureColumn('web_mal_mappings', 'mapping_status', 'VARCHAR(24) NOT NULL DEFAULT \'\'');
        self::ensureColumn('web_mal_mappings', 'candidates_json', 'MEDIUMTEXT NULL');
        self::ensureColumn('web_mal_sync_state', 'local_title', 'VARCHAR(512) NULL DEFAULT NULL');
        self::ensureColumn('web_mal_sync_state', 'last_result', 'VARCHAR(24) NOT NULL DEFAULT \'\'');
        self::ensureColumn('web_mal_sync_state', 'last_reason', 'VARCHAR(64) NOT NULL DEFAULT \'\'');
        self::ensureColumn('web_mal_sync_state', 'bookmarked', 'TINYINT NOT NULL DEFAULT 0');
        self::ensureColumn('web_mal_sync_state', 'imported_progress', 'INT NOT NULL DEFAULT 0');
        self::$schemaReady = true;
    }

    private static function ensureColumn(string $table, string $column, string $ddl): void
    {
        try {
            $exists = Db::value(
                'SELECT 1 FROM information_schema.columns
                 WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ? LIMIT 1',
                [$table, $column]
            );
        } catch (Throwable) {
            return;
        }
        if ($exists !== null && $exists !== false) {
            return;
        }
        try {
            Db::pdo()->exec('ALTER TABLE ' . $table . ' ADD COLUMN ' . $column . ' ' . $ddl);
        } catch (Throwable $e) {
            // Dua permintaan bisa mencoba menambah kolom bersamaan; abaikan
            // bila kolom ternyata sudah ada.
            error_log('[TOONAMORA] MAL schema ' . $table . '.' . $column . ': ' . $e->getMessage());
        }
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
        $row = Db::one(
            'SELECT slug, mal_manga_id, mal_title, matched_title, score, num_chapters,
                    mapping_status, candidates_json, updated_at
             FROM web_mal_mappings WHERE slug = ? LIMIT 1',
            [$slug]
        );
        if ($row === null) {
            return null;
        }
        return self::normalizeMappingRow($row);
    }

    /** @param array<string,mixed> $row @return array<string,mixed> */
    private static function normalizeMappingRow(array $row): array
    {
        $status = strtolower(trim((string)($row['mapping_status'] ?? '')));
        if ($status === '') {
            if ((int)($row['mal_manga_id'] ?? 0) > 0) {
                $status = 'matched';
            } elseif ((string)($row['mal_title'] ?? '') === 'unmatched:v2') {
                $status = 'unmatched';
            }
        }
        $row['mapping_status'] = $status;
        $candidates = json_decode((string)($row['candidates_json'] ?? ''), true);
        $row['candidates'] = is_array($candidates) ? $candidates : [];
        unset($row['candidates_json']);
        return $row;
    }

    /**
     * @param array<int,array<string,mixed>>|null $candidates
     */
    public static function saveMapping(
        string $slug,
        int $malMangaId,
        string $malTitle,
        string $matchedTitle,
        float $score,
        int $numChapters,
        string $status = 'matched',
        ?array $candidates = null
    ): void {
        $encoded = null;
        if (is_array($candidates) && $candidates !== []) {
            $clean = [];
            foreach (array_slice($candidates, 0, 10) as $candidate) {
                if (!is_array($candidate)) {
                    continue;
                }
                $id = (int)($candidate['id'] ?? 0);
                if ($id <= 0) {
                    continue;
                }
                $clean[] = [
                    'id' => $id,
                    'title' => substr((string)($candidate['title'] ?? ''), 0, 512),
                    'media_type' => substr((string)($candidate['media_type'] ?? ''), 0, 32),
                    'num_chapters' => max(0, (int)($candidate['num_chapters'] ?? 0)),
                    'authors' => array_values(array_map(
                        static fn($author): string => substr((string)$author, 0, 191),
                        is_array($candidate['authors'] ?? null) ? $candidate['authors'] : []
                    )),
                ];
            }
            if ($clean !== []) {
                $encoded = Util::jsonEncode($clean);
            }
        }
        $status = strtolower(trim($status));
        if (!in_array($status, ['matched', 'manual', 'ambiguous', 'unmatched', 'imported'], true)) {
            $status = $malMangaId > 0 ? 'matched' : 'unmatched';
        }
        Db::execute(
            'INSERT INTO web_mal_mappings
                (slug, mal_manga_id, mal_title, matched_title, score, num_chapters,
                 mapping_status, candidates_json, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                mal_manga_id = VALUES(mal_manga_id),
                mal_title = VALUES(mal_title),
                matched_title = VALUES(matched_title),
                score = VALUES(score),
                num_chapters = VALUES(num_chapters),
                mapping_status = VALUES(mapping_status),
                candidates_json = VALUES(candidates_json),
                updated_at = VALUES(updated_at)',
            [
                $slug,
                $malMangaId,
                substr($malTitle, 0, 512),
                substr($matchedTitle, 0, 512),
                max(0.0, min(1.0, $score)),
                max(0, $numChapters),
                $status,
                $encoded,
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
     * Simpan hasil pemrosesan satu judul, termasuk yang dilewati atau gagal,
     * agar UI bisa menandai judul yang tidak tersedia atau ambigu.
     */
    public static function saveSyncItem(
        string $userId,
        string $slug,
        int $malMangaId,
        string $localTitle,
        string $result,
        string $reason,
        int $progress,
        string $status,
        string $malTitle = '',
        bool $bookmarked = false,
        int $importedProgress = 0
    ): void {
        Db::execute(
            'INSERT INTO web_mal_sync_state
                (user_id, slug, mal_manga_id, last_progress, last_status, local_title,
                 last_result, last_reason, bookmarked, imported_progress, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
                mal_manga_id = VALUES(mal_manga_id),
                last_progress = VALUES(last_progress),
                last_status = VALUES(last_status),
                local_title = VALUES(local_title),
                last_result = VALUES(last_result),
                last_reason = VALUES(last_reason),
                bookmarked = VALUES(bookmarked),
                imported_progress = VALUES(imported_progress),
                updated_at = VALUES(updated_at)',
            [
                $userId,
                $slug,
                max(0, $malMangaId),
                max(0, $progress),
                substr($status, 0, 24),
                substr($localTitle, 0, 512),
                substr($result, 0, 24),
                substr($reason, 0, 64),
                $bookmarked ? 1 : 0,
                max(0, $importedProgress),
                time(),
            ]
        );
    }

    /** @return array<int,array<string,mixed>> */
    public static function listSyncItems(string $userId, int $limit = 100): array
    {
        $limit = max(1, min(200, $limit));
        $rows = Db::all(
            'SELECT s.slug, s.mal_manga_id, s.last_progress, s.last_status, s.local_title,
                    s.last_result, s.last_reason, s.bookmarked, s.imported_progress, s.updated_at,
                    m.mal_title, m.mapping_status, m.candidates_json
             FROM web_mal_sync_state s
             LEFT JOIN web_mal_mappings m ON m.slug = s.slug
             WHERE s.user_id = ?
             ORDER BY s.updated_at DESC, s.slug ASC
             LIMIT ' . $limit,
            [$userId]
        );
        $items = [];
        foreach ($rows as $row) {
            $mapping = self::normalizeMappingRow([
                'mal_manga_id' => $row['mal_manga_id'] ?? 0,
                'mal_title' => $row['mal_title'] ?? '',
                'mapping_status' => $row['mapping_status'] ?? '',
                'candidates_json' => $row['candidates_json'] ?? '',
            ]);
            $items[] = [
                'slug' => (string)$row['slug'],
                'title' => (string)($row['local_title'] ?? '') !== ''
                    ? (string)$row['local_title']
                    : (string)$row['slug'],
                'mal_id' => (int)($row['mal_manga_id'] ?? 0) > 0
                    ? (int)$row['mal_manga_id']
                    : null,
                'mal_title' => (string)($row['mal_title'] ?? ''),
                'result' => (string)($row['last_result'] ?? ''),
                'reason' => (string)($row['last_reason'] ?? ''),
                'progress' => (int)($row['last_progress'] ?? 0),
                'list_status' => (string)($row['last_status'] ?? ''),
                'bookmarked' => (int)($row['bookmarked'] ?? 0) === 1,
                'imported_progress' => (int)($row['imported_progress'] ?? 0),
                'mapping_status' => (string)($mapping['mapping_status'] ?? ''),
                'candidates' => $mapping['candidates'],
                'updated_at' => (int)($row['updated_at'] ?? 0),
            ];
        }
        return $items;
    }

    /**
     * Peta mal_id -> slug dari mapping yang sudah tersimpan.
     *
     * @param array<int,int> $malIds
     * @return array<int,string>
     */
    public static function findMappedSlugsByMalIds(array $malIds): array
    {
        $ids = [];
        foreach ($malIds as $id) {
            $id = (int)$id;
            if ($id > 0) {
                $ids[$id] = true;
            }
        }
        if ($ids === []) {
            return [];
        }
        $out = [];
        foreach (array_chunk(array_keys($ids), 500) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            $rows = Db::all(
                'SELECT mal_manga_id, slug FROM web_mal_mappings
                 WHERE mal_manga_id IN (' . $placeholders . ')
                 ORDER BY CASE WHEN mapping_status = \'manual\' THEN 0 ELSE 1 END, updated_at DESC',
                $chunk
            );
            foreach ($rows as $row) {
                $id = (int)($row['mal_manga_id'] ?? 0);
                if ($id > 0 && !isset($out[$id])) {
                    $out[$id] = (string)$row['slug'];
                }
            }
        }
        return $out;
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
