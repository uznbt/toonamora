<?php
declare(strict_types=1);

if (!defined('TOONAMORA_ROOT')) {
    define('TOONAMORA_ROOT', dirname(__DIR__));
}

// index.php, sitemap.php, dan tool.php tidak boleh menampilkan error PHP.
ini_set('display_errors', '0');

require_once __DIR__ . '/Config.php';
require_once __DIR__ . '/Db.php';
require_once __DIR__ . '/RateLimit.php';
require_once __DIR__ . '/Util.php';
require_once __DIR__ . '/Http.php';
require_once __DIR__ . '/Models.php';
require_once __DIR__ . '/Aliases.php';
require_once __DIR__ . '/Freshness.php';
require_once __DIR__ . '/ImageCache.php';
require_once __DIR__ . '/ImageProxy.php';
require_once __DIR__ . '/WebPush.php';
require_once __DIR__ . '/Catalog.php';
require_once __DIR__ . '/Filters.php';
require_once __DIR__ . '/Scrapers.php';
require_once __DIR__ . '/Releases.php';
require_once __DIR__ . '/Pdf.php';
require_once __DIR__ . '/ShareCard.php';
require_once __DIR__ . '/MalStore.php';
require_once __DIR__ . '/Mal.php';
require_once __DIR__ . '/Api.php';
require_once __DIR__ . '/Seo.php';
require_once __DIR__ . '/Sitemap.php';

date_default_timezone_set('UTC');
