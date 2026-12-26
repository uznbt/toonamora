<?php
declare(strict_types=1);

final class Sitemap
{
    public const CHUNK_SIZE = 5000;
    private const CACHE_TTL = 3600;
    private const CACHE_VERSION = 'v4';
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

    private static function cachePath(string $key): string
    {
        return Config::storageDir('cache/sitemaps/' . self::CACHE_VERSION . '-' . $key . '.xml');
    }

    private static function readCache(string $key, bool $ignoreTtl = false): ?string
    {
        $path = self::cachePath($key);
        if (!is_file($path)) {
            return null;
        }
        if (!$ignoreTtl && time() - (int)@filemtime($path) >= self::CACHE_TTL) {
            return null;
        }
        $data = @file_get_contents($path);
        return is_string($data) && $data !== '' ? $data : null;
    }

    private static function cached(string $key, callable $build): string
    {
        $existing = self::readCache($key);
        if ($existing !== null) {
            return $existing;
        }
        try {
            $body = $build();
        } catch (Throwable $e) {
            $stale = self::readCache($key, true);
            if ($stale !== null) {
                return $stale;
            }
            throw $e;
        }
        self::writeCache($key, $body);
        return $body;
    }

    private static function writeCache(string $key, string $body): void
    {
        $path = self::cachePath($key);
        $dir = dirname($path);
        if (!Config::ensureDir($dir)) {
            return;
        }
        $tmp = $path . '.tmp-' . getmypid();
        if (@file_put_contents($tmp, $body, LOCK_EX) !== false) {
            @rename($tmp, $path);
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
