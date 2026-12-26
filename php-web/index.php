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
    // Halaman SPA wajib membawa header yang sama dengan API (anti-clickjacking, CSP).
    Http::init();
    Http::maybeHttpsRedirect();
    Http::securityHeaders();
    $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
    $path = (string)(parse_url($uri, PHP_URL_PATH) ?: '/');
    $query = [];
    parse_str((string)(parse_url($uri, PHP_URL_QUERY) ?? ''), $query);
    $query = is_array($query) ? $query : [];
    $routePath = $path !== '/' ? rtrim($path, '/') : '/';
    if ($routePath === '') {
        $routePath = '/';
    }

    // URL kanonik tanpa trailing slash. Query string dipertahankan apa adanya.
    if (
        ($path !== '/' && str_ends_with($path, '/'))
        && (Http::method() === 'GET' || Http::method() === 'HEAD')
        && $routePath !== '/'
        && !str_starts_with($routePath, '//')
    ) {
        $queryString = (string)(parse_url($uri, PHP_URL_QUERY) ?? '');
        header('Location: ' . $routePath . ($queryString !== '' ? '?' . $queryString : ''), true, 301);
        exit;
    }

    // Redirect kanonik: alias mirror dan prefix tipe yang salah diarahkan ke
    // satu URL kanonik sambil mempertahankan pilihan sumber.
    $redirectPath = null;
    $redirectTarget = null;
    if (preg_match('~^/(manga|manhwa|manhua)/(.+)$~', $routePath, $match) === 1) {
        $requestedType = $match[1];
        $requestedSlug = rawurldecode($match[2]);
        if ($requestedSlug !== '') {
            $selection = Aliases::selectionForRequest(
                $requestedSlug,
                is_string($query['sumber'] ?? null) ? (string)$query['sumber'] : ''
            );
            $canonical = (string)$selection['canonical'];
            $canonicalType = (string)$selection['canonical_type'];
            if ($canonical !== '') {
                $sourceQuery = Aliases::sourceQuery(
                    (string)$selection['source'],
                    (string)$selection['primary_source']
                );
                $redirectPath = Aliases::canonicalPath($canonical, $canonicalType);
                $targetQuery = Aliases::redirectQuery($query, $sourceQuery);
                $redirectTarget = Aliases::pathWithQuery($redirectPath, $targetQuery);
                $currentSumber = is_string($query['sumber'] ?? null) ? trim((string)$query['sumber']) : null;
                $targetSumber = isset($targetQuery['sumber']) ? (string)$targetQuery['sumber'] : null;
                $needsRedirect = $requestedSlug !== $canonical
                    || $requestedType !== $canonicalType
                    || ($currentSumber !== null && ($targetSumber === null || strtolower($currentSumber) !== $targetSumber));
                if (!$needsRedirect && str_contains($path, '//')) {
                    $needsRedirect = true;
                }
                if ($needsRedirect) {
                    header('Location: ' . $redirectTarget, true, 301);
                    exit;
                }
            }
        }
    } elseif (preg_match('~^/read/([^/]+)/(.+)$~', $routePath, $match) === 1) {
        $requestedSlug = rawurldecode($match[1]);
        $chapterSegment = rawurldecode($match[2]);
        if ($requestedSlug !== '' && $chapterSegment !== '') {
            $selection = Aliases::selectionForRequest(
                $requestedSlug,
                is_string($query['sumber'] ?? null) ? (string)$query['sumber'] : ''
            );
            $canonical = (string)$selection['canonical'];
            if ($canonical !== '') {
                $sourceQuery = Aliases::sourceQuery(
                    (string)$selection['source'],
                    (string)$selection['primary_source']
                );
                $redirectPath = '/read/' . rawurlencode($canonical) . '/' . rawurlencode($chapterSegment);
                $targetQuery = Aliases::redirectQuery($query, $sourceQuery);
                $redirectTarget = Aliases::pathWithQuery($redirectPath, $targetQuery);
                $currentSumber = is_string($query['sumber'] ?? null) ? trim((string)$query['sumber']) : null;
                $targetSumber = isset($targetQuery['sumber']) ? (string)$targetQuery['sumber'] : null;
                $needsRedirect = $requestedSlug !== $canonical
                    || ($currentSumber !== null && ($targetSumber === null || strtolower($currentSumber) !== $targetSumber));
                if ($needsRedirect) {
                    header('Location: ' . $redirectTarget, true, 301);
                    exit;
                }
            }
        }
    }

    $meta = Seo::metaForRoute($routePath, is_array($query) ? $query : []);
    $html = Seo::inject($html, $meta);
    if ((int)($meta['status'] ?? 200) !== 200) {
        http_response_code((int)$meta['status']);
    }
} catch (Throwable $e) {
    // Gagal menyiapkan metadata tidak boleh membuat halaman SPA ikut gagal.
    error_log('[TOONAMORA] index.php: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
}

$html = Http::applyCspNonce($html);
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');
header('X-Content-Type-Options: nosniff');
echo $html;
