<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/app/bootstrap.php';

const TOONAMORA_IMPORT_FORMAT = 'toonamora-php-catalog';
const TOONAMORA_IMPORT_VERSION = 1;
const TOONAMORA_IMPORT_MANIFEST = 'manifest.json';

/** @return array<string,array{columns:array<int,string>,mode:string,updates:array<int,string>,batch:int}> */
function toonamora_import_table_specs(): array
{
    return [
        'web_manga_detail' => [
            'columns' => [
                'slug', 'title', 'cover', 'desc', 'genres', 'chapters', 'metadata', 'cached_at',
                'source', 'external_url', 'manga_type', 'latest_date', 'status_lower', 'alt_title',
                'full_color', 'updated_at',
            ],
            'mode' => 'upsert',
            'updates' => [
                'title', 'cover', 'desc', 'genres', 'chapters', 'metadata', 'cached_at', 'source',
                'external_url', 'manga_type', 'latest_date', 'status_lower', 'alt_title',
                'full_color', 'updated_at',
            ],
            'batch' => 50,
        ],
        'web_manga_alias' => [
            'columns' => ['alias_slug', 'canonical_slug', 'source', 'match_type', 'updated_at'],
            'mode' => 'insert_ignore',
            'updates' => [],
            'batch' => 500,
        ],
        'web_manga_genres' => [
            'columns' => ['slug', 'genre', 'key', 'latest_date'],
            'mode' => 'upsert',
            'updates' => ['genre', 'latest_date'],
            'batch' => 500,
        ],
        'web_genre_counts' => [
            'columns' => ['slug', 'count', 'updated_at'],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 200,
        ],
        'web_home_cache' => [
            'columns' => ['id', 'data', 'updated_at'],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 10,
        ],
        'web_chapter_pages' => [
            'columns' => ['chapter_url', 'title', 'pages', 'cached_at'],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 25,
        ],
        'catalog_sync_state' => [
            'columns' => ['source', 'slug', 'url', 'status', 'error', 'updated_at'],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 500,
        ],
        'web_catalog_index' => [
            'columns' => ['id', 'version'],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 100,
        ],
        'offline_downloads' => [
            'columns' => [
                'chapter_url', 'manga_slug', 'manga_title', 'chapter_title', 'cover', 'page_count',
                'dir', 'created_at',
            ],
            'mode' => 'replace',
            'updates' => [],
            'batch' => 100,
        ],
    ];
}

function toonamora_import_state_path(): string
{
    return Config::storageDir('cache/catalog-import-state.json');
}

/** @return array<string,mixed>|null */
function toonamora_import_read_state(): ?array
{
    $path = toonamora_import_state_path();
    if (!is_file($path)) {
        return null;
    }
    $raw = @file_get_contents($path);
    if (!is_string($raw) || trim($raw) === '') {
        return null;
    }
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : null;
}

/** @param array<string,mixed> $state */
function toonamora_import_write_state(array $state): void
{
    $path = toonamora_import_state_path();
    $dir = dirname($path);
    if (!Config::ensureDir($dir)) {
        throw new RuntimeException('Tidak dapat membuat folder state impor: ' . $dir);
    }
    $tmp = $path . '.tmp-' . getmypid() . '-' . bin2hex(random_bytes(4));
    $json = Util::jsonEncode($state);
    if (@file_put_contents($tmp, $json, LOCK_EX) === false) {
        @unlink($tmp);
        throw new RuntimeException('Tidak dapat menulis state impor katalog.');
    }
    if (!@rename($tmp, $path)) {
        @unlink($tmp);
        throw new RuntimeException('Tidak dapat menyimpan state impor katalog.');
    }
}

/** @return array<string,mixed> */
function toonamora_import_public_state(?array $state = null): array
{
    $state ??= toonamora_import_read_state();
    if ($state === null) {
        return [];
    }
    return [
        'phase' => (string)($state['phase'] ?? 'pending'),
        'imported' => (int)($state['done_rows'] ?? 0),
        'total' => (int)($state['total_rows'] ?? 0),
        'percent' => (float)($state['percent'] ?? 0),
        'error' => $state['error'] ?? null,
        'updated_at' => $state['updated_at'] ?? null,
    ];
}

function toonamora_import_ensure_schema(): void
{
    $schemaPath = TOONAMORA_ROOT . '/schema.sql';
    if (!is_file($schemaPath)) {
        throw new RuntimeException('schema.sql tidak ditemukan.');
    }
    $sql = (string)@file_get_contents($schemaPath);
    $sql = preg_replace('/^\s*--.*$/m', '', $sql) ?? $sql;
    $statements = preg_split('/;\s*(?:\r?\n|$)/', $sql) ?: [];
    foreach ($statements as $statement) {
        $statement = trim($statement);
        if ($statement !== '') {
            Db::pdo()->exec($statement);
        }
    }
    toonamora_import_sync_columns();
}

function toonamora_import_sync_columns(): void
{
    $wanted = [
        'manga_type' => "VARCHAR(64) NOT NULL DEFAULT 'manga'",
        'latest_date' => "CHAR(10) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '0000-00-00'",
        'status_lower' => "VARCHAR(160) NOT NULL DEFAULT ''",
        'alt_title' => 'TEXT NULL',
        'full_color' => 'TINYINT NOT NULL DEFAULT 0',
        'updated_at' => 'DATETIME NULL DEFAULT NULL',
    ];
    $rows = Db::all('SHOW COLUMNS FROM web_manga_detail');
    $existing = [];
    foreach ($rows as $row) {
        $existing[strtolower((string)($row['Field'] ?? ''))] = true;
    }
    foreach ($wanted as $column => $ddl) {
        if (!isset($existing[$column])) {
            Db::pdo()->exec('ALTER TABLE web_manga_detail ADD COLUMN `' . $column . '` ' . $ddl);
        }
    }

    toonamora_import_ensure_index('web_manga_detail', 'idx_web_manga_detail_source', '(source)');
    toonamora_import_ensure_index('web_manga_detail', 'idx_web_manga_latest', '(latest_date, slug)');
    toonamora_import_ensure_index('web_manga_detail', 'idx_web_manga_type_date', '(manga_type, latest_date, slug)');
    toonamora_import_ensure_index('web_manga_genres', 'idx_web_manga_genres_key', '(`key`, latest_date, slug)');
    toonamora_import_ensure_index('web_manga_genres', 'idx_web_manga_genres_genre', '(genre)');
    toonamora_import_ensure_index('web_manga_alias', 'idx_web_manga_alias_canonical', '(canonical_slug, source)');
    toonamora_import_ensure_index('web_manga_alias', 'idx_web_manga_alias_source', '(source)');
}

function toonamora_import_ensure_index(string $table, string $index, string $columnsSql): void
{
    $rows = Db::all('SHOW INDEX FROM `' . $table . '`');
    foreach ($rows as $row) {
        if ((string)($row['Key_name'] ?? '') === $index) {
            return;
        }
    }
    Db::pdo()->exec('CREATE INDEX `' . $index . '` ON `' . $table . '` ' . $columnsSql);
}

function toonamora_import_zip_manifest_matches(string $zipPath, string $manifestPath): bool
{
    if (!is_file($zipPath) || !is_file($manifestPath)) {
        return false;
    }
    if (!class_exists('ZipArchive')) {
        return false;
    }
    $local = @file_get_contents($manifestPath);
    if (!is_string($local)) {
        return false;
    }
    $archive = new ZipArchive();
    if ($archive->open($zipPath) !== true) {
        return false;
    }
    try {
        $entryName = null;
        for ($i = 0; $i < $archive->numFiles; $i++) {
            $stat = $archive->statIndex($i);
            if (!is_array($stat)) {
                continue;
            }
            $name = str_replace('\\', '/', (string)($stat['name'] ?? ''));
            if (basename($name) === TOONAMORA_IMPORT_MANIFEST) {
                $entryName = $name;
                if ($name === TOONAMORA_IMPORT_MANIFEST || $name === 'catalog/' . TOONAMORA_IMPORT_MANIFEST) {
                    break;
                }
            }
        }
        if ($entryName === null) {
            return false;
        }
        $remote = $archive->getFromName($entryName);
        return is_string($remote) && $remote === $local;
    } finally {
        $archive->close();
    }
}

/** @return array{dir:string,zip:string} */
function toonamora_import_extract_zip(string $zipPath, string $dir): array
{
    if (!is_file($zipPath)) {
        throw new RuntimeException('Berkas ZIP katalog tidak ditemukan: ' . $zipPath);
    }
    if (!class_exists('ZipArchive')) {
        throw new RuntimeException(
            'Ekstensi PHP zip tidak tersedia. Ekstrak catalog.zip ke folder storage/catalog terlebih dahulu.'
        );
    }
    if (!Config::ensureDir($dir)) {
        throw new RuntimeException('Tidak dapat membuat folder katalog: ' . $dir);
    }
    $archive = new ZipArchive();
    if ($archive->open($zipPath) !== true) {
        throw new RuntimeException('Gagal membuka ZIP katalog: ' . $zipPath);
    }
    try {
        for ($i = 0; $i < $archive->numFiles; $i++) {
            $stat = $archive->statIndex($i);
            if (!is_array($stat)) {
                continue;
            }
            $name = str_replace('\\', '/', (string)($stat['name'] ?? ''));
            if ($name === '' || str_ends_with($name, '/')) {
                continue;
            }
            $base = basename($name);
            $allowed = $base === TOONAMORA_IMPORT_MANIFEST
                || preg_match('/^[a-z0-9_]+\.jsonl(?:\.gz)?$/', $base) === 1;
            if (!$allowed) {
                continue;
            }
            $stream = $archive->getStream($name);
            if (!is_resource($stream)) {
                throw new RuntimeException('Gagal membaca isi ZIP: ' . $name);
            }
            $target = rtrim($dir, '/') . '/' . $base;
            $out = @fopen($target . '.tmp-' . getmypid(), 'wb');
            if ($out === false) {
                fclose($stream);
                throw new RuntimeException('Tidak dapat menulis berkas katalog: ' . $target);
            }
            stream_copy_to_stream($stream, $out);
            fclose($stream);
            fclose($out);
            @rename($target . '.tmp-' . getmypid(), $target);
        }
    } finally {
        $archive->close();
    }
    if (!is_file(rtrim($dir, '/') . '/' . TOONAMORA_IMPORT_MANIFEST)) {
        throw new RuntimeException('ZIP katalog tidak berisi catalog/manifest.json.');
    }
    return ['dir' => $dir, 'zip' => $zipPath];
}

/**
 * @return array{manifest:array<string,mixed>,tables:array<int,array{name:string,file:string,rows:int}>,total:int,sig:string,raw:string}
 */
function toonamora_import_load_manifest(string $dir): array
{
    $path = rtrim($dir, '/') . '/' . TOONAMORA_IMPORT_MANIFEST;
    if (!is_file($path)) {
        throw new RuntimeException('Manifest katalog tidak ditemukan: ' . $path);
    }
    $raw = (string)@file_get_contents($path);
    $manifest = json_decode($raw, true);
    if (!is_array($manifest)) {
        throw new RuntimeException('Manifest katalog bukan JSON yang valid.');
    }
    if (($manifest['format'] ?? '') !== TOONAMORA_IMPORT_FORMAT) {
        throw new RuntimeException('Format manifest katalog tidak dikenal.');
    }
    if ((int)($manifest['version'] ?? 0) > TOONAMORA_IMPORT_VERSION) {
        throw new RuntimeException('Versi manifest katalog lebih baru dari importer.');
    }
    $specs = toonamora_import_table_specs();
    $tables = [];
    $total = 0;
    $seen = [];
    foreach (($manifest['tables'] ?? []) as $entry) {
        if (!is_array($entry)) {
            continue;
        }
        $name = (string)($entry['name'] ?? '');
        $file = (string)($entry['file'] ?? '');
        if (!isset($specs[$name]) || isset($seen[$name])) {
            continue;
        }
        if ($file === '' || basename($file) !== $file || str_contains($file, '..')) {
            throw new RuntimeException('Nama berkas tabel tidak aman: ' . $file);
        }
        $filePath = rtrim($dir, '/') . '/' . $file;
        if (!is_file($filePath)) {
            throw new RuntimeException('Berkas tabel katalog tidak ditemukan: ' . $file);
        }
        $rows = max(0, (int)($entry['rows'] ?? 0));
        $seen[$name] = true;
        $tables[] = ['name' => $name, 'file' => $file, 'rows' => $rows];
        $total += $rows;
    }
    if ($tables === []) {
        throw new RuntimeException('Manifest katalog tidak berisi tabel yang dikenal.');
    }
    return [
        'manifest' => $manifest,
        'tables' => $tables,
        'total' => $total,
        'sig' => hash('sha256', $raw),
        'raw' => $raw,
    ];
}

function toonamora_import_datetime(mixed $raw): ?string
{
    if ($raw === null) {
        return null;
    }
    $text = trim((string)$raw);
    if ($text === '') {
        return null;
    }
    try {
        $dt = new DateTimeImmutable($text, new DateTimeZone('UTC'));
        return $dt->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s');
    } catch (Throwable) {
        return null;
    }
}

function toonamora_import_json_text(mixed $value): string
{
    if (is_string($value)) {
        return $value;
    }
    return Util::jsonEncode($value);
}

/** @param array<string,mixed> $row @return array<int,mixed> */
function toonamora_import_detail_values(array $row): array
{
    $slug = (string)($row['slug'] ?? '');
    if (trim($slug) === '') {
        throw new RuntimeException('Baris web_manga_detail tanpa slug.');
    }
    $metadataRaw = toonamora_import_json_text($row['metadata'] ?? '');
    $genresRaw = toonamora_import_json_text($row['genres'] ?? '[]');
    $chaptersRaw = toonamora_import_json_text($row['chapters'] ?? '[]');
    $metadata = Models::parseMetadata($metadataRaw);
    $genres = json_decode($genresRaw, true);
    $genres = is_array($genres) ? array_values(array_map('strval', $genres)) : [];
    [$type, $latestDate, $statusLower, $altTitle, $fullColor] = Catalog::indexColumns([
        'metadata' => $metadata,
        'genres' => $genres,
    ]);
    $source = trim((string)($row['source'] ?? ''));
    if ($source === '') {
        if (str_starts_with($slug, 'wurmz~')) {
            $source = 'wurmz';
        } elseif (str_starts_with($slug, 'cgbum~')) {
            $source = 'cgbum';
        } else {
            $source = 'komiku';
        }
    }
    $cachedAt = toonamora_import_datetime($row['cached_at'] ?? null);
    $updatedAt = toonamora_import_datetime($row['updated_at'] ?? null) ?? $cachedAt;

    return [
        $slug,
        (string)($row['title'] ?? ''),
        (string)($row['cover'] ?? ''),
        (string)($row['desc'] ?? ''),
        $genresRaw,
        $chaptersRaw,
        $metadataRaw,
        $cachedAt,
        $source,
        (string)($row['external_url'] ?? ''),
        $type,
        $latestDate,
        $statusLower,
        $altTitle,
        $fullColor,
        $updatedAt,
    ];
}

/** @param array<string,mixed> $row @return array<int,mixed> */
function toonamora_import_row_values(string $table, array $row): array
{
    if ($table === 'web_manga_detail') {
        return toonamora_import_detail_values($row);
    }
    if ($table === 'web_manga_alias') {
        $alias = trim((string)($row['alias_slug'] ?? ''));
        if ($alias === '') {
            throw new RuntimeException('Baris web_manga_alias tanpa alias_slug.');
        }
        $canonical = trim((string)($row['canonical_slug'] ?? ''));
        if ($canonical === '') {
            $canonical = $alias;
        }
        $source = Aliases::normalizeSource((string)($row['source'] ?? ''));
        if ($source === '') {
            $source = Aliases::sourceFromSlug($alias);
        }
        $matchType = strtolower(trim((string)($row['match_type'] ?? '')));
        if ($matchType === '') {
            $matchType = 'auto';
        }
        $matchType = substr($matchType, 0, 24);
        $updated = toonamora_import_datetime($row['updated_at'] ?? null) ?? gmdate('Y-m-d H:i:s');
        return [$alias, $canonical, $source, $matchType, $updated];
    }
    if ($table === 'web_manga_genres') {
        $genre = trim((string)($row['genre'] ?? ''));
        $key = trim((string)($row['key'] ?? ''));
        if ($key === '') {
            $key = strtolower($genre);
        }
        $latest = trim((string)($row['latest_date'] ?? ''));
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $latest) !== 1) {
            $latest = '0000-00-00';
        }
        return [(string)($row['slug'] ?? ''), $genre, $key, $latest];
    }
    if ($table === 'web_genre_counts') {
        $updated = toonamora_import_datetime($row['updated_at'] ?? null) ?? gmdate('Y-m-d H:i:s');
        return [(string)($row['slug'] ?? ''), (int)($row['count'] ?? 0), $updated];
    }
    if ($table === 'web_home_cache') {
        $updated = toonamora_import_datetime($row['updated_at'] ?? null) ?? gmdate('Y-m-d H:i:s');
        return [
            (string)($row['id'] ?? 'latest'),
            toonamora_import_json_text($row['data'] ?? ''),
            $updated,
        ];
    }
    if ($table === 'web_chapter_pages') {
        return [
            (string)($row['chapter_url'] ?? ''),
            $row['title'] === null ? null : (string)($row['title'] ?? ''),
            toonamora_import_json_text($row['pages'] ?? '[]'),
            toonamora_import_datetime($row['cached_at'] ?? null),
        ];
    }
    if ($table === 'catalog_sync_state') {
        return [
            (string)($row['source'] ?? ''),
            (string)($row['slug'] ?? ''),
            (string)($row['url'] ?? ''),
            (string)($row['status'] ?? ''),
            $row['error'] === null ? null : (string)($row['error'] ?? ''),
            (string)($row['updated_at'] ?? ''),
        ];
    }
    if ($table === 'web_catalog_index') {
        return [(int)($row['id'] ?? 1), (int)($row['version'] ?? 1)];
    }
    if ($table === 'offline_downloads') {
        return [
            (string)($row['chapter_url'] ?? ''),
            (string)($row['manga_slug'] ?? ''),
            (string)($row['manga_title'] ?? ''),
            (string)($row['chapter_title'] ?? ''),
            (string)($row['cover'] ?? ''),
            (int)($row['page_count'] ?? 0),
            (string)($row['dir'] ?? ''),
            (string)($row['created_at'] ?? ''),
        ];
    }
    throw new RuntimeException('Tabel impor tidak dikenal: ' . $table);
}

/** @return array{sql:string,columns:array<int,string>,batch:int} */
function toonamora_import_insert_sql(string $table, array $spec, int $rowCount): array
{
    $rowCount = max(1, $rowCount);
    $columns = $spec['columns'];
    $colSql = implode(', ', array_map(static fn(string $c): string => '`' . $c . '`', $columns));
    $verb = match ($spec['mode']) {
        'replace' => 'REPLACE INTO',
        'insert_ignore' => 'INSERT IGNORE INTO',
        default => 'INSERT INTO',
    };
    $rowPlaceholder = '(' . implode(', ', array_fill(0, count($columns), '?')) . ')';
    $valuesSql = implode(', ', array_fill(0, $rowCount, $rowPlaceholder));
    $tail = '';
    if ($spec['mode'] !== 'replace') {
        $updates = [];
        foreach ($spec['updates'] as $column) {
            $updates[] = '`' . $column . '` = VALUES(`' . $column . '`)';
        }
        if ($updates !== []) {
            $tail = ' ON DUPLICATE KEY UPDATE ' . implode(', ', $updates);
        }
    }
    return [
        'sql' => $verb . ' `' . $table . '` (' . $colSql . ') VALUES ' . $valuesSql . $tail,
        'columns' => $columns,
        'batch' => (int)$spec['batch'],
    ];
}

function toonamora_import_truncate_all(): void
{
    $specs = toonamora_import_table_specs();
    foreach (array_reverse(array_keys($specs)) as $table) {
        if ($table === 'web_manga_alias') {
            // Override manual harus bertahan melewati impor katalog.
            try {
                Db::execute("DELETE FROM web_manga_alias WHERE match_type <> 'manual'");
            } catch (Throwable) {
            }
            continue;
        }
        try {
            Db::pdo()->exec('TRUNCATE TABLE `' . $table . '`');
        } catch (Throwable) {
            try {
                Db::pdo()->exec('DELETE FROM `' . $table . '`');
            } catch (Throwable) {
            }
        }
    }
    Aliases::resetCache();
    toonamora_import_write_state(['phase' => 'pending']);
}

/**
 * @param resource $handle
 */
function toonamora_import_read_line($handle, bool $gzip): ?string
{
    $chunk = 1048576;
    if ($gzip) {
        $line = gzgets($handle, $chunk);
        if ($line === false) {
            return null;
        }
        while (!str_ends_with($line, "\n") && !gzeof($handle)) {
            $more = gzgets($handle, $chunk);
            if ($more === false) {
                break;
            }
            $line .= $more;
        }
        return $line;
    }
    $line = fgets($handle, $chunk);
    if ($line === false) {
        return null;
    }
    while (!str_ends_with($line, "\n") && !feof($handle)) {
        $more = fgets($handle, $chunk);
        if ($more === false) {
            break;
        }
        $line .= $more;
    }
    return $line;
}

/**
 * Impor katalog streaming dengan dukungan resume.
 *
 * @param array{dir?:string,zip?:string,fresh?:bool,max_seconds?:float,on_progress?:callable|null} $options
 * @return array<string,mixed>
 */
function toonamora_import_catalog(array $options = []): array
{
    Config::load();
    $started = microtime(true);
    $dir = rtrim((string)($options['dir'] ?? Config::storageDir('catalog')), '/');
    $zip = (string)($options['zip'] ?? '');
    $fresh = (bool)($options['fresh'] ?? false);
    $maxSeconds = max(0.0, (float)($options['max_seconds'] ?? 0.0));
    $onProgress = $options['on_progress'] ?? null;
    if ($onProgress !== null && !is_callable($onProgress)) {
        $onProgress = null;
    }

    $cacheDir = Config::storageDir('cache');
    if (!Config::ensureDir($cacheDir)) {
        throw new RuntimeException('Tidak dapat membuat folder cache: ' . $cacheDir);
    }
    $lockPath = $cacheDir . '/catalog-import.lock';
    $lock = @fopen($lockPath, 'c');
    if ($lock === false) {
        throw new RuntimeException('Tidak dapat membuka kunci impor katalog.');
    }
    if (!@flock($lock, LOCK_EX | LOCK_NB)) {
        fclose($lock);
        throw new RuntimeException('Impor katalog lain sedang berjalan. Coba lagi beberapa saat.');
    }

    $state = null;
    try {
        $manifestPath = $dir . '/' . TOONAMORA_IMPORT_MANIFEST;
        $explicitZip = $zip !== '';
        if (!$explicitZip) {
            $defaultZip = Config::storageDir('catalog.zip');
            if (is_file($defaultZip)) {
                if (!is_file($manifestPath)) {
                    $zip = $defaultZip;
                } elseif (@filemtime($defaultZip) > @filemtime($manifestPath)) {
                    $zip = $defaultZip;
                }
            }
        }
        if ($zip !== '') {
            if (!is_file($zip)) {
                throw new RuntimeException('Berkas ZIP katalog tidak ditemukan: ' . $zip);
            }
            if (!toonamora_import_zip_manifest_matches($zip, $manifestPath)) {
                toonamora_import_extract_zip($zip, $dir);
            }
        }
        $manifestData = toonamora_import_load_manifest($dir);
        $tablesInfo = $manifestData['tables'];
        $totalRows = $manifestData['total'];
        $sig = $manifestData['sig'];

        toonamora_import_ensure_schema();

        $existing = toonamora_import_read_state();
        $restart = $fresh || $existing === null || ($existing['manifest_sig'] ?? '') !== $sig;
        if (!$restart && ($existing['phase'] ?? '') === 'ready') {
            return [
                'ok' => true,
                'done' => true,
                'already' => true,
                'phase' => 'ready',
                'imported' => (int)($existing['total_rows'] ?? $totalRows),
                'total' => (int)($existing['total_rows'] ?? $totalRows),
                'percent' => 100.0,
                'elapsed' => 0.0,
            ];
        }
        if ($restart) {
            toonamora_import_truncate_all();
            $state = [
                'manifest_sig' => $sig,
                'format' => TOONAMORA_IMPORT_FORMAT,
                'version' => TOONAMORA_IMPORT_VERSION,
                'generated_at' => $manifestData['manifest']['generated_at'] ?? null,
                'dir' => $dir,
                'started_at' => gmdate('Y-m-d\TH:i:s\Z'),
                'updated_at' => gmdate('Y-m-d\TH:i:s\Z'),
                'completed_at' => null,
                'phase' => 'installing',
                'error' => null,
                'total_rows' => $totalRows,
                'done_rows' => 0,
                'percent' => 0.0,
                'tables' => [],
            ];
        } else {
            $state = $existing;
            $state['phase'] = 'installing';
            $state['error'] = null;
            $state['total_rows'] = $totalRows;
            $state['dir'] = $dir;
            $state['tables'] = is_array($state['tables'] ?? null) ? $state['tables'] : [];
        }
        foreach ($tablesInfo as $info) {
            $name = $info['name'];
            if (!isset($state['tables'][$name]) || !is_array($state['tables'][$name])) {
                $state['tables'][$name] = [
                    'file' => $info['file'],
                    'rows' => $info['rows'],
                    'lines' => 0,
                    'done' => false,
                ];
            } else {
                $state['tables'][$name]['file'] = $info['file'];
                $state['tables'][$name]['rows'] = $info['rows'];
            }
        }
        $state['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');
        toonamora_import_write_state($state);

        $specs = toonamora_import_table_specs();
        $completedRows = 0;
        foreach ($tablesInfo as $info) {
            $name = $info['name'];
            if (!empty($state['tables'][$name]['done'])) {
                $completedRows += (int)($state['tables'][$name]['lines'] ?? $info['rows']);
                continue;
            }
            $startLine = max(0, (int)($state['tables'][$name]['lines'] ?? 0));
            $filePath = $dir . '/' . $info['file'];
            $gzip = str_ends_with($info['file'], '.gz');
            $handle = $gzip ? @gzopen($filePath, 'rb') : @fopen($filePath, 'rb');
            if ($handle === false) {
                throw new RuntimeException('Gagal membuka berkas tabel: ' . $info['file']);
            }
            try {
                $lineNo = 0;
                while ($lineNo < $startLine) {
                    $skipped = toonamora_import_read_line($handle, $gzip);
                    if ($skipped === null) {
                        throw new RuntimeException(
                            'Berkas ' . $info['file'] . ' lebih pendek dari state resume.'
                        );
                    }
                    $lineNo++;
                }
                $spec = $specs[$name];
                $batchRows = [];
                $flush = static function () use (
                    &$batchRows,
                    &$lineNo,
                    &$completedRows,
                    &$state,
                    $name,
                    $spec,
                    $totalRows,
                    $onProgress
                ): void {
                    if ($batchRows === []) {
                        return;
                    }
                    $query = toonamora_import_insert_sql($name, $spec, count($batchRows));
                    $params = [];
                    foreach ($batchRows as $values) {
                        foreach ($values as $value) {
                            $params[] = $value;
                        }
                    }
                    Db::begin();
                    try {
                        Db::query($query['sql'], $params);
                        Db::commit();
                    } catch (Throwable $e) {
                        Db::rollBack();
                        throw new RuntimeException('Gagal impor ' . $name . ': ' . $e->getMessage(), 0, $e);
                    }
                    $batchRows = [];
                    $state['tables'][$name]['lines'] = $lineNo;
                    $state['done_rows'] = $completedRows + $lineNo;
                    $state['percent'] = $totalRows > 0
                        ? round(min(100.0, ((float)$state['done_rows'] / (float)$totalRows) * 100.0), 1)
                        : 100.0;
                    $state['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');
                    toonamora_import_write_state($state);
                    if ($onProgress !== null) {
                        $onProgress(toonamora_import_public_state($state));
                    }
                };

                while (true) {
                    $line = toonamora_import_read_line($handle, $gzip);
                    if ($line === null) {
                        break;
                    }
                    $lineNo++;
                    if (trim($line) === '') {
                        continue;
                    }
                    $row = json_decode($line, true);
                    if (!is_array($row)) {
                        throw new RuntimeException(
                            'JSON tidak valid di ' . $info['file'] . ' baris ' . $lineNo
                        );
                    }
                    try {
                        $batchRows[] = toonamora_import_row_values($name, $row);
                    } catch (Throwable $e) {
                        throw new RuntimeException(
                            $e->getMessage() . ' (' . $info['file'] . ' baris ' . $lineNo . ')',
                            0,
                            $e
                        );
                    }
                    if (count($batchRows) >= $spec['batch']) {
                        $flush();
                        if ($maxSeconds > 0.0 && (microtime(true) - $started) >= $maxSeconds) {
                            return [
                                'ok' => true,
                                'done' => false,
                                'phase' => 'installing',
                                'imported' => (int)$state['done_rows'],
                                'total' => $totalRows,
                                'percent' => (float)$state['percent'],
                                'current_table' => $name,
                                'elapsed' => round(microtime(true) - $started, 2),
                            ];
                        }
                    }
                }
                $flush();
                $state['tables'][$name]['lines'] = $lineNo;
                $state['tables'][$name]['done'] = true;
                $completedRows += $lineNo;
                $state['done_rows'] = $completedRows;
                $state['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');
                toonamora_import_write_state($state);
                if ($onProgress !== null) {
                    $onProgress(toonamora_import_public_state($state));
                }
            } finally {
                if (is_resource($handle)) {
                    if ($gzip) {
                        @gzclose($handle);
                    } else {
                        @fclose($handle);
                    }
                }
            }
        }

        $state['done_rows'] = $totalRows;
        $state['total_rows'] = $totalRows;
        $state['percent'] = 100.0;
        $state['phase'] = 'ready';
        $state['error'] = null;
        $state['completed_at'] = gmdate('Y-m-d\TH:i:s\Z');
        $state['updated_at'] = $state['completed_at'];
        toonamora_import_write_state($state);

        foreach ([
            Config::storageDir('cache/search-index-v3.ser.gz'),
            Config::storageDir('cache/search-index-v2.ser.gz'),
            Config::storageDir('cache/search-index.ser.gz'),
            Config::storageDir('cache/sitemap.xml'),
        ] as $cachePath) {
            if (is_file($cachePath)) {
                @unlink($cachePath);
            }
        }
        try {
            Db::pdo()->exec('ANALYZE TABLE ' . implode(', ', array_map(
                static fn(string $t): string => '`' . $t . '`',
                array_keys($specs)
            )));
        } catch (Throwable) {
        }
        if ($onProgress !== null) {
            $onProgress(toonamora_import_public_state($state));
        }
        return [
            'ok' => true,
            'done' => true,
            'phase' => 'ready',
            'imported' => $totalRows,
            'total' => $totalRows,
            'percent' => 100.0,
            'elapsed' => round(microtime(true) - $started, 2),
        ];
    } catch (Throwable $e) {
        if (is_array($state) && isset($state['tables']) && is_array($state['tables'])) {
            $state['phase'] = 'error';
            $state['error'] = $e->getMessage();
            $state['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');
            try {
                toonamora_import_write_state($state);
            } catch (Throwable) {
            }
        } else {
            $old = toonamora_import_read_state();
            if (is_array($old)) {
                $old['phase'] = 'error';
                $old['error'] = $e->getMessage();
                $old['updated_at'] = gmdate('Y-m-d\TH:i:s\Z');
                try {
                    toonamora_import_write_state($old);
                } catch (Throwable) {
                }
            }
        }
        throw $e;
    } finally {
        @flock($lock, LOCK_UN);
        @fclose($lock);
    }
}
