<?php
declare(strict_types=1);

final class Http
{
    /** @var array<string,string> */
    private static array $headers = [];
    private static string $corsOrigin = '';

    public static function init(): void
    {
        self::$headers = [];
        foreach ($_SERVER as $key => $value) {
            if (!is_string($value)) {
                continue;
            }
            if (str_starts_with($key, 'HTTP_')) {
                $name = strtolower(str_replace('_', '-', substr($key, 5)));
                self::$headers[$name] = $value;
            } elseif ($key === 'CONTENT_TYPE') {
                self::$headers['content-type'] = $value;
            } elseif ($key === 'CONTENT_LENGTH') {
                self::$headers['content-length'] = $value;
            }
        }
        $origin = self::header('origin');
        $allowed = [
            'https://toonamora.my.id',
            'https://www.toonamora.my.id',
            'http://localhost:5173',
            'http://127.0.0.1:5173',
            'http://localhost:8080',
            'http://127.0.0.1:8080',
            'http://localhost:1420',
            'http://127.0.0.1:1420',
            'http://tauri.localhost',
            'https://tauri.localhost',
            'tauri://localhost',
        ];
        self::$corsOrigin = in_array($origin, $allowed, true) ? $origin : '';
    }

    public static function header(string $name, string $default = ''): string
    {
        return self::$headers[strtolower($name)] ?? $default;
    }

    public static function host(): string
    {
        $host = strtolower(self::header('host'));
        if ($host === '') {
            $host = strtolower((string)($_SERVER['SERVER_NAME'] ?? ''));
        }
        $pos = strpos($host, ':');
        if ($pos !== false && !str_starts_with($host, '[')) {
            $host = substr($host, 0, $pos);
        }
        return $host;
    }

    public static function method(): string
    {
        return strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    }

    public static function rawPath(): string
    {
        $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
        $path = parse_url($uri, PHP_URL_PATH);
        if (!is_string($path) || $path === '') {
            return '/';
        }
        return $path;
    }

    public static function query(string $key, string $default = ''): string
    {
        if (!array_key_exists($key, $_GET)) {
            return $default;
        }
        $value = $_GET[$key];
        return is_string($value) ? $value : $default;
    }

    public static function queryMap(): array
    {
        $out = [];
        foreach ($_GET as $key => $value) {
            if (is_string($value)) {
                $out[(string)$key] = $value;
            }
        }
        return $out;
    }

    public static function page(): int
    {
        $raw = self::query('page', '');
        if (!preg_match('/^-?\d+$/', $raw)) {
            return 1;
        }
        $page = (int)$raw;
        return $page < 1 ? 1 : $page;
    }

    public static function isSecure(): bool
    {
        $cf = strtolower(self::header('cf-visitor'));
        if (str_contains($cf, 'https')) {
            return true;
        }
        if (strtolower(self::header('x-forwarded-proto')) === 'https') {
            return true;
        }
        $https = (string)($_SERVER['HTTPS'] ?? '');
        return $https !== '' && strtolower($https) !== 'off';
    }

    public static function maybeHttpsRedirect(): void
    {
        $host = self::host();
        $cf = strtolower(self::header('cf-visitor'));
        if (($host === 'toonamora.my.id' || $host === 'www.toonamora.my.id')
            && str_contains($cf, '"scheme":"http"')) {
            $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
            header('Location: https://' . $host . $uri, true, 301);
            exit;
        }
    }

    public static function securityHeaders(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
        header(
            "Content-Security-Policy: default-src 'self'; " .
            "script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://www.gstatic.com; " .
            "worker-src 'self'; " .
            "style-src 'self' 'unsafe-inline'; " .
            "img-src 'self' data: blob:; " .
            "font-src 'self' data:; " .
            "connect-src 'self' https://cloudflareinsights.com https://*.supabase.co wss://*.supabase.co https://firebaseinstallations.googleapis.com https://fcmregistrations.googleapis.com https://fcm.googleapis.com https://www.googleapis.com; " .
            "frame-src 'self'; " .
            "frame-ancestors 'self'; " .
            "object-src 'none'; " .
            "base-uri 'self'; " .
            "form-action 'self'"
        );
        if (self::isSecure()) {
            header('Strict-Transport-Security: max-age=31536000; includeSubDomains');
        }
    }

    public static function corsHeaders(): void
    {
        if (self::$corsOrigin !== '') {
            header('Access-Control-Allow-Origin: ' . self::$corsOrigin);
            header('Vary: Origin');
        }
        header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: content-type, x-user-age, x-blocked-genres, x-download-retention-days');
        header('Access-Control-Expose-Headers: Content-Length, Content-Type');
    }

    public static function handlePreflight(): void
    {
        if (self::method() !== 'OPTIONS') {
            return;
        }
        self::corsHeaders();
        http_response_code(200);
        header('Content-Length: 0');
        exit;
    }

    public static function json(int $status, mixed $data, array $extraHeaders = [], bool $noStore = false): void
    {
        http_response_code($status);
        self::corsHeaders();
        header('Content-Type: application/json');
        header('Cache-Control: ' . ($noStore ? 'no-store' : 'no-store'));
        foreach ($extraHeaders as $name => $value) {
            header($name . ': ' . $value);
        }
        $body = Util::jsonEncode($data);
        header('Content-Length: ' . strlen($body));
        if (self::method() !== 'HEAD') {
            echo $body;
        }
        exit;
    }

    public static function ok(mixed $data, bool $noStore = false): void
    {
        self::json(200, $data, $noStore ? [] : [], $noStore);
    }

    public static function error(int $status, string $message): void
    {
        self::json($status, ['error' => $message]);
    }

    public static function raw(int $status, string $body, string $contentType, array $headers = []): void
    {
        http_response_code($status);
        self::corsHeaders();
        header('Content-Type: ' . $contentType);
        header('Content-Length: ' . strlen($body));
        foreach ($headers as $name => $value) {
            header($name . ': ' . $value);
        }
        if (self::method() !== 'HEAD') {
            echo $body;
        }
        exit;
    }

    /** @return array{0:bool,1:mixed} */
    public static function jsonBody(): array
    {
        $raw = file_get_contents('php://input');
        if ($raw === false) {
            return [false, null];
        }
        if (trim($raw) === '') {
            return [false, null];
        }
        $decoded = json_decode($raw, true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            return [false, null];
        }
        return [true, $decoded];
    }
}
