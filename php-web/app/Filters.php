<?php
declare(strict_types=1);

final class Filters
{
    public const GENRE_SECTION_SKIP_KEYWORDS = [
        'terbaru', 'hot', 'rekomendasi', 'populer', 'pilihan', 'update', 'peringkat', 'pustaka',
    ];

    private const SENSITIVE_KEYWORDS = [
        'hentai', 'doujinshi', 'doujin', 'ecchi', 'smut', 'adult', 'gore', 'yaoi', 'yuri', 'mature',
    ];

    public static function displayName(string $slug): string
    {
        $override = Util::genreNameOverride($slug);
        return $override !== null ? $override : Util::genreDisplayName($slug);
    }

    /** @param array<string,mixed> $manga @param array{age:int,blocked:array<int,string>} $filters */
    public static function mangaAllowed(array $manga, array $filters): bool
    {
        if (!empty($manga['is_adult'])) {
            if ($filters['age'] < 18 || in_array('adult', $filters['blocked'], true)) {
                return false;
            }
        }
        $slug = strtolower((string)($manga['slug'] ?? ''));
        $title = strtolower((string)($manga['title'] ?? ''));
        foreach (self::SENSITIVE_KEYWORDS as $keyword) {
            if (in_array($keyword, $filters['blocked'], true)
                && (str_contains($slug, $keyword) || str_contains($title, $keyword))) {
                return false;
            }
        }
        if (isset($manga['db_genres']) && is_array($manga['db_genres'])) {
            foreach ($manga['db_genres'] as $genre) {
                $key = Util::normalizeGenreKey((string)$genre);
                if (in_array($key, $filters['blocked'], true)) {
                    return false;
                }
            }
        }
        if (isset($manga['rating']) && is_string($manga['rating'])) {
            $required = Util::ratingRequiredAge($manga['rating']);
            if ($required !== null && $filters['age'] < $required) {
                return false;
            }
        }
        return true;
    }

    /** @param array<int,array<string,mixed>> $mangas @param array{age:int,blocked:array<int,string>} $filters */
    public static function filterMangaList(array $mangas, array $filters): array
    {
        Catalog::enrichMangaList($mangas);
        return array_values(array_filter(
            $mangas,
            static fn(array $manga): bool => self::mangaAllowed($manga, $filters)
        ));
    }

    /** @param array<int,string> $genres @param array<string,string> $metadata */
    public static function shadowDesc(array $genres, array $metadata): string
    {
        $genreMain = $genres[0] ?? 'Manga';
        $pembaca = (string)($metadata['Pembaca:'] ?? $metadata['Pembaca'] ?? '');
        $viewsStr = '';
        if ($pembaca !== '') {
            foreach (explode('|', str_replace("\n", '|', $pembaca)) as $line) {
                if (!str_contains(strtolower($line), 'total')) {
                    continue;
                }
                $raw = strtolower($line);
                $raw = str_replace(['total:', 'x dibaca', 'views', 'view', '.'], '', $raw);
                $raw = trim($raw);
                if (preg_match('/^\d+$/', $raw)) {
                    $num = (int)$raw;
                    if ($num >= 1000000) {
                        $viewsStr = str_replace('.0jt', 'jt', sprintf('%.1fjt', $num / 1000000.0));
                    } elseif ($num >= 1000) {
                        $viewsStr = intdiv($num, 1000) . 'rb';
                    } else {
                        $viewsStr = (string)$num;
                    }
                    break;
                }
            }
        }
        if ($viewsStr !== '') {
            return $genreMain . ' · ' . $viewsStr . ' view';
        }
        $rating = (string)($metadata['Rating:'] ?? $metadata['Rating'] ?? '7');
        if (!is_numeric($rating)) {
            $value = 15;
        } else {
            $value = (int)(((float)$rating) * 3.0);
        }
        return $genreMain . ' · ' . $value . 'rb view';
    }

    /**
     * @param array<int,array<string,mixed>> $currentMangas
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,bool> $excludeSlugs
     * @return array<int,array<string,mixed>>
     */
    public static function fillGenreSectionFromDb(
        string $genreName,
        array $currentMangas,
        array $filters,
        int $targetCount,
        array $excludeSlugs
    ): array {
        if (count($currentMangas) >= $targetCount) {
            return $currentMangas;
        }
        $existingSlugs = [];
        foreach ($currentMangas as $manga) {
            if (is_array($manga) && isset($manga['slug']) && is_string($manga['slug'])) {
                $existingSlugs[strtolower($manga['slug'])] = true;
            }
        }
        foreach ($excludeSlugs as $slug => $_) {
            $existingSlugs[strtolower((string)$slug)] = true;
        }
        $genreLower = strtolower(trim($genreName));
        $spaced = str_replace('-', ' ', $genreLower);
        $dashed = str_replace(' ', '-', $genreLower);

        $rows = Catalog::detailsByGenre($genreName, 24);
        if ($rows === null) {
            $rows = [];
            foreach (Catalog::allDetails() as $detail) {
                $rows[] = [
                    'slug' => $detail['slug'],
                    'title' => $detail['title'],
                    'cover' => $detail['cover'],
                    'genres' => $detail['genres'],
                    'metadata' => $detail['metadata'],
                ];
            }
        }
        $candidates = [];
        foreach ($rows as $row) {
            $slugLower = strtolower((string)$row['slug']);
            if (isset($existingSlugs[$slugLower])) {
                continue;
            }
            $genres = is_array($row['genres'] ?? null) ? $row['genres'] : [];
            $genresLower = [];
            foreach ($genres as $genre) {
                $genresLower[] = strtolower(trim((string)$genre));
            }
            if (!in_array($genreLower, $genresLower, true)
                && !in_array($spaced, $genresLower, true)
                && !in_array($dashed, $genresLower, true)) {
                continue;
            }
            $metadata = is_array($row['metadata'] ?? null) ? $row['metadata'] : [];
            if (Util::isMangaBlocked($genres, $metadata, $filters) !== null) {
                continue;
            }
            $latestChapter = (string)($metadata['_latest_chapter'] ?? '');
            $dateStr = (string)($metadata['_latest_chapter_date'] ?? '');
            $formattedDate = '0000-00-00';
            if ($dateStr !== '') {
                $parts = explode('/', $dateStr);
                if (count($parts) === 3) {
                    $formattedDate = $parts[2] . '-' . $parts[1] . '-' . $parts[0];
                }
            }
            $type = strtolower(trim((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? '')));
            if ($type === '') {
                $type = 'manga';
            }
            $candidates[] = [
                'formatted_date' => $formattedDate,
                'value' => [
                    'url' => 'https://komiku.org/manga/' . $row['slug'] . '/',
                    'title' => (string)($row['title'] ?? ''),
                    'cover' => (string)($row['cover'] ?? ''),
                    'slug' => (string)$row['slug'],
                    'type' => $type,
                    'desc' => self::shadowDesc($genres, $metadata),
                    'chapter' => $latestChapter,
                    'formatted_date' => $formattedDate,
                ],
            ];
        }
        usort($candidates, static fn(array $a, array $b): int => strcmp($b['formatted_date'], $a['formatted_date']));
        $result = array_values($currentMangas);
        $needed = max(0, $targetCount - count($result));
        foreach (array_slice($candidates, 0, $needed) as $candidate) {
            $result[] = $candidate['value'];
        }
        return $result;
    }

    /** @param array<int,string> $dbGenres @return array<int,array<string,mixed>> */
    private static function dbGenreItems(array $dbGenres): array
    {
        $seen = [];
        $result = [];
        foreach ($dbGenres as $raw) {
            $key = Util::normalizeGenreKey((string)$raw);
            if ($key === '' || in_array($key, Util::IGNORED_GENRE_SLUGS, true) || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $result[] = [
                'slug' => 'genre/' . $key,
                'name' => self::displayName($key),
                'cover' => '',
            ];
        }
        usort($result, static fn(array $a, array $b): int => strcmp((string)$a['name'], (string)$b['name']));
        return $result;
    }

    /** @param array<int,array<string,mixed>> $existingItems @param array<string,mixed> $sources */
    public static function genreIndexItems(array $existingItems, array $sources, bool $warmExternal = true): array
    {
        $existingByKey = [];
        foreach ($existingItems as $item) {
            if (!is_array($item)) {
                continue;
            }
            $slug = trim((string)($item['slug'] ?? ''));
            if ($slug === '' || !Util::isIndexableGenre($slug)) {
                continue;
            }
            $key = Util::normalizeGenreKey($slug);
            if ($key !== '' && !isset($existingByKey[$key])) {
                $existingByKey[$key] = $item;
            }
        }
        $counts = is_array($sources['counts'] ?? null) ? $sources['counts'] : [];
        $dbGenres = is_array($sources['db_genres'] ?? null) ? $sources['db_genres'] : [];
        $entries = [];
        foreach ($counts as $slug => $count) {
            $entries[] = [(string)$slug, (int)$count];
        }
        usort($entries, static function (array $a, array $b): int {
            if ($a[1] !== $b[1]) {
                return $b[1] <=> $a[1];
            }
            return strcmp($a[0], $b[0]);
        });
        $taxonomy = [];
        $taxonomyKeys = [];
        foreach ($entries as [$slug, $count]) {
            if ($count <= 0 || !Util::isIndexableGenre($slug)) {
                continue;
            }
            $canonical = Util::normalizeGenreKey($slug);
            if ($canonical === '' || isset($taxonomyKeys[$canonical])) {
                continue;
            }
            $taxonomyKeys[$canonical] = true;
            $base = $existingByKey[$canonical] ?? $existingByKey[$slug] ?? null;
            $baseSlug = is_array($base) ? (string)($base['slug'] ?? '') : '';
            $baseName = is_array($base) ? (string)($base['name'] ?? '') : '';
            $cover = is_array($base) ? (string)($base['cover'] ?? '') : '';
            $taxonomy[] = [
                'slug' => $baseSlug === '' ? 'genre/' . $canonical : $baseSlug,
                'name' => $baseName === '' ? self::displayName($canonical) : $baseName,
                'cover' => $cover,
                'count' => $count,
            ];
        }
        $manual = [
            ['slug' => 'other/berwarna', 'name' => 'Berwarna', 'cover' => 'https://komiku.org/asset/img/full-color.jpg'],
            ['slug' => 'statusmanga/end', 'name' => 'Tamat', 'cover' => 'https://komiku.org/asset/img/Tamat.png'],
        ];
        $leftovers = [];
        foreach ($existingByKey as $key => $item) {
            if (!isset($taxonomyKeys[$key])) {
                $leftovers[] = $item;
            }
        }
        $ordered = [];
        foreach (array_slice($taxonomy, 0, 10) as $item) {
            $ordered[] = $item;
        }
        foreach ($manual as $item) {
            $ordered[] = $item;
        }
        foreach (array_slice($taxonomy, 10) as $item) {
            $ordered[] = $item;
        }
        foreach ($leftovers as $item) {
            $ordered[] = $item;
        }
        foreach (self::dbGenreItems($dbGenres) as $item) {
            $ordered[] = $item;
        }
        $externalOnly = [[
            'slug' => 'genre/hentai',
            'name' => 'Hentai',
            'cover' => '',
            'count' => 0,
            'externalOnly' => true,
        ]];
        foreach ($externalOnly as $item) {
            $ordered[] = $item;
        }
        foreach (Util::SENSITIVE_GENRE_SLUGS as $sensitive) {
            $ordered[] = [
                'slug' => 'genre/' . $sensitive,
                'name' => self::displayName($sensitive),
                'cover' => '',
            ];
        }
        return self::dedupeGenreItems($ordered);
    }

    /** @param array<int,array<string,mixed>> $items @return array<int,array<string,mixed>> */
    private static function dedupeGenreItems(array $items): array
    {
        $seen = [];
        $result = [];
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $slug = trim((string)($item['slug'] ?? ''));
            $name = trim((string)($item['name'] ?? ''));
            if ($slug === '' || $name === '') {
                continue;
            }
            $key = Util::normalizeGenreKey($slug);
            if ($key === '' || in_array($key, Util::IGNORED_GENRE_SLUGS, true) || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $result[] = $item;
        }
        return $result;
    }

    /** @param array<int,array<string,mixed>> $items @param array<int,string> $blocked */
    public static function filterGenreIndexItems(array $items, array $blocked): array
    {
        if ($blocked === []) {
            return $items;
        }
        $blockedKeys = [];
        foreach ($blocked as $genre) {
            $key = Util::normalizeGenreKey((string)$genre);
            if ($key !== '') {
                $blockedKeys[$key] = true;
            }
            $slugKey = Util::genreSlug((string)$genre);
            if ($slugKey !== '') {
                $blockedKeys[$slugKey] = true;
            }
        }
        $out = [];
        foreach ($items as $item) {
            $key = Util::normalizeGenreKey((string)($item['slug'] ?? ''));
            if ($key === '' || !isset($blockedKeys[$key])) {
                $out[] = $item;
            }
        }
        return $out;
    }

    /**
     * @param array<int,array<string,mixed>> $sections
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,mixed> $sources
     * @return array<int,array<string,mixed>>
     */
    public static function filterHomeSections(array $sections, array $filters, array $sources, bool $enrich = true): array
    {
        if ($enrich) {
            Catalog::enrichSections($sections);
        }
        $filteredSections = [];
        $seenInGenres = [];
        foreach ($sections as $section) {
            if (!is_array($section)) {
                continue;
            }
            $title = (string)($section['title'] ?? '');
            if ($title !== '' && str_contains($title, 'Komiku')) {
                $title = str_replace('Komiku', 'ToonAmora', $title);
                $section['title'] = $title;
            }
            if (!empty($section['isGenre'])) {
                $existing = is_array($section['items'] ?? null) ? $section['items'] : [];
                $items = self::genreIndexItems($existing, $sources);
                foreach ($items as &$item) {
                    $slug = (string)($item['slug'] ?? '');
                    $parts = explode('/', $slug);
                    $key = strtolower((string)end($parts));
                    $counts = is_array($sources['counts'] ?? null) ? $sources['counts'] : [];
                    if (isset($counts[$key]) && (int)$counts[$key] > 0) {
                        $item['count'] = (int)$counts[$key];
                    }
                }
                unset($item);
                $section['items'] = self::filterGenreIndexItems($items, $filters['blocked']);
            }
            if (array_key_exists('mangas', $section)) {
                $mangas = is_array($section['mangas']) ? $section['mangas'] : [];
                $mangas = array_values(array_filter(
                    $mangas,
                    static fn($manga): bool => is_array($manga) && self::mangaAllowed($manga, $filters)
                ));
                if (str_starts_with($title, 'Komik ')) {
                    $genreName = strtolower(trim(substr($title, 6)));
                    $isNonGenre = false;
                    foreach (self::GENRE_SECTION_SKIP_KEYWORDS as $keyword) {
                        if (str_contains($genreName, $keyword)) {
                            $isNonGenre = true;
                            break;
                        }
                    }
                    if (!$isNonGenre) {
                        $deduped = [];
                        foreach ($mangas as $manga) {
                            $slug = isset($manga['slug']) && is_string($manga['slug']) ? $manga['slug'] : null;
                            if ($slug === null || !isset($seenInGenres[$slug])) {
                                $deduped[] = $manga;
                            }
                        }
                        $mangas = self::fillGenreSectionFromDb($genreName, $deduped, $filters, 10, $seenInGenres);
                        foreach ($mangas as $manga) {
                            if (isset($manga['slug']) && is_string($manga['slug'])) {
                                $seenInGenres[$manga['slug']] = true;
                            }
                        }
                        $genreSlug = str_replace(' ', '-', $genreName);
                        $counts = is_array($sources['counts'] ?? null) ? $sources['counts'] : [];
                        $live = isset($counts[$genreSlug]) && (int)$counts[$genreSlug] > 0
                            ? (int)$counts[$genreSlug]
                            : Catalog::countGenreInDb($genreName);
                        $section['total_db'] = $live;
                    }
                }
                $section['mangas'] = $mangas;
            }
            if (!empty($section['isRanking'])) {
                foreach (['mingguan', 'harian', 'total'] as $key) {
                    if (isset($section[$key]) && is_array($section[$key])) {
                        $section[$key] = array_values(array_filter(
                            $section[$key],
                            static fn($manga): bool => is_array($manga) && self::mangaAllowed($manga, $filters)
                        ));
                    }
                }
            }
            $filteredSections[] = $section;
        }
        return $filteredSections;
    }

    /**
     * @param array<int,array<string,mixed>> $primary
     * @param array<int,array<string,mixed>> $external
     * @return array<int,array<string,mixed>>
     */
    public static function mergeExternalHomeSections(array $primary, array $external): array
    {
        if ($external === []) {
            return $primary;
        }
        $insertAt = 0;
        foreach (array_slice($primary, 0, 4) as $index => $section) {
            $title = strtolower((string)($section['title'] ?? ''));
            if (str_contains($title, 'terbaru') || str_contains($title, 'ditambahkan')) {
                $insertAt = $index + 1;
            }
        }
        $result = [];
        foreach (array_slice($primary, 0, $insertAt) as $section) {
            $result[] = $section;
        }
        foreach ($external as $section) {
            $result[] = $section;
        }
        foreach (array_slice($primary, $insertAt) as $section) {
            $result[] = $section;
        }
        return $result;
    }
}
