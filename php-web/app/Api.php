<?php
declare(strict_types=1);

final class Api
{
    private const CATALOG_PENDING = [
        'ready' => false,
        'phase' => 'pending',
        'downloaded' => 0,
        'total' => 0,
        'percent' => 0,
        'error' => null,
    ];

    private const CATALOG_READY = [
        'ready' => true,
        'phase' => 'ready',
        'downloaded' => 0,
        'total' => 0,
        'percent' => 100,
        'error' => null,
    ];

    private const PDF_IP_COOLDOWN_DEFAULT = 120;
    private const PDF_DAILY_LIMIT_DEFAULT = 2;

    /** @var resource|null */
    private static $pdfLock = null;
    private static bool $pdfSucceeded = false;

    public static function dispatch(): void
    {
        $path = Http::rawPath();
        $method = Http::method();

        if (!str_starts_with($path, '/api/')) {
            Http::json(404, [
                'error' => 'Not Found',
                'message' => 'API endpoint does not exist.',
            ]);
        }

        $gateAllowed = in_array($path, [
            '/api/catalog/status',
            '/api/catalog/download',
            '/api/ui/status',
            '/api/releases',
        ], true) || str_starts_with($path, '/api/push/') || str_starts_with($path, '/api/mal/');

        if (!$gateAllowed && $method !== 'OPTIONS' && !self::catalogReady()) {
            Http::json(503, [
                'error' => 'Katalog belum siap diunduh.',
                'code' => 'catalog_required',
            ]);
        }

        switch ($path) {
            case '/api/home':
                self::requireGet($method);
                self::apiHome();
                return;
            case '/api/genres':
                self::requireGet($method);
                self::apiGenres();
                return;
            case '/api/pustaka':
                self::requireGet($method);
                self::apiPustaka();
                return;
            case '/api/recommendations':
                self::requireGet($method);
                self::apiRecommendations();
                return;
            case '/api/search':
                self::requireGet($method);
                self::apiSearch();
                return;
            case '/api/manga':
                self::requireGet($method);
                self::apiManga();
                return;
            case '/api/chapter':
                self::requireGet($method);
                self::apiChapter();
                return;
            case '/api/download_chapter':
                self::requireGet($method);
                self::apiDownloadChapter();
                return;
            case '/api/proxy_image':
                self::requireGet($method);
                ImageProxy::serve();
                return;
            case '/api/share_image':
                self::requireGet($method);
                self::apiShareImage();
                return;
            case '/api/catalog/status':
                self::requireGet($method);
                self::apiCatalogStatus();
                return;
            case '/api/catalog/download':
                self::requireMethod($method, 'POST');
                self::apiCatalogStatus();
                return;
            case '/api/ui/status':
                self::requireGet($method);
                Http::ok([
                    'active' => false,
                    'version' => 0,
                    'phase' => 'idle',
                    'downloaded' => 0,
                    'total' => 0,
                    'percent' => 0,
                    'error' => null,
                ], false, self::publicCacheHeaders(60, 60));
                return;
            case '/api/releases':
                self::requireGet($method);
                self::apiReleases();
                return;
            case '/api/push/register':
                self::requireMethod($method, 'POST');
                self::apiPushRegister();
                return;
            case '/api/push/unregister':
                self::requireMethod($method, 'POST');
                self::apiPushUnregister();
                return;
            case '/api/push/subscriptions':
                self::requireGet($method);
                self::apiPushSubscriptions();
                return;
            case '/api/push/prune':
                self::requireMethod($method, 'POST');
                self::apiPushPrune();
                return;
            case '/api/mal/status':
                self::requireGet($method);
                self::apiMalStatus();
                return;
            case '/api/mal/connect':
                self::requireMethod($method, 'POST');
                self::apiMalConnect();
                return;
            case '/api/mal/sync':
                self::requireMethod($method, 'POST');
                self::apiMalSync();
                return;
            case '/api/mal/items':
                self::requireGet($method);
                self::apiMalItems();
                return;
            case '/api/mal/rating':
                if ($method === 'POST') {
                    self::apiMalRating();
                } else {
                    self::requireGet($method);
                    self::apiMalRatingGet();
                }
                return;
            case '/api/mal/mapping':
                self::requireMethod($method, 'POST');
                self::apiMalMapping();
                return;
            case '/api/mal/import':
                self::requireMethod($method, 'POST');
                self::apiMalImport();
                return;
            case '/api/mal/disconnect':
                self::requireMethod($method, 'POST');
                self::apiMalDisconnect();
                return;
            case '/api/storage':
            case '/api/image_cache':
            case '/api/downloads':
            case '/api/downloads/progress':
            case '/api/offline_image':
                Http::error(403, 'Hanya tersedia di perangkat ini.');
                return;
            case '/api/update':
            case '/api/update/apk':
            case '/api/update/status':
                self::requireGet($method);
                Http::error(404, 'pembaruan hanya tersedia dari perangkat ini');
                return;
            case '/api/update/prepare':
                self::requireMethod($method, 'POST');
                Http::error(404, 'pembaruan hanya tersedia dari perangkat ini');
                return;
            case '/api/apk':
                self::requireGet($method);
                Http::error(404, 'APK hanya tersedia dari perangkat ini');
                return;
        }

        Http::json(404, [
            'error' => 'Not Found',
            'message' => 'API endpoint does not exist.',
        ]);
    }

    private static function catalogReady(): bool
    {
        return Db::catalogReady();
    }

    /**
     * Catat detail asli (pesan + lokasi) ke error_log server, tapi kirim
     * pesan generik ke client. Jangan pernah balas $e->getMessage() langsung
     * untuk error tak terduga: itu bisa membocorkan struktur tabel/kolom DB.
     */
    private static function fail(int $status, string $publicMessage, Throwable $e): void
    {
        error_log('[TOONAMORA] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        Http::error($status, $publicMessage);
    }

    private static function isGet(string $method): bool
    {
        return $method === 'GET' || $method === 'HEAD';
    }

    private static function requireGet(string $method): void
    {
        if (!self::isGet($method)) {
            Http::json(405, ['error' => 'Method Not Allowed']);
        }
    }

    private static function requireMethod(string $method, string $expected): void
    {
        if ($method !== $expected) {
            Http::json(405, ['error' => 'Method Not Allowed']);
        }
    }

    /** @return array<string,string> */
    private static function queryMap(): array
    {
        return Http::queryMap();
    }

    /** @return array{age:int,blocked:array<int,string>} */
    private static function filters(): array
    {
        return Util::userFilters(self::queryMap(), $_SERVER);
    }

    /** @return array<string,string> */
    private static function privateCacheHeaders(int $seconds = 30): array
    {
        return [
            'Cache-Control' => 'private, max-age=' . $seconds . ', stale-while-revalidate=' . max(30, $seconds),
            'Vary' => 'X-User-Age, X-Blocked-Genres',
        ];
    }

    /** @return array<string,string> */
    private static function publicCacheHeaders(int $browserSeconds, int $edgeSeconds): array
    {
        return [
            'Cache-Control' => 'public, max-age=' . $browserSeconds . ', stale-while-revalidate=' . max(30, min($browserSeconds, 3600)),
            'CDN-Cache-Control' => 'public, max-age=' . $edgeSeconds,
            'Cloudflare-CDN-Cache-Control' => 'public, max-age=' . $edgeSeconds,
        ];
    }

    /** @return array{counts:array<string,int>,db_genres:array<int,string>} */
    private static function genreSources(): array
    {
        $counts = Catalog::catalogGenreCounts();
        if ($counts === []) {
            $saved = Catalog::readGenreCounts();
            if ($saved !== []) {
                $counts = $saved;
            }
        }
        return [
            'counts' => $counts,
            'db_genres' => Catalog::allDbGenres(),
        ];
    }

    private static function apiReleases(): void
    {
        try {
            $payload = Releases::latest();
            Http::ok($payload, false, self::publicCacheHeaders(600, 600));
        } catch (Throwable $e) {
            self::fail(502, 'Daftar rilis tidak bisa dimuat.', $e);
        }
    }

    private static function apiCatalogStatus(): void
    {
        $ready = self::catalogReady();
        Http::ok(
            $ready ? self::CATALOG_READY : self::CATALOG_PENDING,
            false,
            self::publicCacheHeaders($ready ? 30 : 5, $ready ? 30 : 5)
        );
    }

    // ---------------------------------------------------------------- home

    private static function apiHome(): void
    {
        $filters = self::filters();
        $sources = self::genreSources();

        $cached = Catalog::readHome();
        if ($cached !== null) {
            $sections = is_array($cached[0] ?? null) ? $cached[0] : [];
            Catalog::enrichSectionCovers($sections);
            $filtered = Filters::filterHomeSections($sections, $filters, $sources, false);
            Util::translateCovers($filtered);
            Http::ok(['sections' => $filtered], false, self::privateCacheHeaders(30));
            return;
        }

        $genreItems = Filters::genreIndexItems([], $sources, false);
        $fallback = Catalog::fallbackHome($genreItems);
        $filtered = Filters::filterHomeSections($fallback, $filters, $sources, true);
        Util::translateCovers($filtered);
        Http::ok([
            'sections' => $filtered,
            'is_fallback' => true,
        ], false, self::privateCacheHeaders(30));
    }

    // ---------------------------------------------------------------- genres

    private static function apiGenres(): void
    {
        $sources = self::genreSources();
        $items = Filters::genreIndexItems([], $sources, false);

        $genreSlugs = [];
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $slug = Util::normalizeGenreKey((string)($item['slug'] ?? ''));
            if ($slug !== '') {
                $genreSlugs[] = $slug;
            }
        }
        $covers = Catalog::genreCovers($genreSlugs);

        $genres = [];
        $seen = [];
        $seenNames = [];
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $slug = Util::normalizeGenreKey((string)($item['slug'] ?? ''));
            $itemName = trim((string)($item['name'] ?? ''));
            $name = $slug === 'end' ? $itemName : Filters::displayName($slug);
            if ($slug === '' || $name === '') {
                continue;
            }
            if (in_array($slug, Util::IGNORED_GENRE_SLUGS, true)) {
                continue;
            }
            if (isset($seen[$slug])) {
                continue;
            }
            $nameKey = strtolower($name);
            if (isset($seenNames[$nameKey])) {
                continue;
            }
            $seen[$slug] = true;
            $seenNames[$nameKey] = true;

            $cover = $covers[$slug] ?? null;
            if ($cover === null) {
                $cover = (string)($item['cover'] ?? '');
            }
            $cover = trim((string)$cover);
            $cover = $cover !== '' ? Util::toProxyImageUrl($cover) : '';

            $genres[] = [
                'name' => $name,
                'slug' => $slug,
                'sensitive' => Util::isSensitiveGenre($slug),
                'cover' => $cover,
            ];
        }

        foreach (Util::SENSITIVE_GENRE_SLUGS as $sensitive) {
            if (!isset($seen[$sensitive])) {
                $seen[$sensitive] = true;
                $genres[] = [
                    'name' => Filters::displayName($sensitive),
                    'slug' => $sensitive,
                    'sensitive' => true,
                    'cover' => '',
                ];
            }
        }

        usort($genres, static fn(array $a, array $b): int => strcmp(
            (string)($a['name'] ?? ''),
            (string)($b['name'] ?? '')
        ));

        Http::ok(['genres' => $genres], false, self::publicCacheHeaders(600, 3600));
    }

    // ---------------------------------------------------------------- catalog lists

    /**
     * @param array<string,mixed> $row
     * @return array<string,mixed>
     */
    private static function pustakaValue(array $row, string $tipe): array
    {
        $metadata = is_array($row['metadata'] ?? null) ? $row['metadata'] : [];
        $genres = is_array($row['genres'] ?? null) ? $row['genres'] : [];
        $chapters = is_array($row['chapters'] ?? null) ? $row['chapters'] : [];

        $type = strtolower((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? ''));
        if ($type === '') {
            $type = $tipe === '' ? 'manga' : strtolower($tipe);
        }

        $desc = (string)($metadata['Pembaca:'] ?? $metadata['Pembaca'] ?? '');
        if ($desc === '') {
            $desc = (string)($row['desc'] ?? '');
        }

        $chapter = (string)($metadata['_latest_chapter'] ?? '');
        if ($chapter === '' && isset($chapters[0]) && is_array($chapters[0])) {
            $chapter = (string)($chapters[0]['label'] ?? '');
        }

        $slug = (string)($row['slug'] ?? '');
        return [
            'url' => 'https://komiku.to/manga/' . $slug . '/',
            'title' => trim(str_replace('Baca Komik ', '', (string)($row['title'] ?? ''))),
            'cover' => (string)($row['cover'] ?? ''),
            'slug' => $slug,
            'type' => $type,
            'desc' => $desc,
            'chapter' => $chapter,
            'db_genres' => array_values(array_map('strval', $genres)),
            'rating' => (string)($metadata['Rating:'] ?? ''),
        ];
    }

    /**
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param callable(int,int):array<int,array<string,mixed>> $fetch
     * @return array{0:array<int,array<string,mixed>>,1:bool}
     */
    private static function collectAllowed(
        string $tipe,
        array $filters,
        int $limit,
        int $offset,
        callable $fetch
    ): array {
        // Tanpa filter aktif, halaman bisa langsung diambil dari database.
        // Jalur ini juga menjaga pagination dalam (mis. halaman >167) tetap
        // bekerja tanpa memindai ulang seluruh tabel dari awal.
        if (($filters['blocked'] ?? []) === [] && (int)($filters['age'] ?? 99) >= 99) {
            $rows = $fetch(max(1, $limit + 1), max(0, $offset));
            if (!is_array($rows)) {
                return [[], false];
            }
            $hasMore = count($rows) > $limit;
            if ($hasMore) {
                array_pop($rows);
            }
            $out = [];
            foreach ($rows as $row) {
                if (is_array($row)) {
                    $out[] = self::pustakaValue($row, $tipe);
                }
            }
            return [$out, $hasMore];
        }

        $chunk = 200;
        // Batas keras jumlah baris yang dipindai per request untuk query
        // berfilter. Tanpa ini, kombinasi filter yang menolak hampir semua
        // hasil (mis. semua genre diblokir) memaksa seluruh tabel disisir di
        // setiap request — terbukti di pengujian lokal makan ~10 detik untuk
        // ~20rb baris dan bisa dipakai buat DoS murah di shared hosting.
        $maxScanned = 4000;
        $collected = [];
        $skipped = 0;
        $dbOffset = 0;
        $scanned = 0;
        while (true) {
            $batch = $fetch($chunk, $dbOffset);
            if (!is_array($batch) || $batch === []) {
                break;
            }
            $batchLen = count($batch);
            foreach ($batch as $row) {
                if (!is_array($row)) {
                    continue;
                }
                $scanned++;
                $value = self::pustakaValue($row, $tipe);
                if (!Filters::mangaAllowed($value, $filters)) {
                    continue;
                }
                if ($skipped < $offset) {
                    $skipped++;
                    continue;
                }
                $collected[] = $value;
                if (count($collected) > $limit) {
                    array_pop($collected);
                    return [$collected, true];
                }
            }
            $dbOffset += $batchLen;
            if ($batchLen < $chunk) {
                break;
            }
            if ($scanned >= $maxScanned) {
                // Batas pindai tercapai. Hentikan pagination di sini daripada
                // mengembalikan halaman kosong berulang dengan has_more=true.
                return [$collected, false];
            }
        }
        return [$collected, false];
    }

    private static function apiPustaka(): void
    {
        $tipe = Http::query('tipe');
        $genre = Http::query('genre');
        $hasGenre = false;
        foreach (explode(',', $genre) as $part) {
            if (trim(trim($part), '/') !== '') {
                $hasGenre = true;
                break;
            }
        }
        if ($tipe === '' && !$hasGenre) {
            Http::error(400, 'Missing query param: tipe or genre');
        }

        $filters = self::filters();
        $limit = 24;
        $page = Http::page();
        $offset = ($page - 1) * $limit;
        try {
            [$results, $hasMore] = self::collectAllowed(
                $tipe,
                $filters,
                $limit,
                $offset,
                static fn(int $l, int $o): array => Catalog::queryPustaka($tipe, $genre, $l, $o)
            );
        } catch (Throwable $e) {
            self::fail(500, 'Gagal memuat pustaka. Coba lagi sebentar.', $e);
            return;
        }
        Util::translateCovers($results);
        Http::ok([
            'results' => $results,
            'has_more' => $hasMore,
        ], false, self::privateCacheHeaders(60));
    }

    private static function apiRecommendations(): void
    {
        $genres = [];
        $seen = [];
        foreach (explode(',', Http::query('genres')) as $part) {
            $slug = Util::normalizeGenreKey(trim($part));
            if ($slug === '' || $slug === 'populer-update' || isset($seen[$slug])) {
                continue;
            }
            $seen[$slug] = true;
            $genres[] = $slug;
            if (count($genres) >= 8) {
                break;
            }
        }
        if ($genres === []) {
            Http::error(400, 'Missing query param: genres');
        }

        $rawLimit = trim(Http::query('limit'));
        $limit = is_numeric($rawLimit) ? (int)$rawLimit : 48;
        $limit = max(1, min(60, $limit));
        $filters = self::filters();

        try {
            $groups = [];
            foreach ($genres as $slug) {
                [$results, $hasMore] = self::collectAllowed(
                    '',
                    $filters,
                    $limit,
                    0,
                    static fn(int $l, int $o): array => Catalog::queryPustaka('', 'genre/' . $slug, $l, $o)
                );
                $groups[] = [
                    'genre' => $slug,
                    'results' => $results,
                    'has_more' => $hasMore,
                ];
            }
        } catch (Throwable $e) {
            self::fail(500, 'Gagal memuat rekomendasi. Coba lagi sebentar.', $e);
            return;
        }

        Util::translateCovers($groups);
        Http::ok(['groups' => $groups], false, self::privateCacheHeaders(60));
    }

    private static function apiSearch(): void
    {
        // Batasi panjang dan jumlah kata: fuzzy search berbiaya
        // (kata x judul), query 8 KB bisa memakan belasan detik CPU.
        $query = mb_substr(Http::query('q'), 0, 100, 'UTF-8');
        $words = preg_split('/\s+/u', $query, -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $query = implode(' ', array_slice($words, 0, 8));
        if ($query === '') {
            Http::error(400, 'Missing query param: q');
        }
        $filters = self::filters();
        $limit = 30;
        $page = Http::page();
        $offset = ($page - 1) * $limit;
        try {
            [$results, $hasMore] = self::collectAllowed(
                '',
                $filters,
                $limit,
                $offset,
                static fn(int $l, int $o): array => Catalog::search($query, $l, $o)
            );
        } catch (Throwable $e) {
            self::fail(500, 'Gagal melakukan pencarian. Coba lagi sebentar.', $e);
            return;
        }
        Util::translateCovers($results);
        Http::ok([
            'results' => $results,
            'has_more' => $hasMore,
        ], false, self::privateCacheHeaders(60));
    }

    // ---------------------------------------------------------------- manga detail

    /**
     * Sends the cached detail response when available and allowed.
     *
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,mixed>|null $selection
     */
    private static function sendCachedDetail(
        string $slug,
        array $filters,
        bool $requireChapters,
        ?array $selection = null
    ): bool {
        $detail = Catalog::readDetailExact($slug);
        if ($detail === null) {
            return false;
        }
        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        if ($requireChapters && $chapters === []) {
            return false;
        }
        $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $reason = Util::isMangaBlocked($genres, $metadata, $filters);
        if ($reason !== null) {
            self::sendBlockedError($genres, $metadata, $filters, $detail, self::blockedSourcesFor($selection, $detail));
        }
        $value = Models::detailToValue($detail);
        if (is_array($selection)) {
            $value = self::decorateDetailValue($value, $selection);
        }
        Util::translateCovers($value);
        Http::ok($value, false, self::privateCacheHeaders(30));
        return true;
    }

    /** @param array<string,mixed> $value @param array<string,mixed> $selection @return array<string,mixed> */
    private static function decorateDetailValue(array $value, array $selection): array
    {
        $canonical = (string)($selection['canonical'] ?? '');
        $canonicalType = (string)($selection['canonical_type'] ?? 'manga');
        if (!Aliases::isValidType($canonicalType)) {
            $canonicalType = 'manga';
        }
        $selectedSlug = (string)($selection['slug'] ?? $canonical);
        $selectedSource = Aliases::normalizeSource((string)($selection['source'] ?? ''));
        if ($selectedSource === '') {
            $selectedSource = Aliases::sourceFromSlug($selectedSlug);
        }
        $primarySource = Aliases::normalizeSource((string)($selection['primary_source'] ?? ''));
        if ($primarySource === '') {
            $primarySource = $selectedSource;
        }
        $value['slug'] = $canonical;
        $value['canonical_slug'] = $canonical;
        $value['canonical_path'] = $canonical !== ''
            ? Aliases::canonicalPath($canonical, $canonicalType)
            : '/';
        $value['source_slug'] = $selectedSlug;
        $value['selected_source'] = $selectedSource;
        $value['primary_source'] = $primarySource;
        $value['sources'] = $canonical !== '' ? Aliases::sourceOptions($canonical) : [];
        $value['source'] = $selectedSource;
        $value['sourceLabel'] = Aliases::sourceLabel($selectedSource);
        $type = Aliases::normalizeType($canonicalType);
        $value['type'] = $type;
        $value['canonical_type'] = $type;
        $value['typeLabel'] = Aliases::typeLabel($type);
        return $value;
    }

    private static function apiManga(): void
    {
        $rawSlug = trim(Http::query('slug'));
        if ($rawSlug === '') {
            Http::error(400, 'Missing query param: slug');
        }
        $selection = Aliases::selectionForRequest($rawSlug, Http::query('sumber'));
        $slug = (string)($selection['slug'] ?? '');
        if ($slug === '') {
            Http::error(404, 'Manga tidak ditemukan');
        }
        $source = Aliases::normalizeSource((string)($selection['source'] ?? ''));
        if ($source === '') {
            $source = Aliases::sourceFromSlug($slug);
        }
        $filters = self::filters();
        $hasDbRow = Catalog::readDetailExact($slug) !== null;
        if (!$hasDbRow) {
            self::enforceUpstreamLimit('manga_unknown', 30);
        }

        if ($source === 'wurmz') {
            self::apiExternalManga($slug, 'wurmz', $filters, $selection);
            return;
        }
        if ($source === 'cgbum') {
            self::apiExternalManga($slug, 'cgbum', $filters, $selection);
            return;
        }

        try {
            $detail = Scrapers::komikuDetail($slug, $filters, $hasDbRow ? 5 : 20);
        } catch (ScraperException $e) {
            self::sendScraperError($e);
            return;
        } catch (Throwable $e) {
            self::fail(500, 'Gagal mengambil detail dari sumber.', $e);
            return;
        }
        $value = self::decorateDetailValue(Models::detailToValue($detail), $selection);
        Util::translateCovers($value);
        Http::ok($value, false, self::privateCacheHeaders(30));
    }

    /**
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,mixed>|null $selection
     */
    private static function respondExternalDetail(array $detail, array $filters, ?array $selection): void
    {
        $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        if (is_bool($detail['is_adult'] ?? null)) {
            $metadata['_is_adult'] = $detail['is_adult'] ? '1' : '0';
        }
        $reason = Util::isMangaBlocked($genres, $metadata, $filters);
        if ($reason !== null) {
            self::sendBlockedError($genres, $metadata, $filters, $detail, self::blockedSourcesFor($selection, $detail));
        }
        $value = self::decorateDetailValue(Models::detailToValue($detail), $selection ?? []);
        Util::translateCovers($value);
        Http::ok($value, false, self::privateCacheHeaders(30));
    }

    /**
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,mixed> $selection
     */
    private static function apiExternalManga(
        string $slug,
        string $source,
        array $filters,
        array $selection
    ): void {
        $label = $source === 'wurmz' ? 'Wurmz' : 'CGBUM';
        $cached = Catalog::readDetailExact($slug);
        $now = Freshness::now();
        $completed = $cached !== null && Util::isMangaCompleted($cached['metadata']);
        $needRefresh = $cached === null || (!$completed && Freshness::refreshDue($cached, $now));
        if (!$needRefresh) {
            self::respondExternalDetail($cached, $filters, $selection);
            return;
        }

        $lock = Freshness::acquireLock('external-detail:' . $source . ':' . $slug);
        if ($lock === null) {
            if ($cached !== null) {
                self::respondExternalDetail($cached, $filters, $selection);
                return;
            }
            for ($i = 0; $i < 10; $i++) {
                usleep(200000);
                Catalog::forgetDetail($slug);
                $fresh = Catalog::readDetailExact($slug);
                if ($fresh !== null) {
                    self::respondExternalDetail($fresh, $filters, $selection);
                    return;
                }
            }
            $cached = Catalog::readDetailExact($slug);
            if ($cached !== null) {
                self::respondExternalDetail($cached, $filters, $selection);
                return;
            }
            Http::error(503, 'Sedang memuat detail dari ' . $label . '. Coba lagi sebentar.', [
                'Retry-After' => '2',
            ]);
            return;
        }
        $timeout = $cached !== null ? 5 : 15;

        try {
            $detail = $source === 'wurmz'
                ? Scrapers::wurmzDetail($slug, $timeout)
                : Scrapers::cgbumDetail($slug, $timeout);
        } catch (ScraperException $e) {
            Freshness::releaseLock($lock);
            if ($cached !== null) {
                self::respondExternalDetail($cached, $filters, $selection);
                return;
            }
            if ($e->status === 504) {
                Http::error(504, 'Waktu habis mengambil detail dari ' . $label);
                return;
            }
            Http::error(503, 'Gagal mengambil detail dari ' . $label, ['Retry-After' => '2']);
            return;
        } catch (Throwable $e) {
            Freshness::releaseLock($lock);
            if ($cached !== null) {
                self::respondExternalDetail($cached, $filters, $selection);
                return;
            }
            Http::error(503, 'Gagal mengambil detail dari ' . $label, ['Retry-After' => '2']);
            return;
        }
        Freshness::releaseLock($lock);

        self::persistExternalDetail($slug, $detail, $source);

        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        if ($chapters === []) {
            if (self::sendCachedDetail($slug, $filters, true, $selection)) {
                return;
            }
        }
        self::respondExternalDetail($detail, $filters, $selection);
    }

    /** @param array<string,mixed> $detail */
    private static function persistExternalDetail(string $slug, array $detail, string $source): void
    {
        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        if ($chapters === [] || !array_key_exists('_chapter_count', $metadata)) {
            return;
        }
        if (trim((string)($detail['source'] ?? '')) === '') {
            $detail['source'] = $source;
        }
        if (trim((string)($detail['source_label'] ?? '')) === '') {
            $detail['source_label'] = $source === 'wurmz' ? 'Wurmz' : ($source === 'cgbum' ? 'CGBUM' : 'Komiku');
        }
        Freshness::stampFetched($detail, Freshness::now());
        try {
            Catalog::writeExternalDetail($slug, $detail);
        } catch (Throwable) {
        }
    }

    /** @param array<int,string> $pages @return array<int,string> */
    private static function proxifyPages(array $pages): array
    {
        $out = [];
        foreach ($pages as $page) {
            if (!is_string($page) || $page === '') {
                continue;
            }
            $proxied = Util::toProxyImageUrl($page);
            if ($proxied !== '') {
                $out[] = $proxied;
            }
        }
        return $out;
    }

    private static function decodeChapterUrl(string $url): string
    {
        if (stripos($url, '%3A%2F%2F') !== false) {
            $decoded = rawurldecode($url);
            if ($decoded !== '') {
                return $decoded;
            }
        }
        return $url;
    }

    private static function sendScraperError(ScraperException $e): void
    {
        $payload = $e->payload;
        if (is_array($payload)) {
            Http::json($e->status, $payload);
            return;
        }
        if (is_string($payload) && $payload !== '') {
            Http::error($e->status, $payload);
            return;
        }
        error_log('[TOONAMORA] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        Http::json($e->status, ['error' => 'Gagal memuat data dari sumber.']);
    }

    /**
     * @param array<int,mixed> $genres
     * @param array<string,mixed> $metadata
     * @param array{age:int,blocked:array<int,string>} $filters
     */
    private static function sendBlockedError(
        array $genres,
        array $metadata,
        array $filters,
        array $detail = [],
        array $sources = []
    ): void {
        Http::json(403, Util::blockedPayload($genres, $metadata, $filters, $detail, $sources));
    }

    /**
     * @param array<string,mixed>|null $selection
     * @param array<string,mixed> $detail
     * @return array<int,array<string,mixed>>
     */
    private static function blockedSourcesFor(?array $selection, array $detail = []): array
    {
        $canonical = trim((string)($selection['canonical'] ?? $detail['canonical_slug'] ?? $detail['slug'] ?? ''));
        if ($canonical === '') {
            return [];
        }
        try {
            return Aliases::sourceOptions($canonical);
        } catch (Throwable) {
            return [];
        }
    }

    // ---------------------------------------------------------------- chapter

    /** Batasi request per IP yang memaksa server mengambil data dari luar. */
    private static function enforceUpstreamLimit(string $bucket, int $max, int $window = 600): void
    {
        if (!RateLimit::allow($bucket, Http::clientIp(), $max, $window)) {
            Http::error(429, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.', [
                'Retry-After' => (string)$window,
            ]);
        }
    }

    /**
     * Terapkan filter konten/usia pada chapter, termasuk Wurmz/CGBUM yang
     * detailnya mungkin belum tersimpan di katalog.
     *
     * @param array{age:int,blocked:array<int,string>} $filters
     */
    private static function enforceChapterFilters(
        string $url,
        array $filters,
        bool $fetchMissing = false,
        string $komikuSlug = ''
    ): void {
        $parsed = @parse_url($url);
        $host = is_array($parsed) ? strtolower((string)($parsed['host'] ?? '')) : '';
        $path = is_array($parsed) ? (string)($parsed['path'] ?? '') : '';
        $slug = '';
        $source = '';

        if (in_array($host, ['wurmz.net', 'www.wurmz.net'], true)) {
            if (preg_match('~^/detail/([^/]+)/([^/]+)/chapter/~', $path, $m) === 1) {
                $slug = Scrapers::wurmzSlug($m[1] . '/' . $m[2]);
                $source = 'wurmz';
            }
        } elseif (in_array($host, ['cgbum.com', 'www.cgbum.com'], true)) {
            if (preg_match('~^/baca/([^/]+)/chapter/~', $path, $m) === 1) {
                $slug = 'cgbum~' . $m[1];
                $source = 'cgbum';
            }
        } else {
            $mangaSlug = $komikuSlug !== '' ? $komikuSlug : Scrapers::extractKomikuMangaSlug($url);
            if ($mangaSlug === '') {
                if ($fetchMissing) {
                    Http::error(503, 'Gagal memverifikasi konten chapter. Coba lagi sebentar.', [
                        'Retry-After' => '2',
                    ]);
                }
                return;
            }
            $detail = Catalog::readDetail($mangaSlug);
            if ($detail === null && $fetchMissing) {
                // Slug chapter Komiku kadang berbeda dari slug manga
                // (mis. one-piece-chapter-1202 vs komik-one-piece-indo).
                if ($komikuSlug === '') {
                    self::enforceUpstreamLimit('chapter_fetch', 120);
                    $actualSlug = Scrapers::komikuChapterMangaSlug($url, 8);
                    if ($actualSlug !== '' && $actualSlug !== $mangaSlug) {
                        $mangaSlug = $actualSlug;
                        $detail = Catalog::readDetail($mangaSlug);
                    }
                }
                if ($detail === null) {
                    self::enforceUpstreamLimit('chapter_fetch', 120);
                    try {
                        $detail = Scrapers::komikuDetail($mangaSlug, $filters, 8);
                    } catch (ScraperException $e) {
                        if ($e->status === 403) {
                            self::sendScraperError($e);
                        }
                        $detail = null;
                    } catch (Throwable) {
                        $detail = null;
                    }
                }
            }
            if ($detail === null) {
                if ($fetchMissing) {
                    Http::error(503, 'Gagal memverifikasi konten chapter. Coba lagi sebentar.', [
                        'Retry-After' => '2',
                    ]);
                }
                return;
            }
            $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
            if (is_bool($detail['is_adult'] ?? null)) {
                $metadata['_is_adult'] = $detail['is_adult'] ? '1' : '0';
            }
            $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
            if (Util::isMangaBlocked($genres, $metadata, $filters) !== null) {
                self::sendBlockedError($genres, $metadata, $filters, $detail);
            }
            return;
        }

        if ($slug === '') {
            return;
        }
        $detail = Catalog::readDetailExact($slug);
        if ($detail === null && $fetchMissing) {
            self::enforceUpstreamLimit('chapter_fetch', 120);
            try {
                $detail = $source === 'wurmz'
                    ? Scrapers::wurmzDetail($slug, 8)
                    : Scrapers::cgbumDetail($slug, 8);
                self::persistExternalDetail($slug, $detail, $source);
            } catch (Throwable) {
                $detail = null;
            }
        }
        if ($detail === null) {
            if ($fetchMissing) {
                Http::error(503, 'Gagal memverifikasi konten chapter. Coba lagi sebentar.', [
                    'Retry-After' => '2',
                ]);
            }
            return;
        }
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        if (is_bool($detail['is_adult'] ?? null)) {
            $metadata['_is_adult'] = $detail['is_adult'] ? '1' : '0';
        }
        $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
        if (Util::isMangaBlocked($genres, $metadata, $filters) !== null) {
            self::sendBlockedError($genres, $metadata, $filters, $detail);
        }
    }

    private static function apiChapter(): void
    {
        $url = Http::query('url');
        if ($url === '') {
            Http::error(400, 'Missing query param: url');
        }
        $url = self::decodeChapterUrl($url);
        if (!Util::isAllowedChapterUrl($url)) {
            Http::error(403, 'URL chapter tidak diizinkan');
        }
        $parsed = @parse_url($url);
        if (!is_array($parsed) || empty($parsed['host'])) {
            Http::error(400, 'Invalid URL');
        }
        $url = Util::canonicalChapterUrl($url);
        $host = strtolower((string)(@parse_url($url, PHP_URL_HOST) ?? ''));
        $filters = self::filters();
        $cached = Catalog::readChapterPages($url);

        if (in_array($host, ['wurmz.net', 'www.wurmz.net'], true)) {
            self::enforceChapterFilters($url, $filters, true);
            if ($cached === null) {
                self::enforceUpstreamLimit('chapter_fetch', 120);
            }
            if ($cached !== null) {
                $title = $cached[0];
                $rawPages = $cached[1];
            } else {
                try {
                    $data = Scrapers::wurmzChapter($url);
                } catch (Throwable) {
                    Http::error(503, 'Gagal mengambil chapter dari Wurmz', ['Retry-After' => '2']);
                    return;
                }
                $title = (string)($data['title'] ?? 'Chapter');
                $rawPages = is_array($data['pages'] ?? null) ? $data['pages'] : [];
                if ($rawPages !== []) {
                    try {
                        Catalog::writeChapterPages($url, $title, $rawPages);
                    } catch (Throwable) {
                    }
                }
            }
            $pages = self::proxifyPages(is_array($rawPages) ? $rawPages : []);
            if ($pages === []) {
                Http::error(503, 'Chapter Wurmz tidak punya halaman yang bisa ditampilkan', ['Retry-After' => '2']);
                return;
            }
            Http::ok([
                'title' => $title !== '' ? $title : 'Chapter',
                'pages' => $pages,
            ], false, self::privateCacheHeaders(60));
            return;
        }

        if (in_array($host, ['cgbum.com', 'www.cgbum.com'], true)) {
            self::enforceChapterFilters($url, $filters, true);
            if ($cached === null) {
                self::enforceUpstreamLimit('chapter_fetch', 120);
            }
            if ($cached !== null) {
                $title = $cached[0];
                $rawPages = $cached[1];
            } else {
                try {
                    $data = Scrapers::cgbumChapter($url);
                } catch (Throwable) {
                    Http::json(503, [
                        'error' => 'Gagal mengambil chapter dari CGBUM',
                        'readerExternal' => true,
                        'externalUrl' => $url,
                    ], ['Retry-After' => '2']);
                    return;
                }
                $title = (string)($data['title'] ?? 'Chapter');
                $rawPages = is_array($data['pages'] ?? null) ? $data['pages'] : [];
                if ($rawPages !== []) {
                    try {
                        Catalog::writeChapterPages($url, $title, $rawPages);
                    } catch (Throwable) {
                    }
                }
            }
            Http::ok([
                'title' => $title !== '' ? $title : 'Chapter',
                'pages' => self::proxifyPages(is_array($rawPages) ? $rawPages : []),
            ], false, self::privateCacheHeaders(60));
            return;
        }

        // Komiku: cek detail dari slug turunan dulu tanpa upstream supaya
        // chapter terblokir tidak sempat diambil. Bila detail belum ada, ambil
        // halaman chapter lalu pakai slug manga yang ada di HTML-nya.
        $derivedSlug = Scrapers::extractKomikuMangaSlug($url);
        $detailKnown = $derivedSlug !== '' ? Catalog::readDetail($derivedSlug) : null;
        if ($detailKnown !== null) {
            self::enforceChapterFilters($url, $filters, false, $derivedSlug);
        }

        if ($cached !== null) {
            [$title, $pages] = $cached;
            if ($detailKnown === null) {
                self::enforceChapterFilters($url, $filters, true);
            }
        } else {
            self::enforceUpstreamLimit('chapter_fetch', 120);
            $htmlSlug = '';
            try {
                $chapter = Scrapers::komikuChapterPages($url);
                $title = (string)($chapter[0] ?? 'Chapter');
                $pages = is_array($chapter[1] ?? null) ? $chapter[1] : [];
                $htmlSlug = (string)($chapter[2] ?? '');
            } catch (Throwable $e) {
                self::fail(500, 'Gagal mengambil chapter dari sumber.', $e);
                return;
            }
            if ($detailKnown === null) {
                self::enforceChapterFilters($url, $filters, true, $htmlSlug);
            }
        }
        Http::ok([
            'title' => (string)$title,
            'pages' => self::proxifyPages(is_array($pages) ? $pages : []),
        ], false, self::privateCacheHeaders(60));
    }

    // ---------------------------------------------------------------- chapter PDF

    private static function pdfIpCooldownSeconds(): int
    {
        $value = Config::get('pdf_ip_cooldown_seconds', null);
        if ($value === null || $value === '') {
            $env = getenv('TOONAMORA_PDF_IP_COOLDOWN');
            $value = ($env !== false && trim($env) !== '') ? $env : self::PDF_IP_COOLDOWN_DEFAULT;
        }
        if (!is_numeric($value)) {
            return self::PDF_IP_COOLDOWN_DEFAULT;
        }
        return max(0, (int)$value);
    }

    private static function pdfDailyLimit(): int
    {
        $value = Config::get('pdf_daily_limit', null);
        if ($value === null || $value === '') {
            $env = getenv('TOONAMORA_PDF_DAILY_LIMIT');
            $value = ($env !== false && trim($env) !== '') ? $env : self::PDF_DAILY_LIMIT_DEFAULT;
        }
        if (!is_numeric($value)) {
            return self::PDF_DAILY_LIMIT_DEFAULT;
        }
        return max(0, (int)$value);
    }

    /** @return array{allowed:bool,retry:int,message:string} */
    private static function pdfIpQuotaStatus(string $path, string $hash, int $cooldown, int $dailyLimit, int $now): array
    {
        if (!is_file($path)) {
            return ['allowed' => true, 'retry' => 0, 'message' => ''];
        }
        $handle = @fopen($path, 'r');
        if ($handle === false) {
            return [
                'allowed' => false,
                'retry' => 30,
                'message' => 'Server sedang memeriksa kuota PDF. Coba lagi sebentar.',
            ];
        }
        $raw = '';
        if (!@flock($handle, LOCK_SH)) {
            fclose($handle);
            error_log('[TOONAMORA] pdf quota: gagal mengunci ledger');
            return [
                'allowed' => false,
                'retry' => 30,
                'message' => 'Server sedang memeriksa kuota PDF. Coba lagi sebentar.',
            ];
        }
        $raw = (string)stream_get_contents($handle);
        @flock($handle, LOCK_UN);
        fclose($handle);
        $data = $raw === '' ? [] : json_decode($raw, true);
        if (!is_array($data)) {
            error_log('[TOONAMORA] pdf quota: ledger tidak valid');
            return [
                'allowed' => false,
                'retry' => 30,
                'message' => 'Server sedang memeriksa kuota PDF. Coba lagi sebentar.',
            ];
        }
        $entry = $data[$hash] ?? null;
        $day = gmdate('Y-m-d', $now);
        $count = 0;
        $last = 0;
        if (is_array($entry)) {
            if ((string)($entry['day'] ?? '') === $day) {
                $count = (int)($entry['count'] ?? 0);
            }
            $last = (int)($entry['last'] ?? 0);
        } elseif (is_numeric($entry)) {
            $last = (int)$entry;
        }
        if ($dailyLimit > 0 && $count >= $dailyLimit) {
            $midnight = gmmktime(
                0,
                0,
                0,
                (int)gmdate('m', $now),
                (int)gmdate('d', $now),
                (int)gmdate('Y', $now)
            ) + 86400;
            return [
                'allowed' => false,
                'retry' => max(60, $midnight - $now),
                'message' => 'Kuota PDF harian untuk IP ini sudah habis (' . $dailyLimit . ' chapter/hari). Coba lagi besok.',
            ];
        }
        if ($cooldown > 0 && $last > 0) {
            $remaining = ($last + $cooldown) - $now;
            if ($remaining > 0) {
                return [
                    'allowed' => false,
                    'retry' => min($remaining, 3600),
                    'message' => 'PDF untuk IP ini baru dibuat. Coba lagi dalam ' . $remaining . ' detik.',
                ];
            }
        }
        return ['allowed' => true, 'retry' => 0, 'message' => ''];
    }

    private static function recordPdfIpUse(string $path, string $hash, int $now): void
    {
        $handle = @fopen($path, 'c+');
        if ($handle === false) {
            error_log('[TOONAMORA] pdf quota: gagal membuka ledger untuk dicatat');
            return;
        }
        if (!@flock($handle, LOCK_EX)) {
            fclose($handle);
            error_log('[TOONAMORA] pdf quota: gagal mengunci ledger untuk dicatat');
            return;
        }
        $raw = (string)stream_get_contents($handle);
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            $data = [];
        }
        $day = gmdate('Y-m-d', $now);
        $entry = $data[$hash] ?? null;
        $count = 0;
        if (is_array($entry) && (string)($entry['day'] ?? '') === $day) {
            $count = (int)($entry['count'] ?? 0);
        }
        $data[$hash] = ['day' => $day, 'count' => $count + 1, 'last' => $now];
        $cutoff = $now - 3 * 86400;
        foreach ($data as $key => $value) {
            $last = is_array($value)
                ? (int)($value['last'] ?? 0)
                : (is_numeric($value) ? (int)$value : 0);
            if ($last < $cutoff) {
                unset($data[$key]);
            }
        }
        if (count($data) > 5000) {
            uasort($data, static function ($a, $b): int {
                $la = is_array($a) ? (int)($a['last'] ?? 0) : (is_numeric($a) ? (int)$a : 0);
                $lb = is_array($b) ? (int)($b['last'] ?? 0) : (is_numeric($b) ? (int)$b : 0);
                return $la <=> $lb;
            });
            $data = array_slice($data, -5000, null, true);
        }
        $encoded = json_encode($data, JSON_UNESCAPED_SLASHES);
        $written = false;
        if (is_string($encoded) && @ftruncate($handle, 0) && @rewind($handle)) {
            $written = @fwrite($handle, $encoded) === strlen($encoded) && @fflush($handle);
        }
        @flock($handle, LOCK_UN);
        fclose($handle);
        if (!$written) {
            error_log('[TOONAMORA] pdf quota: gagal menulis ledger');
        }
    }

    private static function acquirePdfSlot(): void
    {
        $dir = Config::storageDir('tmp');
        Config::ensureDir($dir);
        $ipHash = hash('sha256', Http::clientIp());
        $ledgerPath = $dir . '/pdf-ip-quota.json';
        $now = time();
        $cooldown = self::pdfIpCooldownSeconds();
        $dailyLimit = self::pdfDailyLimit();
        $status = self::pdfIpQuotaStatus($ledgerPath, $ipHash, $cooldown, $dailyLimit, $now);
        if (!$status['allowed']) {
            Http::error(
                429,
                $status['message'],
                ['Retry-After' => (string)max(1, min($status['retry'], 86400))]
            );
        }

        $path = $dir . '/pdf.lock';
        $handle = @fopen($path, 'c');
        if ($handle === false) {
            Http::error(429, 'Server sedang membuat PDF lain. Coba lagi sebentar.', ['Retry-After' => '10']);
        }
        if (!@flock($handle, LOCK_EX | LOCK_NB)) {
            @fclose($handle);
            Http::error(429, 'Server sedang membuat PDF lain. Coba lagi sebentar.', ['Retry-After' => '10']);
        }
        $status = self::pdfIpQuotaStatus($ledgerPath, $ipHash, $cooldown, $dailyLimit, time());
        if (!$status['allowed']) {
            @flock($handle, LOCK_UN);
            @fclose($handle);
            Http::error(
                429,
                $status['message'],
                ['Retry-After' => (string)max(1, min($status['retry'], 86400))]
            );
        }
        self::$pdfLock = $handle;
        self::$pdfSucceeded = false;
        register_shutdown_function(static function () use ($handle, $ledgerPath, $ipHash): void {
            // Catat pemakaian SEBELUM melepas pdf.lock agar request berikutnya
            // tidak lolos cek kuota sebelum pemakaian ini tersimpan.
            if (self::$pdfSucceeded) {
                self::recordPdfIpUse($ledgerPath, $ipHash, time());
            }
            @flock($handle, LOCK_UN);
            @fclose($handle);
        });
    }

    private static function apiDownloadChapter(): void
    {
        $url = Http::query('url');
        if ($url === '') {
            Http::error(400, 'Missing query param: url');
        }
        $url = self::decodeChapterUrl($url);
        if (!Util::isAllowedChapterUrl($url)) {
            Http::error(403, 'URL chapter tidak diizinkan');
        }
        $parsed = @parse_url($url);
        if (!is_array($parsed) || empty($parsed['host'])) {
            Http::error(400, 'Invalid URL');
        }
        $url = Util::canonicalChapterUrl($url);
        $host = strtolower((string)(@parse_url($url, PHP_URL_HOST) ?? ''));
        $isWurmz = in_array($host, ['wurmz.net', 'www.wurmz.net'], true);
        $isCgbum = in_array($host, ['cgbum.com', 'www.cgbum.com'], true);

        $filters = self::filters();
        // Batasi percobaan PDF (termasuk fetch detail untuk filter) sebelum
        // menyentuh upstream, tetapi slot global baru diambil setelah input
        // valid dan filter konten lolos.
        self::enforceUpstreamLimit('pdf_attempt', 15);
        self::enforceChapterFilters($url, $filters, true);
        self::acquirePdfSlot();
        @set_time_limit(0);
        ignore_user_abort(true);
        if (connection_aborted() !== 0) {
            exit;
        }

        $cached = Catalog::readChapterPages($url);
        if ($isWurmz) {
            if ($cached !== null) {
                $chapter = ['title' => $cached[0], 'pages' => $cached[1]];
            } else {
                try {
                    $chapter = Scrapers::wurmzChapter($url);
                } catch (Throwable) {
                    Http::error(503, 'Gagal mengambil chapter dari Wurmz', ['Retry-After' => '2']);
                    return;
                }
                $rawPages = is_array($chapter['pages'] ?? null) ? $chapter['pages'] : [];
                if ($rawPages !== []) {
                    try {
                        Catalog::writeChapterPages($url, (string)($chapter['title'] ?? 'Chapter'), $rawPages);
                    } catch (Throwable) {
                    }
                }
            }
        } elseif ($isCgbum) {
            if ($cached !== null) {
                $chapter = ['title' => $cached[0], 'pages' => $cached[1]];
            } else {
                try {
                    $chapter = Scrapers::cgbumChapter($url);
                } catch (Throwable) {
                    Http::error(503, 'Gagal mengambil chapter dari CGBUM', ['Retry-After' => '2']);
                    return;
                }
                $rawPages = is_array($chapter['pages'] ?? null) ? $chapter['pages'] : [];
                if ($rawPages !== []) {
                    try {
                        Catalog::writeChapterPages($url, (string)($chapter['title'] ?? 'Chapter'), $rawPages);
                    } catch (Throwable) {
                    }
                }
            }
        } else {
            if ($cached === null) {
                Http::error(404, 'Chapter not found in cache. Please open it in the reader first.');
                return;
            }
            $chapter = ['title' => $cached[0], 'pages' => $cached[1]];
        }

        $title = (string)($chapter['title'] ?? 'chapter');
        $rawPages = is_array($chapter['pages'] ?? null) ? $chapter['pages'] : [];
        $pages = [];
        foreach ($rawPages as $page) {
            if (!is_string($page)) {
                continue;
            }
            $pages[] = $page;
            if (count($pages) >= 300) {
                break;
            }
        }
        if ($pages === []) {
            Http::error(404, 'No pages to download');
        }
        if (connection_aborted() !== 0) {
            exit;
        }

        $truncated = false;
        $results = ImageProxy::downloadPageResults($pages, $truncated);
        if ($truncated) {
            Http::error(413, 'Ukuran gambar chapter melebihi batas aman PDF.');
            return;
        }
        $groups = [];
        $currentBase = null;
        $currentParts = [];
        foreach ($pages as $index => $pageUrl) {
            $result = $results[$index] ?? null;
            if (!is_array($result) || ($result['status'] ?? '') !== 'image' || !isset($result['bytes'])) {
                if ($currentParts !== []) {
                    $groups[] = $currentParts;
                    $currentParts = [];
                }
                $currentBase = null;
                continue;
            }
            $identity = self::imagePartIdentity($pageUrl);
            if ($identity !== null && $currentParts !== [] && $currentBase === $identity) {
                $currentParts[] = (string)$result['bytes'];
            } else {
                if ($currentParts !== []) {
                    $groups[] = $currentParts;
                }
                $currentBase = $identity;
                $currentParts = [(string)$result['bytes']];
            }
        }
        if ($currentParts !== []) {
            $groups[] = $currentParts;
        }
        if ($groups === []) {
            Http::error(500, 'No valid images could be downloaded');
        }
        if (connection_aborted() !== 0) {
            exit;
        }

        try {
            $pdf = Pdf::buildFromGroups($groups, $title);
        } catch (Throwable $e) {
            self::fail(500, 'Gagal membuat PDF chapter.', $e);
            return;
        }
        if (connection_aborted() !== 0) {
            exit;
        }

        $safeTitle = preg_replace('/[^A-Za-z0-9_\- ]/', '', $title) ?? '';
        $safeTitle = trim($safeTitle);
        $safeTitle = str_replace(' ', '_', $safeTitle);
        $filename = $safeTitle === '' ? 'chapter' : $safeTitle;

        self::$pdfSucceeded = true;
        Http::raw(200, $pdf, 'application/pdf', [
            'Cache-Control' => 'no-store',
            'Content-Disposition' => 'attachment; filename="' . $filename . '.pdf"',
        ]);
    }

    private static function imagePartIdentity(string $url): ?string
    {
        $path = (string)(@parse_url($url, PHP_URL_PATH) ?? '');
        if ($path === '') {
            return null;
        }
        $name = basename($path);
        if (!preg_match('/^(.*?)[_-]part(\d+)\.[A-Za-z0-9]+$/i', $name, $matches)) {
            return null;
        }
        $base = strtolower($matches[1]);
        $dir = strtolower(str_replace('\\', '/', dirname($path)));
        return $dir . '/' . $base;
    }

    // ---------------------------------------------------------------- share image

    private static function apiShareImage(): void
    {
        $rawSlug = trim(Http::query('slug'));
        if ($rawSlug === '') {
            self::fallbackShareImage();
            return;
        }
        $selection = Aliases::selectionForRequest($rawSlug, Http::query('sumber'));
        $canonicalSlug = (string)($selection['canonical'] ?? $rawSlug);
        $selectedSlug = (string)($selection['slug'] ?? $canonicalSlug);
        $selectedSource = Aliases::normalizeSource((string)($selection['source'] ?? ''));
        if ($selectedSource === '') {
            $selectedSource = Aliases::sourceFromSlug($selectedSlug);
        }
        $chapter = ShareCard::truncateText(ShareCard::decodeText(Http::query('chapter')), 48);
        $isChapter = trim($chapter) !== '';

        $detail = Catalog::readDetailExact($selectedSlug);
        if ($detail === null && $selectedSlug !== $canonicalSlug) {
            $detail = Catalog::readDetailExact($canonicalSlug);
        }
        $filters = self::filters();
        if ($detail !== null) {
            $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
            if (is_bool($detail['is_adult'] ?? null)) {
                $metadata['_is_adult'] = $detail['is_adult'] ? '1' : '0';
            }
            $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
            if (Util::isMangaBlocked($genres, $metadata, $filters) !== null) {
                self::sendBlockedError($genres, $metadata, $filters, $detail, self::blockedSourcesFor(['canonical' => $canonicalSlug], $detail));
            }
        }

        $cacheKey = 'share-card:v12:' . $canonicalSlug . ':' . $selectedSource . ':' . $chapter;
        $cached = ImageCache::read($cacheKey);
        if ($cached !== null) {
            self::sendShareImage($cached['bytes'], $cached['content_type']);
            return;
        }

        // Hanya render baru (cache miss) yang dibatasi: tiap nilai `chapter`
        // unik memicu GD + tulis disk.
        if (!RateLimit::allow('share_render', Http::clientIp(), 60, 600)) {
            Http::error(429, 'Terlalu banyak permintaan.', ['Retry-After' => '600']);
        }

        $title = $detail !== null ? ShareCard::decodeText((string)($detail['title'] ?? '')) : '';
        $typeLabel = $detail !== null
            ? Aliases::typeLabel(Aliases::typeFromRow($detail + ['slug' => $selectedSlug]))
            : 'Manga';
        $coverUrl = $detail !== null ? self::shareCoverUrl((string)($detail['cover'] ?? '')) : null;
        $coverBytes = null;
        if ($coverUrl !== null) {
            $cachedCover = ImageCache::read($coverUrl);
            if ($cachedCover !== null) {
                $coverBytes = $cachedCover['bytes'];
            } else {
                $host = strtolower((string)(parse_url($coverUrl, PHP_URL_HOST) ?? ''));
                $remote = ImageProxy::fetchRemoteImage($coverUrl, $host, 6, 1);
                if (($remote['status'] ?? '') === ImageProxy::RESULT_OK && isset($remote['bytes'])) {
                    $bytes = (string)$remote['bytes'];
                    $contentType = (string)($remote['content_type'] ?? 'image/jpeg');
                    if (ImageCache::looksLikeImage($contentType, $bytes)) {
                        ImageCache::writeChecked($coverUrl, $bytes, $contentType);
                        $coverBytes = $bytes;
                    }
                }
            }
        }
        if ($coverBytes === null) {
            self::fallbackShareImage();
            return;
        }

        $genres = '';
        if ($detail !== null && is_array($detail['genres'] ?? null)) {
            $selected = [];
            foreach ($detail['genres'] as $genre) {
                $label = ShareCard::decodeText((string)$genre);
                if ($label !== '') {
                    $selected[] = $label;
                    if (count($selected) >= 2) {
                        break;
                    }
                }
            }
            $genres = implode(' • ', $selected);
        }
        $subtitle = null;
        if ($isChapter) {
            $subtitle = $genres === '' ? $chapter : $chapter . ' • ' . $genres;
        } elseif ($genres !== '') {
            $subtitle = $genres;
        } elseif ($detail !== null && is_array($detail['metadata'] ?? null)) {
            $count = $detail['metadata']['_chapter_count'] ?? null;
            if (is_scalar($count) && trim((string)$count) !== '') {
                $subtitle = trim((string)$count) . ' Chapter';
            }
        }

        $logoPath = TOONAMORA_ROOT . '/frontend/toonamora-wordmark-nav.webp';
        $logoBytes = is_file($logoPath) ? @file_get_contents($logoPath) : null;
        if (!is_string($logoBytes) || $logoBytes === '') {
            $logoBytes = null;
        }
        $rendered = ShareCard::render($coverBytes, $logoBytes, $title, $subtitle, $isChapter, $typeLabel);
        if ($rendered === null) {
            self::fallbackShareImage();
            return;
        }
        ImageCache::write($cacheKey, $rendered, 'image/jpeg');
        self::sendShareImage($rendered, 'image/jpeg');
    }

    private static function shareCoverUrl(string $raw): ?string
    {
        $raw = trim($raw);
        if ($raw === '') {
            return null;
        }
        if (str_starts_with($raw, '/api/proxy_image')) {
            $parts = parse_url($raw);
            $query = [];
            if (is_array($parts)) {
                parse_str((string)($parts['query'] ?? ''), $query);
            }
            $raw = is_string($query['url'] ?? null) ? trim($query['url']) : '';
        }
        if ($raw === '' || !preg_match('~^https?://~i', $raw)) {
            return null;
        }
        $parts = parse_url($raw);
        $host = is_array($parts) ? strtolower((string)($parts['host'] ?? '')) : '';
        if ($host === '' || !Util::isAllowedImageHost($host)) {
            return null;
        }
        return Util::normalizeLegacyImageUrl($raw);
    }

    private static function sendShareImage(string $bytes, string $contentType = 'image/jpeg'): void
    {
        $ttl = ImageCache::ttlSeconds();
        Http::raw(200, $bytes, $contentType, [
            'Cache-Control' => 'public, max-age=' . $ttl . ', immutable',
            'CDN-Cache-Control' => 'public, max-age=' . $ttl . ', immutable',
            'Cloudflare-CDN-Cache-Control' => 'public, max-age=' . $ttl . ', immutable',
        ]);
    }

    private static function fallbackShareImage(): void
    {
        $path = TOONAMORA_ROOT . '/frontend/toonamora-share-v5.jpg';
        if (!is_file($path)) {
            Http::error(404, 'Share image not found');
            return;
        }
        $bytes = @file_get_contents($path);
        if (!is_string($bytes) || $bytes === '') {
            Http::error(404, 'Share image not found');
            return;
        }
        self::sendShareImage($bytes, 'image/jpeg');
    }

    // ---------------------------------------------------------------- web push

    /** @return array{0:bool,1:mixed} */
    private static function jsonPayload(): array
    {
        return Http::jsonBody();
    }

    /** Maks percobaan push register/unregister per IP dalam satu jendela waktu. */
    private const PUSH_RATE_LIMIT = 20;
    private const PUSH_RATE_WINDOW_SECONDS = 600;

    private static function enforcePushRateLimit(string $bucket): void
    {
        $ip = Http::clientIp();
        if (!RateLimit::allow($bucket, $ip, self::PUSH_RATE_LIMIT, self::PUSH_RATE_WINDOW_SECONDS)) {
            Http::error(429, 'Terlalu banyak permintaan. Coba lagi beberapa menit lagi.', [
                'Retry-After' => (string)self::PUSH_RATE_WINDOW_SECONDS,
            ]);
        }
    }

    private static function apiPushRegister(): void
    {
        self::enforcePushRateLimit('push_register');
        [$ok, $body] = self::jsonPayload();
        if (!$ok) {
            Http::error(400, 'JSON tidak valid');
        }
        $rawFid = is_array($body) ? ($body['fid'] ?? null) : null;
        $fid = WebPush::normalizeFid($rawFid);
        if ($fid === null) {
            Http::error(400, 'fid tidak valid');
        }
        $rawTopics = is_array($body) && is_array($body['topics'] ?? null) ? $body['topics'] : [];
        $topics = WebPush::normalizeTopics($rawTopics);
        try {
            WebPush::storeSubscription($fid, $topics);
        } catch (Throwable $e) {
            self::fail(500, 'Gagal menyimpan langganan push.', $e);
            return;
        }
        Http::ok(['ok' => true, 'topics' => $topics]);
    }

    private static function apiPushUnregister(): void
    {
        self::enforcePushRateLimit('push_unregister');
        [$ok, $body] = self::jsonPayload();
        if (!$ok) {
            Http::error(400, 'JSON tidak valid');
        }
        $rawFid = is_array($body) ? ($body['fid'] ?? null) : null;
        $fid = WebPush::normalizeFid($rawFid);
        if ($fid === null) {
            Http::error(400, 'fid tidak valid');
        }
        try {
            $removed = WebPush::removeSubscription($fid);
        } catch (Throwable $e) {
            self::fail(500, 'Gagal menghapus langganan push.', $e);
            return;
        }
        Http::ok(['ok' => true, 'removed' => $removed > 0]);
    }

    private static function authorizePushAdmin(string $method, string $path, string $body = ''): void
    {
        try {
            WebPush::authorizeAdmin(WebPush::requestHeaders(), $method, $path, $body);
        } catch (Throwable $e) {
            if (!RateLimit::allow(
                'push_admin_fail',
                Http::clientIp(),
                self::PUSH_RATE_LIMIT,
                self::PUSH_RATE_WINDOW_SECONDS
            )) {
                Http::error(429, 'Terlalu banyak permintaan.', [
                    'Retry-After' => (string)self::PUSH_RATE_WINDOW_SECONDS,
                ]);
            }
            error_log('[TOONAMORA] push admin auth gagal: ' . $e->getMessage());
            Http::error(401, 'Tidak diizinkan.');
        }
    }

    private static function apiPushSubscriptions(): void
    {
        self::authorizePushAdmin('GET', '/api/push/subscriptions');
        try {
            $subscriptions = WebPush::listSubscriptions();
        } catch (Throwable $e) {
            self::fail(500, 'Gagal memuat daftar langganan.', $e);
            return;
        }
        Http::ok(['subscriptions' => $subscriptions]);
    }

    private static function apiPushPrune(): void
    {
        $rawBody = Http::rawBody();
        if ($rawBody === null) {
            Http::error(413, 'Permintaan terlalu besar');
        }
        self::authorizePushAdmin('POST', '/api/push/prune', $rawBody);
        $body = json_decode($rawBody, true);
        if (trim($rawBody) === '' || json_last_error() !== JSON_ERROR_NONE) {
            Http::error(400, 'JSON tidak valid');
        }
        $fids = [];
        $rawFids = is_array($body) && is_array($body['fids'] ?? null) ? $body['fids'] : [];
        foreach ($rawFids as $raw) {
            $fid = WebPush::normalizeFid($raw);
            if ($fid !== null) {
                $fids[] = $fid;
            }
        }
        try {
            $removed = WebPush::removeSubscriptions($fids);
        } catch (Throwable $e) {
            self::fail(500, 'Gagal menghapus langganan.', $e);
            return;
        }
        Http::ok(['ok' => true, 'removed' => $removed]);
    }

    // ------------------------------------------------------------ MyAnimeList

    private static function malNotConfigured(): void
    {
        Http::json(503, [
            'error' => 'Integrasi MyAnimeList belum dikonfigurasi di server.',
            'code' => 'not_configured',
        ]);
    }

    /**
     * @param callable():array<string,mixed> $handler
     */
    private static function runMalEndpoint(callable $handler): void
    {
        try {
            $payload = $handler();
            Http::ok($payload);
        } catch (MalAuthException) {
            Http::json(401, [
                'error' => 'Sesi akun tidak valid atau sudah berakhir. Silakan masuk lagi.',
                'code' => 'unauthorized',
            ]);
        } catch (MalNotConnectedException) {
            Http::json(409, [
                'error' => 'Akun MyAnimeList belum terhubung.',
                'code' => 'not_connected',
            ]);
        } catch (MalReauthException) {
            Http::json(409, [
                'error' => 'Koneksi MyAnimeList perlu dihubungkan ulang.',
                'code' => 'reauth_required',
            ]);
        } catch (MalBusyException) {
            Http::json(409, [
                'error' => 'Sinkronisasi MyAnimeList lain sedang berjalan. Coba lagi sebentar lagi.',
                'code' => 'busy',
            ], ['Retry-After' => '5']);
        } catch (MalValidationException $e) {
            Http::json(400, [
                'error' => $e->getMessage(),
                'code' => 'invalid_request',
            ]);
        } catch (MalCatalogRequiredException) {
            Http::json(503, [
                'error' => 'Katalog belum siap diunduh.',
                'code' => 'catalog_required',
            ]);
        } catch (MalConfigException $e) {
            error_log('[TOONAMORA] MAL config: ' . $e->getMessage());
            Http::json(503, [
                'error' => 'Integrasi MyAnimeList belum dikonfigurasi di server.',
                'code' => 'not_configured',
            ]);
        } catch (MalUnavailableException $e) {
            error_log('[TOONAMORA] MAL unavailable: ' . $e->getMessage());
            Http::json(503, [
                'error' => 'Layanan akun sedang tidak tersedia. Coba lagi nanti.',
                'code' => 'service_unavailable',
            ]);
        } catch (MalApiException $e) {
            error_log('[TOONAMORA] MAL API: ' . $e->getMessage());
            Http::json(502, [
                'error' => 'MyAnimeList tidak dapat dihubungi. Coba lagi nanti.',
                'code' => 'mal_unavailable',
            ]);
        } catch (Throwable $e) {
            self::fail(500, 'Terjadi kesalahan saat memproses MyAnimeList.', $e);
        }
    }

    private static function apiMalStatus(): void
    {
        if (!Mal::configured()) {
            Http::ok([
                'configured' => false,
                'connected' => false,
                'needs_reauth' => false,
                'mal_username' => '',
                'mal_user_id' => null,
                'connected_at' => null,
                'last_sync_at' => null,
                'last_sync_error' => null,
            ]);
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            return Mal::status($userId);
        });
    }

    private static function apiMalConnect(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        if (!RateLimit::allow('mal_connect', Http::clientIp(), 30, 600)) {
            Http::json(429, [
                'error' => 'Terlalu banyak permintaan koneksi. Coba lagi beberapa menit lagi.',
                'code' => 'rate_limited',
            ], ['Retry-After' => '600']);
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            $connect = Mal::createConnect($userId);
            Mal::setStateCookie($connect['state']);
            return [
                'authorize_url' => $connect['authorize_url'],
                'start_url' => $connect['start_url'],
            ];
        });
    }

    private static function apiMalSync(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            if (!RateLimit::allow('mal_sync', $userId, 90, 60)) {
                Http::json(429, [
                    'error' => 'Terlalu banyak sinkronisasi. Coba lagi sebentar lagi.',
                    'code' => 'rate_limited',
                ], ['Retry-After' => '60']);
            }
            [$ok, $body] = self::jsonPayload();
            if (!$ok) {
                throw new MalValidationException('JSON tidak valid.');
            }
            $items = is_array($body) ? ($body['items'] ?? null) : null;
            $force = is_array($body) && filter_var($body['force'] ?? false, FILTER_VALIDATE_BOOLEAN);
            return Mal::sync($userId, $items, $force);
        });
    }

    private static function apiMalItems(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            return Mal::items($userId);
        });
    }

    private static function apiMalRatingGet(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            return Mal::rating($userId, Http::query('slug'));
        });
    }

    private static function apiMalRating(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            if (!RateLimit::allow('mal_rating', $userId, 60, 60)) {
                Http::json(429, [
                    'error' => 'Terlalu banyak permintaan rating. Coba lagi sebentar lagi.',
                    'code' => 'rate_limited',
                ], ['Retry-After' => '60']);
            }
            [$ok, $body] = self::jsonPayload();
            if (!$ok || !is_array($body)) {
                throw new MalValidationException('JSON tidak valid.');
            }
            $slug = is_string($body['slug'] ?? null) ? $body['slug'] : '';
            $score = Mal::normalizeScore($body['score'] ?? null);
            if ($score === null) {
                throw new MalValidationException('Rating harus berupa angka 0 sampai 10.');
            }
            return Mal::setRating($userId, $slug, $score);
        });
    }

    private static function apiMalMapping(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            if (!RateLimit::allow('mal_mapping', $userId, 60, 60)) {
                Http::json(429, [
                    'error' => 'Terlalu banyak permintaan. Coba lagi sebentar lagi.',
                    'code' => 'rate_limited',
                ], ['Retry-After' => '60']);
            }
            [$ok, $body] = self::jsonPayload();
            if (!$ok || !is_array($body)) {
                throw new MalValidationException('JSON tidak valid.');
            }
            $slug = is_string($body['slug'] ?? null) ? $body['slug'] : '';
            $malId = $body['mal_id'] ?? null;
            if (!is_int($malId) && !(is_string($malId) && ctype_digit($malId))) {
                throw new MalValidationException('ID manga MyAnimeList tidak valid.');
            }
            return Mal::setMapping($userId, $slug, (int)$malId);
        });
    }

    private static function apiMalImport(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            if (!RateLimit::allow('mal_import', $userId, 60, 60)) {
                Http::json(429, [
                    'error' => 'Terlalu banyak permintaan impor. Coba lagi sebentar lagi.',
                    'code' => 'rate_limited',
                ], ['Retry-After' => '60']);
            }
            [$ok, $body] = self::jsonPayload();
            if (!$ok) {
                throw new MalValidationException('JSON tidak valid.');
            }
            $offset = is_array($body) && is_numeric($body['offset'] ?? null)
                ? (int)$body['offset']
                : 0;
            $limit = is_array($body) && is_numeric($body['limit'] ?? null)
                ? (int)$body['limit']
                : 100;
            return Mal::importList($userId, $offset, $limit);
        });
    }

    private static function apiMalDisconnect(): void
    {
        if (!Mal::configured()) {
            self::malNotConfigured();
            return;
        }
        self::runMalEndpoint(static function (): array {
            $userId = Mal::authenticateRequest();
            Mal::disconnect($userId);
            return ['ok' => true];
        });
    }
}
