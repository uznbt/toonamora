<?php
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');
ini_set('log_errors', '1');

require_once __DIR__ . '/app/bootstrap.php';

Config::load();
Http::init();
Http::maybeHttpsRedirect();
header('Cache-Control: no-store');
header('Pragma: no-cache');
header('Referrer-Policy: no-referrer');
header('X-Content-Type-Options: nosniff');

$redirect = static function (string $target): never {
    header('Location: ' . $target, true, 302);
    exit;
};
$fail = static function (string $reason) use ($redirect): never {
    $redirect('/akun?mal=error&reason=' . rawurlencode($reason));
};

if (Http::method() !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Method Not Allowed';
    exit;
}

Mal::clearStateCookie();

if (!Mal::configured()) {
    $fail('config');
}

$state = Http::query('state');
$error = trim(Http::query('error'));
$validState = preg_match('/^[a-f0-9]{64}$/', $state) === 1;
$cookieMatches = $validState && Mal::verifyStateCookie($state);

if ($error !== '') {
    if ($cookieMatches) {
        try {
            MalStore::ensureSchema();
            MalStore::consumeState(hash('sha256', $state));
        } catch (Throwable) {
            // State yang gagal dibersihkan tetap ditolak lewat redirect.
        }
    }
    $fail($error === 'access_denied' ? 'denied' : 'oauth');
}

if (!$cookieMatches) {
    $fail('state');
}

try {
    $code = Http::query('code');
    if ($code === '' || strlen($code) > 2048) {
        $fail('token');
    }
    if (!RateLimit::allow('mal_callback', Http::clientIp(), 120, 600)) {
        $fail('rate');
    }

    MalStore::ensureSchema();
    $stateRow = MalStore::consumeState(hash('sha256', $state));
    if ($stateRow === null) {
        $fail('state');
    }

    $tokens = Mal::exchangeCode($code, $stateRow['code_verifier']);
    $me = Mal::fetchMe($tokens['access_token']);
    MalStore::saveAccount(
        $stateRow['user_id'],
        $me['id'],
        $me['name'],
        $tokens['access_token'],
        $tokens['refresh_token'],
        $tokens['expires_at']
    );
    $redirect('/akun?mal=connected');
} catch (MalTokenRejectedException $e) {
    error_log('[TOONAMORA] MAL callback token: ' . $e->getMessage());
    $fail('token');
} catch (MalApiException $e) {
    error_log('[TOONAMORA] MAL callback API: ' . $e->getMessage());
    $fail('profile');
} catch (MalConfigException $e) {
    error_log('[TOONAMORA] MAL callback config: ' . $e->getMessage());
    $fail('config');
} catch (Throwable $e) {
    error_log('[TOONAMORA] MAL callback: ' . $e->getMessage());
    $fail('server');
}
