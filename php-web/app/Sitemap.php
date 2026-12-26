<?php
declare(strict_types=1);

final class Sitemap
{
    public const CHUNK_SIZE = 5000;
    public const CHAPTER_CHUNK_SIZE = 50000;
    private const CACHE_TTL = 3600;
    private const CACHE_VERSION = 'v5';
    private const PAGES_LASTMOD = '2026-12-26';

    public static function handle(string $part): void
    {
        $part = trim($part);
        if ($part === '' || $part === 'index') {
            self::send(self::cached('index', static fn(): string => self::buildIndex()));
            return;
        }
        if ($part === 'pages') {
            self::send(self::cached('pages', static fn(): string => self::buildPages()));
            return;
        }
        if (preg_match('/^chapter-([1-9][0-9]{0,5})$/', $part, $match)) {
            $chunk = (int)$match[1];
            try {
                $count = self::totalChapters();
            } catch (Throwable $e) {
                $stale = self::readCache('chapter-' . $chunk, true, true);
                if ($stale !== null) {
                    self::send($stale);
                    return;
                }
                throw $e;
            }
            $maxChunk = $count > 0 ? (int)ceil($count / self::CHAPTER_CHUNK_SIZE) : 0;
            if ($chunk > $maxChunk) {
                self::notFound();
                return;
            }
            self::send(self::cached(
                'chapter-' . $chunk,
                static fn(): string => self::buildChapterChunk($chunk),
                true
            ));
            return;
        }
        // Nama lama sebelum chunk mencakup manga, manhwa, dan manhua.
        if (preg_match('/^manga-([1-9][0-9]{0,5})$/', $part, $match)) {
            $chunk = (int)$match[1];
            header('Location: /sitemap-katalog-' . $chunk . '.xml', true, 301);
            return;
        }
        if (preg_match('/^katalog-([1-9][0-9]{0,5})$/', $part, $match)) {
            $chunk = (int)$match[1];
            try {
                $count = self::totalTitles();
            } catch (Throwable $e) {
                $stale = self::readCache('katalog-' . $chunk, true);
                if ($stale !== null) {
                    self::send($stale);
                    return;
                }
                throw $e;
            }
            $maxChunk = $count > 0 ? (int)ceil($count / self::CHUNK_SIZE) : 0;
            if ($chunk > $maxChunk) {
                self::notFound();
                return;
            }
            self::send(self::cached('katalog-' . $chunk, static fn(): string => self::buildCatalogChunk($chunk)));
            return;
        }
        self::notFound();
    }

    private static function totalTitles(): int
    {
        return (int)Db::value(
            'SELECT COUNT(*) FROM web_manga_detail m
             WHERE m.slug IS NOT NULL AND m.slug <> \'\'
               AND ' . Aliases::canonicalCondition('m'),
            [],
            0
        );
    }

    private static function totalChapters(): int
    {
        $total = 0;
        foreach (self::chapterManifest() as $entry) {
            $total += (int)$entry['count'];
        }
        return $total;
    }

    /** @return array<int,array{slug:string,count:int}> */
    private static function chapterManifest(): array
    {
        $path = self::cachePath('chapter-manifest', 'json');
        $cached = self::readManifest($path, false);
        if ($cached !== null) {
            return $cached;
        }
        $sql = 'SELECT m.slug,
                       COALESCE(JSON_LENGTH(m.chapters, \'$.c\'), JSON_LENGTH(m.chapters), 0) AS chapter_count
                FROM web_manga_detail m
                WHERE m.slug IS NOT NULL AND m.slug <> \'\'
                  AND ' . Aliases::canonicalCondition('m') . '
                ORDER BY m.slug';
        try {
            $rows = Db::all($sql);
            $manifest = [];
            foreach ($rows as $row) {
                $slug = (string)($row['slug'] ?? '');
                $count = max(0, (int)($row['chapter_count'] ?? 0));
                if ($slug !== '' && $count > 0) {
                    $manifest[] = ['slug' => $slug, 'count' => $count];
                }
            }
            self::writeManifest($path, $manifest);
            return $manifest;
        } catch (Throwable $e) {
            $stale = self::readManifest($path, true);
            if ($stale !== null) {
                return $stale;
            }
            throw $e;
        }
    }

    /** @return array<int,array{slug:string,count:int}>|null */
    private static function readManifest(string $path, bool $ignoreTtl): ?array
    {
        if (!is_file($path)) {
            return null;
        }
        if (!$ignoreTtl && time() - (int)@filemtime($path) >= self::CACHE_TTL) {
            return null;
        }
        $raw = @file_get_contents($path);
        if (!is_string($raw) || $raw === '') {
            return null;
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            return null;
        }
        $manifest = [];
        foreach ($decoded as $entry) {
            if (!is_array($entry)) {
                return null;
            }
            $slug = (string)($entry['slug'] ?? '');
            $count = max(0, (int)($entry['count'] ?? 0));
            if ($slug !== '' && $count > 0) {
                $manifest[] = ['slug' => $slug, 'count' => $count];
            }
        }
        return $manifest;
    }

    /** @param array<int,array{slug:string,count:int}> $manifest */
    private static function writeManifest(string $path, array $manifest): void
    {
        $dir = dirname($path);
        if (!Config::ensureDir($dir)) {
            return;
        }
        $tmp = $path . '.tmp-' . getmypid() . '-' . bin2hex(random_bytes(4));
        if (@file_put_contents($tmp, Util::jsonEncode($manifest), LOCK_EX) === false) {
            @unlink($tmp);
            return;
        }
        if (!@rename($tmp, $path)) {
            @unlink($tmp);
        }
    }

    private static function buildIndex(): string
    {
        $base = Config::siteUrl() . '/';
        $out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
        $out .= "<sitemapindex xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
        $out .= '  <sitemap><loc>' . self::xml($base . 'sitemap-pages.xml') . '</loc></sitemap>' . "\n";
        $count = self::totalTitles();
        $chunks = $count > 0 ? (int)ceil($count / self::CHUNK_SIZE) : 0;
        for ($chunk = 1; $chunk <= $chunks; $chunk++) {
            $out .= '  <sitemap><loc>' . self::xml($base . 'sitemap-katalog-' . $chunk . '.xml') . '</loc></sitemap>' . "\n";
        }
        $chapterCount = self::totalChapters();
        $chapterChunks = $chapterCount > 0 ? (int)ceil($chapterCount / self::CHAPTER_CHUNK_SIZE) : 0;
        for ($chunk = 1; $chunk <= $chapterChunks; $chunk++) {
            $out .= '  <sitemap><loc>' . self::xml($base . 'sitemap-chapter-' . $chunk . '.xml') . '</loc></sitemap>' . "\n";
        }
        $out .= "</sitemapindex>\n";
        return $out;
    }

    private static function buildPages(): string
    {
        $base = Config::siteUrl();
        $paths = [
            '',
            'pustaka',
            'pustaka?tipe=manga',
            'pustaka?tipe=manhwa',
            'pustaka?tipe=manhua',
            'download',
            'cari',
            'privasi',
            'ketentuan',
            'tentang',
            'kontak',
        ];
        $out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
        $out .= "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
        foreach ($paths as $path) {
            $out .= '  <url><loc>' . self::xml($base . '/' . $path) . '</loc>'
                . '<lastmod>' . self::PAGES_LASTMOD . '</lastmod></url>' . "\n";
        }
        $out .= "</urlset>\n";
        return $out;
    }

    private static function buildCatalogChunk(int $chunk): string
    {
        $base = Config::siteUrl();
        $offset = ($chunk - 1) * self::CHUNK_SIZE;
        $limit = self::CHUNK_SIZE;
        $rows = Db::all(
            'SELECT m.slug, m.manga_type, m.metadata, CAST(m.cached_at AS CHAR) AS cached_at
             FROM web_manga_detail m
             WHERE m.slug IS NOT NULL AND m.slug <> \'\'
               AND ' . Aliases::canonicalCondition('m') . '
             ORDER BY m.slug LIMIT ' . $limit . ' OFFSET ' . $offset
        );
        $out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
        $out .= "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
        foreach ($rows as $row) {
            $slug = (string)($row['slug'] ?? '');
            if ($slug === '') {
                continue;
            }
            $type = Aliases::routeTypeForSlug($slug, $row);
            $out .= '  <url><loc>' . self::xml($base . '/' . $type . '/' . rawurlencode($slug)) . '</loc>';
            $lastmod = substr((string)($row['cached_at'] ?? ''), 0, 10);
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $lastmod) && $lastmod !== '0000-00-00') {
                $out .= '<lastmod>' . $lastmod . '</lastmod>';
            }
            $out .= '</url>' . "\n";
        }
        $out .= "</urlset>\n";
        return $out;
    }

    private static function buildChapterChunk(int $chunk): string
    {
        $manifest = self::chapterManifest();
        $start = ($chunk - 1) * self::CHAPTER_CHUNK_SIZE;
        $end = $start + self::CHAPTER_CHUNK_SIZE;
        $cursor = 0;
        $slices = [];
        $firstSlug = null;
        $lastSlug = null;
        foreach ($manifest as $entry) {
            $count = (int)$entry['count'];
            $next = $cursor + $count;
            if ($next <= $start) {
                $cursor = $next;
                continue;
            }
            if ($cursor >= $end) {
                break;
            }
            $skip = max(0, $start - $cursor);
            $take = min($next, $end) - max($cursor, $start);
            if ($take > 0) {
                $slug = (string)$entry['slug'];
                $slices[] = ['slug' => $slug, 'skip' => $skip, 'take' => $take];
                if ($firstSlug === null) {
                    $firstSlug = $slug;
                }
                $lastSlug = $slug;
            }
            $cursor = $next;
        }

        $out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
        $out .= "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
        if ($slices !== [] && $firstSlug !== null && $lastSlug !== null) {
            $rows = Db::all(
                'SELECT m.slug, m.chapters FROM web_manga_detail m
                 WHERE m.slug >= ? AND m.slug <= ?
                   AND ' . Aliases::canonicalCondition('m') . '
                 ORDER BY m.slug',
                [$firstSlug, $lastSlug]
            );
            $chaptersBySlug = [];
            foreach ($rows as $row) {
                $chaptersBySlug[(string)($row['slug'] ?? '')] = (string)($row['chapters'] ?? '');
            }
            $base = Config::siteUrl();
            foreach ($slices as $slice) {
                $chapters = Models::decodeChapters($chaptersBySlug[$slice['slug']] ?? '');
                $selected = array_slice($chapters, (int)$slice['skip'], (int)$slice['take']);
                foreach ($selected as $chapter) {
                    $segment = self::chapterSegment((string)($chapter['url'] ?? ''));
                    if ($segment === '') {
                        continue;
                    }
                    $url = $base . '/read/' . rawurlencode((string)$slice['slug'])
                        . '/' . rawurlencode($segment);
                    $out .= '  <url><loc>' . self::xml($url) . '</loc>';
                    $lastmod = self::chapterLastmod((string)($chapter['date'] ?? ''));
                    if ($lastmod !== '') {
                        $out .= '<lastmod>' . $lastmod . '</lastmod>';
                    }
                    $out .= '</url>' . "\n";
                }
            }
        }
        $out .= "</urlset>\n";
        return $out;
    }

    private static function chapterSegment(string $url): string
    {
        $trimmed = trim($url);
        if ($trimmed === '') {
            return '';
        }
        $clean = explode('#', explode('?', $trimmed, 2)[0], 2)[0];
        $clean = rtrim($clean, '/');
        $parts = explode('/', $clean);
        return (string)end($parts);
    }

    private static function chapterLastmod(string $date): string
    {
        $date = trim($date);
        if (preg_match('~^(\d{2})/(\d{2})/(\d{4})$~', $date, $match) === 1
            && checkdate((int)$match[2], (int)$match[1], (int)$match[3])
        ) {
            return $match[3] . '-' . $match[2] . '-' . $match[1];
        }
        if (preg_match('~^(\d{4})-(\d{2})-(\d{2})$~', $date, $match) === 1
            && checkdate((int)$match[2], (int)$match[3], (int)$match[1])
        ) {
            return $date;
        }
        return '';
    }

    private static function cachePath(string $key, string $ext = 'xml', bool $gzip = false): string
    {
        return Config::storageDir(
            'cache/sitemaps/' . self::CACHE_VERSION . '-' . $key . '.' . $ext . ($gzip ? '.gz' : '')
        );
    }

    private static function readCache(string $key, bool $ignoreTtl = false, bool $compress = false): ?string
    {
        $path = self::cachePath($key, 'xml', $compress);
        if (!is_file($path) && $compress) {
            $path = self::cachePath($key);
        }
        if (!is_file($path)) {
            return null;
        }
        if (!$ignoreTtl && time() - (int)@filemtime($path) >= self::CACHE_TTL) {
            return null;
        }
        $data = @file_get_contents($path);
        if (!is_string($data) || $data === '') {
            return null;
        }
        if (str_ends_with($path, '.gz')) {
            $decoded = @gzdecode($data);
            return is_string($decoded) && $decoded !== '' ? $decoded : null;
        }
        return $data;
    }

    private static function cached(string $key, callable $build, bool $compress = false): string
    {
        $existing = self::readCache($key, false, $compress);
        if ($existing !== null) {
            return $existing;
        }
        try {
            $body = $build();
        } catch (Throwable $e) {
            $stale = self::readCache($key, true, $compress);
            if ($stale !== null) {
                return $stale;
            }
            throw $e;
        }
        self::writeCache($key, $body, $compress);
        return $body;
    }

    private static function writeCache(string $key, string $body, bool $compress = false): void
    {
        $useGzip = $compress && function_exists('gzencode');
        $path = self::cachePath($key, 'xml', $useGzip);
        $payload = $useGzip ? @gzencode($body, 6) : $body;
        if ($payload === false || !is_string($payload)) {
            $useGzip = false;
            $path = self::cachePath($key);
            $payload = $body;
        }
        $dir = dirname($path);
        if (!Config::ensureDir($dir)) {
            return;
        }
        $tmp = $path . '.tmp-' . getmypid();
        if (@file_put_contents($tmp, $payload, LOCK_EX) === false) {
            @unlink($tmp);
            return;
        }
        if (!@rename($tmp, $path)) {
            @unlink($tmp);
        }
    }

    private static function xml(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private static function send(string $body): void
    {
        header('Content-Type: application/xml; charset=utf-8');
        header('Cache-Control: public, max-age=300');
        header('X-Content-Type-Options: nosniff');
        echo $body;
    }

    private static function notFound(): void
    {
        http_response_code(404);
        header('Content-Type: application/xml; charset=utf-8');
        header('X-Content-Type-Options: nosniff');
        echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<error>Not found</error>\n";
    }
}
