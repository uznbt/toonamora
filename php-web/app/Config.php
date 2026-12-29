<?php
declare(strict_types=1);

if (!defined('TOONAMORA_ROOT')) {
    define('TOONAMORA_ROOT', dirname(__DIR__));
}

final class Config
{
    private static ?array $data = null;
    private static string $storageDir = '';

    public static function load(?string $path = null): void
    {
        $path = $path ?: (getenv('TOONAMORA_CONFIG') ?: TOONAMORA_ROOT . '/storage/config.php');
        $data = [];
        if (is_file($path)) {
            $loaded = require $path;
            if (is_array($loaded)) {
                $data = $loaded;
            }
        }
        // Variabel lingkungan menimpa berkas konfigurasi.
        $env = [
            'db_host' => 'TOONAMORA_DB_HOST',
            'db_port' => 'TOONAMORA_DB_PORT',
            'db_name' => 'TOONAMORA_DB_NAME',
            'db_user' => 'TOONAMORA_DB_USER',
            'db_pass' => 'TOONAMORA_DB_PASS',
            'db_socket' => 'TOONAMORA_DB_SOCKET',
        ];
        $db = $data['db'] ?? [];
        foreach ($env as $key => $name) {
            $value = getenv($name);
            if ($value !== false && $value !== '') {
                $db[substr($key, 3)] = $value;
            }
        }
        $data['db'] = $db;
        $site = getenv('TOONAMORA_PUBLIC_URL');
        if ($site !== false && trim($site) !== '') {
            $data['site_url'] = rtrim(trim($site), '/');
        }
        $extraEnv = [
            'mal_client_id' => 'TOONAMORA_MAL_CLIENT_ID',
            'mal_client_secret' => 'TOONAMORA_MAL_CLIENT_SECRET',
            'mal_redirect_uri' => 'TOONAMORA_MAL_REDIRECT_URI',
            'mal_token_key' => 'TOONAMORA_MAL_TOKEN_KEY',
            'supabase_url' => 'TOONAMORA_SUPABASE_URL',
            'supabase_publishable_key' => 'TOONAMORA_SUPABASE_PUBLISHABLE_KEY',
        ];
        foreach ($extraEnv as $key => $name) {
            $value = getenv($name);
            if ($value !== false && trim($value) !== '') {
                $data[$key] = trim($value);
            }
        }
        self::$data = $data;
        $storage = trim((string)($data['storage_dir'] ?? ''));
        self::$storageDir = $storage !== '' ? rtrim($storage, '/') : TOONAMORA_ROOT . '/storage';
    }

    public static function get(string $key, mixed $default = null): mixed
    {
        if (self::$data === null) {
            self::load();
        }
        return self::$data[$key] ?? $default;
    }

    public static function db(): array
    {
        $db = self::get('db', []);
        return array_merge([
            'host' => 'localhost',
            'port' => 3306,
            'name' => '',
            'user' => '',
            'pass' => '',
            'charset' => 'utf8mb4',
            'socket' => '',
        ], is_array($db) ? $db : []);
    }

    public static function siteUrl(): string
    {
        $url = trim((string)self::get('site_url', 'https://toonamora.my.id'));
        return $url === '' ? 'https://toonamora.my.id' : rtrim($url, '/');
    }

    public static function storageDir(string $sub = ''): string
    {
        if (self::$data === null) {
            self::load();
        }
        $base = self::$storageDir;
        return $sub === '' ? $base : $base . '/' . trim($sub, '/');
    }

    public static function ensureDir(string $dir): bool
    {
        if (is_dir($dir)) {
            return true;
        }
        return @mkdir($dir, 0775, true) || is_dir($dir);
    }

    public static function imageCacheDir(): string
    {
        return self::storageDir('cache/images');
    }

    public static function configured(): bool
    {
        $db = self::db();
        return trim((string)$db['name']) !== '' && trim((string)$db['user']) !== '';
    }
}
