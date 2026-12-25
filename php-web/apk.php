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
 * Halaman perantara singkat untuk QR statis. Browser Android mendeteksi
 * arsitektur lewat Client Hints lalu langsung diarahkan ke APK yang cocok,
 * tanpa membuka halaman /download.
 */
function apk_bridge_page(): string
{
    return <<<'HTML'
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark light">
  <title>Unduh APK ToonAmora</title>
  <noscript><meta http-equiv="refresh" content="0;url=/apk?arch=universal"></noscript>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 1.5rem;
      background: #0d0d0f;
      color: #f4f4f5;
      font-family: Manrope, ui-sans-serif, system-ui, -apple-system, sans-serif;
    }
    main { width: min(100%, 28rem); text-align: center; }
    .apk-brand {
      margin: 0 0 0.8rem;
      color: #f15a3b;
      font-size: 0.75rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      text-transform: uppercase;
    }
    h1 {
      margin: 0;
      font-size: clamp(1.5rem, 6vw, 1.9rem);
      font-weight: 800;
      line-height: 1.1;
    }
    p { margin: 0.8rem 0 0; color: #a6a6ad; font-size: 0.9rem; line-height: 1.65; }
    a { color: #f4f4f5; font-weight: 700; text-underline-offset: 3px; }
    a:hover { color: #f15a3b; }
    [hidden] { display: none !important; }
  </style>
</head>
<body>
  <main>
    <p class="apk-brand">ToonAmora</p>
    <h1>Menyiapkan unduhan Android.</h1>
    <p id="apk-note">Mendeteksi arsitektur perangkat, lalu mengunduh APK yang cocok.</p>
    <p id="apk-manual" hidden><a href="/download#android">Pilih APK secara manual</a></p>
    <noscript><p><a href="/apk?arch=universal">Unduh APK universal</a></p></noscript>
  </main>
  <script>
    (function () {
      var note = document.getElementById('apk-note');
      var manual = document.getElementById('apk-manual');
      var ua = navigator.userAgent || '';
      var uad = navigator.userAgentData;
      var isAndroid = /android/i.test(ua) || !!(uad && /android/i.test(String(uad.platform || '')));

      if (!isAndroid) {
        if (note) note.textContent = 'Tautan ini untuk mengunduh APK di HP Android. Buka dari HP Android, atau pilih paket manual.';
        if (manual) manual.hidden = false;
        return;
      }

      var started = false;
      function finish(arch) {
        if (started) return;
        started = true;
        if (note) note.textContent = 'Mengunduh APK Android...';
        if (manual) manual.hidden = false;
        window.location.replace('/apk?arch=' + encodeURIComponent(arch));
      }

      function fallbackArch() {
        if (/armv7|armeabi|aarch32/i.test(ua)) return 'arm32';
        if (/aarch64|arm64|armv8/i.test(ua)) return 'arm64';
        return 'universal';
      }

      var timer = window.setTimeout(function () { finish(fallbackArch()); }, 1500);

      if (uad && typeof uad.getHighEntropyValues === 'function') {
        uad.getHighEntropyValues(['architecture', 'bitness']).then(function (hints) {
          if (started) return;
          window.clearTimeout(timer);
          var architecture = String(hints.architecture || '').toLowerCase();
          var bitness = String(hints.bitness || '');
          var arch = 'universal';
          if (architecture.indexOf('arm') !== -1) {
            arch = bitness === '32' ? 'arm32' : (bitness === '64' ? 'arm64' : 'universal');
          } else if (architecture.indexOf('x86') !== -1 || architecture.indexOf('ia32') !== -1) {
            arch = bitness === '32' ? 'universal' : 'x86_64';
          }
          finish(arch);
        }).catch(function () {
          window.clearTimeout(timer);
          finish(fallbackArch());
        });
        return;
      }

      window.clearTimeout(timer);
      finish(fallbackArch());
    })();
  </script>
</body>
</html>
HTML;
}

function apk_error_page(string $message): string
{
    $safe = htmlspecialchars($message, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
    return <<<HTML
<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex, nofollow">
  <meta name="color-scheme" content="dark light">
  <title>Unduhan Android belum tersedia</title>
  <style>
    body { margin: 0; min-height: 100dvh; display: grid; place-items: center; padding: 1.5rem; background: #0d0d0f; color: #f4f4f5; font-family: Manrope, ui-sans-serif, system-ui, sans-serif; }
    main { width: min(100%, 28rem); text-align: center; }
    p { margin: 0 0 1rem; color: #a6a6ad; font-size: 0.9rem; line-height: 1.65; }
    a { color: #f4f4f5; font-weight: 700; text-underline-offset: 3px; }
    a:hover { color: #f15a3b; }
  </style>
</head>
<body>
  <main>
    <p>{$safe}</p>
    <p><a href="https://github.com/uznbt/toonamora/releases/latest">Buka rilis ToonAmora di GitHub</a></p>
  </main>
</body>
</html>
HTML;
}

$arch = match (strtolower(trim(Http::query('arch')))) {
    'arm64', 'arm64-v8a', 'aarch64' => 'arm64',
    'arm32', 'armeabi', 'armeabi-v7a', 'arm' => 'arm32',
    'x86_64', 'x64' => 'x86_64',
    'universal' => 'universal',
    default => null,
};

if ($arch !== null) {
    try {
        $file = Releases::androidDownload($arch);
    } catch (Throwable $e) {
        error_log('[TOONAMORA] apk.php: ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
        $html = apk_error_page('Daftar rilis belum bisa dimuat. Coba lagi beberapa saat lagi.');
        Http::raw(502, Http::applyCspNonce($html), 'text/html; charset=utf-8', [
            'Cache-Control' => 'no-store',
            'CDN-Cache-Control' => 'no-store',
            'Cloudflare-CDN-Cache-Control' => 'no-store',
        ]);
    }

    $url = is_array($file) ? (string)($file['url'] ?? '') : '';
    if ($url === '' || !str_starts_with($url, 'https://github.com/uznbt/toonamora/releases/download/')) {
        $html = apk_error_page('Paket Android belum tersedia di rilis terbaru.');
        Http::raw(502, Http::applyCspNonce($html), 'text/html; charset=utf-8', [
            'Cache-Control' => 'no-store',
            'CDN-Cache-Control' => 'no-store',
            'Cloudflare-CDN-Cache-Control' => 'no-store',
        ]);
    }

    http_response_code(302);
    header('Location: ' . $url);
    header('Cache-Control: public, max-age=300, stale-while-revalidate=300');
    header('CDN-Cache-Control: public, max-age=300');
    header('Cloudflare-CDN-Cache-Control: public, max-age=300');
    header('Content-Type: text/html; charset=utf-8');
    header('Content-Length: 0');
    exit;
}

$html = Http::applyCspNonce(apk_bridge_page());
Http::raw(200, $html, 'text/html; charset=utf-8', [
    'Cache-Control' => 'no-store',
    'CDN-Cache-Control' => 'no-store',
    'Cloudflare-CDN-Cache-Control' => 'no-store',
]);
