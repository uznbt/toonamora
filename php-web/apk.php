<?php
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

require_once __DIR__ . '/app/bootstrap.php';

Config::load();
Http::init();
Http::maybeHttpsRedirect();
Http::securityHeaders();

$method = Http::method();
if ($method !== 'GET' && $method !== 'HEAD') {
    header('Allow: GET, HEAD');
    Http::raw(405, 'Method Not Allowed', 'text/plain; charset=utf-8');
}

/**
 * Tentukan arsitektur dari parameter eksplisit, lalu Client Hints/UA bila
 * tersedia. Browser Android umumnya menyembunyikan arsitektur CPU, jadi
 * fallback ke APK universal yang bisa dipasang di perangkat 32 dan 64 bit.
 */
function apk_request_arch(): string
{
    $explicit = match (strtolower(trim(Http::query('arch')))) {
        'arm64', 'arm64-v8a', 'aarch64' => 'arm64',
        'arm32', 'armeabi', 'armeabi-v7a', 'arm' => 'arm32',
        'x86_64', 'x64' => 'x86_64',
        'universal' => 'universal',
        default => null,
    };
    if ($explicit !== null) {
        return $explicit;
    }

    $ua = Http::header('user-agent');
    $platform = strtolower(trim(Http::header('sec-ch-ua-platform'), " \t\""));
    $isAndroid = $platform === 'android' || stripos($ua, 'android') !== false;

    if ($isAndroid) {
        $chipArch = strtolower(trim(Http::header('sec-ch-ua-arch'), " \t\""));
        $bitness = trim(Http::header('sec-ch-ua-bitness'), " \t\"");
        if ($chipArch === 'arm' && ($bitness === '64' || $bitness === '32')) {
            return $bitness === '64' ? 'arm64' : 'arm32';
        }
        if (($chipArch === 'x86' || $chipArch === 'x86_64') && $bitness === '64') {
            return 'x86_64';
        }
        if (preg_match('/armv7|armeabi|aarch32/i', $ua) === 1) {
            return 'arm32';
        }
        if (preg_match('/aarch64|arm64|armv8/i', $ua) === 1) {
            return 'arm64';
        }
        if (preg_match('/x86_64|x64/i', $ua) === 1) {
            return 'x86_64';
        }
    }

    return 'universal';
}

$arch = apk_request_arch();
$url = '';
try {
    $file = Releases::androidDownload($arch);
    $candidate = is_array($file) ? (string)($file['url'] ?? '') : '';
    if ($candidate !== '' && str_starts_with($candidate, 'https://github.com/uznbt/toonamora/releases/download/')) {
        $url = $candidate;
    }
} catch (Throwable $e) {
    error_log('[TOONAMORA] apk.php: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
}

$cacheControl = 'private, max-age=300';
if ($url === '') {
    $url = 'https://github.com/uznbt/toonamora/releases/latest/download/ToonAmora-universal.apk';
    $cacheControl = 'no-store';
}

header('Accept-CH: Sec-CH-UA-Arch, Sec-CH-UA-Bitness, Sec-CH-UA-Platform, Sec-CH-UA-Mobile');
header('Critical-CH: Sec-CH-UA-Arch, Sec-CH-UA-Bitness');
header('Location: ' . $url, true, 302);
header('Cache-Control: ' . $cacheControl);
header('Vary: User-Agent, Sec-CH-UA-Platform, Sec-CH-UA-Arch, Sec-CH-UA-Bitness');
header('Content-Type: text/plain; charset=utf-8');
header('Content-Length: 0');
exit;
