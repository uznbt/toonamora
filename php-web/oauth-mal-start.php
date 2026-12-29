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

$fail = static function (string $reason): never {
    header('Location: /akun?mal=error&reason=' . rawurlencode($reason), true, 302);
    exit;
};

if (Http::method() !== 'GET') {
    http_response_code(405);
    header('Allow: GET');
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Method Not Allowed';
    exit;
}

if (!Mal::configured()) {
    $fail('config');
}

$state = Http::query('state');
if (preg_match('/^[a-f0-9]{64}$/', $state) !== 1) {
    $fail('state');
}
if (!RateLimit::allow('mal_start', Http::clientIp(), 120, 600)) {
    $fail('rate');
}

try {
    MalStore::ensureSchema();
    $stateRow = MalStore::getActiveState(hash('sha256', $state));
    if ($stateRow === null) {
        $fail('state');
    }
    Mal::setStateCookie($state);
    header('Location: ' . Mal::authorizeUrl($state, $stateRow['code_verifier']), true, 302);
    exit;
} catch (MalConfigException $e) {
    error_log('[TOONAMORA] MAL start config: ' . $e->getMessage());
    $fail('config');
} catch (Throwable $e) {
    error_log('[TOONAMORA] MAL start: ' . $e->getMessage());
    $fail('server');
}
