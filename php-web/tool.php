<?php
declare(strict_types=1);

require_once __DIR__ . '/app/bootstrap.php';

/**
 * Endpoint perawatan untuk hosting tanpa SSH.
 * Hanya aktif bila `tool_token` diisi di storage/config.php.
 */

Config::load();
Http::init();

function toonamora_tool_respond(int $status, array $payload): void
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate');
    header('X-Content-Type-Options: nosniff');
    echo Util::jsonEncode($payload);
    exit;
}

$token = Config::get('tool_token', '');
if (!is_string($token) || trim($token) === '') {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Not Found\n";
    exit;
}

$method = Http::method();
if ($method !== 'POST' && $method !== 'GET') {
    toonamora_tool_respond(405, ['error' => 'Method Not Allowed']);
}

$input = $_POST;
if ($input === [] && str_contains(strtolower(Http::header('content-type')), 'application/json')) {
    $decoded = json_decode((string)file_get_contents('php://input'), true);
    if (is_array($decoded)) {
        $input = $decoded;
    }
}

// Token sengaja TIDAK diterima lewat $_GET: query string gampang nyangkut
// di access log server dan riwayat browser. Kirim lewat body POST atau
// header X-Toonamora-Tool-Token.
// Rem brute force. Dihitung sebelum token dicek, jadi tebakan yang benar pun
// tertahan setelah kuota habis. Cukup longgar untuk impor berulang.
if (!RateLimit::allow('tool', Http::clientIp(), 60, 600)) {
    header('Retry-After: 600');
    toonamora_tool_respond(429, ['error' => 'Terlalu banyak permintaan']);
}

$provided = (string)($input['token'] ?? Http::header('x-toonamora-tool-token'));
if ($provided === '' || !hash_equals(trim($token), $provided)) {
    toonamora_tool_respond(401, ['error' => 'Token tidak valid']);
}

$action = trim((string)($input['action'] ?? $_GET['action'] ?? 'status'));
if ($action === '' || preg_match('/^[a-z_]+$/', $action) !== 1) {
    toonamora_tool_respond(400, ['error' => 'Aksi tidak valid']);
}
if (in_array($action, ['import', 'maintenance', 'refresh_home', 'rebuild_aliases'], true) && $method !== 'POST') {
    toonamora_tool_respond(405, ['error' => 'Method Not Allowed']);
}

try {
    if ($action === 'status') {
        $state = null;
        $statePath = Config::storageDir('cache/catalog-import-state.json');
        if (is_file($statePath)) {
            $decoded = json_decode((string)@file_get_contents($statePath), true);
            if (is_array($decoded)) {
                $state = [
                    'phase' => $decoded['phase'] ?? 'pending',
                    'imported' => (int)($decoded['done_rows'] ?? 0),
                    'total' => (int)($decoded['total_rows'] ?? 0),
                    'percent' => (float)($decoded['percent'] ?? 0),
                    'error' => $decoded['error'] ?? null,
                    'updated_at' => $decoded['updated_at'] ?? null,
                ];
            }
        }
        toonamora_tool_respond(200, [
            'ok' => true,
            'ready' => Db::catalogReady(),
            'import' => $state,
            'php' => PHP_VERSION,
            'zip' => class_exists('ZipArchive'),
            'zlib' => function_exists('gzopen'),
            'gd' => function_exists('imagecreatefromstring'),
            'curl' => function_exists('curl_init'),
            'pdo_mysql' => in_array('mysql', PDO::getAvailableDrivers(), true),
            'sodium' => function_exists('sodium_crypto_sign_verify_detached'),
        ]);
    }

    if ($action === 'import') {
        require_once __DIR__ . '/tools/catalog_import_lib.php';
        @set_time_limit(120);
        ignore_user_abort(true);
        $maxSeconds = (float)($input['max_seconds'] ?? $_GET['max_seconds'] ?? 20);
        if ($maxSeconds <= 0) {
            $maxSeconds = 20.0;
        }
        if ($maxSeconds > 90) {
            $maxSeconds = 90.0;
        }
        $fresh = (string)($input['fresh'] ?? $_GET['fresh'] ?? '') === '1';
        $result = toonamora_import_catalog([
            'fresh' => $fresh,
            'max_seconds' => $maxSeconds,
        ]);
        toonamora_tool_respond(200, $result);
    }

    if ($action === 'maintenance') {
        require_once __DIR__ . '/cron/maintenance.php';
        @set_time_limit(120);
        toonamora_tool_respond(200, [
            'ok' => true,
            'result' => toonamora_cron_maintenance(),
        ]);
    }

    if ($action === 'refresh_home') {
        require_once __DIR__ . '/cron/refresh_home.php';
        @set_time_limit(120);
        toonamora_tool_respond(200, toonamora_cron_refresh_home());
    }

    if ($action === 'rebuild_aliases') {
        require_once __DIR__ . '/tools/build_aliases.php';
        @set_time_limit(120);
        ignore_user_abort(true);
        $canonical = trim((string)($input['canonical'] ?? $_GET['canonical'] ?? ''));
        $aliasesRaw = $input['aliases'] ?? $_GET['aliases'] ?? [];
        $aliases = [];
        if (is_array($aliasesRaw)) {
            foreach ($aliasesRaw as $alias) {
                if (is_string($alias) && trim($alias) !== '') {
                    $aliases[] = trim($alias);
                }
            }
        } elseif (is_string($aliasesRaw)) {
            foreach (preg_split('/[\s,]+/', $aliasesRaw) ?: [] as $alias) {
                if (trim($alias) !== '') {
                    $aliases[] = trim($alias);
                }
            }
        }
        $noSeed = (string)($input['no_seed'] ?? $_GET['no_seed'] ?? '') === '1';
        $seed = !$noSeed;
        if (isset($input['seed'])) {
            $seed = (string)$input['seed'] === '1';
        } elseif (isset($_GET['seed'])) {
            $seed = (string)$_GET['seed'] === '1';
        }
        if ($canonical !== '' && $aliases === []) {
            toonamora_tool_respond(400, ['error' => 'Alias wajib diisi untuk override manual.']);
        }
        if ($canonical === '' && $aliases !== []) {
            toonamora_tool_respond(400, ['error' => 'Canonical wajib diisi untuk override manual.']);
        }
        toonamora_tool_respond(200, toonamora_build_aliases([
            'canonical' => $canonical,
            'aliases' => $aliases,
            'seed' => $seed,
            'no_seed' => $noSeed,
        ]));
    }

    toonamora_tool_respond(400, ['error' => 'Aksi tidak dikenal']);
} catch (Throwable $e) {
    error_log('[TOONAMORA] tool.php ' . $action . ': ' . $e->getMessage() . ' @ ' . $e->getFile() . ':' . $e->getLine());
    toonamora_tool_respond(500, [
        'ok' => false,
        'error' => 'Aksi gagal dijalankan.',
    ]);
}
