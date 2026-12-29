<?php
declare(strict_types=1);

final class MalValidationException extends RuntimeException {}
final class MalAuthException extends RuntimeException {}
final class MalConfigException extends RuntimeException {}
final class MalNotConnectedException extends RuntimeException {}
final class MalReauthException extends RuntimeException {}
final class MalTokenRejectedException extends RuntimeException {}
final class MalCatalogRequiredException extends RuntimeException {}
final class MalUnavailableException extends RuntimeException {}

final class MalApiException extends RuntimeException
{
    public int $httpStatus;

    public function __construct(string $message, int $httpStatus = 0)
    {
        parent::__construct($message);
        $this->httpStatus = $httpStatus;
    }
}

final class Mal
{
    public const STATE_COOKIE = 'toonamora_mal_state';

    private const AUTHORIZE_URL = 'https://myanimelist.net/v1/oauth2/authorize';
    private const TOKEN_URL = 'https://myanimelist.net/v1/oauth2/token';
    private const API_BASE = 'https://api.myanimelist.net/v2';
    private const MAX_SYNC_ITEMS = 10;
    private const MAX_SEARCH_QUERIES = 4;
    private const MAX_SEARCH_QUERY_BYTES = 64;
    private const NEGATIVE_MAPPING_TTL = 1209600;
    private const NEGATIVE_MAPPING_MARKER = 'unmatched:v2';
    private const API_MIN_INTERVAL_US = 350000;
    private const IMPORT_PAGE_MAX = 100;
    private const LIST_PAGE_LIMIT = 1000;
    private const LIST_MAX_PAGES = 20;

    private static float $lastApiRequestAt = 0.0;
    /** @var array<string,array<int,string>>|null */
    private static ?array $catalogTitleIndex = null;

    public static function configured(): bool
    {
        try {
            $clientId = trim((string)Config::get('mal_client_id', ''));
            $secret = trim((string)Config::get('mal_client_secret', ''));
            $tokenKey = trim((string)Config::get('mal_token_key', ''));
            $supabaseUrl = trim((string)Config::get('supabase_url', ''));
            $supabaseKey = trim((string)Config::get('supabase_publishable_key', ''));
            if ($clientId === '' || $secret === '' || $tokenKey === '' || $supabaseKey === '') {
                return false;
            }
            if (!preg_match('~^https?://~i', $supabaseUrl)) {
                return false;
            }
            if (self::redirectUri() === '') {
                return false;
            }
            return function_exists('curl_init') && function_exists('openssl_encrypt');
        } catch (Throwable) {
            return false;
        }
    }

    public static function redirectUri(): string
    {
        $configured = trim((string)Config::get('mal_redirect_uri', ''));
        if ($configured !== '') {
            return $configured;
        }
        return Config::siteUrl() . '/oauth/mal/callback';
    }

    private static function requireConfigured(): void
    {
        if (!self::configured()) {
            throw new MalConfigException('Integrasi MyAnimeList belum dikonfigurasi.');
        }
    }

    /** @return array{url:string,key:string} */
    private static function supabaseConfig(): array
    {
        $url = rtrim(trim((string)Config::get('supabase_url', '')), '/');
        $key = trim((string)Config::get('supabase_publishable_key', ''));
        if (!preg_match('~^https?://~i', $url) || $key === '') {
            throw new MalConfigException('Kredensial server Supabase belum lengkap.');
        }
        return ['url' => $url, 'key' => $key];
    }

    /** @return array{client_id:string,client_secret:string} */
    private static function clientCredentials(): array
    {
        $clientId = trim((string)Config::get('mal_client_id', ''));
        $secret = trim((string)Config::get('mal_client_secret', ''));
        if ($clientId === '' || $secret === '') {
            throw new MalConfigException('Kredensial MyAnimeList belum lengkap.');
        }
        return ['client_id' => $clientId, 'client_secret' => $secret];
    }

    /**
     * Verifikasi bearer token Supabase lewat endpoint /auth/v1/user.
     * Mengembalikan UUID pengguna ToonAmora.
     */
    public static function authenticateRequest(): string
    {
        $header = trim(Http::header('authorization'));
        if (!preg_match('/^Bearer\s+([A-Za-z0-9._~+\/=-]+)$/i', $header, $match)) {
            throw new MalAuthException('Bearer token tidak ditemukan.');
        }
        $token = $match[1];
        if (strlen($token) < 20 || strlen($token) > 8192 || count(explode('.', $token)) !== 3) {
            throw new MalAuthException('Bearer token tidak valid.');
        }

        $cfg = self::supabaseConfig();
        $res = self::curlRequest(
            'GET',
            $cfg['url'] . '/auth/v1/user',
            [
                'Authorization: Bearer ' . $token,
                'apikey: ' . $cfg['key'],
                'Accept: application/json',
            ],
            null,
            8
        );
        if ($res['error'] !== '') {
            error_log('[TOONAMORA] Supabase auth gagal terhubung: ' . $res['error']);
            throw new MalUnavailableException('Layanan akun tidak dapat dihubungi.');
        }
        if (in_array($res['status'], [400, 401, 403], true)) {
            throw new MalAuthException('Sesi akun tidak valid.');
        }
        if ($res['status'] !== 200) {
            error_log('[TOONAMORA] Supabase auth HTTP ' . $res['status']);
            throw new MalUnavailableException('Layanan akun sedang bermasalah.');
        }
        $data = json_decode($res['body'], true);
        if (!is_array($data)) {
            throw new MalUnavailableException('Respons layanan akun tidak valid.');
        }
        $id = strtolower(trim((string)($data['id'] ?? '')));
        if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/', $id)) {
            throw new MalUnavailableException('Identitas akun tidak valid.');
        }
        return $id;
    }

    /** @return array{authorize_url:string,start_url:string,state:string} */
    public static function createConnect(string $userId): array
    {
        self::requireConfigured();
        MalStore::ensureSchema();
        $state = bin2hex(random_bytes(32));
        $verifier = rtrim(strtr(base64_encode(random_bytes(48)), '+/', '-_'), '=');
        MalStore::createState(hash('sha256', $state), $userId, $verifier, 600);
        return [
            'authorize_url' => self::authorizeUrl($state, $verifier),
            'start_url' => self::startUrl($state),
            'state' => $state,
        ];
    }

    public static function startUrl(string $state): string
    {
        $query = http_build_query(['state' => $state], '', '&', PHP_QUERY_RFC3986);
        return rtrim(Config::siteUrl(), '/') . '/oauth/mal/start?' . $query;
    }

    public static function setStateCookie(string $state): void
    {
        if (headers_sent()) {
            return;
        }
        setcookie(self::STATE_COOKIE, hash('sha256', $state), [
            'expires' => time() + 600,
            'path' => '/oauth/mal/callback',
            'secure' => Http::isSecure(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function clearStateCookie(): void
    {
        if (headers_sent()) {
            return;
        }
        setcookie(self::STATE_COOKIE, '', [
            'expires' => time() - 3600,
            'path' => '/oauth/mal/callback',
            'secure' => Http::isSecure(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    public static function verifyStateCookie(string $state): bool
    {
        $stored = $_COOKIE[self::STATE_COOKIE] ?? '';
        if (!is_string($stored) || $stored === '') {
            return false;
        }
        return hash_equals(hash('sha256', $state), $stored);
    }

    public static function authorizeUrl(string $state, string $verifier): string
    {
        $client = self::clientCredentials();
        return self::AUTHORIZE_URL . '?' . http_build_query([
            'response_type' => 'code',
            'client_id' => $client['client_id'],
            'state' => $state,
            'redirect_uri' => self::redirectUri(),
            'code_challenge' => $verifier,
            'code_challenge_method' => 'plain',
        ], '', '&', PHP_QUERY_RFC3986);
    }

    /**
     * @return array{access_token:string,refresh_token:string,expires_at:int}
     */
    public static function exchangeCode(string $code, string $verifier): array
    {
        self::requireConfigured();
        $client = self::clientCredentials();
        $tokens = self::requestTokens([
            'client_id' => $client['client_id'],
            'client_secret' => $client['client_secret'],
            'grant_type' => 'authorization_code',
            'code' => $code,
            'redirect_uri' => self::redirectUri(),
            'code_verifier' => $verifier,
        ]);
        if (($tokens['refresh_token'] ?? '') === '') {
            throw new MalTokenRejectedException('Refresh token tidak diterima.');
        }
        return $tokens;
    }

    /** @return array{id:int,name:string} */
    public static function fetchMe(string $accessToken): array
    {
        $res = self::curlRequest(
            'GET',
            self::API_BASE . '/users/@me',
            [
                'Authorization: Bearer ' . $accessToken,
                'Accept: application/json',
            ],
            null,
            12
        );
        if ($res['error'] !== '') {
            throw new MalApiException('Profil MyAnimeList tidak dapat dihubungi.', 0);
        }
        if ($res['status'] !== 200) {
            throw new MalApiException('Profil MyAnimeList ditolak (HTTP ' . $res['status'] . ').', $res['status']);
        }
        $data = json_decode($res['body'], true);
        if (!is_array($data)) {
            throw new MalApiException('Respons profil MyAnimeList tidak valid.', 200);
        }
        $id = (int)($data['id'] ?? 0);
        if ($id <= 0) {
            throw new MalApiException('ID pengguna MyAnimeList tidak valid.', 200);
        }
        $name = trim((string)($data['name'] ?? ''));
        if ($name === '') {
            $name = 'MAL #' . $id;
        }
        return ['id' => $id, 'name' => substr($name, 0, 191)];
    }

    /**
     * @param array<string,string> $fields
     * @return array{access_token:string,refresh_token:string,expires_at:int}
     */
    private static function requestTokens(array $fields): array
    {
        $res = self::curlRequest(
            'POST',
            self::TOKEN_URL,
            [
                'Accept: application/json',
                'Content-Type: application/x-www-form-urlencoded',
            ],
            http_build_query($fields, '', '&', PHP_QUERY_RFC3986),
            15
        );
        if ($res['error'] !== '') {
            throw new MalApiException('Token MyAnimeList tidak dapat dihubungi.', 0);
        }
        if ($res['status'] === 0 || $res['status'] === 429 || $res['status'] >= 500) {
            throw new MalApiException('Token MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
        }
        if ($res['status'] !== 200) {
            throw new MalTokenRejectedException('Permintaan token MyAnimeList ditolak (HTTP ' . $res['status'] . ').');
        }
        $data = json_decode($res['body'], true);
        if (!is_array($data)) {
            throw new MalApiException('Respons token MyAnimeList tidak valid.', 200);
        }
        $access = trim((string)($data['access_token'] ?? ''));
        $refresh = trim((string)($data['refresh_token'] ?? ''));
        $expiresIn = (int)($data['expires_in'] ?? 3600);
        if ($access === '') {
            throw new MalTokenRejectedException('Access token MyAnimeList kosong.');
        }
        return [
            'access_token' => $access,
            'refresh_token' => $refresh,
            'expires_at' => time() + max(60, $expiresIn),
        ];
    }

    /** @return array<string,mixed> */
    public static function status(string $userId): array
    {
        MalStore::ensureSchema();
        $account = MalStore::getAccount($userId);
        if ($account === null) {
            return [
                'configured' => true,
                'connected' => false,
                'needs_reauth' => false,
                'mal_username' => '',
                'mal_user_id' => null,
                'connected_at' => null,
                'last_sync_at' => null,
                'last_sync_error' => null,
            ];
        }
        $needsReauth = (int)($account['needs_reauth'] ?? 0) === 1;
        return [
            'configured' => true,
            'connected' => !$needsReauth,
            'needs_reauth' => $needsReauth,
            'mal_username' => (string)($account['mal_username'] ?? ''),
            'mal_user_id' => $needsReauth ? null : (int)($account['mal_user_id'] ?? 0),
            'connected_at' => (int)($account['connected_at'] ?? 0),
            'last_sync_at' => $account['last_sync_at'] !== null ? (int)$account['last_sync_at'] : null,
            'last_sync_error' => $account['last_sync_error'] !== null ? (string)$account['last_sync_error'] : null,
        ];
    }

    public static function disconnect(string $userId): void
    {
        MalStore::ensureSchema();
        MalStore::deleteAccount($userId);
    }

    /** @return array<string,mixed> */
    public static function items(string $userId): array
    {
        MalStore::ensureSchema();
        return ['items' => MalStore::listSyncItems($userId, 100)];
    }

    /**
     * Skor rating MyAnimeList 0..10 (0 berarti belum diberi rating). Null bila
     * nilai tidak valid.
     */
    public static function normalizeScore(mixed $raw): ?int
    {
        if (is_int($raw)) {
            $score = $raw;
        } elseif (is_string($raw) && preg_match('/^\d{1,2}$/', trim($raw)) === 1) {
            $score = (int)trim($raw);
        } elseif (is_float($raw) && floor($raw) === $raw) {
            $score = (int)$raw;
        } else {
            return null;
        }
        return $score >= 0 && $score <= 10 ? $score : null;
    }

    /**
     * Ambil rating MyAnimeList untuk judul yang sudah dipetakan, tanpa
     * melakukan pencarian/mapping baru.
     *
     * @return array<string,mixed>
     */
    public static function rating(string $userId, string $rawSlug): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $slug = trim($rawSlug);
        if ($slug === '' || strlen($slug) > 255 || preg_match('/[\x00-\x1F\x7F]/', $slug) === 1) {
            throw new MalValidationException('Slug judul tidak valid.');
        }
        $detail = Catalog::readDetail($slug);
        if ($detail === null) {
            throw new MalValidationException('Judul tidak ditemukan di katalog.');
        }
        $canonical = trim((string)($detail['slug'] ?? $slug));
        if ($canonical === '') {
            $canonical = $slug;
        }

        return MalStore::withUserLock($userId, static function () use ($userId, $canonical): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }
            $mapping = MalStore::getMapping($canonical);
            $malId = (int)($mapping['mal_manga_id'] ?? 0);
            if ($malId <= 0) {
                return [
                    'ok' => true,
                    'mapped' => false,
                    'slug' => $canonical,
                    'mal_id' => null,
                    'score' => 0,
                    'status' => '',
                ];
            }
            $res = self::apiRequest(
                $userId,
                $account,
                'GET',
                '/manga/' . $malId . '?fields=' . rawurlencode('my_list_status')
            );
            if ($res['status'] === 404) {
                MalStore::deleteMapping($canonical);
                return [
                    'ok' => true,
                    'mapped' => false,
                    'slug' => $canonical,
                    'mal_id' => null,
                    'score' => 0,
                    'status' => '',
                ];
            }
            if ($res['status'] !== 200 || !is_array($res['data'])) {
                throw new MalApiException('Detail manga MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
            }
            $list = is_array($res['data']['my_list_status'] ?? null) ? $res['data']['my_list_status'] : null;
            return [
                'ok' => true,
                'mapped' => true,
                'slug' => $canonical,
                'mal_id' => $malId,
                'score' => max(0, min(10, (int)($list['score'] ?? 0))),
                'status' => $list !== null ? strtolower(trim((string)($list['status'] ?? ''))) : '',
            ];
        });
    }

    /**
     * Simpan rating MyAnimeList (0 menghapus rating). Judul yang belum
     * dipetakan dicocokkan otomatis lebih dulu; bila ambigu pengguna harus
     * memilih judul di halaman Akun.
     *
     * @return array<string,mixed>
     */
    public static function setRating(string $userId, string $rawSlug, int $score): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $slug = trim($rawSlug);
        if ($slug === '' || strlen($slug) > 255 || preg_match('/[\x00-\x1F\x7F]/', $slug) === 1) {
            throw new MalValidationException('Slug judul tidak valid.');
        }
        if ($score < 0 || $score > 10) {
            throw new MalValidationException('Rating harus berupa angka 0 sampai 10.');
        }
        $detail = Catalog::readDetail($slug);
        if ($detail === null) {
            throw new MalValidationException('Judul tidak ditemukan di katalog.');
        }
        $canonical = trim((string)($detail['slug'] ?? $slug));
        if ($canonical === '') {
            $canonical = $slug;
        }
        $titles = self::sourceTitlesFromDetail($detail);
        $localType = self::detailType($detail);
        $localAuthors = self::authorsFromDetail($detail);

        return MalStore::withUserLock($userId, static function () use ($userId, $canonical, $titles, $localType, $localAuthors, $score): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }

            $mapping = MalStore::getMapping($canonical);
            $malId = (int)($mapping['mal_manga_id'] ?? 0);
            if ($malId <= 0) {
                if (strtolower(trim((string)($mapping['mapping_status'] ?? ''))) === 'ambiguous') {
                    throw new MalValidationException('Judul ini cocok dengan beberapa entri MyAnimeList. Pilih judul yang benar di halaman Akun terlebih dahulu.');
                }
                if ($titles === []) {
                    throw new MalValidationException('Judul tidak memiliki nama yang dapat dicocokkan.');
                }
                $match = self::findMangaMapping($userId, $account, $titles, $localType, $localAuthors);
                if ($match === null) {
                    MalStore::saveMapping($canonical, 0, self::NEGATIVE_MAPPING_MARKER, '', 0.0, 0, 'unmatched', null);
                    throw new MalValidationException('Judul tidak ditemukan di MyAnimeList.');
                }
                if (!empty($match['ambiguous'])) {
                    $candidates = is_array($match['candidates'] ?? null) ? $match['candidates'] : [];
                    MalStore::saveMapping($canonical, 0, self::NEGATIVE_MAPPING_MARKER, '', 0.0, 0, 'ambiguous', $candidates);
                    throw new MalValidationException('Judul ini cocok dengan beberapa entri MyAnimeList. Pilih judul yang benar di halaman Akun terlebih dahulu.');
                }
                $malId = (int)($match['id'] ?? 0);
                if ($malId <= 0) {
                    throw new MalValidationException('Judul tidak ditemukan di MyAnimeList.');
                }
                MalStore::saveMapping(
                    $canonical,
                    $malId,
                    (string)($match['title'] ?? ''),
                    (string)($match['matched_title'] ?? ''),
                    (float)($match['score'] ?? 0),
                    (int)($match['num_chapters'] ?? 0),
                    'matched',
                    null
                );
            }

            // PATCH parsial: skor dan field lain yang tidak dikirim tetap aman.
            $update = self::updateListStatus($userId, $account, $malId, ['score' => (string)$score]);
            if ($update['status'] === 404) {
                MalStore::deleteMapping($canonical);
                throw new MalApiException('Manga tidak ditemukan di MyAnimeList (404).', 404);
            }
            if ($update['status'] !== 200 || !is_array($update['data'])) {
                throw new MalApiException('Update rating MyAnimeList gagal (HTTP ' . $update['status'] . ').', $update['status']);
            }
            $afterScore = array_key_exists('score', $update['data']) ? (int)$update['data']['score'] : $score;
            $afterStatus = strtolower(trim((string)($update['data']['status'] ?? '')));
            return [
                'ok' => true,
                'mapped' => true,
                'slug' => $canonical,
                'mal_id' => $malId,
                'score' => max(0, min(10, $afterScore)),
                'status' => $afterStatus,
            ];
        });
    }

    /**
     * Simpan pilihan manual pengguna untuk judul yang ambigu/tidak cocok.
     *
     * @return array<string,mixed>
     */
    public static function setMapping(string $userId, string $rawSlug, int $malId): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $slug = trim($rawSlug);
        if ($slug === '' || strlen($slug) > 255 || preg_match('/[\x00-\x1F\x7F]/', $slug) === 1) {
            throw new MalValidationException('Slug judul tidak valid.');
        }
        if ($malId <= 0) {
            throw new MalValidationException('ID manga MyAnimeList tidak valid.');
        }
        $detail = Catalog::readDetail($slug);
        if ($detail === null) {
            throw new MalValidationException('Judul tidak ditemukan di katalog.');
        }
        $canonical = trim((string)($detail['slug'] ?? $slug));
        if ($canonical === '') {
            $canonical = $slug;
        }

        return MalStore::withUserLock($userId, static function () use ($userId, $canonical, $detail, $malId): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }
            $res = self::apiRequest(
                $userId,
                $account,
                'GET',
                '/manga/' . $malId . '?fields=' . rawurlencode(
                    'id,title,num_chapters,media_type,authors{first_name,last_name},my_list_status'
                )
            );
            if ($res['status'] === 404) {
                throw new MalValidationException('Manga tidak ditemukan di MyAnimeList.');
            }
            if ($res['status'] !== 200 || !is_array($res['data'])) {
                throw new MalApiException('Detail manga MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
            }
            $manga = $res['data'];
            $malTitle = trim((string)($manga['title'] ?? ''));
            if ($malTitle === '') {
                $malTitle = 'MAL #' . $malId;
            }
            $localTitle = trim((string)($detail['title'] ?? $canonical));
            MalStore::saveMapping(
                $canonical,
                $malId,
                $malTitle,
                $localTitle,
                1.0,
                max(0, (int)($manga['num_chapters'] ?? 0)),
                'manual',
                null
            );
            return [
                'ok' => true,
                'slug' => $canonical,
                'mal_id' => $malId,
                'mal_title' => $malTitle,
                'num_chapters' => max(0, (int)($manga['num_chapters'] ?? 0)),
            ];
        });
    }

    /**
     * Tarik satu halaman daftar manga MyAnimeList lalu impor ke data lokal
     * (bookmark + chapter terbaca). Pemanggil mengulang dengan offset
     * berikutnya selama has_more bernilai true.
     *
     * @return array<string,mixed>
     */
    public static function importList(string $userId, int $offset = 0, int $limit = 100): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $offset = max(0, $offset);
        $limit = max(1, min(self::IMPORT_PAGE_MAX, $limit));

        return MalStore::withUserLock($userId, static function () use ($userId, $offset, $limit): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }

            [$entries, $hasMore] = self::fetchMangaListPage($userId, $account, $offset, $limit);
            $malIds = array_map(static fn(array $entry): int => (int)($entry['id'] ?? 0), $entries);
            $reverse = MalStore::findMappedSlugsByMalIds($malIds);
            $index = self::catalogTitleIndex();

            $imported = [];
            $unmatched = [];
            $ambiguous = [];
            foreach ($entries as $entry) {
                $malId = (int)($entry['id'] ?? 0);
                if ($malId <= 0) {
                    continue;
                }
                $malTitle = trim((string)($entry['title'] ?? ''));
                $slug = $reverse[$malId] ?? '';
                $matchScore = 0.96;
                $matchedTitle = $malTitle;
                if ($slug !== '' && Catalog::readDetail($slug) === null) {
                    $slug = '';
                }
                if ($slug === '') {
                    $match = self::findCatalogSlugForMalEntry($entry, $index);
                    if ($match['status'] === 'matched') {
                        $slug = (string)$match['slug'];
                        $matchedTitle = (string)($match['matched_title'] ?? $malTitle);
                        $matchScore = (float)($match['score'] ?? 0.96);
                    } elseif ($match['status'] === 'ambiguous') {
                        $ambiguous[] = [
                            'mal_id' => $malId,
                            'title' => $malTitle,
                            'candidates' => $match['candidates'] ?? [],
                        ];
                        continue;
                    }
                }
                if ($slug === '') {
                    $unmatched[] = ['mal_id' => $malId, 'title' => $malTitle];
                    continue;
                }
                $detail = Catalog::readDetail($slug);
                if ($detail === null) {
                    $unmatched[] = ['mal_id' => $malId, 'title' => $malTitle];
                    continue;
                }
                $canonical = trim((string)($detail['slug'] ?? $slug));
                if ($canonical === '') {
                    $canonical = $slug;
                }
                $existing = MalStore::getMapping($canonical);
                if ($existing === null || (int)($existing['mal_manga_id'] ?? 0) <= 0) {
                    MalStore::saveMapping(
                        $canonical,
                        $malId,
                        $malTitle,
                        $matchedTitle,
                        $matchScore,
                        max(0, (int)($entry['num_chapters'] ?? 0)),
                        'imported',
                        null
                    );
                }

                $list = is_array($entry['list_status'] ?? null) ? $entry['list_status'] : [];
                $listStatus = strtolower(trim((string)($list['status'] ?? '')));
                $progress = max(0, (int)($list['num_chapters_read'] ?? 0));
                $numChapters = max(0, (int)($entry['num_chapters'] ?? 0));
                $target = self::importedTargetProgress($listStatus, $progress, $numChapters, $detail);
                $chapterKeys = self::chapterKeysForProgress($detail, $target);
                $localTitle = trim((string)($detail['title'] ?? $canonical));
                MalStore::saveSyncItem(
                    $userId,
                    $canonical,
                    $malId,
                    $localTitle,
                    'imported',
                    'mal_list',
                    $progress,
                    $listStatus,
                    $malTitle,
                    true,
                    $target
                );
                $imported[] = [
                    'slug' => $canonical,
                    'title' => $localTitle,
                    'mal_id' => $malId,
                    'mal_title' => $malTitle,
                    'list_status' => $listStatus,
                    'progress' => $progress,
                    'target_progress' => $target,
                    'chapter_keys' => $chapterKeys,
                    'bookmark_data' => in_array($listStatus, ['reading', 'plan_to_read', 'on_hold'], true)
                        ? self::buildBookmarkData($canonical, $detail)
                        : null,
                ];
            }

            MalStore::touchSync($userId, null);
            $fresh = MalStore::getAccount($userId);
            return [
                'ok' => true,
                'offset' => $offset,
                'limit' => $limit,
                'has_more' => $hasMore,
                'next_offset' => $offset + count($entries),
                'imported_count' => count($imported),
                'unmatched_count' => count($unmatched),
                'ambiguous_count' => count($ambiguous),
                'imported' => $imported,
                'unmatched' => array_slice($unmatched, 0, 25),
                'ambiguous' => array_slice($ambiguous, 0, 25),
                'last_sync_at' => is_array($fresh) && $fresh['last_sync_at'] !== null
                    ? (int)$fresh['last_sync_at']
                    : time(),
                'last_sync_error' => is_array($fresh) && $fresh['last_sync_error'] !== null
                    ? (string)$fresh['last_sync_error']
                    : null,
            ];
        });
    }

    /**
     * @return array<string,mixed>
     */
    public static function sync(string $userId, mixed $rawItems, bool $force = false): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $groups = self::normalizeSyncItems($rawItems);

        return MalStore::withUserLock($userId, static function () use ($userId, $groups, $force): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }

            // Daftar MAL dibaca sekali per permintaan. Status dan progres dari
            // daftar ini dipakai untuk aturan konflik dua arah sebelum update.
            $remoteList = self::fetchMangaList($userId, $account);

            $results = [];
            $synced = 0;
            $importedCount = 0;
            $skipped = 0;
            $failed = 0;
            $abortOutcome = null;

            foreach ($groups as $group) {
                $canonical = (string)$group['canonical'];
                $maxRead = (int)$group['max_read'];
                $bookmarked = (bool)$group['bookmarked'];
                if ($abortOutcome !== null) {
                    $outcome = $abortOutcome;
                } else {
                    try {
                        $outcome = self::syncOne(
                            $userId,
                            $account,
                            $canonical,
                            $maxRead,
                            $bookmarked,
                            $force,
                            $remoteList
                        );
                    } catch (MalReauthException $e) {
                        MalStore::touchSync($userId, 'reauth_required');
                        throw $e;
                    } catch (MalApiException $e) {
                        error_log('[TOONAMORA] MAL sync ' . $canonical . ': ' . $e->getMessage());
                        $reason = 'api_error';
                        if ($e->httpStatus === 0) {
                            $reason = 'network_error';
                            $abortOutcome = ['status' => 'failed', 'reason' => $reason];
                        } elseif ($e->httpStatus === 429) {
                            $reason = 'rate_limited';
                            $abortOutcome = ['status' => 'failed', 'reason' => $reason];
                        } elseif ($e->httpStatus === 403) {
                            $reason = 'forbidden';
                            $abortOutcome = ['status' => 'failed', 'reason' => $reason];
                        }
                        $outcome = ['status' => 'failed', 'reason' => $reason];
                    } catch (Throwable $e) {
                        error_log('[TOONAMORA] MAL sync ' . $canonical . ': ' . $e->getMessage());
                        $outcome = ['status' => 'failed', 'reason' => 'server_error'];
                    }
                }

                $title = (string)($outcome['_local_title'] ?? $canonical);
                $malId = (int)($outcome['mal_id'] ?? 0);
                $malTitle = (string)($outcome['title'] ?? '');
                $progress = (int)($outcome['progress'] ?? $maxRead);
                $listStatus = (string)($outcome['list_status'] ?? '');
                $importedProgress = (int)($outcome['_imported_progress'] ?? 0);
                foreach ($group['slugs'] as $slug) {
                    $item = $outcome;
                    unset($item['_local_title'], $item['_imported_progress']);
                    $item['slug'] = $slug;
                    $results[] = $item;
                    if ($outcome['status'] === 'synced') {
                        $synced++;
                    } elseif ($outcome['status'] === 'imported') {
                        $importedCount++;
                    } elseif ($outcome['status'] === 'failed') {
                        $failed++;
                    } else {
                        $skipped++;
                    }
                }
                MalStore::saveSyncItem(
                    $userId,
                    $canonical,
                    $malId,
                    $title,
                    (string)($outcome['status'] ?? 'skipped'),
                    (string)($outcome['reason'] ?? ''),
                    $progress,
                    $listStatus,
                    $malTitle,
                    $bookmarked,
                    $importedProgress
                );
            }

            MalStore::touchSync(
                $userId,
                $failed > 0 ? $failed . ' judul gagal disinkronkan.' : null
            );
            $fresh = MalStore::getAccount($userId);

            return [
                'ok' => true,
                'synced' => $synced,
                'imported' => $importedCount,
                'skipped' => $skipped,
                'failed' => $failed,
                'results' => $results,
                'last_sync_at' => is_array($fresh) && $fresh['last_sync_at'] !== null
                    ? (int)$fresh['last_sync_at']
                    : time(),
                'last_sync_error' => is_array($fresh) && $fresh['last_sync_error'] !== null
                    ? (string)$fresh['last_sync_error']
                    : null,
            ];
        });
    }

    /**
     * @return array<int,array{canonical:string,max_read:int,bookmarked:bool,slugs:array<int,string>}>
     */
    private static function normalizeSyncItems(mixed $rawItems): array
    {
        if (!is_array($rawItems) || !array_is_list($rawItems)) {
            throw new MalValidationException('Daftar progres tidak valid.');
        }
        if (count($rawItems) === 0) {
            throw new MalValidationException('Tidak ada progres chapter untuk disinkronkan.');
        }
        if (count($rawItems) > self::MAX_SYNC_ITEMS) {
            throw new MalValidationException('Terlalu banyak judul dalam satu permintaan.');
        }

        $groups = [];
        foreach ($rawItems as $item) {
            if (!is_array($item)) {
                throw new MalValidationException('Format progres tidak valid.');
            }
            $slug = $item['slug'] ?? null;
            if (!is_string($slug)) {
                throw new MalValidationException('Slug judul tidak valid.');
            }
            $slug = trim($slug);
            if ($slug === '' || strlen($slug) > 255 || preg_match('/[\x00-\x1F\x7F]/', $slug) === 1) {
                throw new MalValidationException('Slug judul tidak valid.');
            }
            $bookmarked = filter_var($item['bookmarked'] ?? false, FILTER_VALIDATE_BOOLEAN);
            $rawProgress = $item['max_read'] ?? 0;
            if (!is_int($rawProgress) && !is_float($rawProgress) && !(is_string($rawProgress) && is_numeric($rawProgress))) {
                throw new MalValidationException('Progres chapter tidak valid.');
            }
            $numeric = (float)$rawProgress;
            if (!is_finite($numeric) || $numeric < 0) {
                throw new MalValidationException('Progres chapter tidak valid.');
            }
            $maxRead = (int)floor($numeric);
            if ($maxRead < 1 && !$bookmarked) {
                continue;
            }
            $maxRead = min($maxRead, 1000000);

            $canonical = trim(Aliases::resolve($slug));
            if ($canonical === '') {
                $canonical = $slug;
            }
            if (!isset($groups[$canonical])) {
                $groups[$canonical] = [
                    'canonical' => $canonical,
                    'max_read' => $maxRead,
                    'bookmarked' => $bookmarked,
                    'slugs' => [],
                ];
            } else {
                $groups[$canonical]['max_read'] = max($groups[$canonical]['max_read'], $maxRead);
                $groups[$canonical]['bookmarked'] = $groups[$canonical]['bookmarked'] || $bookmarked;
            }
            if (!in_array($slug, $groups[$canonical]['slugs'], true)) {
                $groups[$canonical]['slugs'][] = $slug;
            }
        }
        if ($groups === []) {
            throw new MalValidationException('Tidak ada progres chapter yang valid untuk disinkronkan.');
        }
        return array_values($groups);
    }

    /**
     * @param array<string,mixed> $account
     * @param array<int,array<string,mixed>> $remoteList
     * @return array<string,mixed>
     */
    private static function syncOne(
        string $userId,
        array &$account,
        string $slug,
        int $maxRead,
        bool $bookmarked,
        bool $force,
        array $remoteList
    ): array {
        $detail = Catalog::readDetail($slug);
        if ($detail === null) {
            return [
                'status' => 'skipped',
                'reason' => 'unknown_title',
                '_local_title' => $slug,
                '_imported_progress' => 0,
            ];
        }
        $mapSlug = trim((string)($detail['slug'] ?? $slug));
        if ($mapSlug === '') {
            $mapSlug = $slug;
        }
        $localTitle = trim((string)($detail['title'] ?? $mapSlug));
        if ($localTitle === '') {
            $localTitle = $mapSlug;
        }
        $titles = self::sourceTitlesFromDetail($detail);
        if ($titles === []) {
            return [
                'status' => 'skipped',
                'reason' => 'unknown_title',
                '_local_title' => $localTitle,
                '_imported_progress' => 0,
            ];
        }
        $localType = self::detailType($detail);
        $localAuthors = self::authorsFromDetail($detail);

        $malId = 0;
        $mapping = MalStore::getMapping($mapSlug);
        $cachedCandidates = [];
        if ($mapping !== null) {
            $cachedId = (int)($mapping['mal_manga_id'] ?? 0);
            $cachedStatus = (string)($mapping['mapping_status'] ?? '');
            $cachedCandidates = is_array($mapping['candidates'] ?? null) ? $mapping['candidates'] : [];
            if ($cachedId > 0) {
                $malId = $cachedId;
            } elseif (
                !$force
                && in_array($cachedStatus, ['unmatched', 'ambiguous'], true)
                && time() - (int)($mapping['updated_at'] ?? 0) < self::NEGATIVE_MAPPING_TTL
            ) {
                $out = [
                    'status' => 'skipped',
                    'reason' => $cachedStatus === 'ambiguous' ? 'ambiguous' : 'unmatched',
                    'mal_id' => 0,
                    'title' => '',
                    'progress' => 0,
                    'list_status' => '',
                    '_local_title' => $localTitle,
                    '_imported_progress' => 0,
                ];
                if ($cachedStatus === 'ambiguous') {
                    $out['candidates'] = $cachedCandidates;
                }
                return $out;
            }
        }

        if ($malId <= 0) {
            $match = self::findMangaMapping($userId, $account, $titles, $localType, $localAuthors);
            if ($match === null) {
                MalStore::saveMapping(
                    $mapSlug,
                    0,
                    self::NEGATIVE_MAPPING_MARKER,
                    '',
                    0.0,
                    0,
                    'unmatched',
                    null
                );
                return [
                    'status' => 'skipped',
                    'reason' => 'unmatched',
                    'mal_id' => 0,
                    'title' => '',
                    'progress' => 0,
                    'list_status' => '',
                    '_local_title' => $localTitle,
                    '_imported_progress' => 0,
                ];
            }
            if (!empty($match['ambiguous'])) {
                $candidates = is_array($match['candidates'] ?? null) ? $match['candidates'] : [];
                MalStore::saveMapping(
                    $mapSlug,
                    0,
                    self::NEGATIVE_MAPPING_MARKER,
                    '',
                    0.0,
                    0,
                    'ambiguous',
                    $candidates
                );
                return [
                    'status' => 'skipped',
                    'reason' => 'ambiguous',
                    'mal_id' => 0,
                    'title' => '',
                    'progress' => 0,
                    'list_status' => '',
                    'candidates' => $candidates,
                    '_local_title' => $localTitle,
                    '_imported_progress' => 0,
                ];
            }
            $malId = (int)$match['id'];
            MalStore::saveMapping(
                $mapSlug,
                $malId,
                (string)($match['title'] ?? ''),
                (string)($match['matched_title'] ?? ''),
                (float)($match['score'] ?? 0),
                (int)($match['num_chapters'] ?? 0),
                'matched',
                null
            );
        }

        $remoteEntry = null;
        foreach ($remoteList as $entry) {
            if ((int)($entry['id'] ?? 0) === $malId) {
                $remoteEntry = $entry;
                break;
            }
        }
        if ($remoteEntry !== null) {
            $title = (string)($remoteEntry['title'] ?? '');
            $numChapters = max(0, (int)($remoteEntry['num_chapters'] ?? 0));
            $current = is_array($remoteEntry['list_status'] ?? null)
                ? $remoteEntry['list_status']
                : null;
        } else {
            $res = self::apiRequest(
                $userId,
                $account,
                'GET',
                '/manga/' . $malId . '?fields=' . rawurlencode(
                    'id,title,num_chapters,media_type,authors{first_name,last_name},my_list_status'
                )
            );
            if ($res['status'] === 404) {
                MalStore::deleteMapping($mapSlug);
                throw new MalApiException('Manga tidak ditemukan di MyAnimeList (404).', 404);
            }
            if ($res['status'] !== 200 || !is_array($res['data'])) {
                throw new MalApiException('Detail manga MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
            }
            $manga = $res['data'];
            $title = (string)($manga['title'] ?? '');
            $numChapters = max(0, (int)($manga['num_chapters'] ?? 0));
            $current = is_array($manga['my_list_status'] ?? null) ? $manga['my_list_status'] : null;
        }

        $currentStatus = $current !== null
            ? strtolower(trim((string)($current['status'] ?? '')))
            : '';
        $currentProgress = $current !== null
            ? max(0, (int)($current['num_chapters_read'] ?? 0))
            : 0;
        $remoteBookmark = in_array($currentStatus, ['reading', 'plan_to_read', 'on_hold'], true);
        $localProgressRaw = max(0, $maxRead);
        $targetProgress = $numChapters > 0 ? min($localProgressRaw, $numChapters) : $localProgressRaw;

        // Progres MAL yang lebih tinggi diimpor ke perangkat, bukan diturunkan.
        $remoteProgress = $currentProgress;
        if ($currentStatus === 'completed') {
            if ($numChapters > 0) {
                $remoteProgress = max($remoteProgress, $numChapters);
            } else {
                $localChapterCount = count(is_array($detail['chapters'] ?? null) ? $detail['chapters'] : []);
                $remoteProgress = max($remoteProgress, $localChapterCount);
            }
        }
        if ($remoteProgress > $targetProgress) {
            $chapterKeys = self::chapterKeysForProgress($detail, $remoteProgress);
            $out = [
                'status' => 'imported',
                'reason' => 'remote_progress',
                'mal_id' => $malId,
                'title' => $title,
                'progress' => $currentProgress,
                'list_status' => $currentStatus,
                'imported_progress' => $remoteProgress,
                'chapter_keys' => $chapterKeys,
                '_local_title' => $localTitle,
                '_imported_progress' => $remoteProgress,
            ];
            if ($remoteBookmark && !$bookmarked) {
                $out['bookmark_data'] = self::buildBookmarkData($mapSlug, $detail);
            }
            return $out;
        }

        $completionNow = $numChapters > 0 && $targetProgress >= $numChapters && $targetProgress >= 1;
        $desiredStatus = $completionNow
            ? 'completed'
            : ($targetProgress >= 1 ? 'reading' : ($bookmarked ? 'plan_to_read' : ''));
        $form = [];
        if ($currentStatus === '') {
            if ($desiredStatus === '') {
                return [
                    'status' => 'skipped',
                    'reason' => 'no_local_activity',
                    'mal_id' => $malId,
                    'title' => $title,
                    'progress' => 0,
                    'list_status' => '',
                    '_local_title' => $localTitle,
                    '_imported_progress' => 0,
                ];
            }
            $form['status'] = $desiredStatus;
            if ($targetProgress > 0) {
                $form['num_chapters_read'] = (string)$targetProgress;
            }
        } elseif ($currentStatus === 'completed') {
            // Status completed dipertahankan; hanya progres yang boleh naik.
            if ($targetProgress > $currentProgress) {
                $form['num_chapters_read'] = (string)$targetProgress;
            }
        } elseif ($currentStatus === 'on_hold' || $currentStatus === 'dropped') {
            // Shelf on_hold/dropped tidak dilawan; progres tetap boleh maju.
            if ($targetProgress > $currentProgress) {
                $form['num_chapters_read'] = (string)$targetProgress;
            }
        } else {
            if ($currentStatus === 'reading' || $currentStatus === 'plan_to_read') {
                if ($completionNow) {
                    $form['status'] = 'completed';
                } elseif ($currentStatus === 'plan_to_read' && $targetProgress >= 1) {
                    $form['status'] = 'reading';
                }
            } elseif ($desiredStatus !== '') {
                $form['status'] = $desiredStatus;
            }
            if ($targetProgress > $currentProgress) {
                $form['num_chapters_read'] = (string)$targetProgress;
            }
        }

        if ($form === []) {
            $reason = match ($currentStatus) {
                'completed' => 'completed',
                'on_hold', 'dropped' => 'status_preserved',
                default => 'up_to_date',
            };
            return [
                'status' => 'skipped',
                'reason' => $reason,
                'mal_id' => $malId,
                'title' => $title,
                'progress' => $currentProgress,
                'list_status' => $currentStatus,
                '_local_title' => $localTitle,
                '_imported_progress' => 0,
            ];
        }

        $update = self::updateListStatus($userId, $account, $malId, $form);
        if ($update['status'] !== 200 || !is_array($update['data'])) {
            throw new MalApiException('Update daftar MyAnimeList gagal (HTTP ' . $update['status'] . ').', $update['status']);
        }
        $afterStatus = strtolower((string)($update['data']['status']
            ?? ($form['status'] ?? $currentStatus)));
        $afterProgress = (int)($update['data']['num_chapters_read']
            ?? ($form['num_chapters_read'] ?? $currentProgress));
        MalStore::saveSyncState($userId, $mapSlug, $malId, $afterProgress, $afterStatus);

        return [
            'status' => 'synced',
            'reason' => isset($form['status']) ? 'updated' : 'progress_updated',
            'mal_id' => $malId,
            'title' => $title,
            'progress' => $afterProgress,
            'list_status' => $afterStatus,
            '_local_title' => $localTitle,
            '_imported_progress' => 0,
        ];
    }

    /**
     * Update parsial memakai PATCH agar score/comment/tags yang tidak dikirim
     * tidak tersentuh. PUT hanya cadangan bila server menolak metode PATCH.
     *
     * @param array<string,string> $form
     */
    private static function updateListStatus(
        string $userId,
        array &$account,
        int $malId,
        array $form
    ): array {
        $path = '/manga/' . $malId . '/my_list_status';
        $res = self::apiRequest($userId, $account, 'PATCH', $path, $form);
        if ($res['status'] === 405 || $res['status'] === 501) {
            $res = self::apiRequest($userId, $account, 'PUT', $path, $form);
        }
        return $res;
    }

    /**
     * @param array<int,string> $titles
     * @param array<int,string> $sourceAuthors
     * @param array<string,mixed> $account
     * @return array<string,mixed>|null
     */
    private static function findMangaMapping(
        string $userId,
        array &$account,
        array $titles,
        string $sourceType = '',
        array $sourceAuthors = []
    ): ?array {
        foreach (self::searchQueries($titles) as $query) {
            $path = '/manga?' . http_build_query([
                'q' => $query,
                'limit' => 10,
                'fields' => 'id,title,alternative_titles,num_chapters,media_type,authors{first_name,last_name}',
                'nsfw' => 'true',
            ], '', '&', PHP_QUERY_RFC3986);
            $res = self::apiRequest($userId, $account, 'GET', $path);
            if ($res['status'] === 400) {
                error_log('[TOONAMORA] MAL search ditolak (HTTP 400): ' . $query);
                continue;
            }
            if ($res['status'] !== 200 || !is_array($res['data'])) {
                throw new MalApiException('Pencarian MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
            }
            $rows = is_array($res['data']['data'] ?? null) ? $res['data']['data'] : [];
            $candidates = [];
            foreach ($rows as $row) {
                if (!is_array($row) || !is_array($row['node'] ?? null)) {
                    continue;
                }
                $candidates[] = $row['node'];
            }
            $match = self::chooseBestMatch($titles, $candidates, $sourceType, $sourceAuthors);
            if ($match !== null) {
                return $match;
            }
        }
        return null;
    }

    /**
     * @param array<string,mixed> $account
     * @return array{0:array<int,array<string,mixed>>,1:bool}
     */
    private static function fetchMangaListPage(
        string $userId,
        array &$account,
        int $offset,
        int $limit
    ): array {
        $path = '/users/@me/mangalist?' . http_build_query([
            'fields' => 'list_status,alternative_titles,media_type,num_chapters,authors{first_name,last_name}',
            'limit' => $limit,
            'offset' => $offset,
            'nsfw' => 'true',
        ], '', '&', PHP_QUERY_RFC3986);
        $res = self::apiRequest($userId, $account, 'GET', $path);
        [$entries, $next] = self::decodeMangaListResponse($res);
        return [$entries, $next !== ''];
    }

    /**
     * @param array<string,mixed> $account
     * @return array<int,array<string,mixed>>
     */
    private static function fetchMangaList(string $userId, array &$account): array
    {
        $all = [];
        $offset = 0;
        $next = '';
        $pageLimit = self::LIST_PAGE_LIMIT;
        for ($page = 0; $page < self::LIST_MAX_PAGES; $page++) {
            $path = '/users/@me/mangalist?' . http_build_query([
                'fields' => 'list_status,alternative_titles,media_type,num_chapters,authors{first_name,last_name}',
                'limit' => $pageLimit,
                'offset' => $offset,
                'nsfw' => 'true',
            ], '', '&', PHP_QUERY_RFC3986);
            $res = self::apiRequest($userId, $account, 'GET', $path);
            if ($res['status'] === 400 && $pageLimit > self::IMPORT_PAGE_MAX) {
                // Sebagian server/versi API membatasi limit halaman daftar.
                $pageLimit = self::IMPORT_PAGE_MAX;
                $page--;
                continue;
            }
            [$entries, $next] = self::decodeMangaListResponse($res);
            foreach ($entries as $entry) {
                $id = (int)($entry['id'] ?? 0);
                if ($id > 0) {
                    $all[$id] = $entry;
                }
            }
            $offset += count($entries);
            if ($next === '' || count($entries) === 0) {
                break;
            }
        }
        return array_values($all);
    }

    /**
     * @param array{status:int,data:array<string,mixed>|null} $res
     * @return array{0:array<int,array<string,mixed>>,1:string}
     */
    private static function decodeMangaListResponse(array $res): array
    {
        if ($res['status'] !== 200 || !is_array($res['data'])) {
            throw new MalApiException('Daftar manga MyAnimeList gagal (HTTP ' . $res['status'] . ').', $res['status']);
        }
        $rows = is_array($res['data']['data'] ?? null) ? $res['data']['data'] : [];
        $entries = [];
        foreach ($rows as $row) {
            if (!is_array($row) || !is_array($row['node'] ?? null)) {
                continue;
            }
            $node = $row['node'];
            $id = (int)($node['id'] ?? 0);
            if ($id <= 0) {
                continue;
            }
            $status = null;
            if (is_array($row['list_status'] ?? null)) {
                $status = $row['list_status'];
            } elseif (is_array($node['my_list_status'] ?? null)) {
                $status = $node['my_list_status'];
            }
            $node['list_status'] = $status;
            $entries[] = $node;
        }
        $next = '';
        if (is_array($res['data']['paging'] ?? null) && is_string($res['data']['paging']['next'] ?? null)) {
            $next = trim((string)$res['data']['paging']['next']);
        }
        return [$entries, $next];
    }

    /** @return array<string,array<int,string>> */
    private static function catalogTitleIndex(): array
    {
        if (self::$catalogTitleIndex !== null) {
            return self::$catalogTitleIndex;
        }
        $index = [];
        foreach (Catalog::titleIndexRows() as $row) {
            $slug = Aliases::resolve((string)($row['slug'] ?? ''));
            if ($slug === '') {
                continue;
            }
            $titles = array_merge(
                [(string)($row['title'] ?? '')],
                self::splitAlternativeTitles((string)($row['alt_title'] ?? ''))
            );
            foreach ($titles as $title) {
                $norm = self::normalizeTitle($title);
                if ($norm === '') {
                    continue;
                }
                $index[$norm][$slug] = true;
            }
        }
        foreach ($index as $norm => $slugs) {
            $index[$norm] = array_keys($slugs);
        }
        return self::$catalogTitleIndex = $index;
    }

    /**
     * @param array<string,mixed> $entry
     * @param array<string,array<int,string>> $index
     * @return array<string,mixed>
     */
    private static function findCatalogSlugForMalEntry(array $entry, array $index): array
    {
        $titles = self::malEntryTitles($entry);
        if ($titles === []) {
            return ['status' => 'unmatched'];
        }
        $slugSet = [];
        foreach ($titles as $title) {
            $norm = self::normalizeTitle($title);
            if ($norm !== '' && isset($index[$norm])) {
                foreach ($index[$norm] as $slug) {
                    $slugSet[$slug] = true;
                }
            }
        }
        if ($slugSet === []) {
            return ['status' => 'unmatched'];
        }
        $candidates = [];
        $byId = [];
        $id = 0;
        foreach (array_slice(array_keys($slugSet), 0, 20) as $slug) {
            $detail = Catalog::readDetail($slug);
            if ($detail === null) {
                continue;
            }
            $id++;
            $localTitles = self::sourceTitlesFromDetail($detail);
            $synonyms = array_slice($localTitles, 1);
            $candidate = [
                'id' => $id,
                'title' => (string)($detail['title'] ?? ''),
                'alternative_titles' => ['synonyms' => $synonyms],
                'media_type' => self::localTypeToMalMediaType(self::detailType($detail)),
                'num_chapters' => count(is_array($detail['chapters'] ?? null) ? $detail['chapters'] : []),
                'authors' => self::authorsFromDetail($detail),
            ];
            $candidates[] = $candidate;
            $byId[$id] = [
                'slug' => (string)($detail['slug'] ?? $slug),
                'title' => (string)($detail['title'] ?? $slug),
            ];
        }
        if ($candidates === []) {
            return ['status' => 'unmatched'];
        }
        $sourceType = self::localTypeFromMalMediaType((string)($entry['media_type'] ?? ''));
        $match = self::chooseBestMatch(
            $titles,
            $candidates,
            $sourceType,
            self::candidateAuthors($entry)
        );
        if ($match === null) {
            return ['status' => 'unmatched'];
        }
        if (!empty($match['ambiguous'])) {
            $list = [];
            foreach ($match['candidates'] ?? [] as $candidate) {
                $cid = (int)($candidate['id'] ?? 0);
                if (isset($byId[$cid])) {
                    $list[] = $byId[$cid];
                }
            }
            return ['status' => 'ambiguous', 'candidates' => $list];
        }
        $matchedId = (int)($match['id'] ?? 0);
        if (!isset($byId[$matchedId])) {
            return ['status' => 'unmatched'];
        }
        return [
            'status' => 'matched',
            'slug' => $byId[$matchedId]['slug'],
            'matched_title' => $byId[$matchedId]['title'],
            'score' => (float)($match['score'] ?? 0.96),
        ];
    }

    /**
     * @param array<string,mixed> $entry
     * @return array<int,string>
     */
    private static function malEntryTitles(array $entry): array
    {
        $titles = [];
        $add = static function (string $value) use (&$titles): void {
            $value = trim($value);
            if ($value !== '' && !in_array($value, $titles, true)) {
                $titles[] = $value;
            }
        };
        $add((string)($entry['title'] ?? ''));
        $alt = $entry['alternative_titles'] ?? null;
        if (is_array($alt)) {
            foreach (['en', 'ja'] as $key) {
                if (is_string($alt[$key] ?? null)) {
                    $add($alt[$key]);
                }
            }
            if (is_array($alt['synonyms'] ?? null)) {
                foreach ($alt['synonyms'] as $synonym) {
                    if (is_string($synonym)) {
                        $add($synonym);
                    }
                }
            }
        }
        return $titles;
    }

    /**
     * @param array<string,mixed> $detail
     */
    private static function importedTargetProgress(
        string $status,
        int $progress,
        int $numChapters,
        array $detail
    ): int {
        $target = max(0, $progress);
        if ($status === 'completed') {
            $localCount = count(is_array($detail['chapters'] ?? null) ? $detail['chapters'] : []);
            $total = $numChapters > 0 ? $numChapters : $localCount;
            $target = max($target, $total);
        }
        return $target;
    }

    /**
     * @param array<string,mixed> $detail
     * @return array<int,string>
     */
    private static function chapterKeysForProgress(array $detail, int $targetProgress): array
    {
        if ($targetProgress <= 0) {
            return [];
        }
        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        $rows = [];
        foreach ($chapters as $index => $chapter) {
            if (!is_array($chapter)) {
                continue;
            }
            $url = trim((string)($chapter['url'] ?? ''));
            if ($url === '') {
                continue;
            }
            $clean = preg_split('/[?#]/', $url)[0] ?? $url;
            $clean = rtrim($clean, '/');
            $parts = array_values(array_filter(explode('/', $clean), static fn(string $part): bool => $part !== ''));
            $key = strtolower((string)(end($parts) ?: ''));
            if ($key === '') {
                continue;
            }
            $num = isset($chapter['num']) && is_numeric($chapter['num'])
                ? (float)$chapter['num']
                : 0.0;
            if ($num <= 0) {
                $numText = Models::chapterNumText($chapter);
                if (is_numeric($numText)) {
                    $num = (float)$numText;
                }
            }
            $rows[] = ['num' => $num, 'key' => $key, 'index' => (int)$index];
        }
        usort($rows, static function (array $left, array $right): int {
            if (abs($left['num'] - $right['num']) > 0.0001) {
                return $left['num'] <=> $right['num'];
            }
            return $left['index'] <=> $right['index'];
        });
        $keys = [];
        $seen = [];
        $numbered = false;
        foreach ($rows as $row) {
            if ($row['num'] > 0) {
                $numbered = true;
                if ($row['num'] > $targetProgress) {
                    continue;
                }
            } elseif ($numbered) {
                continue;
            }
            if (!isset($seen[$row['key']])) {
                $seen[$row['key']] = true;
                $keys[] = $row['key'];
            }
            if (count($keys) >= 3000) {
                break;
            }
        }
        if (!$numbered && $keys !== []) {
            return array_slice($keys, 0, min(count($keys), max(1, $targetProgress)));
        }
        return $keys;
    }

    /**
     * @param array<string,mixed> $detail
     * @return array<string,mixed>
     */
    private static function buildBookmarkData(string $slug, array $detail): array
    {
        $type = self::detailType($detail);
        $source = Aliases::normalizeSource((string)($detail['source'] ?? ''));
        if ($source === '') {
            $source = Aliases::sourceFromSlug($slug);
        }
        $genres = is_array($detail['genres'] ?? null)
            ? array_values(array_map('strval', $detail['genres']))
            : [];
        return [
            'slug' => $slug,
            'title' => (string)($detail['title'] ?? $slug),
            'cover' => (string)($detail['cover'] ?? ''),
            'type' => $type,
            'source' => $source,
            'primarySource' => $source,
            'sourceSlug' => '',
            'sourceLabel' => Aliases::sourceLabel($source),
            'genres' => array_slice($genres, 0, 30),
            'timestamp' => (int)round(microtime(true) * 1000),
        ];
    }

    /**
     * @param array<int,string> $titles
     * @return array<int,string>
     */
    private static function searchQueries(array $titles): array
    {
        $queries = [];
        $seen = [];
        foreach ($titles as $title) {
            $candidate = trim((string)$title);
            if ($candidate === '') {
                continue;
            }
            $limited = self::limitSearchQuery($candidate);
            $norm = self::normalizeTitle($limited);
            if ($limited === '' || $norm === '' || isset($seen[$norm])) {
                continue;
            }
            $seen[$norm] = true;
            $queries[] = $limited;
            if (count($queries) >= self::MAX_SEARCH_QUERIES) {
                break;
            }
        }
        return $queries;
    }

    private static function limitSearchQuery(string $query): string
    {
        $query = trim((string)(preg_replace('/\s+/u', ' ', $query) ?? $query));
        if ($query === '' || strlen($query) <= self::MAX_SEARCH_QUERY_BYTES) {
            return $query;
        }
        $cut = mb_strcut($query, 0, self::MAX_SEARCH_QUERY_BYTES, 'UTF-8');
        $space = strrpos($cut, ' ');
        if ($space !== false && $space >= 16) {
            $cut = substr($cut, 0, $space);
        }
        return trim($cut);
    }

    /** @param array<string,mixed> $detail */
    private static function detailType(array $detail): string
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $raw = '';
        foreach (['Tipe:', 'Tipe', 'Type:', 'Type'] as $key) {
            if (is_scalar($metadata[$key] ?? null) && trim((string)$metadata[$key]) !== '') {
                $raw = trim((string)$metadata[$key]);
                break;
            }
        }
        if ($raw === '') {
            $raw = trim((string)($detail['manga_type'] ?? ''));
        }
        if ($raw === '') {
            $slug = strtolower((string)($detail['slug'] ?? ''));
            if (str_contains($slug, 'manhwa')) {
                $raw = 'manhwa';
            } elseif (str_contains($slug, 'manhua')) {
                $raw = 'manhua';
            }
        }
        return Aliases::normalizeType($raw !== '' ? $raw : 'manga');
    }

    private static function localTypeFromMalMediaType(string $mediaType): string
    {
        $type = strtolower(trim($mediaType));
        if ($type === 'manhwa') {
            return 'manhwa';
        }
        if ($type === 'manhua') {
            return 'manhua';
        }
        return 'manga';
    }

    private static function localTypeToMalMediaType(string $localType): string
    {
        $type = Aliases::normalizeType($localType);
        return $type === 'manhwa' || $type === 'manhua' ? $type : 'manga';
    }

    private static function mediaTypesCompatible(string $sourceLocalType, string $malMediaType): bool
    {
        $mediaType = strtolower(trim($malMediaType));
        if ($mediaType === '') {
            return true;
        }
        $local = Aliases::normalizeType($sourceLocalType);
        if ($local === 'manhwa') {
            return $mediaType === 'manhwa';
        }
        if ($local === 'manhua') {
            return $mediaType === 'manhua';
        }
        return in_array($mediaType, ['manga', 'doujinshi'], true);
    }

    /** @return array<int,string> */
    private static function parseAuthorNames(string $raw): array
    {
        $parts = preg_split('/[\r\n,;&]+|\s+(?:dan|and)\s+|\s+\/\s+/iu', $raw);
        if (!is_array($parts)) {
            $parts = [$raw];
        }
        $names = [];
        foreach ($parts as $part) {
            $name = trim((string)$part);
            if ($name !== '' && !in_array($name, $names, true)) {
                $names[] = $name;
            }
        }
        return $names;
    }

    /** @param array<string,mixed> $detail @return array<int,string> */
    private static function authorsFromDetail(array $detail): array
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $authors = [];
        foreach ([
            'Author:', 'Author', 'Author(s):', 'Pengarang:', 'Pengarang',
            'Penulis:', 'Penulis', 'Artist:', 'Artist', 'Artis:',
        ] as $key) {
            $value = $metadata[$key] ?? null;
            if (!is_scalar($value) || trim((string)$value) === '') {
                continue;
            }
            foreach (self::parseAuthorNames((string)$value) as $name) {
                if (!in_array($name, $authors, true)) {
                    $authors[] = $name;
                }
            }
        }
        return $authors;
    }

    /** @param array<string,mixed> $candidate @return array<int,string> */
    private static function candidateAuthors(array $candidate): array
    {
        $raw = $candidate['authors'] ?? null;
        if (!is_array($raw)) {
            return [];
        }
        $authors = [];
        foreach ($raw as $author) {
            if (is_string($author)) {
                $name = trim($author);
            } elseif (is_array($author)) {
                $name = trim(
                    trim((string)($author['first_name'] ?? '')) . ' '
                    . trim((string)($author['last_name'] ?? ''))
                );
            } else {
                continue;
            }
            if ($name !== '' && !in_array($name, $authors, true)) {
                $authors[] = $name;
            }
        }
        return $authors;
    }

    /** @return array<int,string> */
    private static function authorKeys(string $name): array
    {
        $text = html_entity_decode($name, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if (class_exists('Normalizer')) {
            $normalized = Normalizer::normalize($text, Normalizer::FORM_KC);
            if (is_string($normalized)) {
                $text = $normalized;
            }
        }
        $text = mb_strtolower($text, 'UTF-8');
        $tokens = preg_split('/[^\p{L}\p{N}]+/u', $text, -1, PREG_SPLIT_NO_EMPTY);
        if (!is_array($tokens) || $tokens === []) {
            return [];
        }
        $full = implode('', $tokens);
        $keys = [$full];
        $sorted = $tokens;
        sort($sorted, SORT_STRING);
        $keys[] = implode('', $sorted);
        if (count($tokens) >= 2) {
            $keys[] = $tokens[0] . $tokens[count($tokens) - 1];
            $last = $tokens[count($tokens) - 1];
            if (mb_strlen($last, 'UTF-8') >= 4) {
                $keys[] = $last;
            }
        }
        return array_values(array_unique(array_filter($keys)));
    }

    /**
     * @param array<int,string> $left
     * @param array<int,string> $right
     */
    private static function authorsCompatible(array $left, array $right): bool
    {
        if ($left === [] || $right === []) {
            return true;
        }
        $keys = [];
        foreach ($right as $author) {
            foreach (self::authorKeys($author) as $key) {
                $keys[$key] = true;
            }
        }
        foreach ($left as $author) {
            foreach (self::authorKeys($author) as $key) {
                if (isset($keys[$key])) {
                    return true;
                }
            }
        }
        return false;
    }

    /** @return array<int,string> */
    private static function splitAlternativeTitles(string $alt): array
    {
        $alt = trim($alt);
        if ($alt === '') {
            return [];
        }
        $titles = [];
        $chunks = preg_split('/[\r\n|;,]+/u', $alt);
        if (!is_array($chunks) || $chunks === []) {
            $chunks = [$alt];
        }
        foreach ($chunks as $chunk) {
            $chunk = trim((string)$chunk, " \t\n\r\0\x0B/");
            if ($chunk === '') {
                continue;
            }
            $parts = preg_split('/\s+\/\s+/u', $chunk);
            if (!is_array($parts) || $parts === []) {
                $parts = [$chunk];
            }
            foreach ($parts as $part) {
                $part = trim((string)$part, " \t\n\r\0\x0B/");
                if ($part !== '' && !in_array($part, $titles, true)) {
                    $titles[] = $part;
                }
            }
        }
        return $titles;
    }

    /**
     * @param array<string,mixed> $detail
     * @return array<int,string>
     */
    public static function sourceTitlesFromDetail(array $detail): array
    {
        $titles = [];
        $add = static function (string $value) use (&$titles): void {
            $value = trim($value);
            if ($value !== '' && !in_array($value, $titles, true)) {
                $titles[] = $value;
            }
        };

        $add((string)($detail['title'] ?? ''));
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $alt = '';
        foreach (['Judul Alternatif:', 'Judul Alternatif', 'Alternative Title:', 'Alternative Title', 'Alt Title:'] as $key) {
            $value = $metadata[$key] ?? null;
            if (is_scalar($value) && trim((string)$value) !== '') {
                $alt = trim((string)$value);
                break;
            }
        }
        if ($alt !== '') {
            foreach (self::splitAlternativeTitles($alt) as $part) {
                $add($part);
            }
            if (count($titles) === 1) {
                $add($alt);
            }
        }
        return array_values(array_unique($titles));
    }

    public static function normalizeTitle(string $raw): string
    {
        $text = html_entity_decode($raw, ENT_QUOTES | ENT_HTML5, 'UTF-8');
        if (class_exists('Normalizer')) {
            $normalized = Normalizer::normalize($text, Normalizer::FORM_KC);
            if (is_string($normalized)) {
                $text = $normalized;
            }
        }
        $text = mb_strtolower($text, 'UTF-8');
        $text = strtr($text, [
            'á' => 'a', 'à' => 'a', 'â' => 'a', 'ä' => 'a', 'ã' => 'a', 'å' => 'a', 'ā' => 'a',
            'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e', 'ē' => 'e',
            'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i', 'ī' => 'i',
            'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'ö' => 'o', 'õ' => 'o', 'ō' => 'o',
            'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u', 'ū' => 'u',
            'ñ' => 'n', 'ç' => 'c', 'ý' => 'y', 'ÿ' => 'y', 'ß' => 'ss',
            '×' => 'x', '✕' => 'x', '✖' => 'x',
            '&' => ' and ', '＆' => ' and ',
        ]);
        $text = preg_replace('/[^\p{L}\p{N}]+/u', '', $text);
        return is_string($text) ? $text : '';
    }

    /**
     * Pencocokan judul ternormalisasi yang konservatif. Tipe media dan
     * author dipakai untuk mempersempit kandidat; bila masih ada lebih dari
     * satu kandidat dengan skor terbaik, hasilnya ambigu dan kandidat
     * dikembalikan agar pengguna dapat memilih secara manual.
     *
     * @param array<int,string> $sourceTitles
     * @param array<int,array<string,mixed>> $candidates
     * @param array<int,string> $sourceAuthors
     * @return array<string,mixed>|null
     */
    public static function chooseBestMatch(
        array $sourceTitles,
        array $candidates,
        string $sourceType = '',
        array $sourceAuthors = []
    ): ?array {
        $mainRaw = trim((string)($sourceTitles[0] ?? ''));
        $main = self::normalizeTitle($mainRaw);
        if ($main === '') {
            return null;
        }
        $sourceAlts = [];
        foreach (array_slice($sourceTitles, 1) as $alt) {
            $norm = self::normalizeTitle((string)$alt);
            if ($norm !== '' && $norm !== $main) {
                $sourceAlts[$norm] = true;
            }
        }
        $sourceType = strtolower(trim($sourceType));
        $hasSourceAuthors = $sourceAuthors !== [];

        $best = null;
        $bestScore = 0.0;
        $bestAuthorMatch = false;
        $bestMatched = '';
        /** @var array<int,array<string,mixed>> $bestCandidates */
        $bestCandidates = [];

        foreach ($candidates as $candidate) {
            if (!is_array($candidate)) {
                continue;
            }
            $id = (int)($candidate['id'] ?? 0);
            if ($id <= 0) {
                continue;
            }
            $mediaType = strtolower(trim((string)($candidate['media_type'] ?? '')));
            if ($mediaType !== '' && in_array($mediaType, ['novel', 'light_novel', 'oel', 'one_shot'], true)) {
                continue;
            }
            if ($sourceType !== '' && $mediaType !== '' && !self::mediaTypesCompatible($sourceType, $mediaType)) {
                continue;
            }
            $candidateAuthors = self::candidateAuthors($candidate);
            $authorMatch = false;
            if ($hasSourceAuthors && $candidateAuthors !== []) {
                if (!self::authorsCompatible($sourceAuthors, $candidateAuthors)) {
                    continue;
                }
                $authorMatch = true;
            }
            $candidateTitleRaw = trim((string)($candidate['title'] ?? ''));
            $candidateTitle = self::normalizeTitle($candidateTitleRaw);
            if ($candidateTitle === '') {
                continue;
            }
            $candidateAltRaw = [];
            $alt = $candidate['alternative_titles'] ?? null;
            if (is_array($alt)) {
                foreach (['en', 'ja'] as $key) {
                    if (is_string($alt[$key] ?? null) && trim($alt[$key]) !== '') {
                        $candidateAltRaw[] = trim($alt[$key]);
                    }
                }
                if (is_array($alt['synonyms'] ?? null)) {
                    foreach ($alt['synonyms'] as $synonym) {
                        if (is_string($synonym) && trim($synonym) !== '') {
                            $candidateAltRaw[] = trim($synonym);
                        }
                    }
                }
            }
            $candidateAlts = [];
            foreach ($candidateAltRaw as $altRaw) {
                $norm = self::normalizeTitle($altRaw);
                if ($norm !== '') {
                    $candidateAlts[$norm] = true;
                }
            }

            $score = 0.0;
            $matchedTitle = $candidateTitleRaw;
            if ($main === $candidateTitle) {
                $score = 1.0;
                $matchedTitle = $mainRaw;
            } elseif (isset($candidateAlts[$main])) {
                $score = 0.96;
                $matchedTitle = $mainRaw;
            } elseif (isset($sourceAlts[$candidateTitle])) {
                $score = 0.94;
                $matchedTitle = $candidateTitleRaw;
            } else {
                foreach ($sourceAlts as $sourceAlt => $_) {
                    if (!isset($candidateAlts[$sourceAlt])) {
                        continue;
                    }
                    $score = 0.92;
                    $matchedTitle = $sourceAlt;
                    foreach ($candidateAltRaw as $altRaw) {
                        if (self::normalizeTitle($altRaw) === $sourceAlt) {
                            $matchedTitle = $altRaw;
                            break;
                        }
                    }
                    break;
                }
            }
            if ($score < 0.9) {
                continue;
            }

            $normalizedCandidate = [
                'id' => $id,
                'title' => $candidateTitleRaw,
                'media_type' => $mediaType,
                'num_chapters' => max(0, (int)($candidate['num_chapters'] ?? 0)),
                'authors' => $candidateAuthors,
                'score' => $score,
                'author_match' => $authorMatch,
            ];
            if ($score > $bestScore + 0.0001) {
                $best = $normalizedCandidate;
                $bestScore = $score;
                $bestAuthorMatch = $authorMatch;
                $bestMatched = $matchedTitle;
                $bestCandidates = [$normalizedCandidate];
            } elseif (abs($score - $bestScore) < 0.0001) {
                $bestCandidates[] = $normalizedCandidate;
            }
        }

        if ($best === null) {
            return null;
        }
        // Bila ada kandidat dengan author yang cocok, kandidat itulah yang
        // diutamakan; bila tidak ada yang cocok, semua kandidat berskor sama
        // dianggap ambigu dan pengguna memilih manual.
        $authorMatches = array_values(array_filter(
            $bestCandidates,
            static fn(array $candidate): bool => !empty($candidate['author_match'])
        ));
        if ($authorMatches !== []) {
            $bestCandidates = $authorMatches;
        }
        $unique = [];
        foreach ($bestCandidates as $candidate) {
            $unique[(int)$candidate['id']] = $candidate;
        }
        if (count($unique) > 1) {
            $list = array_values($unique);
            foreach ($list as &$candidate) {
                unset($candidate['author_match'], $candidate['score']);
            }
            unset($candidate);
            return ['ambiguous' => true, 'candidates' => $list];
        }
        $winner = reset($unique);
        if (!is_array($winner)) {
            return null;
        }
        return [
            'id' => (int)$winner['id'],
            'title' => (string)$winner['title'],
            'num_chapters' => (int)$winner['num_chapters'],
            'score' => $bestScore,
            'matched_title' => $bestMatched,
            'media_type' => (string)$winner['media_type'],
            'authors' => $winner['authors'],
        ];
    }

    /**
     * @param array<string,mixed> $account
     * @return array{status:int,data:array<string,mixed>|null}
     */
    private static function apiRequest(
        string $userId,
        array &$account,
        string $method,
        string $path,
        ?array $form = null
    ): array {
        $refreshed = false;
        while (true) {
            $accessBefore = (string)($account['access_token_enc'] ?? '');
            $account = self::ensureFreshAccount($userId, $account, $refreshed);
            if ((string)($account['access_token_enc'] ?? '') !== $accessBefore) {
                // Token sudah di-refresh pada iterasi ini; 401 berikutnya
                // berarti token baru memang ditolak, bukan token kedaluwarsa.
                $refreshed = true;
            }
            $accessToken = MalStore::decryptToken((string)$account['access_token_enc']);
            $headers = [
                'Authorization: Bearer ' . $accessToken,
                'Accept: application/json',
            ];
            $body = null;
            if ($form !== null) {
                $headers[] = 'Content-Type: application/x-www-form-urlencoded';
                $body = http_build_query($form, '', '&', PHP_QUERY_RFC3986);
            }
            self::throttleApiRequest();
            $res = self::curlRequest($method, self::API_BASE . $path, $headers, $body, 15);
            if ($res['error'] !== '') {
                throw new MalApiException('MyAnimeList tidak dapat dihubungi.', 0);
            }
            if ($res['status'] === 401) {
                if (!$refreshed) {
                    $refreshed = true;
                    // Pastikan token benar-benar di-refresh pada loop berikutnya.
                    $account['expires_at'] = 0;
                    continue;
                }
                MalStore::markReauth($userId);
                throw new MalReauthException('Token MyAnimeList tidak valid.');
            }
            $data = null;
            if ($res['body'] !== '') {
                $decoded = json_decode($res['body'], true);
                if (is_array($decoded)) {
                    $data = $decoded;
                }
            }
            if ($res['status'] >= 200 && $res['status'] < 300 && !is_array($data)) {
                throw new MalApiException('Respons MyAnimeList tidak valid.', $res['status']);
            }
            return ['status' => $res['status'], 'data' => $data];
        }
    }

    /**
     * @param array<string,mixed> $account
     * @return array<string,mixed>
     */
    private static function ensureFreshAccount(string $userId, array $account, bool $force): array
    {
        $accessEnc = trim((string)($account['access_token_enc'] ?? ''));
        $expiresAt = (int)($account['expires_at'] ?? 0);
        if (!$force && $accessEnc !== '' && $expiresAt > time() + 60) {
            return $account;
        }

        $refreshEnc = trim((string)($account['refresh_token_enc'] ?? ''));
        if ($refreshEnc === '') {
            MalStore::markReauth($userId);
            throw new MalReauthException('Refresh token MyAnimeList tidak ada.');
        }
        try {
            $refreshToken = MalStore::decryptToken($refreshEnc);
        } catch (Throwable) {
            MalStore::markReauth($userId);
            throw new MalReauthException('Refresh token MyAnimeList rusak.');
        }
        if ($refreshToken === '') {
            MalStore::markReauth($userId);
            throw new MalReauthException('Refresh token MyAnimeList kosong.');
        }

        $client = self::clientCredentials();
        try {
            $tokens = self::requestTokens([
                'client_id' => $client['client_id'],
                'client_secret' => $client['client_secret'],
                'grant_type' => 'refresh_token',
                'refresh_token' => $refreshToken,
            ]);
        } catch (MalTokenRejectedException $e) {
            MalStore::markReauth($userId);
            throw new MalReauthException('Refresh token MyAnimeList ditolak.');
        }

        $newRefresh = $tokens['refresh_token'] !== '' ? $tokens['refresh_token'] : $refreshToken;
        $newExpires = (int)$tokens['expires_at'];
        MalStore::updateTokens($userId, $tokens['access_token'], $newRefresh, $newExpires);
        $account['access_token_enc'] = MalStore::encryptToken($tokens['access_token']);
        $account['refresh_token_enc'] = MalStore::encryptToken($newRefresh);
        $account['expires_at'] = $newExpires;
        $account['needs_reauth'] = 0;
        return $account;
    }

    private static function throttleApiRequest(): void
    {
        $now = microtime(true);
        $wait = self::$lastApiRequestAt + (self::API_MIN_INTERVAL_US / 1000000) - $now;
        if ($wait > 0) {
            usleep((int)ceil($wait * 1000000));
        }
        self::$lastApiRequestAt = microtime(true);
    }

    /**
     * @param array<int,string> $headers
     * @return array{status:int,body:string,error:string}
     */
    private static function curlRequest(
        string $method,
        string $url,
        array $headers,
        ?string $body,
        int $timeout
    ): array {
        if (!function_exists('curl_init')) {
            return ['status' => 0, 'body' => '', 'error' => 'Ekstensi cURL tidak tersedia'];
        }
        $ch = curl_init($url);
        if ($ch === false) {
            return ['status' => 0, 'body' => '', 'error' => 'cURL init gagal'];
        }
        $method = strtoupper($method);
        $options = [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_TIMEOUT => max(1, $timeout),
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_ENCODING => '',
            CURLOPT_USERAGENT => 'ToonAmora/1.0 (+https://toonamora.my.id)',
            CURLOPT_SSL_VERIFYPEER => true,
            CURLOPT_SSL_VERIFYHOST => 2,
        ];
        if (defined('CURLOPT_PROTOCOLS') && defined('CURLPROTO_HTTPS')) {
            $options[CURLOPT_PROTOCOLS] = CURLPROTO_HTTPS;
        }
        if ($method === 'POST') {
            $options[CURLOPT_POST] = true;
            $options[CURLOPT_POSTFIELDS] = $body ?? '';
        } elseif ($method !== 'GET') {
            $options[CURLOPT_CUSTOMREQUEST] = $method;
            if ($body !== null) {
                $options[CURLOPT_POSTFIELDS] = $body;
            }
        }
        curl_setopt_array($ch, $options);
        $raw = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $errno = curl_errno($ch);
        $error = $errno !== 0 ? curl_error($ch) : '';
        if (PHP_VERSION_ID < 80000) {
            curl_close($ch);
        }
        if (!is_string($raw) || $errno !== 0) {
            return ['status' => $status, 'body' => '', 'error' => $error !== '' ? $error : 'cURL gagal'];
        }
        return ['status' => $status, 'body' => $raw, 'error' => ''];
    }
}
