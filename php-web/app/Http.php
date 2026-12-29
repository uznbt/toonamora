<?php
declare(strict_types=1);

final class Http
{
    private const MAX_JSON_BODY = 2 * 1024 * 1024;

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
        if (!isset(self::$headers['authorization'])) {
            $auth = $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? $_SERVER['HTTP_AUTHORIZATION'] ?? '';
            if (is_string($auth) && trim($auth) !== '') {
                self::$headers['authorization'] = $auth;
            } elseif (function_exists('getallheaders')) {
                $all = getallheaders();
                if (is_array($all)) {
                    foreach ($all as $name => $value) {
                        if (is_string($name) && strtolower($name) === 'authorization' && is_string($value)) {
                            self::$headers['authorization'] = $value;
                            break;
                        }
                    }
                }
            }
        }
        $origin = self::header('origin');
        $allowed = [
            'https://toonamora.my.id',
            'https://www.toonamora.my.id',
            'http://tauri.localhost',
            'https://tauri.localhost',
            'tauri://localhost',
        ];
        // Origin dev (Vite/Tauri) hanya diaktifkan lewat konfigurasi/env,
        // bukan di produksi. Origin desktop Tauri tetap diizinkan.
        $devOrigins = Config::get('cors_dev_origins', []);
        if (is_string($devOrigins)) {
            $devOrigins = array_map('trim', explode(',', $devOrigins));
        }
        if (is_array($devOrigins)) {
            foreach ($devOrigins as $devOrigin) {
                if (is_string($devOrigin) && trim($devOrigin) !== '') {
                    $allowed[] = trim($devOrigin);
                }
            }
        }
        $envDevOrigins = getenv('TOONAMORA_CORS_DEV_ORIGINS');
        if ($envDevOrigins !== false && trim($envDevOrigins) !== '') {
            foreach (explode(',', $envDevOrigins) as $devOrigin) {
                $devOrigin = trim($devOrigin);
                if ($devOrigin !== '') {
                    $allowed[] = $devOrigin;
                }
            }
        }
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
        // Batas atas mencegah overflow saat dikalikan ukuran halaman (error 500).
        return max(1, min($page, 10000));
    }

    public static function isSecure(): bool
    {
        $https = (string)($_SERVER['HTTPS'] ?? '');
        if ($https !== '' && strtolower($https) !== 'off') {
            return true;
        }
        $remote = trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
        if ($remote !== '' && self::isCloudflareAddress($remote)) {
            $cf = strtolower(self::header('cf-visitor'));
            if (str_contains($cf, 'https')) {
                return true;
            }
        }
        if ($remote !== '' && self::isTrustedProxy($remote)) {
            $forwarded = strtolower(trim(explode(',', self::header('x-forwarded-proto'))[0] ?? ''));
            if ($forwarded === 'https') {
                return true;
            }
        }
        return false;
    }

    private static function isTrustedProxy(string $ip): bool
    {
        if ($ip === '' || filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return false;
        }
        $configured = Config::get('trusted_proxies', []);
        if (is_string($configured)) {
            $configured = array_map('trim', explode(',', $configured));
        }
        if (!is_array($configured)) {
            return false;
        }
        $env = getenv('TOONAMORA_TRUSTED_PROXIES');
        if ($env !== false && trim($env) !== '') {
            $configured = array_merge($configured, array_map('trim', explode(',', $env)));
        }
        foreach ($configured as $entry) {
            if (!is_string($entry) || trim($entry) === '') {
                continue;
            }
            $entry = trim($entry);
            if (str_contains($entry, '/')) {
                if (self::ipInCidr($ip, $entry)) {
                    return true;
                }
                continue;
            }
            if (filter_var($entry, FILTER_VALIDATE_IP) !== false && @inet_pton($entry) === @inet_pton($ip)) {
                return true;
            }
        }
        return false;
    }

    public static function maybeHttpsRedirect(): void
    {
        $host = self::host();
        if ($host !== 'toonamora.my.id' && $host !== 'www.toonamora.my.id') {
            return;
        }
        $method = self::method();
        $uri = (string)($_SERVER['REQUEST_URI'] ?? '/');
        if ($uri === '' || $uri[0] !== '/') {
            $uri = '/';
        }
        // Host kanonik adalah apex. www -> apex hanya untuk GET/HEAD;
        // permintaan API non-GET tetap dilayani agar body tidak hilang.
        if ($host === 'www.toonamora.my.id' && ($method === 'GET' || $method === 'HEAD')) {
            header('Location: https://toonamora.my.id' . $uri, true, 301);
            exit;
        }
        if (self::isSecure()) {
            return;
        }
        if ($method === 'GET' || $method === 'HEAD') {
            header('Location: https://toonamora.my.id' . $uri, true, 301);
            exit;
        }
        // Redirect 301 pada POST akan menghilangkan body (termasuk token/body
        // JSON), jadi tolak di origin bila koneksi belum HTTPS. Edge Cloudflare
        // tetap wajib mengaktifkan Always Use HTTPS / redirect rule.
        http_response_code(426);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo Util::jsonEncode(['error' => 'HTTPS wajib untuk permintaan ini.', 'code' => 'https_required']);
        exit;
    }

    public static function cspNonce(): string
    {
        static $nonce = null;
        if ($nonce === null) {
            $nonce = base64_encode(random_bytes(16));
        }
        return $nonce;
    }

    /** Tambahkan nonce ke semua tag <script> pada HTML agar inline script tetap jalan tanpa 'unsafe-inline'. */
    public static function applyCspNonce(string $html): string
    {
        $nonce = self::cspNonce();
        $result = preg_replace_callback(
            '~<script\b([^>]*)>(.*?)(</script\s*>)~is',
            static function (array $match) use ($nonce): string {
                if (preg_match('/\bnonce\s*=/i', $match[1]) === 1) {
                    return $match[0];
                }
                return '<script nonce="' . $nonce . '"' . $match[1] . '>' . $match[2] . $match[3];
            },
            $html
        );
        return is_string($result) ? $result : $html;
    }

    public static function securityHeaders(): void
    {
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: SAMEORIGIN');
        header('Referrer-Policy: strict-origin-when-cross-origin');
        header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
        $nonce = self::cspNonce();
        header(
            "Content-Security-Policy: default-src 'self'; " .
            "script-src 'self' 'nonce-" . $nonce . "' https://static.cloudflareinsights.com https://www.gstatic.com; " .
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
        header('Access-Control-Allow-Headers: content-type, authorization, x-user-age, x-blocked-genres, x-download-retention-days');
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

    /** @var array<int,string> */
    private const CLOUDFLARE_PROXY_RANGES = [
        '173.245.48.0/20',
        '103.21.244.0/22',
        '103.22.200.0/22',
        '103.31.4.0/22',
        '141.101.64.0/18',
        '108.162.192.0/18',
        '190.93.240.0/20',
        '188.114.96.0/20',
        '197.234.240.0/22',
        '198.41.128.0/17',
        '162.158.0.0/15',
        '104.16.0.0/13',
        '104.24.0.0/14',
        '172.64.0.0/13',
        '131.0.72.0/22',
        '2400:cb00::/32',
        '2606:4700::/32',
        '2803:f800::/32',
        '2405:b500::/32',
        '2405:8100::/32',
        '2a06:98c0::/29',
        '2c0f:f248::/32',
    ];

    private static function ipInCidr(string $ip, string $cidr): bool
    {
        $ipBin = @inet_pton($ip);
        $parts = explode('/', $cidr, 2);
        $subnetBin = @inet_pton((string)($parts[0] ?? ''));
        if ($ipBin === false || $subnetBin === false || strlen($ipBin) !== strlen($subnetBin)) {
            return false;
        }
        $prefix = (int)($parts[1] ?? 0);
        $fullBytes = intdiv($prefix, 8);
        $extraBits = $prefix % 8;
        if ($fullBytes > 0 && substr($ipBin, 0, $fullBytes) !== substr($subnetBin, 0, $fullBytes)) {
            return false;
        }
        if ($extraBits === 0) {
            return true;
        }
        $mask = (0xFF << (8 - $extraBits)) & 0xFF;
        return (ord($ipBin[$fullBytes]) & $mask) === (ord($subnetBin[$fullBytes]) & $mask);
    }

    private static function isCloudflareAddress(string $ip): bool
    {
        foreach (self::CLOUDFLARE_PROXY_RANGES as $cidr) {
            if (self::ipInCidr($ip, $cidr)) {
                return true;
            }
        }
        return false;
    }

    /**
     * IP klien untuk rate limit. Header CF-Connecting-IP hanya dipercaya bila
     * request benar-benar datang dari edge Cloudflare, bukan dari koneksi langsung.
     */
    public static function clientIp(): string
    {
        $remote = trim((string)($_SERVER['REMOTE_ADDR'] ?? ''));
        if ($remote !== '' && self::isCloudflareAddress($remote)) {
            $forwarded = trim((string)($_SERVER['HTTP_CF_CONNECTING_IP'] ?? ''));
            if ($forwarded !== '' && filter_var($forwarded, FILTER_VALIDATE_IP) !== false) {
                return $forwarded;
            }
        }
        return $remote !== '' ? $remote : '0.0.0.0';
    }

    public static function json(int $status, mixed $data, array $extraHeaders = [], bool $noStore = false): void
    {
        http_response_code($status);
        self::corsHeaders();
        // API tetap boleh diambil crawler untuk merender halaman SPA, tapi
        // respons JSON-nya sendiri tidak boleh masuk indeks pencarian.
        header('X-Robots-Tag: noindex, nofollow');
        header('Content-Type: application/json');
        $hasCacheControl = $noStore;
        foreach (array_keys($extraHeaders) as $name) {
            if (strcasecmp((string)$name, 'Cache-Control') === 0) {
                $hasCacheControl = true;
                break;
            }
        }
        if ($noStore) {
            header('Cache-Control: no-store');
        }
        foreach ($extraHeaders as $name => $value) {
            if ($noStore && strcasecmp((string)$name, 'Cache-Control') === 0) {
                continue;
            }
            header($name . ': ' . $value);
        }
        if (!$hasCacheControl) {
            header('Cache-Control: no-store');
        }
        $body = Util::jsonEncode($data);
        header('Content-Length: ' . strlen($body));
        if (self::method() !== 'HEAD') {
            echo $body;
        }
        exit;
    }

    public static function ok(mixed $data, bool $noStore = false, array $headers = []): void
    {
        self::json(200, $data, $headers, $noStore);
    }

    public static function error(int $status, string $message, array $headers = []): void
    {
        self::json($status, ['error' => $message], $headers);
    }

    public static function notModified(array $headers = []): void
    {
        http_response_code(304);
        self::corsHeaders();
        foreach ($headers as $name => $value) {
            header($name . ': ' . $value);
        }
        exit;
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

    /** @return string|null null bila body melebihi batas. */
    public static function rawBody(int $maxBytes = self::MAX_JSON_BODY): ?string
    {
        $limit = max(1, $maxBytes);
        $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
        if ($raw === false || strlen($raw) > $limit) {
            return null;
        }
        return $raw;
    }

    /** @return array{0:bool,1:mixed} */
    public static function jsonBody(): array
    {
        $raw = self::rawBody();
        if ($raw === null || trim($raw) === '') {
            return [false, null];
        }
        $decoded = json_decode($raw, true);
        if (json_last_error() !== JSON_ERROR_NONE) {
            return [false, null];
        }
        return [true, $decoded];
    }
}
