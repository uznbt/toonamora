<?php
declare(strict_types=1);

final class Seo
{
    public const DEFAULT_TITLE = 'ToonAmora — Baca Manga, Manhwa, Manhua Indonesia';
    public const DEFAULT_DESCRIPTION = 'Baca manga, manhwa, dan manhua bahasa Indonesia gratis di ToonAmora. Jelajahi katalog lengkap, update chapter terbaru, tanpa akun, langsung dari HP.';
    public const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large';
    public const MAX_TITLE_LENGTH = 120;
    /** Judul lebih panjang dari ini memakai akhiran pendek, bukan memotong nama. */
    public const SHORT_TITLE_LENGTH = 60;
    public const MAX_DESCRIPTION_LENGTH = 160;

    private const TYPE_LABELS = [
        'manga' => 'Manga',
        'manhwa' => 'Manhwa',
        'manhua' => 'Manhua',
    ];

    private const TRUST_PAGES = [
        '/privasi' => [
            'heading' => 'Kebijakan Privasi',
            'title' => 'Kebijakan Privasi | ToonAmora',
            'description' => 'Kebijakan privasi ToonAmora: data yang tersimpan di perangkat, akun opsional, notifikasi, dan cara menghapus data kamu.',
        ],
        '/ketentuan' => [
            'heading' => 'Ketentuan Layanan',
            'title' => 'Ketentuan Layanan | ToonAmora',
            'description' => 'Ketentuan penggunaan ToonAmora untuk membaca manga, manhwa, dan manhua bahasa Indonesia di web dan aplikasi.',
        ],
        '/tentang' => [
            'heading' => 'Tentang ToonAmora',
            'title' => 'Tentang ToonAmora | Rak Baca Manga Indonesia',
            'description' => 'ToonAmora adalah rak baca independen untuk manga, manhwa, dan manhua bahasa Indonesia di web, Android, dan desktop.',
        ],
        '/kontak' => [
            'heading' => 'Kontak',
            'title' => 'Kontak dan Laporan | ToonAmora',
            'description' => 'Hubungi pengelola ToonAmora untuk laporan bug, usulan fitur, atau permintaan konten melalui GitHub Issues resmi.',
        ],
    ];

    private const PRIVATE_PAGES = [
        '/bookmark' => ['Koleksi', 'Koleksi manga yang disimpan di perangkat dan akun ToonAmora.'],
        '/notifikasi' => ['Notifikasi', 'Notifikasi pembaruan chapter dan pengumuman dari ToonAmora.'],
        '/unduhan' => ['Unduhan', 'Kelola unduhan chapter dan PDF dari ToonAmora.'],
        '/pengaturan' => ['Pengaturan', 'Pengaturan tampilan, konten, notifikasi, dan akun ToonAmora.'],
        '/masuk' => ['Masuk', 'Masuk ke akun ToonAmora untuk menyinkronkan koleksi dan riwayat baca.'],
        '/daftar' => ['Daftar', 'Buat akun ToonAmora untuk menyimpan koleksi dan melanjutkan bacaan.'],
        '/akun' => ['Akun', 'Profil dan sinkronisasi akun ToonAmora.'],
    ];

    /** @return array<string,mixed> */
    public static function metaForRoute(string $path, array $query = []): array
    {
        $meta = self::resolveMetaForRoute($path, $query);
        $title = trim((string)($meta['title'] ?? ''));
        if ($title !== '') {
            $meta['title'] = ShareCard::truncateText($title, self::MAX_TITLE_LENGTH);
        }
        $description = trim((string)($meta['description'] ?? ''));
        if ($description !== '') {
            $meta['description'] = ShareCard::truncateText($description, self::MAX_DESCRIPTION_LENGTH);
        }
        $meta['boot_shell'] = self::bootShellForPath($path, $query);
        return $meta;
    }

    /** @param array<string,mixed> $query */
    private static function bootShellForPath(string $path, array $query = []): string
    {
        $normalized = '/' . ltrim($path, '/');
        if ($normalized !== '/') {
            $normalized = rtrim($normalized, '/');
        }
        if (preg_match('~^/(?:manga|manhwa|manhua)/.+~', $normalized) === 1) {
            return 'detail';
        }
        if ($normalized === '/cari') {
            $searchQuery = isset($query['q']) && is_string($query['q']) ? trim($query['q']) : '';
            return $searchQuery !== '' ? 'search-results' : 'search';
        }
        if ($normalized === '/bookmark') {
            return 'bookmark';
        }
        if ($normalized === '/pengaturan') {
            return 'settings';
        }
        if ($normalized === '/') {
            $mobileView = isset($query['mobile_view']) && is_string($query['mobile_view'])
                ? strtolower(trim($query['mobile_view']))
                : '';
            if ($mobileView === 'settings') {
                return 'settings';
            }
            if ($mobileView === 'bookmark' || $mobileView === 'history') {
                return 'bookmark';
            }
        }
        return 'page';
    }

    /** @return array<string,mixed> */
    private static function resolveMetaForRoute(string $path, array $query = []): array
    {
        $base = Config::siteUrl();
        $rawPath = '/' . ltrim($path, '/');
        if ($rawPath !== '/') {
            $rawPath = rtrim($rawPath, '/');
            if ($rawPath === '') {
                $rawPath = '/';
            }
        }

        if ($rawPath === '/') {
            return self::homeMeta($base);
        }
        if ($rawPath === '/pustaka') {
            $tipe = strtolower(trim((string)($query['tipe'] ?? '')));
            return self::pustakaMeta($base, $tipe);
        }
        if ($rawPath === '/download') {
            return self::downloadMeta($base);
        }
        if ($rawPath === '/cari') {
            $hasQuery = trim((string)($query['q'] ?? '')) !== '';
            return self::searchMeta($base, $hasQuery);
        }
        if (preg_match('~^/(manga|manhwa|manhua)/(.+)$~', $rawPath, $match) === 1) {
            $slug = rawurldecode($match[2]);
            if ($slug !== '') {
                return self::mangaMeta($base, $slug, $match[1], $query);
            }
            return self::notFoundMeta();
        }
        if (str_starts_with($rawPath, '/read/')) {
            $rest = ltrim(substr($rawPath, 6), '/');
            $segments = explode('/', $rest, 2);
            $slug = rawurldecode($segments[0] ?? '');
            if ($slug === '' || count($segments) < 2 || trim($segments[1]) === '') {
                return self::notFoundMeta();
            }
            return self::readerMeta($base, $rawPath, $slug, $query);
        }
        if (isset(self::TRUST_PAGES[$rawPath])) {
            $page = self::TRUST_PAGES[$rawPath];
            $canonical = $base . $rawPath;
            $breadcrumbs = [
                ['Beranda', $base . '/'],
                [$page['heading'], $canonical],
            ];
            $pageType = $rawPath === '/kontak' ? 'ContactPage' : 'WebPage';
            return [
                'title' => $page['title'],
                'description' => $page['description'],
                'heading' => $page['heading'],
                'canonical' => $canonical,
                'robots' => self::DEFAULT_ROBOTS,
                'type' => 'website',
                'jsonld' => self::pageGraph($pageType, $page['heading'], $page['description'], $canonical, $breadcrumbs),
            ];
        }
        if (isset(self::PRIVATE_PAGES[$rawPath])) {
            [$label, $description] = self::PRIVATE_PAGES[$rawPath];
            return [
                'title' => $label . ' — ToonAmora',
                'description' => $description,
                'canonical' => $base . $rawPath,
                'robots' => 'noindex, nofollow',
                'type' => 'website',
                'jsonld' => null,
            ];
        }
        return self::notFoundMeta();
    }

    /** @return array<string,mixed> */
    private static function homeMeta(string $base): array
    {
        return [
            'title' => self::DEFAULT_TITLE,
            'description' => self::DEFAULT_DESCRIPTION,
            'canonical' => $base . '/',
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'website',
            'jsonld' => null,
        ];
    }

    /** @return array<string,mixed> */
    private static function pustakaMeta(string $base, string $tipe): array
    {
        $label = self::TYPE_LABELS[$tipe] ?? null;
        if ($label !== null) {
            $canonical = $base . '/pustaka?tipe=' . rawurlencode($tipe);
            $title = 'Pustaka ' . $label . ' Bahasa Indonesia — ToonAmora';
            $description = 'Baca ' . $label . ' bahasa Indonesia terbaru di ToonAmora. Jelajahi katalog ' . $label . ' populer, update chapter terbaru, dan temukan bacaan berikutnya.';
            $breadcrumbs = [
                ['Beranda', $base . '/'],
                ['Pustaka', $base . '/pustaka'],
                [$label, $canonical],
            ];
            return [
                'title' => $title,
                'description' => $description,
                'canonical' => $canonical,
                'robots' => self::DEFAULT_ROBOTS,
                'type' => 'website',
                'jsonld' => self::pageGraph('CollectionPage', $title, $description, $canonical, $breadcrumbs),
            ];
        }

        $canonical = $base . '/pustaka';
        $title = 'Pustaka Manga, Manhwa, Manhua — ToonAmora';
        $description = 'Jelajahi pustaka manga, manhwa, dan manhua bahasa Indonesia di ToonAmora. Filter berdasarkan tipe dan genre untuk menemukan bacaan berikutnya.';
        $breadcrumbs = [
            ['Beranda', $base . '/'],
            ['Pustaka', $canonical],
        ];
        return [
            'title' => $title,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'website',
            'jsonld' => self::pageGraph('CollectionPage', $title, $description, $canonical, $breadcrumbs),
        ];
    }

    /** @return array<string,mixed> */
    private static function downloadMeta(string $base): array
    {
        $canonical = $base . '/download';
        $title = 'Unduh ToonAmora — Aplikasi Android, Windows, macOS, Linux';
        $description = 'Unduh aplikasi ToonAmora untuk Android, Windows, macOS, dan Linux. Pilih paket dari rilis resmi GitHub lengkap dengan panduan pemasangan.';
        $breadcrumbs = [
            ['Beranda', $base . '/'],
            ['Unduh aplikasi', $canonical],
        ];
        $app = [
            '@type' => 'SoftwareApplication',
            'name' => 'ToonAmora',
            'operatingSystem' => 'Android, Windows, macOS, Linux',
            'applicationCategory' => 'EntertainmentApplication',
            'url' => $canonical,
            'downloadUrl' => 'https://github.com/uznbt/toonamora/releases',
            'offers' => [
                '@type' => 'Offer',
                'price' => '0',
                'priceCurrency' => 'IDR',
            ],
        ];
        return [
            'title' => $title,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'website',
            'jsonld' => self::pageGraph('WebPage', $title, $description, $canonical, $breadcrumbs, [$app]),
        ];
    }

    /** @return array<string,mixed> */
    private static function searchMeta(string $base, bool $hasQuery): array
    {
        $canonical = $base . '/cari';
        $title = 'Cari Manga, Manhwa, Manhua — ToonAmora';
        $description = 'Cari manga, manhwa, dan manhua bahasa Indonesia di katalog ToonAmora. Temukan judul favoritmu dengan cepat berdasarkan judul atau genre.';
        $breadcrumbs = [
            ['Beranda', $base . '/'],
            ['Cari', $canonical],
        ];
        return [
            'title' => $title,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => $hasQuery ? 'noindex, follow' : self::DEFAULT_ROBOTS,
            'type' => 'website',
            'jsonld' => self::pageGraph('SearchResultsPage', $title, $description, $canonical, $breadcrumbs),
        ];
    }

    /** @return array<string,mixed> */
    private static function mangaMeta(string $base, string $slug, string $requestedType = 'manga', array $query = []): array
    {
        $selection = Aliases::selectionForRequest(
            $slug,
            is_string($query['sumber'] ?? null) ? (string)$query['sumber'] : ''
        );
        $canonicalSlug = (string)($selection['canonical'] ?? $slug);
        $selectedSlug = (string)($selection['slug'] ?? $canonicalSlug);
        $canonicalType = (string)($selection['canonical_type'] ?? 'manga');
        if (!Aliases::isValidType($canonicalType)) {
            $canonicalType = 'manga';
        }
        $canonical = $base . '/' . $canonicalType . '/' . rawurlencode($canonicalSlug);
        try {
            $row = Db::one(
                'SELECT title, cover, `desc`, genres, metadata, manga_type, cached_at
                 FROM web_manga_detail WHERE slug = ? LIMIT 1',
                [$selectedSlug]
            );
            if ($row === null && $selectedSlug !== $canonicalSlug) {
                $row = Db::one(
                    'SELECT title, cover, `desc`, genres, metadata, manga_type, cached_at
                     FROM web_manga_detail WHERE slug = ? LIMIT 1',
                    [$canonicalSlug]
                );
            }
        } catch (Throwable) {
            return [
                'title' => 'Baca Manga, Manhwa, Manhua — ToonAmora',
                'description' => self::DEFAULT_DESCRIPTION,
                'canonical' => $canonical,
                'robots' => self::DEFAULT_ROBOTS,
                'type' => 'article',
                'jsonld' => null,
            ];
        }
        if ($row === null) {
            return self::notFoundMeta();
        }

        $title = trim((string)($row['title'] ?? ''));
        if ($title === '') {
            $title = $canonicalSlug;
        }
        $alternateTitles = [];
        $titleKey = mb_strtolower(
            trim((string)(preg_replace('/\s+/u', ' ', $title) ?? $title)),
            'UTF-8'
        );
        $addAlternate = static function (string $candidate) use (&$alternateTitles, $titleKey): void {
            $candidate = trim((string)(preg_replace('/\s+/u', ' ', $candidate) ?? $candidate));
            if ($candidate === '') {
                return;
            }
            $key = mb_strtolower($candidate, 'UTF-8');
            if ($key === $titleKey) {
                return;
            }
            if (!isset($alternateTitles[$key])) {
                $alternateTitles[$key] = $candidate;
            }
        };
        foreach (($selection['members'] ?? []) as $member) {
            $addAlternate((string)($member['title'] ?? ''));
        }
        $meta = Models::parseMetadata((string)($row['metadata'] ?? ''));
        $altRaw = (string)($meta['Judul Alternatif:'] ?? '');
        if ($altRaw === '') {
            $altRaw = (string)($meta['Judul alternatif:'] ?? '');
        }
        if ($altRaw !== '') {
            foreach (preg_split('/[,;|\n]|\s\/\s/u', $altRaw) ?: [] as $alt) {
                $addAlternate((string)$alt);
            }
        }
        $alternateTitles = array_values($alternateTitles);
        usort($alternateTitles, static function (string $a, string $b): int {
            $byLength = mb_strlen($a, 'UTF-8') <=> mb_strlen($b, 'UTF-8');
            return $byLength !== 0 ? $byLength : strcmp($a, $b);
        });
        $synopsis = ShareCard::decodeText((string)($row['desc'] ?? ''));
        $description = ShareCard::truncateText($synopsis, self::MAX_DESCRIPTION_LENGTH);
        if ($description === '') {
            $description = ShareCard::truncateText(
                'Baca ' . $title . ' bahasa Indonesia gratis di ToonAmora.',
                self::MAX_DESCRIPTION_LENGTH
            );
        }
        if ($alternateTitles !== []) {
            $altList = implode(', ', array_slice($alternateTitles, 0, 3));
            $suffix = ' Judul alternatif: ' . $altList . '.';
            if (
                mb_stripos($description, $alternateTitles[0], 0, 'UTF-8') === false
                && mb_strlen($description . $suffix, 'UTF-8') <= self::MAX_DESCRIPTION_LENGTH
            ) {
                $description .= $suffix;
            }
        }
        $typeLabel = Aliases::typeLabel($canonicalType);
        $titleSuffix = ' — Baca ' . $typeLabel . ' di ToonAmora';
        $displayTitle = trim((string)(preg_replace('/\s+/u', ' ', $title) ?? $title));
        if ($alternateTitles !== []) {
            $candidate = $displayTitle . ' (' . $alternateTitles[0] . ')';
            if (mb_strlen($candidate . $titleSuffix, 'UTF-8') <= self::SHORT_TITLE_LENGTH) {
                $displayTitle = $candidate;
            }
        }
        $pageTitle = $displayTitle . $titleSuffix;
        if (mb_strlen($pageTitle, 'UTF-8') > self::SHORT_TITLE_LENGTH) {
            $pageTitle = ShareCard::truncateText($displayTitle . ' | ToonAmora', self::MAX_TITLE_LENGTH);
        }
        $shareImage = $base . '/api/share_image?slug=' . rawurlencode($canonicalSlug) . '&v=2';
        $sourceQuery = Aliases::sourceQuery(
            (string)($selection['source'] ?? ''),
            (string)($selection['primary_source'] ?? '')
        );
        if ($sourceQuery !== []) {
            $shareImage .= '&sumber=' . rawurlencode((string)$sourceQuery['sumber']);
        }
        $genreRaw = json_decode((string)($row['genres'] ?? ''), true);
        $genres = [];
        if (is_array($genreRaw)) {
            foreach ($genreRaw as $genre) {
                if (is_string($genre) && trim($genre) !== '') {
                    $genres[] = trim($genre);
                }
            }
        }
        $image = self::absoluteUrl($base, (string)($row['cover'] ?? ''));

        $comic = [
            '@type' => 'ComicStory',
            '@id' => $canonical . '#comic',
            'name' => $title,
            'url' => $canonical,
            'description' => $description,
            'inLanguage' => 'id-ID',
            'isPartOf' => ['@id' => $base . '/#website'],
        ];
        if ($alternateTitles !== []) {
            $comic['alternateName'] = count($alternateTitles) === 1
                ? $alternateTitles[0]
                : $alternateTitles;
        }
        if ($genres !== []) {
            $comic['genre'] = $genres;
        }
        if ($image !== null) {
            $comic['image'] = $image;
        }
        $breadcrumbs = [
            ['Beranda', $base . '/'],
            ['Pustaka', $base . '/pustaka'],
            [$title, $canonical],
        ];
        $graph = self::pageGraph(
            'WebPage',
            $pageTitle,
            $description,
            $canonical,
            $breadcrumbs,
            [$comic]
        );

        return [
            'title' => $pageTitle,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'article',
            'jsonld' => $graph,
            'image' => $shareImage,
            'image_type' => 'image/jpeg',
            'image_width' => ShareCard::WIDTH,
            'image_height' => ShareCard::HEIGHT,
            'image_alt' => 'Sampul ' . $title,
        ];
    }

    /** @return array<string,mixed> */
    private static function readerMeta(string $base, string $rawPath, string $slug, array $query = []): array
    {
        $segments = explode('/', trim(substr($rawPath, 6), '/'), 2);
        $chapterSegment = rawurldecode((string)($segments[1] ?? ''));
        if ($chapterSegment === '') {
            return self::notFoundMeta();
        }
        $title = '';
        $row = null;
        $selection = Aliases::selectionForRequest(
            $slug,
            is_string($query['sumber'] ?? null) ? (string)$query['sumber'] : ''
        );
        $canonicalSlug = (string)($selection['canonical'] ?? $slug);
        $selectedSlug = (string)($selection['slug'] ?? $canonicalSlug);
        if ($canonicalSlug !== '') {
            try {
                $row = Db::one(
                    'SELECT title, chapters, metadata, manga_type
                     FROM web_manga_detail WHERE slug = ? LIMIT 1',
                    [$selectedSlug]
                );
                if ($row === null && $selectedSlug !== $canonicalSlug) {
                    $row = Db::one(
                        'SELECT title, chapters, metadata, manga_type
                         FROM web_manga_detail WHERE slug = ? LIMIT 1',
                        [$canonicalSlug]
                    );
                }
                $title = trim((string)($row['title'] ?? ''));
            } catch (Throwable) {
            }
        }
        if ($row === null || $title === '') {
            return self::notFoundMeta();
        }
        $matched = null;
        $chapters = Models::decodeChapters((string)($row['chapters'] ?? ''));
        foreach ($chapters as $chapter) {
            if (
                is_array($chapter)
                && self::chapterMatches((string)($chapter['url'] ?? ''), $chapterSegment)
            ) {
                $matched = $chapter;
                break;
            }
        }
        if ($matched === null) {
            return self::notFoundMeta();
        }
        $label = self::normalizeChapterLabel(
            ShareCard::decodeText((string)($matched['label'] ?? ''))
        );
        if ($label === '') {
            $label = self::chapterLabel($chapterSegment);
        }
        if ($label === '') {
            $label = self::guessedChapterLabel($chapterSegment) ?? 'Chapter';
        }
        $canonical = $base . '/read/' . rawurlencode($canonicalSlug !== '' ? $canonicalSlug : $slug)
            . '/' . rawurlencode($chapterSegment);
        $sourceQuery = Aliases::sourceQuery(
            (string)($selection['source'] ?? ''),
            (string)($selection['primary_source'] ?? '')
        );
        if ($sourceQuery !== []) {
            $canonical .= '?sumber=' . rawurlencode((string)$sourceQuery['sumber']);
        }
        $shareImage = $base . '/api/share_image?slug=' . rawurlencode($canonicalSlug !== '' ? $canonicalSlug : $slug) . '&v=2';
        if ($sourceQuery !== []) {
            $shareImage .= '&sumber=' . rawurlencode((string)$sourceQuery['sumber']);
        }
        $shareImage .= '&chapter=' . rawurlencode($label);
        $titleSuffix = ' ' . $label . ' — ToonAmora';
        $maxBase = self::MAX_TITLE_LENGTH - mb_strlen($titleSuffix, 'UTF-8');
        $pageTitle = $maxBase > 8
            ? ShareCard::truncateText($title, $maxBase) . $titleSuffix
            : ShareCard::truncateText($title . $titleSuffix, self::MAX_TITLE_LENGTH);
        $description = ShareCard::truncateText(
            'Baca ' . $title . ' ' . $label . ' bahasa Indonesia gratis di ToonAmora.',
            self::MAX_DESCRIPTION_LENGTH
        );
        return [
            'title' => $pageTitle,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'article',
            'jsonld' => null,
            'image' => $shareImage,
            'image_type' => 'image/jpeg',
            'image_width' => ShareCard::WIDTH,
            'image_height' => ShareCard::HEIGHT,
            'image_alt' => 'Sampul ' . $title,
        ];
    }

    private static function normalizeChapterLabel(string $label): string
    {
        $trimmed = trim($label);
        if ($trimmed === '') {
            return '';
        }
        if (strncasecmp($trimmed, 'ch. ', 4) === 0) {
            return 'Chapter ' . trim(substr($trimmed, 4));
        }
        if (preg_match('/^[0-9.]+$/', $trimmed) === 1) {
            return 'Chapter ' . $trimmed;
        }
        return $trimmed;
    }

    private static function chapterMatches(string $url, string $segment): bool
    {
        if ($segment === '') {
            return false;
        }
        $needle = mb_strtolower(trim($segment), 'UTF-8');
        if ($needle === '') {
            return false;
        }
        $trimmed = rtrim($url, '/');
        if ($trimmed === '' || str_contains($segment, '/')) {
            return false;
        }
        $path = explode('?', explode('#', $trimmed, 2)[0], 2)[0];
        $path = rtrim($path, '/');
        foreach ([$path, rawurldecode($path)] as $candidate) {
            $slash = strrpos($candidate, '/');
            $tail = $slash === false ? $candidate : substr($candidate, $slash + 1);
            if (mb_strtolower($tail, 'UTF-8') === $needle) {
                return true;
            }
        }
        return false;
    }

    private static function guessedChapterLabel(string $segment): ?string
    {
        if (preg_match('/(\d+(?:\.\d+)?)\s*$/', $segment, $match) !== 1) {
            return null;
        }
        $number = trim($match[1]);
        return $number === '' ? null : 'Chapter ' . $number;
    }

    private static function chapterLabel(string $raw): string
    {
        $value = trim(rawurldecode($raw));
        if ($value === '') {
            return '';
        }
        if (preg_match('/^chapter[\s_-]*([0-9]+(?:\.[0-9]+)?)$/i', $value, $match)) {
            return 'Chapter ' . $match[1];
        }
        $value = trim((string)preg_replace('/[-_]+/', ' ', $value));
        if ($value === '') {
            return '';
        }
        return mb_convert_case($value, MB_CASE_TITLE, 'UTF-8');
    }

    /** @return array<string,mixed> */
    private static function notFoundMeta(): array
    {
        return [
            'status' => 404,
            'title' => 'Halaman tidak ditemukan — ToonAmora',
            'description' => 'Halaman yang kamu cari tidak tersedia di ToonAmora. Kembali ke beranda atau cari judul manga, manhwa, dan manhua lainnya.',
            'canonical' => null,
            'robots' => 'noindex, follow',
            'type' => 'website',
            'jsonld' => null,
        ];
    }

    /** @return array<string,mixed> */
    private static function pageGraph(
        string $type,
        string $name,
        string $description,
        string $url,
        array $breadcrumbs = [],
        array $extra = []
    ): array {
        $graph = [];
        $page = [
            '@type' => $type,
            '@id' => $url . '#webpage',
            'url' => $url,
            'name' => $name,
            'description' => $description,
            'inLanguage' => 'id-ID',
            'isPartOf' => ['@id' => Config::siteUrl() . '/#website'],
        ];
        if ($breadcrumbs !== []) {
            $page['breadcrumb'] = ['@id' => $url . '#breadcrumb'];
        }
        $graph[] = $page;
        if ($breadcrumbs !== []) {
            $breadcrumb = self::breadcrumb($breadcrumbs);
            $breadcrumb['@id'] = $url . '#breadcrumb';
            $graph[] = $breadcrumb;
        }
        foreach ($extra as $item) {
            if (is_array($item)) {
                $graph[] = $item;
            }
        }
        return [
            '@context' => 'https://schema.org',
            '@graph' => $graph,
        ];
    }

    /** @param array<int,array{0:string,1:string}> $items */
    private static function breadcrumb(array $items): array
    {
        $list = [];
        foreach ($items as $index => [$name, $url]) {
            $list[] = [
                '@type' => 'ListItem',
                'position' => $index + 1,
                'name' => $name,
                'item' => $url,
            ];
        }
        return [
            '@type' => 'BreadcrumbList',
            'itemListElement' => $list,
        ];
    }

    private static function absoluteUrl(string $base, string $url): ?string
    {
        $url = trim($url);
        if ($url === '') {
            return null;
        }
        if (str_starts_with($url, '//')) {
            return 'https:' . $url;
        }
        if (str_starts_with($url, '/')) {
            return $base . $url;
        }
        if (preg_match('~^https?://~i', $url)) {
            return $url;
        }
        return null;
    }

    public static function excerpt(string $text, int $limit = 155): string
    {
        $clean = html_entity_decode(strip_tags($text), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $clean = trim(preg_replace('/\s+/u', ' ', $clean) ?? $clean);
        if ($clean === '') {
            return '';
        }
        if (mb_strlen($clean, 'UTF-8') <= $limit) {
            return $clean;
        }
        $cut = mb_substr($clean, 0, $limit - 1, 'UTF-8');
        $space = mb_strrpos($cut, ' ', 0, 'UTF-8');
        if ($space !== false && $space > (int)($limit * 0.6)) {
            $cut = mb_substr($cut, 0, $space, 'UTF-8');
        }
        return rtrim($cut, " \t\n\r\0\x0B.,;:—-") . '…';
    }

    public static function inject(string $html, array $meta): string
    {
        $title = trim((string)($meta['title'] ?? ''));
        if ($title === '') {
            $title = self::DEFAULT_TITLE;
        }
        $description = trim((string)($meta['description'] ?? ''));
        if ($description === '') {
            $description = self::DEFAULT_DESCRIPTION;
        }
        $robots = trim((string)($meta['robots'] ?? self::DEFAULT_ROBOTS));
        if ($robots === '') {
            $robots = self::DEFAULT_ROBOTS;
        }
        $type = trim((string)($meta['type'] ?? 'website'));
        if ($type === '') {
            $type = 'website';
        }
        $canonical = isset($meta['canonical']) && is_string($meta['canonical']) && $meta['canonical'] !== ''
            ? $meta['canonical']
            : null;
        $esc = static fn(string $value): string => htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');

        if (preg_match('~<title>.*?</title>~is', $html)) {
            $html = preg_replace_callback(
                '~<title>.*?</title>~is',
                static fn(): string => '<title>' . $esc($title) . '</title>',
                $html,
                1
            ) ?? $html;
        } else {
            $html = self::beforeHead($html, '<title>' . $esc($title) . '</title>');
        }

        $html = self::upsertMeta($html, 'name', 'description', $description);
        $html = self::upsertMeta($html, 'name', 'robots', $robots);
        $html = self::upsertMeta($html, 'property', 'og:title', $title);
        $html = self::upsertMeta($html, 'property', 'og:description', $description);
        $html = self::upsertMeta($html, 'property', 'og:type', $type);
        if ($canonical !== null) {
            $html = self::upsertMeta($html, 'property', 'og:url', $canonical);
        } else {
            $html = self::removeMeta($html, 'property', 'og:url');
        }
        $html = self::upsertMeta($html, 'name', 'twitter:title', $title);
        $html = self::upsertMeta($html, 'name', 'twitter:description', $description);
        $html = self::upsertCanonical($html, $canonical);

        $image = isset($meta['image']) && is_string($meta['image']) ? trim($meta['image']) : '';
        $defaultImage = Config::siteUrl() . '/toonamora-share-v5.jpg';
        if ($image === '') {
            $image = $defaultImage;
            $imageAlt = 'ToonAmora, aplikasi baca manga, manhwa, dan manhua bahasa Indonesia.';
        } else {
            $imageAlt = trim((string)($meta['image_alt'] ?? ''));
            if ($imageAlt === '') {
                $imageAlt = $title;
            }
        }
        $imageType = trim((string)($meta['image_type'] ?? ''));
        if ($imageType === '') {
            $imageType = 'image/jpeg';
        }
        $imageWidth = trim((string)($meta['image_width'] ?? ''));
        if ($imageWidth === '') {
            $imageWidth = (string)ShareCard::WIDTH;
        }
        $imageHeight = trim((string)($meta['image_height'] ?? ''));
        if ($imageHeight === '') {
            $imageHeight = (string)ShareCard::HEIGHT;
        }
        $html = self::upsertMeta($html, 'property', 'og:image', $image);
        $html = self::upsertMeta($html, 'property', 'og:image:type', $imageType);
        $html = self::upsertMeta($html, 'property', 'og:image:width', $imageWidth);
        $html = self::upsertMeta($html, 'property', 'og:image:height', $imageHeight);
        $html = self::upsertMeta($html, 'property', 'og:image:alt', $imageAlt);
        $html = self::upsertMeta($html, 'name', 'twitter:card', 'summary_large_image');
        $html = self::upsertMeta($html, 'name', 'twitter:image', $image);

        $jsonLd = $meta['jsonld'] ?? null;
        $html = preg_replace('~<script\b[^>]*\bid=(["\'])route-jsonld\1[^>]*>.*?</script>\s*~is', '', $html) ?? $html;
        if (is_array($jsonLd)) {
            $encoded = json_encode(
                $jsonLd,
                JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_HEX_TAG | JSON_HEX_AMP
            );
            if (is_string($encoded)) {
                $html = self::beforeHead($html, '<script type="application/ld+json" id="route-jsonld">' . $encoded . '</script>');
            }
        }

        $heading = trim((string)($meta['heading'] ?? ''));
        if ($heading === '') {
            $heading = $title;
        }
        $shell = self::staticShell($heading, $description, (string)($meta['boot_shell'] ?? 'page'));
        $html = preg_replace_callback(
            '~<div\s+id=(["\'])root\1\s*>\s*</div>~i',
            static fn(array $match): string => '<div id="root">' . $shell . '</div>',
            $html,
            1
        ) ?? $html;
        return $html;
    }

    private static function staticShell(string $heading, string $description, string $variant = 'page'): string
    {
        $esc = static fn(string $value): string => htmlspecialchars(
            $value,
            ENT_QUOTES | ENT_SUBSTITUTE,
            'UTF-8'
        );
        $links = [
            ['Beranda', '/'],
            ['Pustaka', '/pustaka'],
            ['Cari', '/cari'],
            ['Unduh aplikasi', '/download'],
            ['Kebijakan Privasi', '/privasi'],
            ['Ketentuan Layanan', '/ketentuan'],
            ['Tentang', '/tentang'],
            ['Kontak', '/kontak'],
        ];
        $nav = [];
        foreach ($links as [$label, $href]) {
            $nav[] = '<a href="' . $esc($href) . '">' . $esc($label) . '</a>';
        }
        $loader = match ($variant) {
            'detail' => self::detailBootShell(),
            'search' => self::searchBootShell(false),
            'search-results' => self::searchBootShell(true),
            'bookmark' => self::bookmarkBootShell(),
            'settings' => self::settingsBootShell(),
            default => self::pageBootShell(),
        };
        $seo = '<div style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">'
            . '<p>ToonAmora</p>'
            . '<h1>' . $esc($heading) . '</h1>'
            . '<p>' . $esc($description) . '</p>'
            . '<nav aria-label="Navigasi utama">' . implode('', $nav) . '</nav>'
            . '</div>';
        return $loader . $seo;
    }

    private static function bootShellFrame(string $content): string
    {
        return '<div class="app desktop-shell pt-[51px] sm:pt-[61px] md:pt-[65px] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0" aria-busy="true" data-boot-shell="1">'
            . $content
            . '</div>';
    }

    private static function pageBootShell(): string
    {
        $cards = str_repeat(
            '<div class="page-skeleton-card">'
                . '<div class="page-skeleton-cover skeleton-shimmer"></div>'
                . '<span class="skeleton-shimmer"></span>'
                . '<span class="skeleton-shimmer"></span>'
                . '</div>',
            6
        );
        return self::bootShellFrame(
            '<main class="page-skeleton">'
            . '<span class="sr-only">Memuat halaman</span>'
            . '<div aria-hidden="true">'
            . '<div class="page-skeleton-hero skeleton-shimmer"></div>'
            . '<div class="page-skeleton-section">'
            . '<div class="page-skeleton-head"><span class="skeleton-shimmer"></span><span class="skeleton-shimmer"></span></div>'
            . '<div class="page-skeleton-grid">' . $cards . '</div>'
            . '</div></div></main>'
        );
    }

    private static function detailBootShell(): string
    {
        $metaItems = str_repeat(
            '<div class="detail-meta-item">'
                . '<div class="skeleton-shimmer h-2 w-14"></div>'
                . '<div class="skeleton-shimmer mt-2 h-3 w-24"></div>'
                . '</div>',
            4
        );
        $chapters = str_repeat('<div class="skeleton-shimmer h-14"></div>', 8);
        return self::bootShellFrame(
            '<main class="detail-main" aria-busy="true">'
            . '<span class="sr-only">Memuat detail judul</span>'
            . '<div class="detail-topbar">'
            . '<div class="skeleton-shimmer h-9 w-9"></div>'
            . '<div class="skeleton-shimmer hidden h-3 w-32 sm:block"></div>'
            . '</div>'
            . '<div class="detail-hero">'
            . '<div class="detail-aside">'
            . '<div class="detail-cover skeleton-shimmer"></div>'
            . '<div class="detail-actions">'
            . '<div class="skeleton-shimmer h-10 w-full"></div>'
            . '<div class="skeleton-shimmer h-10 w-full"></div>'
            . '</div></div>'
            . '<div class="detail-content">'
            . '<div class="skeleton-shimmer h-2.5 w-24"></div>'
            . '<div class="skeleton-shimmer mt-4 h-12 w-4/5"></div>'
            . '<div class="skeleton-shimmer mt-3 h-12 w-3/5"></div>'
            . '<div class="mt-5 flex gap-2">'
            . '<div class="skeleton-shimmer h-5 w-16"></div>'
            . '<div class="skeleton-shimmer h-5 w-20"></div>'
            . '<div class="skeleton-shimmer h-5 w-14"></div>'
            . '</div>'
            . '<div class="skeleton-shimmer mt-7 h-3 w-full"></div>'
            . '<div class="skeleton-shimmer mt-2 h-3 w-11/12"></div>'
            . '<div class="skeleton-shimmer mt-2 h-3 w-9/12"></div>'
            . '<div class="detail-meta mt-7">' . $metaItems . '</div>'
            . '</div></div>'
            . '<div class="detail-section detail-chapter-panel">'
            . '<div class="skeleton-shimmer h-6 w-40"></div>'
            . '<div class="chapter-grid mt-5">' . $chapters . '</div>'
            . '</div></main>'
        );
    }

    private static function mangaTileSkeleton(string $variant = 'rail'): string
    {
        $lines = match ($variant) {
            'grid' => ['skeleton-shimmer h-3 w-11/12', 'skeleton-shimmer mt-1.5 h-2.5 w-8/12'],
            'compact' => ['skeleton-shimmer h-3 w-10/12', 'skeleton-shimmer mt-1.5 h-3 w-6/12'],
            'minimal' => ['skeleton-shimmer h-3 w-10/12'],
            'search' => [
                'skeleton-shimmer h-3 w-full',
                'skeleton-shimmer mt-1.5 h-3 w-8/12',
                'skeleton-shimmer mt-3 h-4 w-full',
            ],
            default => ['skeleton-shimmer h-3 w-11/12', 'skeleton-shimmer mt-1.5 h-2.5 w-6/12'],
        };
        $body = '';
        foreach ($lines as $line) {
            $body .= '<div class="' . $line . '"></div>';
        }
        return '<div class="manga-tile" aria-hidden="true">'
            . '<div class="manga-tile-cover skeleton-shimmer"></div>'
            . '<div class="manga-tile-body">' . $body . '</div>'
            . '</div>';
    }

    private static function genreCardSkeleton(): string
    {
        return '<div class="genre-card genre-card--tile genre-card--skeleton" aria-hidden="true">'
            . '<div class="h-3 w-20 rounded skeleton-shimmer"></div>'
            . '<div class="h-2.5 w-8 rounded skeleton-shimmer"></div>'
            . '</div>';
    }

    private static function searchBootShell(bool $hasQuery): string
    {
        $label = $hasQuery ? 'Memuat hasil pencarian' : 'Memuat halaman pencarian';
        return self::bootShellFrame(
            '<main class="search-main" aria-busy="true">'
            . '<span class="sr-only">' . $label . '</span>'
            . '<div class="search-page-form mb-8" aria-hidden="true">'
            . '<div class="search-line search-line-skeleton">'
            . '<span class="skeleton-shimmer"></span>'
            . '<span class="skeleton-shimmer"></span>'
            . '</div></div>'
            . ($hasQuery ? self::searchResultsBootSkeleton() : self::searchDiscoveryBootSkeleton())
            . '</main>'
        );
    }

    private static function searchResultsBootSkeleton(): string
    {
        return '<div class="mb-12" aria-hidden="true">'
            . '<div class="section-head">'
            . '<div>'
            . '<div class="skeleton-shimmer h-3 w-24 rounded"></div>'
            . '<div class="skeleton-shimmer mt-2 h-7 w-48 rounded"></div>'
            . '</div>'
            . '<div class="skeleton-shimmer h-4 w-20 rounded"></div>'
            . '</div>'
            . '<div class="manga-grid">'
            . str_repeat(self::mangaTileSkeleton('search'), 9)
            . '</div>'
            . '</div>';
    }

    private static function searchDiscoveryBootSkeleton(): string
    {
        $compact = str_repeat(self::mangaTileSkeleton('compact'), 6);
        $genres = str_repeat(self::genreCardSkeleton(), 8);
        $minimal = str_repeat(self::mangaTileSkeleton('minimal'), 6);
        $section = '<div>'
            . '<div class="section-head">'
            . '<div class="skeleton-shimmer route-skeleton-heading is-mid"></div>'
            . '<div class="skeleton-shimmer route-skeleton-meta is-short"></div>'
            . '</div>'
            . '<div class="manga-rail">' . $minimal . '</div>'
            . '</div>';
        return '<div class="mb-12 space-y-6" aria-hidden="true">'
            . '<div class="mb-2">'
            . '<div class="section-head">'
            . '<div class="skeleton-shimmer route-skeleton-heading"></div>'
            . '<div class="skeleton-shimmer route-skeleton-meta"></div>'
            . '</div>'
            . '<div class="manga-rail">' . $compact . '</div>'
            . '</div>'
            . '<div class="mb-2">'
            . '<div class="section-head">'
            . '<div class="skeleton-shimmer route-skeleton-heading is-short"></div>'
            . '</div>'
            . '<div class="genre-index">' . $genres . '</div>'
            . '</div>'
            . $section . $section
            . '</div>';
    }

    private static function bookmarkBootShell(): string
    {
        $tabs = str_repeat('<span class="skeleton-shimmer"></span>', 4);
        $tiles = str_repeat(self::mangaTileSkeleton('grid'), 12);
        return self::bootShellFrame(
            '<main class="bookmark-main bookmark-loading" aria-busy="true">'
            . '<span class="sr-only">Memuat koleksi</span>'
            . '<div class="mb-6" aria-hidden="true">'
            . '<div class="segmented bookmark-segmented-skeleton">' . $tabs . '</div>'
            . '</div>'
            . '<div class="manga-grid" aria-hidden="true">' . $tiles . '</div>'
            . '</main>'
        );
    }

    private static function settingsBootShell(): string
    {
        $navRow = '<div class="settings-loading-nav-row">'
            . '<div class="skeleton-shimmer settings-loading-nav-icon"></div>'
            . '<div class="skeleton-shimmer settings-loading-line"></div>'
            . '</div>';
        $navGroups = '';
        foreach ([3, 1, 1] as $count) {
            $navGroups .= '<div class="settings-loading-group">'
                . '<div class="skeleton-shimmer settings-loading-label"></div>'
                . '<div class="settings-loading-nav">' . str_repeat($navRow, $count) . '</div>'
                . '</div>';
        }
        $panelRows = '';
        for ($i = 0; $i < 5; $i++) {
            $panelRows .= '<div class="settings-loading-row">'
                . '<div class="settings-loading-row-copy">'
                . '<div class="skeleton-shimmer settings-loading-line is-strong"></div>'
                . '<div class="skeleton-shimmer settings-loading-line is-muted"></div>'
                . '</div>'
                . '<div class="skeleton-shimmer settings-loading-control"></div>'
                . '</div>';
        }
        $desktop = '<main class="settings-desktop-main settings-loading" aria-busy="true">'
            . '<span class="sr-only">Memuat pengaturan</span>'
            . '<div class="settings-loading-layout" aria-hidden="true">'
            . '<aside class="settings-loading-side">'
            . '<div class="settings-loading-group">'
            . '<div class="skeleton-shimmer settings-loading-label"></div>'
            . '<div class="settings-loading-account">'
            . '<div class="skeleton-shimmer settings-loading-avatar"></div>'
            . '<div class="settings-loading-account-copy">'
            . '<div class="skeleton-shimmer settings-loading-line is-strong"></div>'
            . '<div class="skeleton-shimmer settings-loading-line is-muted"></div>'
            . '</div></div></div>'
            . $navGroups
            . '</aside>'
            . '<section class="settings-loading-panel">'
            . '<div class="settings-loading-panel-head">'
            . '<div class="skeleton-shimmer settings-loading-kicker"></div>'
            . '<div class="skeleton-shimmer settings-loading-title"></div>'
            . '<div class="skeleton-shimmer settings-loading-desc"></div>'
            . '<div class="skeleton-shimmer settings-loading-desc is-short"></div>'
            . '</div>'
            . '<div class="settings-loading-body">' . $panelRows . '</div>'
            . '</section></div></main>';

        $mobileRow = '<div class="settings-loading-mobile-row">'
            . '<div class="skeleton-shimmer settings-loading-avatar"></div>'
            . '<div class="settings-loading-row-copy">'
            . '<div class="skeleton-shimmer settings-loading-line is-strong"></div>'
            . '<div class="skeleton-shimmer settings-loading-line is-muted"></div>'
            . '</div>'
            . '<div class="skeleton-shimmer settings-loading-mobile-chevron"></div>'
            . '</div>';
        $mobileGroups = '<div class="settings-loading-mobile-group">'
            . '<div class="skeleton-shimmer settings-loading-label"></div>'
            . $mobileRow
            . '</div>';
        foreach ([3, 1, 1] as $count) {
            $mobileGroups .= '<div class="settings-loading-mobile-group">'
                . '<div class="skeleton-shimmer settings-loading-label"></div>'
                . str_repeat($mobileRow, $count)
                . '</div>';
        }
        $mobile = '<div class="settings-mobile-loading" aria-busy="true">'
            . '<span class="sr-only">Memuat pengaturan</span>'
            . '<div class="settings-loading-mobile-inner" aria-hidden="true">'
            . '<div class="settings-loading-mobile-head">'
            . '<div class="skeleton-shimmer settings-loading-kicker"></div>'
            . '<div class="skeleton-shimmer settings-loading-mobile-title"></div>'
            . '</div>'
            . $mobileGroups
            . '</div></div>';

        return self::bootShellFrame($desktop . $mobile);
    }

    private static function upsertMeta(string $html, string $attr, string $key, string $content): string
    {
        $escaped = htmlspecialchars($content, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
        $tag = '<meta ' . $attr . '="' . $key . '" content="' . $escaped . '" />';
        $pattern = '~<meta\b[^>]*\b' . preg_quote($attr, '~') . '\s*=\s*(["\'])' . preg_quote($key, '~') . '\1[^>]*>\s*~i';
        if (preg_match($pattern, $html)) {
            return preg_replace_callback($pattern, static fn(): string => $tag, $html, 1) ?? $html;
        }
        return self::beforeHead($html, $tag);
    }

    private static function removeMeta(string $html, string $attr, string $key): string
    {
        $pattern = '~<meta\b[^>]*\b' . preg_quote($attr, '~') . '\s*=\s*(["\'])' . preg_quote($key, '~') . '\1[^>]*>\s*~i';
        return preg_replace($pattern, '', $html) ?? $html;
    }

    private static function upsertCanonical(string $html, ?string $canonical): string
    {
        $pattern = '~<link\b[^>]*\brel\s*=\s*(["\'])canonical\1[^>]*>\s*~i';
        if ($canonical === null) {
            return preg_replace($pattern, '', $html) ?? $html;
        }
        $tag = '<link rel="canonical" href="' . htmlspecialchars($canonical, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8') . '" />';
        if (preg_match($pattern, $html)) {
            return preg_replace_callback($pattern, static fn(): string => $tag, $html, 1) ?? $html;
        }
        return self::beforeHead($html, $tag);
    }

    private static function beforeHead(string $html, string $tag): string
    {
        $pos = stripos($html, '</head>');
        if ($pos === false) {
            return $html . $tag;
        }
        return substr($html, 0, $pos) . '    ' . $tag . "\n  " . substr($html, $pos);
    }
}
