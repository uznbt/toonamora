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

    private static float $lastApiRequestAt = 0.0;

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

    /**
     * @return array<string,mixed>
     */
    public static function sync(string $userId, mixed $rawItems): array
    {
        self::requireConfigured();
        if (!Db::catalogReady()) {
            throw new MalCatalogRequiredException('Katalog belum siap.');
        }
        MalStore::ensureSchema();
        $groups = self::normalizeSyncItems($rawItems);

        return MalStore::withUserLock($userId, static function () use ($userId, $groups): array {
            $account = MalStore::getAccount($userId);
            if ($account === null) {
                throw new MalNotConnectedException('Akun MyAnimeList belum terhubung.');
            }
            if ((int)($account['needs_reauth'] ?? 0) === 1) {
                throw new MalReauthException('Koneksi MyAnimeList perlu dihubungkan ulang.');
            }

            $results = [];
            $synced = 0;
            $skipped = 0;
            $failed = 0;
            $abortOutcome = null;

            foreach ($groups as $group) {
                $canonical = (string)$group['canonical'];
                $maxRead = (int)$group['max_read'];
                if ($abortOutcome !== null) {
                    $outcome = $abortOutcome;
                } else {
                    try {
                        $outcome = self::syncOne($userId, $account, $canonical, $maxRead);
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

                foreach ($group['slugs'] as $slug) {
                    $item = $outcome;
                    $item['slug'] = $slug;
                    $results[] = $item;
                    if ($outcome['status'] === 'synced') {
                        $synced++;
                    } elseif ($outcome['status'] === 'failed') {
                        $failed++;
                    } else {
                        $skipped++;
                    }
                }
            }

            MalStore::touchSync(
                $userId,
                $failed > 0 ? $failed . ' judul gagal disinkronkan.' : null
            );
            $fresh = MalStore::getAccount($userId);

            return [
                'ok' => true,
                'synced' => $synced,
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
     * @return array<int,array{canonical:string,max_read:int,slugs:array<int,string>}>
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
            $rawProgress = $item['max_read'] ?? null;
            if (!is_int($rawProgress) && !is_float($rawProgress) && !(is_string($rawProgress) && is_numeric($rawProgress))) {
                throw new MalValidationException('Progres chapter tidak valid.');
            }
            $numeric = (float)$rawProgress;
            if (!is_finite($numeric)) {
                throw new MalValidationException('Progres chapter tidak valid.');
            }
            $maxRead = (int)floor($numeric);
            if ($maxRead < 1) {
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
                    'slugs' => [],
                ];
            } else {
                $groups[$canonical]['max_read'] = max($groups[$canonical]['max_read'], $maxRead);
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
     * @return array<string,mixed>
     */
    private static function syncOne(string $userId, array &$account, string $slug, int $maxRead): array
    {
        $detail = Catalog::readDetail($slug);
        if ($detail === null) {
            return ['status' => 'skipped', 'reason' => 'unknown_title'];
        }
        $mapSlug = trim((string)($detail['slug'] ?? $slug));
        if ($mapSlug === '') {
            $mapSlug = $slug;
        }
        $titles = self::sourceTitlesFromDetail($detail);
        if ($titles === []) {
            return ['status' => 'skipped', 'reason' => 'unknown_title'];
        }

        $malId = 0;
        $mapping = MalStore::getMapping($mapSlug);
        if ($mapping !== null) {
            $cachedId = (int)($mapping['mal_manga_id'] ?? 0);
            if ($cachedId > 0) {
                $malId = $cachedId;
            } elseif (
                (string)($mapping['mal_title'] ?? '') === self::NEGATIVE_MAPPING_MARKER
                && time() - (int)($mapping['updated_at'] ?? 0) < self::NEGATIVE_MAPPING_TTL
            ) {
                return ['status' => 'skipped', 'reason' => 'unmatched'];
            }
        }

        if ($malId <= 0) {
            $match = self::findMangaMapping($userId, $account, $titles);
            if ($match === null) {
                MalStore::saveMapping(
                    $mapSlug,
                    0,
                    self::NEGATIVE_MAPPING_MARKER,
                    '',
                    0.0,
                    0
                );
                return ['status' => 'skipped', 'reason' => 'unmatched'];
            }
            if (!empty($match['ambiguous'])) {
                MalStore::saveMapping(
                    $mapSlug,
                    0,
                    self::NEGATIVE_MAPPING_MARKER,
                    '',
                    0.0,
                    0
                );
                return ['status' => 'skipped', 'reason' => 'ambiguous'];
            }
            $malId = (int)$match['id'];
            MalStore::saveMapping(
                $mapSlug,
                $malId,
                (string)($match['title'] ?? ''),
                (string)($match['matched_title'] ?? ''),
                (float)($match['score'] ?? 0),
                (int)($match['num_chapters'] ?? 0)
            );
        }

        $res = self::apiRequest(
            $userId,
            $account,
            'GET',
            '/manga/' . $malId . '?fields=' . rawurlencode('id,title,num_chapters,my_list_status')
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

        $targetProgress = $numChapters > 0 ? min($maxRead, $numChapters) : $maxRead;
        if ($targetProgress < 1) {
            return ['status' => 'skipped', 'reason' => 'no_read_progress'];
        }
        $targetStatus = ($numChapters > 0 && $targetProgress >= $numChapters) ? 'completed' : 'reading';

        $current = is_array($manga['my_list_status'] ?? null) ? $manga['my_list_status'] : null;
        $currentStatus = $current !== null ? strtolower(trim((string)($current['status'] ?? ''))) : '';
        $currentProgress = $current !== null ? max(0, (int)($current['num_chapters_read'] ?? 0)) : 0;

        if ($currentStatus === 'completed') {
            return ['status' => 'skipped', 'reason' => 'completed', 'mal_id' => $malId, 'title' => $title];
        }
        if ($currentStatus === 'on_hold' || $currentStatus === 'dropped') {
            return ['status' => 'skipped', 'reason' => 'status_preserved', 'mal_id' => $malId, 'title' => $title];
        }
        if ($currentStatus !== '' && $currentStatus !== 'reading' && $currentStatus !== 'plan_to_read') {
            return ['status' => 'skipped', 'reason' => 'status_preserved', 'mal_id' => $malId, 'title' => $title];
        }

        $progressIncrease = $targetProgress > $currentProgress;
        $completeNow = $targetStatus === 'completed' && $numChapters > 0 && $targetProgress >= $numChapters;
        if (!$progressIncrease && !$completeNow) {
            return ['status' => 'skipped', 'reason' => 'up_to_date', 'mal_id' => $malId, 'title' => $title];
        }

        $form = [
            'status' => $targetStatus,
            'num_chapters_read' => (string)$targetProgress,
        ];
        $update = self::updateListStatus($userId, $account, $malId, $form);
        if ($update['status'] !== 200 || !is_array($update['data'])) {
            throw new MalApiException('Update daftar MyAnimeList gagal (HTTP ' . $update['status'] . ').', $update['status']);
        }
        $afterStatus = (string)($update['data']['status'] ?? $targetStatus);
        $afterProgress = (int)($update['data']['num_chapters_read'] ?? $targetProgress);
        MalStore::saveSyncState($userId, $mapSlug, $malId, $afterProgress, $afterStatus);

        return [
            'status' => 'synced',
            'reason' => 'updated',
            'mal_id' => $malId,
            'title' => $title,
            'progress' => $afterProgress,
            'list_status' => $afterStatus,
        ];
    }

    /** @param array<string,string> $form */
    private static function updateListStatus(
        string $userId,
        array &$account,
        int $malId,
        array $form
    ): array {
        $path = '/manga/' . $malId . '/my_list_status';
        $res = self::apiRequest($userId, $account, 'PUT', $path, $form);
        if ($res['status'] === 405 || $res['status'] === 501) {
            $res = self::apiRequest($userId, $account, 'PATCH', $path, $form);
        }
        return $res;
    }

    /**
     * @param array<int,string> $titles
     * @param array<string,mixed> $account
     * @return array<string,mixed>|null
     */
    private static function findMangaMapping(string $userId, array &$account, array $titles): ?array
    {
        foreach (self::searchQueries($titles) as $query) {
            $path = '/manga?' . http_build_query([
                'q' => $query,
                'limit' => 10,
                'fields' => 'id,title,alternative_titles,num_chapters,media_type',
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
            $match = self::chooseBestMatch($titles, $candidates);
            if ($match !== null) {
                return $match;
            }
        }
        return null;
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
                    if ($part !== '') {
                        $add($part);
                    }
                }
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
     * IoU-like exact normalized matching yang konservatif. Mengembalikan null
     * bila tidak ada judul yang cocok, atau ['ambiguous' => true] bila ada
     * lebih dari satu kandidat dengan skor tertinggi.
     *
     * @param array<int,string> $sourceTitles
     * @param array<int,array<string,mixed>> $candidates
     * @return array<string,mixed>|null
     */
    public static function chooseBestMatch(array $sourceTitles, array $candidates): ?array
    {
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

        $best = null;
        $bestId = 0;
        $bestScore = 0.0;
        $bestMatched = '';
        $ambiguous = false;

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

            if ($score > $bestScore + 0.0001) {
                $best = $candidate;
                $bestId = $id;
                $bestScore = $score;
                $bestMatched = $matchedTitle;
                $ambiguous = false;
            } elseif (abs($score - $bestScore) < 0.0001 && $id !== $bestId) {
                $ambiguous = true;
            }
        }

        if ($best === null) {
            return null;
        }
        if ($ambiguous) {
            return ['ambiguous' => true];
        }
        return [
            'id' => $bestId,
            'title' => (string)($best['title'] ?? ''),
            'num_chapters' => (int)($best['num_chapters'] ?? 0),
            'score' => $bestScore,
            'matched_title' => $bestMatched,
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
