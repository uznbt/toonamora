<?php
declare(strict_types=1);

require_once __DIR__ . '/app/bootstrap.php';

Config::load();

try {
    Sitemap::handle((string)($_GET['part'] ?? 'index'));
} catch (Throwable) {
    http_response_code(503);
    header('Content-Type: application/xml; charset=utf-8');
    header('Cache-Control: no-store');
    header('Retry-After: 300');
    echo "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<error>Service unavailable</error>\n";
}
