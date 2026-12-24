<?php
declare(strict_types=1);

require_once __DIR__ . '/app/bootstrap.php';

Config::load();

$site = htmlspecialchars(Config::siteUrl(), ENT_XML1 | ENT_QUOTES, 'UTF-8');
$cachePath = Config::storageDir('cache/sitemap.xml');
$cacheTtl = 3600;

if (is_file($cachePath) && (time() - (int)@filemtime($cachePath)) < $cacheTtl) {
    $cached = @file_get_contents($cachePath);
    if (is_string($cached) && $cached !== '') {
        header('Content-Type: application/xml; charset=utf-8');
        header('Cache-Control: public, max-age=300');
        echo $cached;
        exit;
    }
}

$out = "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n";
$out .= "<urlset xmlns=\"http://www.sitemaps.org/schemas/sitemap/0.9\">\n";
foreach ([
    ['', 'daily', '1.0'],
    ['/pustaka', 'daily', '0.8'],
    ['/download', 'weekly', '0.6'],
    ['/cari', null, '0.5'],
] as [$path, $changefreq, $priority]) {
    $out .= '  <url><loc>' . $site . '/' . ltrim($path, '/') . '</loc>';
    if ($changefreq !== null) {
        $out .= '<changefreq>' . $changefreq . '</changefreq>';
    }
    $out .= '<priority>' . $priority . '</priority></url>' . "\n";
}

if (Db::catalogReady()) {
    try {
        $rows = Db::all(
            'SELECT slug, CAST(cached_at AS CHAR) AS cached_at FROM web_manga_detail
             WHERE slug IS NOT NULL AND slug <> \'\' ORDER BY slug'
        );
        foreach ($rows as $row) {
            $slug = rawurlencode((string)$row['slug']);
            $lastmod = substr((string)($row['cached_at'] ?? ''), 0, 10);
            $out .= '  <url><loc>' . $site . '/manga/' . htmlspecialchars($slug, ENT_XML1 | ENT_QUOTES, 'UTF-8') . '</loc>';
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $lastmod)) {
                $out .= '<lastmod>' . $lastmod . '</lastmod>';
            }
            $out .= '</url>' . "\n";
        }
    } catch (Throwable) {
    }
}
$out .= "</urlset>\n";

$dir = dirname($cachePath);
if (Config::ensureDir($dir)) {
    $tmp = $cachePath . '.tmp-' . getmypid();
    if (@file_put_contents($tmp, $out, LOCK_EX) !== false) {
        @rename($tmp, $cachePath);
    }
}

header('Content-Type: application/xml; charset=utf-8');
header('Cache-Control: public, max-age=300');
echo $out;
