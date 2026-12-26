<?php
declare(strict_types=1);

final class Seo
{
    public const DEFAULT_TITLE = 'ToonAmora — Baca Manga, Manhwa, Manhua Indonesia';
    public const DEFAULT_DESCRIPTION = 'Baca manga, manhwa, dan manhua bahasa Indonesia gratis di ToonAmora. Jelajahi katalog lengkap, update chapter terbaru, tanpa akun, langsung dari HP.';
    public const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large';

    private const TYPE_LABELS = [
        'manga' => 'Manga',
        'manhwa' => 'Manhwa',
        'manhua' => 'Manhua',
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
        $titleLower = mb_strtolower($title, 'UTF-8');
        foreach (($selection['members'] ?? []) as $member) {
            $memberTitle = trim((string)($member['title'] ?? ''));
            if ($memberTitle === '' || mb_strtolower($memberTitle, 'UTF-8') === $titleLower) {
                continue;
            }
            $alternateTitles[$memberTitle] = true;
        }
        $alternateTitles = array_keys($alternateTitles);
        usort($alternateTitles, static fn(string $a, string $b): int => mb_strlen($a, 'UTF-8') <=> mb_strlen($b, 'UTF-8'));
        $synopsis = ShareCard::decodeText((string)($row['desc'] ?? ''));
        $description = ShareCard::truncateText($synopsis, 165);
        if ($description === '') {
            $description = 'Baca ' . $title . ' bahasa Indonesia gratis di ToonAmora.';
        }
        if ($alternateTitles !== []) {
            $altList = implode(', ', array_slice($alternateTitles, 0, 3));
            $suffix = ' Judul alternatif: ' . $altList . '.';
            if (
                mb_stripos($description, $alternateTitles[0], 0, 'UTF-8') === false
                && mb_strlen($description . $suffix, 'UTF-8') <= 240
            ) {
                $description .= $suffix;
            }
        }
        $typeLabel = Aliases::typeLabel(Aliases::typeFromRow($row));
        $displayTitle = $title;
        if ($alternateTitles !== []) {
            $candidate = $title . ' (' . $alternateTitles[0] . ')';
            if (mb_strlen($candidate, 'UTF-8') <= 75) {
                $displayTitle = $candidate;
            }
        }
        $pageTitle = $displayTitle . ' — Baca ' . $typeLabel . ' di ToonAmora';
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
        $segments = explode('/', trim(substr($rawPath, 6), '/'));
        $chapterSegment = rawurldecode((string)($segments[1] ?? ''));
        $chapterLabel = self::chapterLabel($chapterSegment);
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
        $canonical = $base . '/read/' . rawurlencode($canonicalSlug !== '' ? $canonicalSlug : $slug)
            . '/' . rawurlencode($chapterSegment);
        $sourceQuery = Aliases::sourceQuery(
            (string)($selection['source'] ?? ''),
            (string)($selection['primary_source'] ?? '')
        );
        if ($sourceQuery !== []) {
            $canonical .= '?sumber=' . rawurlencode((string)$sourceQuery['sumber']);
        }
        if ($title !== '' && $chapterSegment !== '') {
            $label = null;
            $matched = null;
            $chapters = is_array($row) ? Models::decodeChapters((string)($row['chapters'] ?? '')) : [];
            foreach ($chapters as $chapter) {
                if (
                    is_array($chapter)
                    && self::chapterMatches((string)($chapter['url'] ?? ''), $chapterSegment)
                ) {
                    $matched = $chapter;
                    break;
                }
            }
            if ($matched !== null) {
                $normalized = self::normalizeChapterLabel(
                    ShareCard::decodeText((string)($matched['label'] ?? ''))
                );
                if ($normalized !== '') {
                    $label = $normalized;
                }
            }
            if ($label === null) {
                $label = self::guessedChapterLabel($chapterSegment);
            }
            $shareImage = $base . '/api/share_image?slug=' . rawurlencode($canonicalSlug !== '' ? $canonicalSlug : $slug) . '&v=2';
            if ($sourceQuery !== []) {
                $shareImage .= '&sumber=' . rawurlencode((string)$sourceQuery['sumber']);
            }
            if ($label !== null) {
                $pageTitle = $title . ' ' . $label . ' — ToonAmora';
                $description = 'Baca ' . $title . ' ' . $label . ' bahasa Indonesia gratis di ToonAmora.';
                $shareImage .= '&chapter=' . rawurlencode($label);
            } else {
                $pageTitle = $title . ' — Baca Chapter di ToonAmora';
                $description = 'Baca chapter ' . $title . ' bahasa Indonesia gratis di ToonAmora.';
            }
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
        if ($title !== '') {
            $pageTitle = $chapterLabel !== ''
                ? 'Baca ' . $title . ' ' . $chapterLabel . ' — ToonAmora'
                : 'Baca ' . $title . ' — ToonAmora';
            $description = $chapterLabel !== ''
                ? 'Baca ' . $chapterLabel . ' dari ' . $title . ' bahasa Indonesia di ToonAmora. Pengalaman baca cepat, nyaman, dan bisa dilanjutkan kapan saja.'
                : 'Baca chapter ' . $title . ' bahasa Indonesia di ToonAmora. Pengalaman baca cepat, nyaman, dan bisa dilanjutkan kapan saja.';
        } else {
            $pageTitle = 'Baca Chapter — ToonAmora';
            $description = 'Baca chapter manga, manhwa, dan manhua bahasa Indonesia di ToonAmora.';
        }
        return [
            'title' => $pageTitle,
            'description' => $description,
            'canonical' => $canonical,
            'robots' => self::DEFAULT_ROBOTS,
            'type' => 'article',
            'jsonld' => null,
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
        $trimmed = rtrim($url, '/');
        if ($trimmed === $segment || str_ends_with($trimmed, '/' . $segment)) {
            return true;
        }
        $decoded = rawurldecode($trimmed);
        return $decoded === $segment || str_ends_with($decoded, '/' . $segment);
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
        if ($image !== '') {
            $imageAlt = trim((string)($meta['image_alt'] ?? ''));
            if ($imageAlt === '') {
                $imageAlt = $title;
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
        }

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
        return $html;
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
