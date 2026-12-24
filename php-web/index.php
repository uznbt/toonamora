<?php
declare(strict_types=1);

$html = @file_get_contents(__DIR__ . '/frontend/index.html');
if (!is_string($html) || $html === '') {
    http_response_code(500);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Frontend belum terbangun.';
    exit;
}

try {
    require_once __DIR__ . '/app/bootstrap.php';
    Config::load();
    $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
    $path = (string)(parse_url($uri, PHP_URL_PATH) ?: '/');
    $query = [];
    parse_str((string)(parse_url($uri, PHP_URL_QUERY) ?? ''), $query);
    $meta = Seo::metaForRoute($path, is_array($query) ? $query : []);
    $html = Seo::inject($html, $meta);
    if ((int)($meta['status'] ?? 200) !== 200) {
        http_response_code((int)$meta['status']);
    }
} catch (Throwable) {
    // Gagal menyiapkan metadata tidak boleh membuat halaman SPA ikut gagal.
}

header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');
header('X-Content-Type-Options: nosniff');
echo $html;
