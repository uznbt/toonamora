<?php
declare(strict_types=1);

final class Catalog
{
    private static ?bool $hasGenreIndex = null;
    /** @var array<string,bool> */
    private static array $genreIndexCache = [];
    /** @var array<int,array<string,mixed>>|null */
    private static ?array $searchDocs = null;
    /** @var array<string,array<string,mixed>|null> */
    private static array $detailMemo = [];
    /** @var array<int,array<string,mixed>>|null */
    private static ?array $titleIndexRows = null;

    /** @return array<string,mixed>|null */
    public static function readDetailExact(string $slug): ?array
    {
        if (array_key_exists($slug, self::$detailMemo)) {
            return self::$detailMemo[$slug];
        }
        try {
            $row = Db::one(
                'SELECT slug, title, cover, `desc`, genres, chapters, metadata, source, external_url, manga_type
                 FROM web_manga_detail WHERE slug = ? LIMIT 1',
                [$slug]
            );
        } catch (Throwable) {
            return self::$detailMemo[$slug] = null;
        }
        if ($row === null) {
            return self::$detailMemo[$slug] = null;
        }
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
        $sourceLabel = match ($source) {
            'wurmz' => 'Wurmz',
            'cgbum' => 'CGBUM',
            default => 'Komiku',
        };
        $genres = json_decode((string)($row['genres'] ?? ''), true);
        $metadata = Models::parseMetadata((string)($row['metadata'] ?? ''));
        $isAdult = null;
        if (array_key_exists('_is_adult', $metadata)) {
            $adultRaw = strtolower(trim((string)$metadata['_is_adult']));
            $isAdult = in_array($adultRaw, ['1', 'true', 'yes'], true);
        }
        return self::$detailMemo[$slug] = [
            'slug' => (string)($row['slug'] ?? $slug),
            'manga_type' => (string)($row['manga_type'] ?? ''),
            'title' => (string)($row['title'] ?? ''),
            'cover' => (string)($row['cover'] ?? ''),
            'desc' => (string)($row['desc'] ?? ''),
            'genres' => is_array($genres) ? array_values(array_map('strval', $genres)) : [],
            'chapters' => Models::decodeChapters((string)($row['chapters'] ?? '')),
            'metadata' => $metadata,
            'source' => $source,
            'source_label' => $sourceLabel,
            'external_url' => (string)($row['external_url'] ?? ''),
            'reader_external' => false,
            'is_adult' => $isAdult,
        ];
    }

    public static function forgetDetail(string $slug): void
    {
        unset(self::$detailMemo[$slug]);
    }

    public static function clearDetailMemo(): void
    {
        self::$detailMemo = [];
        self::$titleIndexRows = null;
    }

    /**
     * Baris ringan untuk mencocokkan judul MAL ke katalog tanpa memuat semua
     * metadata/chapter. Di-cache per permintaan.
     *
     * @return array<int,array{slug:string,title:string,alt_title:string,manga_type:string}>
     */
    public static function titleIndexRows(): array
    {
        if (self::$titleIndexRows !== null) {
            return self::$titleIndexRows;
        }
        try {
            $rows = Db::all(
                'SELECT m.slug, m.title, m.alt_title, m.manga_type
                 FROM web_manga_detail m
                 WHERE ' . Aliases::canonicalCondition('m')
            );
        } catch (Throwable) {
            $rows = [];
        }
        $out = [];
        foreach ($rows as $row) {
            $slug = trim((string)($row['slug'] ?? ''));
            if ($slug === '') {
                continue;
            }
            $out[] = [
                'slug' => $slug,
                'title' => (string)($row['title'] ?? ''),
                'alt_title' => (string)($row['alt_title'] ?? ''),
                'manga_type' => (string)($row['manga_type'] ?? ''),
            ];
        }
        return self::$titleIndexRows = $out;
    }

    public static function tableExists(string $table): bool
    {
        return Db::tableExists($table);
    }

    public static function hasGenreIndex(): bool
    {
        if (self::$hasGenreIndex === null) {
            self::$hasGenreIndex = self::tableExists('web_manga_genres');
        }
        return self::$hasGenreIndex;
    }

    public static function genreKeys(string $genre): array
    {
        $base = strtolower(trim(preg_replace('#^genre/#', '', trim($genre)) ?? ''));
        $spaced = str_replace('-', ' ', $base);
        $dashed = str_replace(' ', '-', $base);
        return [$base, $spaced, $dashed];
    }

    /** @return array{0:array<string,mixed>,1:float}|null */
    public static function readHome(): ?array
    {
        try {
            $row = Db::one(
                'SELECT data, GREATEST(TIMESTAMPDIFF(SECOND, updated_at, UTC_TIMESTAMP()), 0) / 60 AS age
                 FROM web_home_cache WHERE id = ? LIMIT 1',
                ['latest']
            );
        } catch (Throwable) {
            return null;
        }
        if ($row === null) {
            return null;
        }
        $data = json_decode((string)($row['data'] ?? ''), true);
        if (!is_array($data)) {
            return null;
        }
        return [$data, (float)($row['age'] ?? 0)];
    }

    public static function writeHome(array $sections): void
    {
        try {
            Db::execute(
                'INSERT INTO web_home_cache (id, data, updated_at)
                 VALUES (?, ?, UTC_TIMESTAMP())
                 ON DUPLICATE KEY UPDATE data = VALUES(data), updated_at = VALUES(updated_at)',
                ['latest', Util::jsonEncode(array_values($sections))]
            );
        } catch (Throwable $e) {
            throw new RuntimeException('gagal menyimpan beranda: ' . $e->getMessage(), 0, $e);
        }
    }

    /** @return array<string,int> */
    public static function readGenreCounts(): array
    {
        try {
            $rows = Db::all('SELECT slug, count FROM web_genre_counts');
        } catch (Throwable) {
            return [];
        }
        $counts = [];
        foreach ($rows as $row) {
            $counts[(string)$row['slug']] = (int)$row['count'];
        }
        return $counts;
    }

    /** @return array<string,int> */
    public static function catalogGenreCounts(): array
    {
        $counts = [];
        try {
            if (self::hasGenreIndex()) {
                $rows = Db::all(
                    'SELECT g.`key`, COUNT(*) AS cnt
                     FROM web_manga_genres g
                     JOIN web_manga_detail m ON m.slug = g.slug
                     WHERE TRIM(g.`key`) <> \'\' AND ' . Aliases::canonicalCondition('m') . '
                     GROUP BY g.`key`'
                );
                foreach ($rows as $row) {
                    $key = Util::normalizeGenreKey((string)$row['key']);
                    if ($key !== '') {
                        $counts[$key] = ($counts[$key] ?? 0) + (int)$row['cnt'];
                    }
                }
                if ($counts !== []) {
                    return $counts;
                }
            }
            $rows = Db::all('SELECT genres FROM web_manga_detail');
            foreach ($rows as $row) {
                $genres = json_decode((string)($row['genres'] ?? ''), true);
                if (!is_array($genres)) {
                    continue;
                }
                foreach ($genres as $genre) {
                    if (!is_string($genre)) {
                        continue;
                    }
                    $key = Util::normalizeGenreKey(trim($genre));
                    if ($key !== '') {
                        $counts[$key] = ($counts[$key] ?? 0) + 1;
                    }
                }
            }
        } catch (Throwable) {
            return $counts;
        }
        return $counts;
    }

    /** @return array<int,string> */
    public static function allDbGenres(): array
    {
        try {
            if (self::hasGenreIndex()) {
                $rows = Db::all(
                    'SELECT DISTINCT g.genre
                     FROM web_manga_genres g
                     JOIN web_manga_detail m ON m.slug = g.slug
                     WHERE TRIM(g.genre) <> \'\' AND ' . Aliases::canonicalCondition('m') . '
                     ORDER BY g.genre'
                );
                return array_map(static fn(array $r): string => (string)$r['genre'], $rows);
            }
            $rows = Db::all('SELECT genres FROM web_manga_detail');
            $set = [];
            foreach ($rows as $row) {
                $genres = json_decode((string)($row['genres'] ?? ''), true);
                if (!is_array($genres)) {
                    continue;
                }
                foreach ($genres as $genre) {
                    if (is_string($genre) && trim($genre) !== '') {
                        $set[trim($genre)] = true;
                    }
                }
            }
            $list = array_keys($set);
            sort($list, SORT_STRING);
            return $list;
        } catch (Throwable) {
            return [];
        }
    }

    /** @return array<string,mixed>|null */
    public static function readDetail(string $slug): ?array
    {
        $canonical = Aliases::resolve($slug);
        return self::readDetailExact($canonical);
    }

    /** @return array{0:string,1:string,2:string,3:string,4:int} */
    public static function indexColumns(array $detail): array
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
        $type = strtolower(trim((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? $metadata['Type:'] ?? '')));
        if ($type === '') {
            $type = 'manga';
        }
        $latestDate = '0000-00-00';
        $rawDate = trim((string)($metadata['_latest_chapter_date'] ?? ''));
        if (preg_match('/^(\d{2})\/(\d{2})\/(\d{4})$/', $rawDate, $m)) {
            $latestDate = $m[3] . '-' . $m[2] . '-' . $m[1];
        }
        $statusLower = strtolower(trim((string)($metadata['Status:'] ?? $metadata['Status'] ?? '')));
        $altTitle = (string)($metadata['Judul Alternatif:'] ?? $metadata['Judul Alternatif'] ?? '');
        $fullColor = 0;
        $genreHaystack = strtolower(implode('|', array_map('strval', $genres)));
        if (str_contains($genreHaystack, 'berwarna') || str_contains($genreHaystack, 'full color') || str_contains($genreHaystack, 'full colour')) {
            $fullColor = 1;
        }
        return [$type, $latestDate, $statusLower, $altTitle, $fullColor];
    }

    private static function persistDetail(string $slug, array $detail, bool $external): void
    {
        $genres = is_array($detail['genres'] ?? null) ? array_values(array_map('strval', $detail['genres'])) : [];
        $chapters = is_array($detail['chapters'] ?? null) ? array_values($detail['chapters']) : [];
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        if (is_bool($detail['is_adult'] ?? null)) {
            $metadata['_is_adult'] = $detail['is_adult'] ? '1' : '0';
        }
        $source = trim((string)($detail['source'] ?? ''));
        if ($source === '') {
            if (str_starts_with($slug, 'wurmz~')) {
                $source = 'wurmz';
            } elseif (str_starts_with($slug, 'cgbum~')) {
                $source = 'cgbum';
            } else {
                $source = 'komiku';
            }
        }
        if ($external && $source === '') {
            throw new RuntimeException('source detail kosong');
        }
        $externalUrl = (string)($detail['external_url'] ?? '');
        [$type, $latestDate, $statusLower, $altTitle, $fullColor] = self::indexColumns($detail);
        $encodedGenres = Util::jsonEncode($genres);
        $encodedChapters = Models::encodeChapters($chapters);
        $encodedMetadata = Util::jsonEncode(Models::metadataToArray($metadata));

        try {
            Db::execute(
                'INSERT INTO web_manga_detail
                    (slug, title, cover, `desc`, genres, chapters, metadata, cached_at, source, external_url,
                     manga_type, latest_date, status_lower, alt_title, full_color, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ' . ($external ? 'UTC_TIMESTAMP()' : 'NULL') . ', ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())
                 ON DUPLICATE KEY UPDATE
                    title = VALUES(title),
                    cover = VALUES(cover),
                    `desc` = VALUES(`desc`),
                    genres = VALUES(genres),
                    chapters = VALUES(chapters),
                    metadata = VALUES(metadata),
                    cached_at = ' . ($external ? 'UTC_TIMESTAMP()' : 'cached_at') . ',
                    source = VALUES(source),
                    external_url = VALUES(external_url),
                    manga_type = VALUES(manga_type),
                    latest_date = VALUES(latest_date),
                    status_lower = VALUES(status_lower),
                    alt_title = VALUES(alt_title),
                    full_color = VALUES(full_color),
                    updated_at = UTC_TIMESTAMP()',
                [
                    $slug,
                    (string)($detail['title'] ?? ''),
                    (string)($detail['cover'] ?? ''),
                    (string)($detail['desc'] ?? ''),
                    $encodedGenres,
                    $encodedChapters,
                    $encodedMetadata,
                    $source,
                    $externalUrl,
                    $type,
                    $latestDate,
                    $statusLower,
                    $altTitle,
                    $fullColor,
                ]
            );

            if (self::hasGenreIndex()) {
                Db::execute('DELETE FROM web_manga_genres WHERE slug = ?', [$slug]);
                $seen = [];
                foreach ($genres as $genre) {
                    $label = trim((string)$genre);
                    if ($label === '') {
                        continue;
                    }
                    $key = strtolower($label);
                    if (isset($seen[$key])) {
                        continue;
                    }
                    $seen[$key] = true;
                    Db::execute(
                        'INSERT INTO web_manga_genres (slug, genre, `key`, latest_date) VALUES (?, ?, ?, ?)
                         ON DUPLICATE KEY UPDATE genre = VALUES(genre), latest_date = VALUES(latest_date)',
                        [$slug, $label, $key, $latestDate]
                    );
                }
            }
        } catch (Throwable $e) {
            throw new RuntimeException('gagal menyimpan detail: ' . $e->getMessage(), 0, $e);
        }
        self::forgetDetail($slug);
        self::invalidateSearchCache();
    }

    public static function writeDetail(string $slug, array $detail): void
    {
        self::persistDetail($slug, $detail, false);
    }

    public static function writeExternalDetail(string $slug, array $detail): void
    {
        $source = trim((string)($detail['source'] ?? ''));
        if ($source === '') {
            throw new RuntimeException('source detail kosong');
        }
        self::persistDetail($slug, $detail, true);
    }

    /** @return array{0:string,1:array<int,string>}|null */
    public static function readChapterPages(string $url): ?array
    {
        try {
            $row = Db::one(
                'SELECT title, pages FROM web_chapter_pages WHERE chapter_url = ? LIMIT 1',
                [$url]
            );
        } catch (Throwable) {
            return null;
        }
        if ($row === null) {
            return null;
        }
        $pages = json_decode((string)($row['pages'] ?? ''), true);
        if (!is_array($pages) || $pages === []) {
            return null;
        }
        $original = array_values(array_filter(array_map('strval', array_filter($pages, 'is_string'))));
        $cleaned = [];
        foreach ($original as $page) {
            $page = Util::normalizeLegacyImageUrl($page);
            if ($page !== '') {
                $cleaned[] = $page;
            }
        }
        if ($cleaned === []) {
            return null;
        }
        if ($cleaned !== $original) {
            try {
                Db::execute(
                    'UPDATE web_chapter_pages SET pages = ? WHERE chapter_url = ?',
                    [Util::jsonEncode($cleaned), $url]
                );
            } catch (Throwable) {
            }
        }
        return [(string)($row['title'] ?? ''), $cleaned];
    }

    /** @param array<int,string> $pages */
    public static function writeChapterPages(string $url, string $title, array $pages): void
    {
        $cleaned = [];
        foreach ($pages as $page) {
            $page = Util::normalizeLegacyImageUrl((string)$page);
            if ($page !== '') {
                $cleaned[] = $page;
            }
        }
        try {
            Db::execute(
                'INSERT INTO web_chapter_pages (chapter_url, title, pages, cached_at)
                 VALUES (?, ?, ?, UTC_TIMESTAMP())
                 ON DUPLICATE KEY UPDATE title = VALUES(title), pages = VALUES(pages), cached_at = VALUES(cached_at)',
                [$url, $title, Util::jsonEncode($cleaned)]
            );
        } catch (Throwable $e) {
            throw new RuntimeException('gagal menyimpan halaman chapter: ' . $e->getMessage(), 0, $e);
        }
    }

    /** @return array<int,array<string,mixed>> */
    public static function detailsByGenre(string $genreName, int $limit): ?array
    {
        if (!self::hasGenreIndex()) {
            return null;
        }
        try {
            $keys = self::genreKeys($genreName);
            $rows = Db::all(
                'SELECT m.slug, m.title, m.cover, m.genres, m.metadata
                 FROM web_manga_genres g
                 JOIN web_manga_detail m ON m.slug = g.slug
                 WHERE g.`key` IN (?, ?, ?)
                   AND ' . Aliases::canonicalCondition('m') . '
                 ORDER BY g.latest_date DESC, g.slug DESC
                 LIMIT ?',
                [$keys[0], $keys[1], $keys[2], $limit]
            );
        } catch (Throwable) {
            return null;
        }
        $out = [];
        foreach ($rows as $row) {
            $genres = json_decode((string)($row['genres'] ?? ''), true);
            $out[] = [
                'slug' => (string)$row['slug'],
                'title' => (string)($row['title'] ?? ''),
                'cover' => (string)($row['cover'] ?? ''),
                'genres' => is_array($genres) ? array_values(array_map('strval', $genres)) : [],
                'metadata' => Models::parseMetadata((string)($row['metadata'] ?? '')),
            ];
        }
        return $out;
    }

    public static function countGenreInDb(string $genreName): int
    {
        try {
            if (self::hasGenreIndex()) {
                $keys = self::genreKeys($genreName);
                return (int)Db::value(
                    'SELECT COUNT(*) FROM web_manga_genres g
                     JOIN web_manga_detail m ON m.slug = g.slug
                     WHERE g.`key` IN (?, ?, ?)
                       AND ' . Aliases::canonicalCondition('m'),
                    [$keys[0], $keys[1], $keys[2]],
                    0
                );
            }
            $dashed = str_replace(' ', '-', $genreName);
            $spaced = str_replace('-', ' ', $genreName);
            return (int)Db::value(
                'SELECT COUNT(*) FROM web_manga_detail m
                 WHERE (m.genres LIKE ? OR m.genres LIKE ? OR m.genres LIKE ?)
                   AND ' . Aliases::canonicalCondition('m'),
                ['%"' . $genreName . '"%', '%"' . $spaced . '"%', '%"' . $dashed . '"%'],
                0
            );
        } catch (Throwable) {
            return 0;
        }
    }

    /** @param array<int,string> $slugs @return array<string,string> */
    public static function genreCovers(array $slugs): array
    {
        $covers = [];
        $used = [];
        foreach ($slugs as $slug) {
            $key = Util::normalizeGenreKey((string)$slug);
            if ($key === '') {
                continue;
            }
            $keys = self::genreKeys($key);
            $hash = 0;
            foreach (str_split($key) as $byte) {
                $hash = (($hash * 31) + ord($byte)) & 0xFFFFFFFF;
            }
            $offset = $hash % 5;
            $skips = [$offset];
            if ($offset > 0) {
                $skips[] = 0;
            }
            for ($skip = 1; $skip <= 5; $skip++) {
                if (!in_array($skip, $skips, true)) {
                    $skips[] = $skip;
                }
            }
            $selected = null;
            $fallback = null;
            $tried = [];
            foreach ($keys as $candidate) {
                if (in_array($candidate, $tried, true)) {
                    continue;
                }
                $tried[] = $candidate;
                $found = false;
                foreach ($skips as $skip) {
                    try {
                        $cover = Db::value(
                            'SELECT m.cover FROM web_manga_genres g
                             JOIN web_manga_detail m ON m.slug = g.slug
                             WHERE g.`key` = ?
                               AND ' . Aliases::canonicalCondition('m') . '
                             ORDER BY g.latest_date DESC, g.slug DESC
                             LIMIT 1 OFFSET ' . (int)$skip,
                            [$candidate]
                        );
                    } catch (Throwable) {
                        $cover = null;
                    }
                    $cover = is_string($cover) ? trim($cover) : '';
                    if ($cover === '') {
                        continue;
                    }
                    $found = true;
                    if ($fallback === null) {
                        $fallback = $cover;
                    }
                    if (!isset($used[$cover])) {
                        $selected = $cover;
                        break;
                    }
                }
                if ($selected !== null || $found) {
                    break;
                }
            }
            $chosen = $selected ?? $fallback;
            if ($chosen !== null) {
                $used[$chosen] = true;
                $covers[$key] = $chosen;
            }
        }
        return $covers;
    }

    /** @return array<int,array<string,mixed>> */
    private static function rowToPustaka(array $row): array
    {
        $genres = json_decode((string)($row['genres'] ?? ''), true);
        return [
            'slug' => (string)($row['slug'] ?? ''),
            'title' => (string)($row['title'] ?? ''),
            'cover' => (string)($row['cover'] ?? ''),
            'desc' => (string)($row['desc'] ?? ''),
            'genres' => is_array($genres) ? array_values(array_map('strval', $genres)) : [],
            'chapters' => Models::decodeChapters((string)($row['chapters'] ?? '')),
            'metadata' => Models::parseMetadata((string)($row['metadata'] ?? '')),
        ];
    }

    /** @return array<int,array{type:string,value:string}> */
    private static function parsePustakaGenreFilters(string $raw): array
    {
        $filters = [];
        $seen = [];
        foreach (explode(',', $raw) as $part) {
            $slug = Util::normalizeGenreKey(trim(trim($part), '/'));
            if ($slug === '' || $slug === 'populer-update') {
                continue;
            }
            $filter = match ($slug) {
                'end' => ['type' => 'status_end', 'value' => ''],
                'berwarna' => ['type' => 'full_color', 'value' => ''],
                default => ['type' => 'regular', 'value' => $slug],
            };
            $key = match ($filter['type']) {
                'regular' => 'genre:' . $filter['value'],
                'status_end' => 'status-end',
                default => 'full-color',
            };
            if (!isset($seen[$key])) {
                $seen[$key] = true;
                $filters[] = $filter;
            }
        }
        return $filters;
    }

    /** @return array<int,array<string,mixed>> */
    public static function queryPustaka(string $tipe, string $genre, int $limit, int $offset): array
    {
        $filters = self::parsePustakaGenreFilters($genre);
        $regular = [];
        foreach ($filters as $filter) {
            if ($filter['type'] === 'regular') {
                $regular[] = $filter['value'];
            }
        }
        $indexed = $regular !== [] && self::hasGenreIndex();
        $sql = '';
        $params = [];
        $canonicalSql = Aliases::canonicalCondition('m');
        if ($indexed) {
            $sql = 'SELECT m.slug, m.title, m.cover, m.`desc`, m.genres, m.chapters, m.metadata
                    FROM web_manga_genres g
                    JOIN web_manga_detail m ON m.slug = g.slug
                    WHERE g.`key` IN (?, ?, ?)
                      AND ' . $canonicalSql;
            foreach (self::genreKeys($regular[0]) as $key) {
                $params[] = $key;
            }
            foreach (array_slice($regular, 1) as $slug) {
                $sql .= ' AND EXISTS (SELECT 1 FROM web_manga_genres g2
                         WHERE g2.slug = m.slug AND g2.`key` IN (?, ?, ?))';
                foreach (self::genreKeys($slug) as $key) {
                    $params[] = $key;
                }
            }
            foreach ($filters as $filter) {
                if ($filter['type'] === 'status_end') {
                    $sql .= " AND (m.status_lower LIKE '%tamat%' OR m.status_lower LIKE '%end%' OR m.status_lower LIKE '%completed%' OR m.status_lower LIKE '%selesai%')";
                } elseif ($filter['type'] === 'full_color') {
                    $sql .= ' AND m.full_color = 1';
                }
            }
            if ($tipe !== '') {
                $sql .= ' AND m.manga_type = ?';
                $params[] = strtolower($tipe);
            }
            $sql .= ' ORDER BY g.latest_date DESC, g.slug DESC';
        } else {
            $sql = 'SELECT m.slug, m.title, m.cover, m.`desc`, m.genres, m.chapters, m.metadata FROM web_manga_detail m';
            $clauses = [];
            foreach ($filters as $filter) {
                if ($filter['type'] === 'status_end') {
                    $clauses[] = "(m.status_lower LIKE '%tamat%' OR m.status_lower LIKE '%end%' OR m.status_lower LIKE '%completed%' OR m.status_lower LIKE '%selesai%')";
                } elseif ($filter['type'] === 'full_color') {
                    $clauses[] = 'm.full_color = 1';
                } else {
                    $clauses[] = '(LOWER(m.genres) LIKE ? OR LOWER(m.genres) LIKE ? OR LOWER(m.genres) LIKE ?)';
                    foreach (self::genreKeys($filter['value']) as $key) {
                        $params[] = '%"' . $key . '"%';
                    }
                }
            }
            if ($tipe !== '') {
                $clauses[] = 'm.manga_type = ?';
                $params[] = strtolower($tipe);
            }
            if ($clauses !== []) {
                $sql .= ' WHERE ' . implode(' AND ', $clauses) . ' AND ' . $canonicalSql;
            } else {
                $sql .= ' WHERE ' . $canonicalSql;
            }
            $sql .= ' ORDER BY m.latest_date DESC, m.slug DESC';
        }
        $sql .= ' LIMIT ? OFFSET ?';
        $params[] = max(0, $limit);
        $params[] = max(0, $offset);
        try {
            $rows = Db::all($sql, $params);
        } catch (Throwable $e) {
            throw new RuntimeException('gagal membaca pustaka: ' . $e->getMessage(), 0, $e);
        }
        return array_map([self::class, 'rowToPustaka'], $rows);
    }

    public static function normalizeSearchText(string $text): string
    {
        $lower = mb_strtolower($text, 'UTF-8');
        $lower = strtr($lower, [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ä' => 'a', 'ã' => 'a', 'å' => 'a',
            'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
            'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
            'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'ö' => 'o', 'õ' => 'o',
            'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
            'ñ' => 'n', 'ç' => 'c', 'ý' => 'y', 'ÿ' => 'y',
        ]);
        $replaced = preg_replace('/[^\p{L}\p{N}]+/u', ' ', $lower);
        return trim($replaced ?? '');
    }

    public static function compactSearchText(string $normalized): string
    {
        return preg_replace('/\s+/u', '', $normalized) ?? '';
    }

    private static function searchCachePath(): string
    {
        return Config::storageDir('cache/search-index-v4.ser.gz');
    }

    private static function invalidateSearchCache(): void
    {
        self::$searchDocs = null;
        $path = self::searchCachePath();
        if (is_file($path)) {
            @unlink($path);
        }
    }

    /** @return array<int,array<string,string>> */
    private static function searchDocs(): array
    {
        if (self::$searchDocs !== null) {
            return self::$searchDocs;
        }
        $path = self::searchCachePath();
        if (is_file($path)) {
            $mtime = @filemtime($path);
            if ($mtime !== false && (time() - $mtime) < 900) {
                $raw = @file_get_contents($path);
                if (is_string($raw)) {
                    $decoded = @gzuncompress($raw);
                    if (is_string($decoded)) {
                        $docs = @unserialize($decoded, ['allowed_classes' => false]);
                        if (is_array($docs)) {
                            self::$searchDocs = $docs;
                            return $docs;
                        }
                    }
                }
            }
        }
        $rows = Db::all(
            'SELECT m.slug, m.title, m.alt_title, m.latest_date FROM web_manga_detail m
             WHERE ' . Aliases::canonicalCondition('m')
        );
        // Judul dari sumber lain (Wurmz/CGBUM) sering berbeda dari kanonik.
        // Masukkan semuanya ke dokumen pencarian kanonik agar pencarian judul
        // alternatif tetap menemukan manga yang sama.
        $memberAlt = [];
        if (Aliases::tableExists()) {
            try {
                $aliasRows = Db::all(
                    'SELECT a.canonical_slug, m.title, m.alt_title
                     FROM web_manga_alias a
                     JOIN web_manga_detail m ON m.slug = a.alias_slug
                     WHERE a.alias_slug <> a.canonical_slug'
                );
                foreach ($aliasRows as $aliasRow) {
                    $canonicalSlug = trim((string)($aliasRow['canonical_slug'] ?? ''));
                    if ($canonicalSlug === '') {
                        continue;
                    }
                    foreach (['title', 'alt_title'] as $column) {
                        $value = trim((string)($aliasRow[$column] ?? ''));
                        if ($value !== '') {
                            $memberAlt[$canonicalSlug][$value] = true;
                        }
                    }
                }
            } catch (Throwable) {
                $memberAlt = [];
            }
        }
        $docs = [];
        foreach ($rows as $row) {
            $title = (string)($row['title'] ?? '');
            if (trim($title) === '') {
                continue;
            }
            $slug = (string)($row['slug'] ?? '');
            $alt = (string)($row['alt_title'] ?? '');
            if (isset($memberAlt[$slug])) {
                $extra = array_keys($memberAlt[$slug]);
                $alt = trim(implode(' | ', array_merge([$alt], $extra)), ' |');
            }
            $titleNorm = self::normalizeSearchText($title);
            $altNorm = self::normalizeSearchText($alt);
            $titleCompact = self::compactSearchText($titleNorm);
            $altCompact = self::compactSearchText($altNorm);
            $titleAscii = self::isAsciiText($titleNorm);
            $altAscii = self::isAsciiText($altNorm);
            $docs[] = [
                'slug' => $slug,
                'title_norm' => $titleNorm,
                'title_compact' => $titleCompact,
                'title_len' => $titleAscii ? strlen($titleCompact) : mb_strlen($titleCompact, 'UTF-8'),
                'title_ascii' => $titleAscii,
                'alt_norm' => $altNorm,
                'alt_compact' => $altCompact,
                'alt_len' => $altAscii ? strlen($altCompact) : mb_strlen($altCompact, 'UTF-8'),
                'alt_ascii' => $altAscii,
                'slug_compact' => self::compactSearchText(self::normalizeSearchText($slug)),
                'latest' => (string)($row['latest_date'] ?? ''),
            ];
        }
        self::$searchDocs = $docs;
        $dir = dirname($path);
        if (Config::ensureDir($dir)) {
            $payload = gzcompress(serialize($docs), 6);
            if (is_string($payload)) {
                @file_put_contents($path . '.tmp-' . getmypid(), $payload, LOCK_EX);
                @rename($path . '.tmp-' . getmypid(), $path);
            }
        }
        return $docs;
    }

    private static function isAsciiText(string $text): bool
    {
        return $text === '' || preg_match('/[^\x00-\x7F]/', $text) === 0;
    }

    /** @return array<int,string> */
    private static function chars(string $text): array
    {
        if ($text === '') {
            return [];
        }
        $chars = preg_split('//u', $text, -1, PREG_SPLIT_NO_EMPTY);
        return is_array($chars) ? $chars : str_split($text);
    }

    private static function osaDistanceBytes(string $a, string $b): int
    {
        $m = strlen($a);
        $n = strlen($b);
        if ($m === 0) {
            return $n;
        }
        if ($n === 0) {
            return $m;
        }
        $prev2 = range(0, $n);
        $prev = range(0, $n);
        $cur = array_fill(0, $n + 1, 0);
        for ($i = 1; $i <= $m; $i++) {
            $cur[0] = $i;
            $left = $a[$i - 1];
            $leftPrev = $i > 1 ? $a[$i - 2] : '';
            for ($j = 1; $j <= $n; $j++) {
                $right = $b[$j - 1];
                $cost = $left === $right ? 0 : 1;
                $best = $prev[$j - 1] + $cost;
                $del = $prev[$j] + 1;
                if ($del < $best) {
                    $best = $del;
                }
                $ins = $cur[$j - 1] + 1;
                if ($ins < $best) {
                    $best = $ins;
                }
                if ($i > 1 && $j > 1 && $left === $b[$j - 2] && $leftPrev === $right) {
                    $trans = $prev2[$j - 2] + 1;
                    if ($trans < $best) {
                        $best = $trans;
                    }
                }
                $cur[$j] = $best;
            }
            $tmp = $prev2;
            $prev2 = $prev;
            $prev = $cur;
            $cur = $tmp;
        }
        return $prev[$n];
    }

    private static function levenshteinWithin(string $a, string $b, int $maxOsaDistance): bool
    {
        if (strlen($a) > 250 || strlen($b) > 250) {
            return true;
        }
        // Every OSA transposition is at most two Levenshtein edits, so a
        // Levenshtein distance above 2*max can never come back within range.
        $distance = levenshtein($a, $b);
        return $distance < 0 || $distance <= $maxOsaDistance * 2;
    }

    /** @param array<int,string> $a @param array<int,string> $b */
    private static function osaDistance(array $a, array $b): int
    {
        $m = count($a);
        $n = count($b);
        if ($m === 0) {
            return $n;
        }
        if ($n === 0) {
            return $m;
        }
        $prev2 = range(0, $n);
        $prev = range(0, $n);
        $cur = array_fill(0, $n + 1, 0);
        for ($i = 1; $i <= $m; $i++) {
            $cur[0] = $i;
            $left = $a[$i - 1];
            for ($j = 1; $j <= $n; $j++) {
                $cost = $left === $b[$j - 1] ? 0 : 1;
                $best = min($prev[$j] + 1, $cur[$j - 1] + 1, $prev[$j - 1] + $cost);
                if ($i > 1 && $j > 1 && $left === $b[$j - 2] && $a[$i - 2] === $b[$j - 1]) {
                    $best = min($best, $prev2[$j - 2] + 1);
                }
                $cur[$j] = $best;
            }
            $tmp = $prev2;
            $prev2 = $prev;
            $prev = $cur;
            $cur = $tmp;
        }
        return $prev[$n];
    }

    private static function maxFuzzyDistance(int $len): int
    {
        if ($len <= 3) {
            return 0;
        }
        if ($len <= 6) {
            return 1;
        }
        if ($len <= 10) {
            return 2;
        }
        return 3;
    }

    /** @param array<string,mixed> $q */
    private static function phraseFuzzyScore(string $norm, array $q, int $qlen, int $maxDist, bool $ascii): ?float
    {
        $words = explode(' ', $norm);
        $best = null;
        $countWords = count($words);
        if ($ascii && $q['compact_ascii']) {
            $compact = $q['compact'];
            for ($start = 0; $start < $countWords; $start++) {
                $length = 0;
                $phrase = '';
                for ($count = 1; $count <= 3; $count++) {
                    if (!isset($words[$start + $count - 1])) {
                        break;
                    }
                    $word = $words[$start + $count - 1];
                    $length += strlen($word);
                    if ($length > $qlen + $maxDist) {
                        break;
                    }
                    $phrase .= $word;
                    if ($length + $maxDist < $qlen) {
                        continue;
                    }
                    if (!self::levenshteinWithin($compact, $phrase, $maxDist)) {
                        continue;
                    }
                    $distance = self::osaDistanceBytes($compact, $phrase);
                    if ($distance > $maxDist) {
                        continue;
                    }
                    $similarity = 1.0 - ((float)$distance / (float)$qlen);
                    if ($similarity >= 0.72) {
                        $best = $best === null ? $similarity : max($best, $similarity);
                    }
                }
            }
            return $best;
        }
        for ($start = 0; $start < $countWords; $start++) {
            $length = 0;
            $phrase = [];
            for ($count = 1; $count <= 3; $count++) {
                if (!isset($words[$start + $count - 1])) {
                    break;
                }
                $wordChars = self::chars($words[$start + $count - 1]);
                $length += count($wordChars);
                if ($length > $qlen + $maxDist) {
                    break;
                }
                foreach ($wordChars as $ch) {
                    $phrase[] = $ch;
                }
                if ($length + $maxDist < $qlen) {
                    continue;
                }
                $distance = self::osaDistance($q['compact_chars'], $phrase);
                if ($distance > $maxDist) {
                    continue;
                }
                $similarity = 1.0 - ((float)$distance / (float)$qlen);
                if ($similarity >= 0.72) {
                    $best = $best === null ? $similarity : max($best, $similarity);
                }
            }
        }
        return $best;
    }

    /** @param array<string,string> $doc @param array<string,mixed> $q */
    private static function tokenFuzzyScore(array $doc, array $q): ?float
    {
        if (count($q['tokens']) < 2) {
            return null;
        }
        $titleWords = $doc['title_norm'] === '' ? [] : explode(' ', $doc['title_norm']);
        $altWords = $doc['alt_norm'] === '' ? [] : explode(' ', $doc['alt_norm']);
        $words = $altWords === [] ? $titleWords : array_merge($titleWords, $altWords);
        $docAscii = ($doc['title_ascii'] ?? false) && ($doc['alt_ascii'] ?? false);
        $total = 0.0;
        foreach ($q['tokens'] as $token) {
            $best = 0.0;
            if ($docAscii && self::isAsciiText($token)) {
                $len = strlen($token);
                $maxDist = self::maxFuzzyDistance($len);
                foreach ($words as $word) {
                    if (str_starts_with($word, $token)) {
                        $best = 1.0;
                        break;
                    }
                    if ($maxDist === 0) {
                        continue;
                    }
                    if (abs(strlen($word) - $len) > $maxDist) {
                        continue;
                    }
                    if (!self::levenshteinWithin($token, $word, $maxDist)) {
                        continue;
                    }
                    $distance = self::osaDistanceBytes($token, $word);
                    if ($distance <= $maxDist) {
                        $similarity = 1.0 - ((float)$distance / (float)$len);
                        if ($similarity > $best) {
                            $best = $similarity;
                        }
                    }
                }
            } else {
                $tokenChars = self::chars($token);
                $len = count($tokenChars);
                $maxDist = self::maxFuzzyDistance($len);
                foreach ($words as $word) {
                    if (str_starts_with($word, $token)) {
                        $best = 1.0;
                        break;
                    }
                    if ($maxDist === 0) {
                        continue;
                    }
                    $wordChars = self::chars($word);
                    if (abs(count($wordChars) - $len) > $maxDist) {
                        continue;
                    }
                    $distance = self::osaDistance($tokenChars, $wordChars);
                    if ($distance <= $maxDist) {
                        $similarity = 1.0 - ((float)$distance / (float)$len);
                        if ($similarity > $best) {
                            $best = $similarity;
                        }
                    }
                }
            }
            if ($best < 0.72) {
                return null;
            }
            $total += $best;
        }
        return $total / count($q['tokens']);
    }

    /** @param array<string,string> $doc @param array<string,mixed> $q */
    private static function fuzzySearchScore(array $doc, array $q): ?float
    {
        $qlen = $q['compact_len'];
        $maxDist = self::maxFuzzyDistance($qlen);
        if ($maxDist === 0) {
            return null;
        }
        $best = null;
        if ($doc['title_norm'] !== '') {
            $similarity = self::phraseFuzzyScore($doc['title_norm'], $q, $qlen, $maxDist, (bool)($doc['title_ascii'] ?? false));
            if ($similarity !== null) {
                $best = [$similarity, 0.0];
            }
        }
        if ($doc['alt_norm'] !== '') {
            $similarity = self::phraseFuzzyScore($doc['alt_norm'], $q, $qlen, $maxDist, (bool)($doc['alt_ascii'] ?? false));
            if ($similarity !== null) {
                $candidate = [$similarity, 18.0];
                if ($best === null || ($candidate[0] - $candidate[1]) > ($best[0] - $best[1])) {
                    $best = $candidate;
                }
            }
        }
        $similarity = self::tokenFuzzyScore($doc, $q);
        if ($similarity !== null) {
            $candidate = [$similarity, 8.0];
            if ($best === null || ($candidate[0] - $candidate[1]) > ($best[0] - $best[1])) {
                $best = $candidate;
            }
        }
        if ($best === null) {
            return null;
        }
        $extra = min(30.0, abs((float)($doc['title_len'] ?? mb_strlen($doc['title_compact'], 'UTF-8')) - (float)$qlen));
        return 690.0 + $best[0] * 90.0 - $best[1] - $extra * 0.3;
    }

    /** @param array<string,string> $doc @param array<string,mixed> $q */
    private static function scoreSearchDoc(array $doc, array $q): ?float
    {
        if ($doc['title_compact'] === $q['compact'] || ($doc['alt_compact'] !== '' && $doc['alt_compact'] === $q['compact'])) {
            return 1000.0;
        }
        $titleAscii = (bool)($doc['title_ascii'] ?? false);
        $altAscii = (bool)($doc['alt_ascii'] ?? false);
        $qAscii = $q['compact_ascii'];
        $titleLen = (int)($doc['title_len'] ?? mb_strlen($doc['title_compact'], 'UTF-8'));
        $altLen = (int)($doc['alt_len'] ?? mb_strlen($doc['alt_compact'], 'UTF-8'));
        if (str_starts_with($doc['title_norm'], $q['norm']) || str_starts_with($doc['title_compact'], $q['compact'])) {
            $extra = max(0, $titleLen - $q['compact_len']);
            return 920.0 - min(40.0, $extra * 0.2);
        }
        if ($doc['alt_compact'] !== '' && str_starts_with($doc['alt_compact'], $q['compact'])) {
            return 880.0;
        }
        if (count($q['tokens']) > 1) {
            $titleWords = $doc['title_norm'] === '' ? [] : explode(' ', $doc['title_norm']);
            $allTitle = true;
            foreach ($q['tokens'] as $token) {
                $found = false;
                foreach ($titleWords as $word) {
                    if (str_starts_with($word, $token)) {
                        $found = true;
                        break;
                    }
                }
                if (!$found) {
                    $allTitle = false;
                    break;
                }
            }
            if ($allTitle) {
                return 860.0;
            }
            if ($doc['alt_norm'] !== '') {
                $altWords = explode(' ', $doc['alt_norm']);
                $allAlt = true;
                foreach ($q['tokens'] as $token) {
                    $found = false;
                    foreach ($altWords as $word) {
                        if (str_starts_with($word, $token)) {
                            $found = true;
                            break;
                        }
                    }
                    if (!$found) {
                        $allAlt = false;
                        break;
                    }
                }
                if ($allAlt) {
                    return 830.0;
                }
            }
        }
        if ($titleAscii && $qAscii) {
            $pos = strpos($doc['title_compact'], $q['compact']);
        } else {
            $pos = mb_strpos($doc['title_compact'], $q['compact'], 0, 'UTF-8');
        }
        if ($pos !== false) {
            $longer = max(0, $titleLen - $q['compact_len']);
            return 800.0 - min(20, $pos) * 0.5 - min(20.0, $longer * 0.1);
        }
        if ($doc['alt_compact'] !== '') {
            if ($altAscii && $qAscii) {
                $pos = strpos($doc['alt_compact'], $q['compact']);
            } else {
                $pos = mb_strpos($doc['alt_compact'], $q['compact'], 0, 'UTF-8');
            }
            if ($pos !== false) {
                return 760.0 - min(20, $pos) * 0.5;
            }
        }
        if ($q['compact_len'] >= 3) {
            $pos = mb_strpos($doc['slug_compact'], $q['compact'], 0, 'UTF-8');
            if ($pos !== false) {
                return 700.0 - min(20, $pos) * 0.5;
            }
        }
        return self::fuzzySearchScore($doc, $q);
    }

    /** @return array<int,string> */
    private static function rankSearchDocs(string $query): array
    {
        $norm = self::normalizeSearchText($query);
        if ($norm === '') {
            return [];
        }
        $compact = self::compactSearchText($norm);
        if ($compact === '') {
            return [];
        }
        $q = [
            'norm' => $norm,
            'compact' => $compact,
            'compact_chars' => self::chars($compact),
            'compact_len' => mb_strlen($compact, 'UTF-8'),
            'compact_ascii' => self::isAsciiText($compact),
            'tokens' => explode(' ', $norm),
        ];
        $docs = self::searchDocs();
        $scored = [];
        foreach ($docs as $index => $doc) {
            $score = self::scoreSearchDoc($doc, $q);
            if ($score !== null) {
                $scored[] = [$index, $score];
            }
        }
        usort($scored, static function (array $a, array $b) use ($docs): int {
            if ($a[1] !== $b[1]) {
                return $b[1] <=> $a[1];
            }
            $latestCmp = strcmp($docs[$b[0]]['latest'], $docs[$a[0]]['latest']);
            if ($latestCmp !== 0) {
                return $latestCmp;
            }
            return strcmp($docs[$b[0]]['slug'], $docs[$a[0]]['slug']);
        });
        $slugs = [];
        foreach ($scored as [$index, ]) {
            $slugs[] = $docs[$index]['slug'];
        }
        return $slugs;
    }

    /** @return array<int,array<string,mixed>> */
    public static function search(string $query, int $limit, int $offset): array
    {
        if ($limit <= 0 || $offset < 0) {
            return [];
        }
        if (self::normalizeSearchText($query) === '') {
            return [];
        }
        try {
            $ranked = self::rankSearchDocs($query);
        } catch (Throwable $e) {
            throw new RuntimeException('gagal mencari katalog: ' . $e->getMessage(), 0, $e);
        }
        $start = $offset;
        if ($start >= count($ranked)) {
            return [];
        }
        $slugs = array_slice($ranked, $start, $limit);
        if ($slugs === []) {
            return [];
        }
        $placeholders = implode(',', array_fill(0, count($slugs), '?'));
        $rows = Db::all(
            "SELECT slug, title, cover, `desc`, genres, chapters, metadata
             FROM web_manga_detail WHERE slug IN ($placeholders)",
            $slugs
        );
        $bySlug = [];
        foreach ($rows as $row) {
            $bySlug[(string)$row['slug']] = self::rowToPustaka($row);
        }
        $out = [];
        foreach ($slugs as $slug) {
            if (isset($bySlug[$slug])) {
                $out[] = $bySlug[$slug];
            }
        }
        return $out;
    }

    /** @return array<int,array<string,mixed>> */
    public static function allDetails(): array
    {
        try {
            $rows = Db::all(
                'SELECT m.slug, m.title, m.cover, m.`desc`, m.genres, m.chapters, m.metadata
                 FROM web_manga_detail m WHERE ' . Aliases::canonicalCondition('m')
            );
        } catch (Throwable) {
            return [];
        }
        return array_map([self::class, 'rowToPustaka'], $rows);
    }

    /** @return array<int,array<string,mixed>> */
    public static function fallbackHome(array $genreItems): array
    {
        $sections = [[
            'title' => 'Jelajahi Genre',
            'isGenre' => true,
            'items' => array_values($genreItems),
        ]];
        try {
            $rows = Db::all(
                'SELECT m.slug, m.title, m.cover, m.`desc`, m.genres, m.metadata FROM web_manga_detail m
                 WHERE ' . Aliases::canonicalCondition('m') . '
                 ORDER BY m.latest_date DESC, m.slug DESC LIMIT 20'
            );
        } catch (Throwable) {
            return $sections;
        }
        $mangas = [];
        foreach ($rows as $row) {
            $genres = json_decode((string)($row['genres'] ?? ''), true);
            $genres = is_array($genres) ? array_values(array_map('strval', $genres)) : [];
            $metadata = Models::parseMetadata((string)($row['metadata'] ?? ''));
            $type = strtolower(trim((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? '')));
            if ($type === '') {
                $type = 'manga';
            }
            $mangas[] = [
                'url' => 'https://komiku.to/manga/' . $row['slug'] . '/',
                'title' => (string)($row['title'] ?? ''),
                'cover' => (string)($row['cover'] ?? ''),
                'slug' => (string)$row['slug'],
                'type' => $type,
                'desc' => Filters::shadowDesc($genres, $metadata),
                'chapter' => (string)($metadata['_latest_chapter'] ?? ''),
            ];
        }
        if ($mangas !== []) {
            $sections[] = [
                'title' => 'Rekomendasi Tersedia',
                'mangas' => $mangas,
            ];
        }
        return $sections;
    }

    /** @param array<int,array<string,mixed>> $mangas */
    public static function enrichMangaList(array &$mangas): void
    {
        $slugs = [];
        foreach ($mangas as $manga) {
            if (isset($manga['slug']) && is_string($manga['slug'])) {
                $slugs[] = $manga['slug'];
            }
        }
        if ($slugs === []) {
            return;
        }
        $map = self::mangaInfoMap($slugs);
        self::applyMangaInfo($mangas, $map);
    }

    /**
     * Ganti thumbnail sampul landscape dari feed dengan poster katalog.
     * Dipakai jalur cache beranda agar data lama langsung terbaca benar tanpa
     * menunggu cron refresh_home berikutnya.
     *
     * @param array<int,array<string,mixed>> $sections
     */
    public static function enrichSectionCovers(array &$sections): void
    {
        $slugs = [];
        foreach ($sections as $section) {
            if (!is_array($section)) {
                continue;
            }
            foreach (($section['mangas'] ?? []) as $manga) {
                if (is_array($manga) && isset($manga['slug']) && is_string($manga['slug'])) {
                    $slugs[] = $manga['slug'];
                }
            }
            if (!empty($section['isRanking'])) {
                foreach (['mingguan', 'harian', 'total'] as $key) {
                    foreach (($section[$key] ?? []) as $manga) {
                        if (is_array($manga) && isset($manga['slug']) && is_string($manga['slug'])) {
                            $slugs[] = $manga['slug'];
                        }
                    }
                }
            }
        }
        $slugs = array_values(array_unique($slugs));
        if ($slugs === []) {
            return;
        }
        $covers = self::coverMapForSlugs($slugs);
        $covers += self::aliasCoverMap($slugs, $covers);
        if ($covers === []) {
            return;
        }
        $apply = static function (array &$items) use ($covers): void {
            foreach ($items as &$manga) {
                if (!is_array($manga) || !isset($manga['slug']) || !is_string($manga['slug'])) {
                    continue;
                }
                $candidate = $covers[$manga['slug']] ?? '';
                if ($candidate === '') {
                    continue;
                }
                $current = (string)($manga['cover'] ?? '');
                if (self::coverNeedsCatalogPoster($current)) {
                    $manga['cover'] = $candidate;
                }
            }
            unset($manga);
        };
        foreach ($sections as &$section) {
            if (!is_array($section)) {
                continue;
            }
            if (isset($section['mangas']) && is_array($section['mangas'])) {
                $apply($section['mangas']);
            }
            if (!empty($section['isRanking'])) {
                foreach (['mingguan', 'harian', 'total'] as $key) {
                    if (isset($section[$key]) && is_array($section[$key])) {
                        $apply($section[$key]);
                    }
                }
            }
        }
        unset($section);
    }

    /**
     * @param array<int,string> $slugs
     * @return array<string,string>
     */
    private static function coverMapForSlugs(array $slugs): array
    {
        $slugs = array_values(array_unique($slugs));
        $covers = [];
        foreach (array_chunk($slugs, 200) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            try {
                $rows = Db::all(
                    "SELECT slug, cover FROM web_manga_detail WHERE slug IN ($placeholders) AND cover <> ''",
                    $chunk
                );
            } catch (Throwable) {
                continue;
            }
            foreach ($rows as $row) {
                $cover = trim((string)($row['cover'] ?? ''));
                if ($cover !== '') {
                    $covers[(string)$row['slug']] = $cover;
                }
            }
        }
        return $covers;
    }

    /**
     * Sampul untuk slug alias diambil dari baris kanoniknya.
     *
     * @param array<int,string> $slugs
     * @param array<string,string> $known
     * @return array<string,string>
     */
    private static function aliasCoverMap(array $slugs, array $known): array
    {
        $aliases = [];
        $canonicalSlugs = [];
        foreach ($slugs as $slug) {
            if ($slug === '' || isset($known[$slug])) {
                continue;
            }
            try {
                $canonical = Aliases::resolve($slug);
            } catch (Throwable) {
                $canonical = $slug;
            }
            if ($canonical === '' || $canonical === $slug) {
                continue;
            }
            $aliases[$slug] = $canonical;
            if (!isset($known[$canonical])) {
                $canonicalSlugs[] = $canonical;
            }
        }
        if ($aliases === []) {
            return [];
        }
        if ($canonicalSlugs !== []) {
            $known += self::coverMapForSlugs($canonicalSlugs);
        }
        $covers = [];
        foreach ($aliases as $slug => $canonical) {
            if (isset($known[$canonical])) {
                $covers[$slug] = $known[$canonical];
            }
        }
        return $covers;
    }

    private static function coverNeedsCatalogPoster(string $cover): bool
    {
        $cover = trim($cover);
        if ($cover === '') {
            return true;
        }
        $inner = $cover;
        $parts = @parse_url($cover);
        if (is_array($parts) && str_ends_with((string)($parts['path'] ?? ''), '/api/proxy_image')) {
            parse_str((string)($parts['query'] ?? ''), $query);
            $inner = is_string($query['url'] ?? null) ? $query['url'] : '';
        }
        if ($inner === '') {
            return false;
        }
        $innerParts = @parse_url($inner);
        if (!is_array($innerParts)) {
            return false;
        }
        $host = strtolower((string)($innerParts['host'] ?? ''));
        if (!str_contains($host, 'komiku')) {
            return false;
        }
        parse_str((string)($innerParts['query'] ?? ''), $params);
        $resize = $params['resize'] ?? '';
        if (!is_string($resize) || $resize === '') {
            return false;
        }
        $dims = array_map('trim', explode(',', $resize));
        if (count($dims) < 2) {
            return false;
        }
        $width = (int)$dims[0];
        $height = (int)$dims[1];
        return $width > 0 && $height > 0 && $width > $height;
    }

    /** @param array<int,array<string,mixed>> $sections */
    public static function enrichSections(array &$sections): void
    {
        $slugs = [];
        foreach ($sections as $section) {
            if (!is_array($section)) {
                continue;
            }
            foreach (($section['mangas'] ?? []) as $manga) {
                if (is_array($manga) && isset($manga['slug']) && is_string($manga['slug'])) {
                    $slugs[] = $manga['slug'];
                }
            }
            if (!empty($section['isRanking'])) {
                foreach (['mingguan', 'harian', 'total'] as $key) {
                    foreach (($section[$key] ?? []) as $manga) {
                        if (is_array($manga) && isset($manga['slug']) && is_string($manga['slug'])) {
                            $slugs[] = $manga['slug'];
                        }
                    }
                }
            }
        }
        $slugs = array_values(array_unique($slugs));
        if ($slugs === []) {
            return;
        }
        $map = self::mangaInfoMap($slugs);
        foreach ($sections as &$section) {
            if (!is_array($section)) {
                continue;
            }
            if (isset($section['mangas']) && is_array($section['mangas'])) {
                self::applyMangaInfo($section['mangas'], $map);
            }
            if (!empty($section['isRanking'])) {
                foreach (['mingguan', 'harian', 'total'] as $key) {
                    if (isset($section[$key]) && is_array($section[$key])) {
                        self::applyMangaInfo($section[$key], $map);
                    }
                }
            }
        }
        unset($section);
    }

    /** @param array<int,string> $slugs @return array<string,array<string,mixed>> */
    private static function mangaInfoMap(array $slugs): array
    {
        $slugs = array_values(array_unique($slugs));
        if ($slugs === []) {
            return [];
        }
        $map = [];
        foreach (array_chunk($slugs, 200) as $chunk) {
            $placeholders = implode(',', array_fill(0, count($chunk), '?'));
            try {
                $rows = Db::all(
                    "SELECT slug, cover, metadata, genres, chapters FROM web_manga_detail WHERE slug IN ($placeholders)",
                    $chunk
                );
            } catch (Throwable) {
                continue;
            }
            foreach ($rows as $row) {
                $info = [];
                $cover = trim((string)($row['cover'] ?? ''));
                if ($cover !== '') {
                    $info['cover'] = $cover;
                }
                $metadata = Models::parseMetadata((string)($row['metadata'] ?? ''));
                $rating = (string)($metadata['Rating:'] ?? '');
                if ($rating !== '') {
                    $info['rating'] = $rating;
                }
                $genres = json_decode((string)($row['genres'] ?? ''), true);
                if (is_array($genres) && $genres !== []) {
                    $info['db_genres'] = array_values(array_map('strval', $genres));
                }
                $chapters = Models::decodeChapters((string)($row['chapters'] ?? ''));
                if ($chapters !== []) {
                    $latest = $chapters[0];
                    $info['db_chapter'] = (string)($latest['label'] ?? '');
                    $info['db_chapter_num'] = (float)($latest['num'] ?? 0);
                }
                $map[(string)$row['slug']] = $info;
            }
        }
        $knownCovers = [];
        $missingCovers = [];
        foreach ($slugs as $slug) {
            $cover = (string)($map[$slug]['cover'] ?? '');
            if ($cover !== '') {
                $knownCovers[$slug] = $cover;
            } else {
                $missingCovers[] = $slug;
            }
        }
        foreach (self::aliasCoverMap($missingCovers, $knownCovers) as $slug => $cover) {
            if (isset($map[$slug])) {
                $map[$slug]['cover'] = $cover;
            } else {
                $map[$slug] = ['cover' => $cover];
            }
        }
        return $map;
    }

    /** @param array<int,array<string,mixed>> $mangas @param array<string,array<string,mixed>> $map */
    private static function applyMangaInfo(array &$mangas, array $map): void
    {
        foreach ($mangas as &$manga) {
            if (!is_array($manga) || !isset($manga['slug']) || !is_string($manga['slug'])) {
                continue;
            }
            $info = $map[$manga['slug']] ?? null;
            if (!is_array($info)) {
                continue;
            }
            $candidateCover = (string)($info['cover'] ?? '');
            foreach ($info as $key => $value) {
                if ($key === 'cover') {
                    continue;
                }
                $manga[$key] = $value;
            }
            if ($candidateCover !== '' && self::coverNeedsCatalogPoster((string)($manga['cover'] ?? ''))) {
                $manga['cover'] = $candidateCover;
            }
            if (!isset($manga['chapter']) || !is_string($manga['chapter']) || $manga['chapter'] === '') {
                if (isset($info['db_chapter'])) {
                    $manga['chapter'] = $info['db_chapter'];
                }
            }
        }
        unset($manga);
    }

    public static function clearSearchCache(): void
    {
        self::invalidateSearchCache();
    }
}
