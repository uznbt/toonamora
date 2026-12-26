<?php
declare(strict_types=1);

/**
 * Resolusi alias kanonik untuk judul multi-sumber.
 *
 * Tabel `web_manga_alias` memetakan setiap slug (termasuk slug mirror) ke slug
 * kanonik. Bila tabel belum dibuat (deploy sebelum migrasi), semua resolver
 * jatuh kembali ke slug apa adanya agar situs tetap berjalan.
 */
final class Aliases
{
    private const TABLE = 'web_manga_alias';
    private const SOURCE_PRIORITY = ['komiku' => 0, 'cgbum' => 1, 'wurmz' => 2];

    private static ?bool $tableExists = null;
    /** @var array<string,string> */
    private static array $resolveCache = [];
    /** @var array<string,bool> */
    private static array $detailExistsCache = [];

    public static function resetCache(): void
    {
        self::$tableExists = null;
        self::$resolveCache = [];
        self::$detailExistsCache = [];
    }

    public static function tableExists(): bool
    {
        if (self::$tableExists === null) {
            try {
                self::$tableExists = Db::tableExists(self::TABLE);
            } catch (Throwable) {
                self::$tableExists = false;
            }
        }
        return self::$tableExists;
    }

    public static function normalizeSource(string $raw): string
    {
        $source = strtolower(trim($raw));
        return in_array($source, ['komiku', 'cgbum', 'wurmz'], true) ? $source : '';
    }

    public static function sourceFromSlug(string $slug, string $fallback = ''): string
    {
        if (str_starts_with($slug, 'wurmz~')) {
            return 'wurmz';
        }
        if (str_starts_with($slug, 'cgbum~')) {
            return 'cgbum';
        }
        $normalized = self::normalizeSource($fallback);
        return $normalized !== '' ? $normalized : 'komiku';
    }

    public static function sourceLabel(string $source): string
    {
        return match (self::normalizeSource($source)) {
            'wurmz' => 'Wurmz',
            'cgbum' => 'CGBUM',
            default => 'Komiku',
        };
    }

    public static function normalizeType(string $raw): string
    {
        $type = strtolower(trim($raw));
        if (str_contains($type, 'manhwa')) {
            return 'manhwa';
        }
        if (str_contains($type, 'manhua')) {
            return 'manhua';
        }
        return 'manga';
    }

    /** @param array<string,mixed> $metadata */
    public static function typeFromMetadata(array $metadata): string
    {
        $raw = (string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? $metadata['Type:'] ?? $metadata['Type'] ?? '');
        return self::normalizeType($raw);
    }

    /** @param array<string,mixed> $row */
    public static function typeFromRow(array $row): string
    {
        $metadata = $row['metadata'] ?? [];
        if (is_string($metadata)) {
            $metadata = Models::parseMetadata($metadata);
        }
        if (!is_array($metadata)) {
            $metadata = [];
        }
        $raw = (string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? $metadata['Type:'] ?? $metadata['Type'] ?? '');
        if (trim($raw) === '') {
            $raw = (string)($row['manga_type'] ?? '');
        }
        if (trim($raw) === '') {
            $slug = strtolower((string)($row['slug'] ?? ''));
            if (str_contains($slug, 'manhwa')) {
                $raw = 'manhwa';
            } elseif (str_contains($slug, 'manhua')) {
                $raw = 'manhua';
            }
        }
        return self::normalizeType($raw);
    }

    public static function typeLabel(string $type): string
    {
        return match (self::normalizeType($type)) {
            'manhwa' => 'Manhwa',
            'manhua' => 'Manhua',
            default => 'Manga',
        };
    }

    public static function isValidType(string $type): bool
    {
        return in_array(strtolower(trim($type)), ['manga', 'manhwa', 'manhua'], true);
    }

    /**
     * Kondisi SQL agar baris `web_manga_detail` hanya berisi wakil kanonik.
     * Baris yang belum punya entri alias tetap dianggap kanonik.
     */
    public static function canonicalCondition(string $alias = 'm'): string
    {
        if (preg_match('/^[A-Za-z_][A-Za-z0-9_]*$/', $alias) !== 1) {
            $alias = 'm';
        }
        if (!self::tableExists()) {
            return '1 = 1';
        }
        return 'NOT EXISTS (SELECT 1 FROM web_manga_alias a'
            . ' WHERE a.alias_slug = ' . $alias . '.slug'
            . ' AND a.canonical_slug <> ' . $alias . '.slug)';
    }

    private static function detailExists(string $slug): bool
    {
        if (array_key_exists($slug, self::$detailExistsCache)) {
            return self::$detailExistsCache[$slug];
        }
        $exists = false;
        try {
            $found = Db::value('SELECT 1 FROM web_manga_detail WHERE slug = ? LIMIT 1', [$slug]);
            $exists = $found !== null && $found !== false;
        } catch (Throwable) {
        }
        self::$detailExistsCache[$slug] = $exists;
        return $exists;
    }

    public static function resolve(string $slug): string
    {
        $slug = trim($slug);
        if ($slug === '' || !self::tableExists()) {
            return $slug;
        }
        if (isset(self::$resolveCache[$slug])) {
            return self::$resolveCache[$slug];
        }
        $current = $slug;
        $seen = [$slug => true];
        for ($depth = 0; $depth < 4; $depth++) {
            try {
                $next = Db::value(
                    'SELECT canonical_slug FROM web_manga_alias WHERE alias_slug = ? LIMIT 1',
                    [$current]
                );
            } catch (Throwable) {
                break;
            }
            if (!is_string($next) || $next === '' || $next === $current) {
                break;
            }
            if (isset($seen[$next]) || !self::detailExists($next)) {
                break;
            }
            $seen[$next] = true;
            $current = $next;
        }
        self::$resolveCache[$slug] = $current;
        return $current;
    }

    /**
     * Daftar anggota grup kanonik yang benar-benar ada di database.
     *
     * @return array<int,array{slug:string,source:string,label:string,type:string,chapter_count:int,title:string,canonical:bool}>
     */
    public static function members(string $canonicalSlug): array
    {
        $canonicalSlug = trim($canonicalSlug);
        if ($canonicalSlug === '') {
            return [];
        }
        $rows = [];
        if (self::tableExists()) {
            try {
                $rows = Db::all(
                    'SELECT m.slug, m.title, m.source, m.manga_type, m.metadata, m.chapters, a.source AS alias_source
                     FROM web_manga_alias a
                     JOIN web_manga_detail m ON m.slug = a.alias_slug
                     WHERE a.canonical_slug = ?',
                    [$canonicalSlug]
                );
            } catch (Throwable) {
                $rows = [];
            }
        }
        $seen = [];
        foreach ($rows as $row) {
            $slug = (string)($row['slug'] ?? '');
            if ($slug !== '') {
                $seen[$slug] = true;
            }
        }
        if (!isset($seen[$canonicalSlug])) {
            try {
                $row = Db::one(
                    'SELECT slug, title, source, manga_type, metadata, chapters
                     FROM web_manga_detail WHERE slug = ? LIMIT 1',
                    [$canonicalSlug]
                );
            } catch (Throwable) {
                $row = null;
            }
            if (is_array($row)) {
                $rows[] = $row + ['alias_source' => null];
                $seen[$canonicalSlug] = true;
            }
        }
        usort($rows, static function (array $a, array $b) use ($canonicalSlug): int {
            $ac = (string)($a['slug'] ?? '') === $canonicalSlug;
            $bc = (string)($b['slug'] ?? '') === $canonicalSlug;
            if ($ac !== $bc) {
                return $ac ? -1 : 1;
            }
            return strcmp((string)($a['slug'] ?? ''), (string)($b['slug'] ?? ''));
        });
        $members = [];
        $seenSources = [];
        foreach ($rows as $row) {
            $slug = (string)($row['slug'] ?? '');
            if ($slug === '' || isset($members[$slug])) {
                continue;
            }
            $source = self::normalizeSource((string)($row['source'] ?? ''));
            if ($source === '') {
                $source = self::normalizeSource((string)($row['alias_source'] ?? ''));
            }
            if ($source === '') {
                $source = self::sourceFromSlug($slug);
            }
            $metadata = Models::parseMetadata((string)($row['metadata'] ?? ''));
            $count = -1;
            if (isset($metadata['_chapter_count']) && is_numeric($metadata['_chapter_count'])) {
                $count = (int)$metadata['_chapter_count'];
            } else {
                $decodedChapters = Models::decodeChapters((string)($row['chapters'] ?? ''));
                if ($decodedChapters !== []) {
                    $count = count($decodedChapters);
                }
            }
            $isCanonical = $slug === $canonicalSlug;
            // Satu sumber cukup diwakili satu anggota; kanonik selalu menang.
            if (isset($seenSources[$source]) && !$isCanonical) {
                continue;
            }
            $seenSources[$source] = true;
            $members[$slug] = [
                'slug' => $slug,
                'source' => $source,
                'label' => self::sourceLabel($source),
                'type' => self::typeFromRow($row),
                'chapter_count' => $count,
                'title' => (string)($row['title'] ?? ''),
                'canonical' => $isCanonical,
            ];
        }
        $list = array_values($members);
        usort($list, static function (array $a, array $b) use ($canonicalSlug): int {
            if ($a['canonical'] !== $b['canonical']) {
                return $a['canonical'] ? -1 : 1;
            }
            $pa = self::SOURCE_PRIORITY[$a['source']] ?? 9;
            $pb = self::SOURCE_PRIORITY[$b['source']] ?? 9;
            if ($pa !== $pb) {
                return $pa <=> $pb;
            }
            return strcmp($a['slug'], $b['slug']);
        });
        return $list;
    }

    /**
     * @return array{
     *   requested:string,canonical:string,slug:string,source:string,primary_source:string,
     *   requested_source:string,source_found:bool,canonical_changed:bool,
     *   type:string,canonical_type:string,members:array<int,array<string,mixed>>
     * }
     */
    public static function resolveSelection(string $slug, string $sumber = ''): array
    {
        $slug = trim($slug);
        $requestedSource = self::normalizeSource($sumber);
        $canonical = self::resolve($slug);
        $members = $canonical !== '' ? self::members($canonical) : [];

        $canonicalMember = null;
        foreach ($members as $member) {
            if ($member['slug'] === $canonical) {
                $canonicalMember = $member;
                break;
            }
        }
        if ($canonicalMember === null) {
            $canonicalSource = self::sourceFromSlug($canonical);
            $canonicalType = self::routeTypeForSlug($canonical);
        } else {
            $canonicalSource = $canonicalMember['source'];
            $canonicalType = $canonicalMember['type'];
        }

        $selected = $canonicalMember;
        $sourceFound = $requestedSource === '';
        if ($requestedSource !== '' && $members !== []) {
            $candidate = null;
            foreach ($members as $member) {
                if ($member['source'] !== $requestedSource) {
                    continue;
                }
                if ($member['canonical']) {
                    $candidate = $member;
                    break;
                }
                if ($candidate === null) {
                    $candidate = $member;
                }
            }
            if ($candidate !== null) {
                $selected = $candidate;
                $sourceFound = true;
            }
        }
        if ($selected === null) {
            $selected = [
                'slug' => $canonical,
                'source' => $canonicalSource,
                'label' => self::sourceLabel($canonicalSource),
                'type' => $canonicalType,
                'chapter_count' => -1,
                'title' => '',
                'canonical' => true,
            ];
        }
        $selectedSource = (string)$selected['source'];
        return [
            'requested' => $slug,
            'canonical' => $canonical,
            'slug' => (string)$selected['slug'],
            'source' => $selectedSource,
            'primary_source' => $canonicalSource,
            'requested_source' => $requestedSource,
            'source_found' => $sourceFound,
            'canonical_changed' => $canonical !== $slug,
            'type' => (string)($selected['type'] ?? $canonicalType),
            'canonical_type' => $canonicalType,
            'members' => $members,
        ];
    }

    /**
     * Pilih sumber default dari prefix slug mirror lama bila parameter
     * `sumber` tidak diberikan.
     *
     * @return array<string,mixed>
     */
    public static function selectionForRequest(string $slug, string $sumber = ''): array
    {
        $slug = trim($slug);
        $requestedSource = self::normalizeSource($sumber);
        if (
            $requestedSource === ''
            && (str_starts_with($slug, 'wurmz~') || str_starts_with($slug, 'cgbum~'))
        ) {
            $requestedSource = self::sourceFromSlug($slug);
        }
        return self::resolveSelection($slug, $requestedSource);
    }

    /** @return array<int,array<string,mixed>> */
    public static function sourceOptions(string $canonicalSlug): array
    {
        $options = [];
        foreach (self::members($canonicalSlug) as $member) {
            $options[] = [
                'source' => $member['source'],
                'label' => $member['label'],
                'slug' => $member['slug'],
                'type' => $member['type'],
                'chapter_count' => $member['chapter_count'],
                'canonical' => $member['canonical'],
                'title' => (string)($member['title'] ?? ''),
            ];
        }
        return $options;
    }

    /** @param array<string,mixed>|null $row */
    public static function routeTypeForSlug(string $slug, ?array $row = null): string
    {
        if (is_array($row)) {
            return self::typeFromRow($row);
        }
        try {
            $fetched = Db::one(
                'SELECT slug, manga_type, metadata FROM web_manga_detail WHERE slug = ? LIMIT 1',
                [$slug]
            );
        } catch (Throwable) {
            $fetched = null;
        }
        if (is_array($fetched)) {
            return self::typeFromRow($fetched);
        }
        $lower = strtolower($slug);
        if (str_contains($lower, 'manhwa')) {
            return 'manhwa';
        }
        if (str_contains($lower, 'manhua')) {
            return 'manhua';
        }
        return 'manga';
    }

    public static function canonicalPath(string $slug, ?string $type = null): string
    {
        $type = $type !== null && self::isValidType($type)
            ? strtolower(trim($type))
            : self::routeTypeForSlug($slug);
        return '/' . $type . '/' . rawurlencode($slug);
    }

    /**
     * Query `sumber` yang perlu dibawa agar pilihan sumber tidak hilang.
     *
     * @return array<string,string>
     */
    public static function sourceQuery(string $source, string $primarySource): array
    {
        $source = self::normalizeSource($source);
        $primary = self::normalizeSource($primarySource);
        if ($source !== '' && $source !== $primary) {
            return ['sumber' => $source];
        }
        return [];
    }

    /** @param array<string,string> $query */
    public static function pathWithQuery(string $path, array $query): string
    {
        $filtered = [];
        foreach ($query as $key => $value) {
            if (!is_string($key) || !is_string($value) || $value === '') {
                continue;
            }
            $filtered[$key] = $value;
        }
        if ($filtered === []) {
            return $path;
        }
        return $path . '?' . http_build_query($filtered, '', '&', PHP_QUERY_RFC3986);
    }

    /** @param array<string,mixed> $query */
    public static function redirectQuery(array $query, array $overrides = [], array $remove = ['sumber']): array
    {
        $out = [];
        foreach ($query as $key => $value) {
            if (!is_string($key) || in_array($key, $remove, true)) {
                continue;
            }
            if (is_string($value)) {
                $out[$key] = $value;
            }
        }
        foreach ($overrides as $key => $value) {
            if (is_string($key) && is_string($value) && $value !== '') {
                $out[$key] = $value;
            }
        }
        return $out;
    }
}
