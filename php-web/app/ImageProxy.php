<?php
declare(strict_types=1);

final class ImageProxy
{
    public const RESULT_OK = 'ok';
    public const RESULT_PROMO = 'promo';
    public const RESULT_FAILED = 'failed';
    private const MAX_REDIRECTS = 10;
    private const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

    /** Opsi curl: hanya HTTP(S) dan hentikan unduhan raksasa sebelum memori habis. */
    private static function limits(): array
    {
        return [
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_NOPROGRESS => false,
            CURLOPT_PROGRESSFUNCTION => static fn($ch, $total, $done): int =>
                ($total > self::MAX_IMAGE_BYTES || $done > self::MAX_IMAGE_BYTES) ? 1 : 0,
        ];
    }

    private static function isAllowedImageUrl(string $url): bool
    {
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return false;
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            return false;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        return $host !== '' && Util::isAllowedImageHost($host);
    }

    /**
     * Resolve a redirect Location against the current URL and validate the
     * destination before curl is allowed to contact it (SSRF per hop).
     */
    private static function redirectTarget(string $currentUrl, string $location): ?string
    {
        $location = trim($location);
        if ($location === '' || preg_match('/[\r\n]/', $location) === 1) {
            return null;
        }
        $target = $location;
        if (str_starts_with($target, '//')) {
            $current = @parse_url($currentUrl);
            if (!is_array($current)) {
                return null;
            }
            $scheme = strtolower((string)($current['scheme'] ?? 'https'));
            $target = $scheme . ':' . $target;
        } elseif (preg_match('#^[a-z][a-z0-9+.-]*:#i', $target) !== 1) {
            $current = @parse_url($currentUrl);
            if (!is_array($current)) {
                return null;
            }
            $scheme = strtolower((string)($current['scheme'] ?? ''));
            $host = (string)($current['host'] ?? '');
            if ($scheme === '' || $host === '') {
                return null;
            }
            $port = isset($current['port']) ? ':' . (int)$current['port'] : '';
            if (str_starts_with($target, '/')) {
                $target = $scheme . '://' . $host . $port . $target;
            } else {
                $path = (string)($current['path'] ?? '/');
                $slash = strrpos($path, '/');
                $dir = $slash === false ? '/' : substr($path, 0, $slash + 1);
                $target = $scheme . '://' . $host . $port . $dir . $target;
            }
        }
        $resolved = @parse_url($target);
        if (!is_array($resolved)) {
            return null;
        }
        if (isset($resolved['user']) || isset($resolved['pass'])) {
            return null;
        }
        if (!self::isAllowedImageUrl($target)) {
            return null;
        }
        return $target;
    }

    /** @return array{status:string,bytes?:string,content_type?:string,url?:string,error?:string} */
    public static function fetchRemoteImage(string $url, string $host, int $timeout = 60, int $attempts = 3): array
    {
        $timeout = max(1, $timeout);
        $attempts = max(1, $attempts);
        $lastError = 'Upstream tidak merespons';

        for ($attempt = 0; $attempt < $attempts; $attempt++) {
            if ($attempt > 0) {
                $base = $attempt === 1 ? 300 : 900;
                $jitter = ((int)(microtime(true) * 1000)) % 250;
                usleep(($base + $jitter) * 1000);
            }

            $currentUrl = $url;
            $redirects = 0;
            while (true) {
                $currentParts = @parse_url($currentUrl);
                $currentHost = is_array($currentParts)
                    ? strtolower((string)($currentParts['host'] ?? $host))
                    : $host;
                $contentType = '';
                $location = '';
                $ch = curl_init($currentUrl);
                if ($ch === false) {
                    return ['status' => self::RESULT_FAILED, 'error' => 'Gagal memulai permintaan gambar'];
                }
                curl_setopt_array($ch, self::limits() + [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_FOLLOWLOCATION => false,
                    CURLOPT_TIMEOUT => $timeout,
                    CURLOPT_CONNECTTIMEOUT => 15,
                    CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                    CURLOPT_HTTPHEADER => [
                        'Referer: ' . Util::imageRefererForHost($currentHost),
                        'Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                    ],
                    CURLOPT_ENCODING => '',
                    CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$contentType, &$location): int {
                        $trimmed = trim($line);
                        if (stripos($trimmed, 'content-type:') === 0) {
                            $contentType = trim(substr($trimmed, 13));
                        } elseif (stripos($trimmed, 'location:') === 0) {
                            $location = trim(substr($trimmed, 9));
                        }
                        return strlen($line);
                    },
                ]);
                $body = curl_exec($ch);
                $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                $effectiveUrl = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
                $errno = curl_errno($ch);
                $error = curl_error($ch);

                if ($errno !== 0 || !is_string($body)) {
                    $lastError = $error !== '' ? $error : 'Upstream tidak merespons';
                    if ($errno === CURLE_OPERATION_TIMEDOUT || $attempt + 1 >= $attempts) {
                        return ['status' => self::RESULT_FAILED, 'error' => $lastError];
                    }
                    continue 2;
                }

                if ($status >= 300 && $status < 400 && $location !== '') {
                    $redirects++;
                    if ($redirects > self::MAX_REDIRECTS) {
                        return ['status' => self::RESULT_FAILED, 'error' => 'Terlalu banyak pengalihan'];
                    }
                    $next = self::redirectTarget($currentUrl, $location);
                    if ($next === null) {
                        return ['status' => self::RESULT_FAILED, 'error' => 'Host gambar tujuan tidak diizinkan'];
                    }
                    $currentUrl = $next;
                    continue;
                }

                if ($status < 200 || $status >= 300) {
                    $lastError = 'Upstream returned ' . $status;
                    $retryable = $status === 429 || $status >= 500;
                    if ($retryable && $attempt + 1 < $attempts) {
                        continue 2;
                    }
                    return ['status' => self::RESULT_FAILED, 'error' => $lastError];
                }

                $finalUrl = $effectiveUrl !== '' ? $effectiveUrl : $currentUrl;
                if (!self::isAllowedImageUrl($finalUrl)) {
                    return ['status' => self::RESULT_FAILED, 'error' => 'Host gambar tujuan tidak diizinkan'];
                }
                if ($contentType === '') {
                    $contentType = 'image/jpeg';
                }
                if ($body !== '') {
                    return [
                        'status' => self::RESULT_OK,
                        'bytes' => $body,
                        'content_type' => $contentType,
                        'url' => $finalUrl,
                    ];
                }
                $lastError = 'Upstream returned an empty image';
                if ($attempt + 1 < $attempts) {
                    continue 2;
                }
                return ['status' => self::RESULT_FAILED, 'error' => $lastError];
            }
        }

        return ['status' => self::RESULT_FAILED, 'error' => $lastError];
    }

    public static function serve(): void
    {
        $rawUrl = Http::query('url');
        $imgUrl = Util::normalizeLegacyImageUrl($rawUrl);
        if (trim($imgUrl) === '') {
            Http::error(400, 'Missing query param: url');
        }
        $parts = @parse_url($imgUrl);
        if (!is_array($parts)) {
            Http::error(400, 'Invalid URL');
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            Http::error(400, 'Invalid URL scheme');
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        if ($host === '' || !Util::isAllowedImageHost($host) || !Util::isPlainAuthority($imgUrl, $parts)) {
            Http::error(403, 'Domain not allowed (SSRF Protection)');
        }

        $cached = ImageCache::read($imgUrl);
        if ($cached !== null) {
            self::send($cached['bytes'], $cached['content_type']);
        }

        // Hanya cache miss yang dihitung; batasnya longgar untuk pembaca normal.
        if (!RateLimit::allow('proxy_miss', Http::clientIp(), 1500, 600)) {
            Http::error(429, 'Terlalu banyak permintaan.', ['Retry-After' => '600']);
        }

        $remote = self::fetchRemoteImage($imgUrl, $host);
        if ($remote['status'] === self::RESULT_OK) {
            $bytes = (string)$remote['bytes'];
            $contentType = ImageCache::cacheableMime((string)$remote['content_type'], $bytes);
            if ($contentType === null) {
                $stale = ImageCache::readStale($imgUrl);
                if ($stale !== null) {
                    self::send($stale['bytes'], $stale['content_type']);
                }
                Http::error(502, 'Upstream bukan gambar yang valid');
            }
            ImageCache::writeChecked($imgUrl, $bytes, $contentType);
            self::send($bytes, $contentType);
        }

        $stale = ImageCache::readStale($imgUrl);
        if ($stale !== null) {
            self::send($stale['bytes'], $stale['content_type']);
        }
        error_log('[TOONAMORA] proxy_image: ' . (string)($remote['error'] ?? '?'));
        Http::error(502, 'Gagal mengambil gambar');
    }

    /** @return array{status:string,bytes?:string} */
    public static function downloadPageImage(string $url): array
    {
        if (Promo::isPromoUrl($url)) {
            return ['status' => 'promo'];
        }
        if (!self::isAllowedImageUrl($url)) {
            return ['status' => 'failed'];
        }
        $parts = @parse_url($url);
        $host = is_array($parts) ? strtolower((string)($parts['host'] ?? '')) : '';
        $remote = self::fetchRemoteImage($url, $host);
        if (($remote['status'] ?? '') !== self::RESULT_OK || !isset($remote['bytes'])) {
            return ['status' => 'failed'];
        }
        if (Promo::isPromoUrl((string)($remote['url'] ?? $url))) {
            return ['status' => 'promo'];
        }
        $body = (string)$remote['bytes'];
        if ($body === '') {
            return ['status' => 'failed'];
        }
        if (Promo::isPromoImageBytes($body)) {
            return ['status' => 'promo'];
        }
        return ['status' => 'image', 'bytes' => $body];
    }

    /**
     * Download up to eight images concurrently for PDF export. Redirect
     * divalidasi per hop sebelum handle baru dibuat. Hasil dikembalikan dengan
     * indeks URL asli agar halaman yang terpecah (_part1, _part2, ...) bisa
     * disatukan kembali oleh pemanggil.
     *
     * @param array<int,string> $urls
     * @return array<int,array{status:string,bytes?:string}>
     */
    public static function downloadPageResults(array $urls): array
    {
        $results = [];
        $tasks = [];
        foreach (array_values($urls) as $index => $url) {
            if (Promo::isPromoUrl($url)) {
                $results[$index] = ['status' => 'promo'];
                continue;
            }
            $cached = ImageCache::read($url);
            if ($cached !== null && !Promo::isPromoImageBytes($cached['bytes'])) {
                $results[$index] = ['status' => 'image', 'bytes' => $cached['bytes']];
                continue;
            }
            if (!self::isAllowedImageUrl($url)) {
                $results[$index] = ['status' => 'failed'];
                continue;
            }
            $tasks[$index] = ['url' => $url, 'redirects' => 0];
        }

        $multi = curl_multi_init();
        while ($tasks !== []) {
            $pending = [];
            $nextTasks = [];
            $active = 0;
            foreach ($tasks as $index => $task) {
                $url = $task['url'];
                $state = new stdClass();
                $state->location = '';
                $ch = curl_init($url);
                if ($ch === false) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $parts = @parse_url($url);
                $host = is_array($parts) ? strtolower((string)($parts['host'] ?? '')) : '';
                curl_setopt_array($ch, self::limits() + [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_FOLLOWLOCATION => false,
                    CURLOPT_MAXREDIRS => 0,
                    CURLOPT_TIMEOUT => 20,
                    CURLOPT_CONNECTTIMEOUT => 10,
                    CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                    CURLOPT_HTTPHEADER => [
                        'Referer: ' . Util::imageRefererForHost($host),
                    ],
                    CURLOPT_ENCODING => '',
                    CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use ($state): int {
                        $trimmed = trim($line);
                        if (stripos($trimmed, 'location:') === 0) {
                            $state->location = trim(substr($trimmed, 9));
                        }
                        return strlen($line);
                    },
                ]);
                curl_multi_add_handle($multi, $ch);
                $pending[(int)$ch] = [
                    'index' => $index,
                    'url' => $url,
                    'redirects' => $task['redirects'],
                    'state' => $state,
                ];
                $active++;
            }

            if ($active > 0) {
                do {
                    curl_multi_exec($multi, $running);
                    while ($info = curl_multi_info_read($multi)) {
                        $ch = $info['handle'];
                        $id = (int)$ch;
                        $entry = $pending[$id] ?? null;
                        unset($pending[$id]);
                        $active = max(0, $active - 1);
                        $errno = (int)$info['result'];
                        $http = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                        $effective = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
                        $body = curl_multi_getcontent($ch);
                        curl_multi_remove_handle($multi, $ch);
                        if ($entry === null) {
                            continue;
                        }
                        $index = $entry['index'];
                        $location = (string)$entry['state']->location;
                        if ($errno === 0 && $http >= 300 && $http < 400 && $location !== '') {
                            $redirects = $entry['redirects'] + 1;
                            $next = $redirects <= self::MAX_REDIRECTS
                                ? self::redirectTarget($entry['url'], $location)
                                : null;
                            if ($next === null) {
                                $results[$index] = ['status' => 'failed'];
                            } else {
                                $nextTasks[$index] = ['url' => $next, 'redirects' => $redirects];
                            }
                            continue;
                        }
                        $result = ['status' => 'failed'];
                        $valid = $errno === 0 && is_string($body) && $http >= 200 && $http < 300 && $body !== '';
                        if ($valid) {
                            if ($effective === '') {
                                $effective = $entry['url'];
                            }
                            if (Promo::isPromoUrl($effective)) {
                                $result = ['status' => 'promo'];
                            } elseif (!self::isAllowedImageUrl($effective)) {
                                $result = ['status' => 'failed'];
                            } elseif (Promo::isPromoImageBytes($body)) {
                                $result = ['status' => 'promo'];
                            } else {
                                $result = ['status' => 'image', 'bytes' => $body];
                            }
                        }
                        $results[$index] = $result;
                    }
                    if ($running > 0 && $active > 0) {
                        curl_multi_select($multi, 0.2);
                    }
                } while ($running > 0 || $active > 0);
            }
            $tasks = $nextTasks;
        }

        ksort($results, SORT_NUMERIC);
        return $results;
    }

    /**
     * @param array<int,string> $urls
     * @return array<int,string>
     */
    public static function downloadPageImages(array $urls): array
    {
        $images = [];
        foreach (self::downloadPageResults($urls) as $result) {
            if (($result['status'] ?? '') === 'image' && isset($result['bytes'])) {
                $images[] = (string)$result['bytes'];
            }
        }
        return $images;
    }

    public static function send(string $bytes, string $contentType): void
    {
        $ttl = ImageCache::ttlSeconds();
        $etag = '"' . hash('sha256', $bytes) . '"';
        $headers = [
            'Cache-Control' => 'public, max-age=' . $ttl . ', immutable, stale-while-revalidate=86400',
            'CDN-Cache-Control' => 'public, max-age=' . $ttl . ', immutable',
            'Cloudflare-CDN-Cache-Control' => 'public, max-age=' . $ttl . ', immutable',
            'ETag' => $etag,
            'X-Content-Type-Options' => 'nosniff',
        ];
        // SVG boleh berisi <script>. Host sumbernya memang sudah dibatasi
        // allow-list, tapi kalau salah satu host itu suatu saat kecolongan
        // konten jahat, header ini mencegah script itu jalan ketika URL
        // proxy dibuka langsung (navigasi dokumen), bukan lewat <img>.
        if (stripos($contentType, 'image/svg+xml') === 0) {
            $headers['Content-Security-Policy'] = "script-src 'none'; sandbox";
            $headers['Content-Disposition'] = 'inline; filename="image.svg"';
        }
        $ifNoneMatch = trim(Http::header('if-none-match'));
        if ($ifNoneMatch !== '') {
            foreach (explode(',', $ifNoneMatch) as $candidate) {
                $candidate = preg_replace('/^W\//', '', trim($candidate));
                if ($candidate === '*' || $candidate === $etag) {
                    Http::notModified($headers);
                }
            }
        }
        Http::raw(200, $bytes, $contentType, $headers);
    }
}
