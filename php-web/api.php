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
Http::handlePreflight();

try {
    Api::dispatch();
} catch (Throwable $e) {
    error_log('[TOONAMORA] ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    if (!headers_sent()) {
        Http::json(500, ['error' => 'Terjadi kesalahan pada server']);
    }
}
