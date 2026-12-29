<?php
declare(strict_types=1);

final class ImageProxy
{
    public const RESULT_OK = 'ok';
    public const RESULT_PROMO = 'promo';
    public const RESULT_FAILED = 'failed';
    private const MAX_REDIRECTS = 10;
    private const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
    public const MAX_PDF_TOTAL_BYTES = 128 * 1024 * 1024;
    private const RESIZE_WIDTHS = [
        80, 120, 160, 200, 240, 280, 320, 360, 400, 480,
        560, 640, 720, 800, 960, 1080, 1200, 1400, 1600, 1920,
    ];
    private const RESIZE_MAX_PIXELS = 12_000_000;
    private const RESIZE_QUALITY = 78;

    /** Hanya lebar yang dikenal yang diterima; nilai lain diabaikan. */
    private static function requestedWidth(string $raw): ?int
    {
        $raw = trim($raw);
        if ($raw === '' || !ctype_digit($raw)) {
            return null;
        }
        $width = (int)$raw;
        return in_array($width, self::RESIZE_WIDTHS, true) ? $width : null;
    }

    /**
     * Konversi gambar raster ke WebP berukuran lebar tertentu. Mengembalikan
     * null bila resize tidak aman/tidak didukung agar pemanggil menyajikan
     * gambar asli (GIF animasi, sumber sudah cukup kecil, atau GD gagal).
     */
    private static function resizeToWebp(string $bytes, string $sourceMime, int $width): ?string
    {
        if ($sourceMime === 'image/gif') {
            return null;
        }
        if (!function_exists('getimagesizefromstring')
            || !function_exists('imagecreatefromstring')
            || !function_exists('imagewebp')) {
            return null;
        }
        $info = @getimagesizefromstring($bytes);
        if (!is_array($info)) {
            return null;
        }
        $sourceWidth = (int)($info[0] ?? 0);
        $sourceHeight = (int)($info[1] ?? 0);
        if ($sourceWidth <= 0 || $sourceHeight <= 0 || $width <= 0) {
            return null;
        }
        if ($width >= $sourceWidth) {
            return null;
        }
        $targetHeight = max(1, (int)round($sourceHeight * ($width / $sourceWidth)));
        // Batasi gabungan piksel sumber + target agar puncak memori GD tetap
        // aman di bawah memory_limit 128M.
        if ($sourceWidth * $sourceHeight + $width * $targetHeight > self::RESIZE_MAX_PIXELS) {
            return null;
        }
        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }
        $target = @imagecreatetruecolor($width, $targetHeight);
        if ($target === false) {
            imagedestroy($source);
            return null;
        }
        imagealphablending($target, false);
        imagesavealpha($target, true);
        $transparent = imagecolorallocatealpha($target, 0, 0, 0, 127);
        if ($transparent !== false) {
            imagefilledrectangle($target, 0, 0, $width - 1, $targetHeight - 1, $transparent);
        }
        $copied = @imagecopyresampled(
            $target,
            $source,
            0,
            0,
            0,
            0,
            $width,
            $targetHeight,
            $sourceWidth,
            $sourceHeight
        );
        imagedestroy($source);
        if (!$copied) {
            imagedestroy($target);
            return null;
        }
        ob_start();
        $encoded = @imagewebp($target, null, self::RESIZE_QUALITY);
        $output = ob_get_clean();
        imagedestroy($target);
        if (!$encoded || !is_string($output) || $output === '') {
            return null;
        }
        if (ImageCache::detectMime($output) !== 'image/webp') {
            return null;
        }
        return $output;
    }

    private static function sendVariantOrOriginal(string $imgUrl, int $width, string $bytes, string $contentType): void
    {
        $resized = self::resizeToWebp($bytes, $contentType, $width);
        if ($resized !== null) {
            ImageCache::writeChecked($imgUrl, $resized, 'image/webp', $width);
            self::send($resized, 'image/webp');
        }
        self::send($bytes, $contentType);
    }

    private static function sendStaleFallback(string $imgUrl, ?int $width): void
    {
        if ($width !== null) {
            $staleVariant = ImageCache::readStale($imgUrl, $width);
            if ($staleVariant !== null) {
                self::send($staleVariant['bytes'], $staleVariant['content_type']);
            }
        }
        $stale = ImageCache::readStale($imgUrl);
        if ($stale !== null) {
            self::send($stale['bytes'], $stale['content_type']);
        }
    }

    /** Opsi curl: hanya HTTP(S) dan hentikan unduhan raksasa sebelum memori habis. */
    private static function limits(?stdClass $budget = null): array
    {
        $opts = [
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_NOPROGRESS => false,
        ];
        if ($budget === null) {
            $opts[CURLOPT_PROGRESSFUNCTION] = static fn($ch, $total, $done): int =>
                connection_aborted() !== 0 || $total > self::MAX_IMAGE_BYTES || $done > self::MAX_IMAGE_BYTES ? 1 : 0;
            return $opts;
        }
        $opts[CURLOPT_PROGRESSFUNCTION] = static function ($ch, $total, $done) use ($budget): int {
            if (connection_aborted() !== 0 || $total > self::MAX_IMAGE_BYTES || $done > self::MAX_IMAGE_BYTES) {
                return 1;
            }
            $id = is_object($ch) ? spl_object_id($ch) : (is_resource($ch) ? (int)$ch : 0);
            $prev = (int)($budget->handles[$id] ?? 0);
            if ($done > $prev) {
                $budget->bytes += $done - $prev;
                $budget->handles[$id] = $done;
            }
            if ($budget->bytes > $budget->max) {
                $budget->exceeded = true;
                return 1;
            }
            return 0;
        };
        return $opts;
    }

    private static function isAllowedImageUrl(string $url): bool
    {
        if (preg_match('/[\x00-\x1F\x7F\\\\]/', $url) === 1) {
            return false;
        }
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return false;
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            return false;
        }
        if (!Util::isPlainAuthority($url, $parts)) {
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
    public static function fetchRemoteImage(string $url, string $host, int $timeout = 15, int $attempts = 2): array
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
                if (!self::isAllowedImageUrl($currentUrl)) {
                    return ['status' => self::RESULT_FAILED, 'error' => 'Host gambar tujuan tidak diizinkan'];
                }
                $target = Util::resolvePublicTarget($currentUrl);
                if ($target === null) {
                    return ['status' => self::RESULT_FAILED, 'error' => 'Alamat gambar tidak publik'];
                }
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
                    CURLOPT_CONNECTTIMEOUT => min(10, $timeout),
                    CURLOPT_RESOLVE => [Util::curlResolveEntry($target)],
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
                $primaryIp = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);
                $errno = curl_errno($ch);
                $error = curl_error($ch);

                if ($errno === 0 && $primaryIp !== '' && !Util::isPublicIp($primaryIp)) {
                    return ['status' => self::RESULT_FAILED, 'error' => 'Alamat gambar tidak publik'];
                }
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
        if (!self::isAllowedImageUrl($imgUrl)) {
            Http::error(403, 'Domain not allowed (SSRF Protection)');
        }

        $width = self::requestedWidth(Http::query('w'));

        if ($width !== null) {
            $variant = ImageCache::read($imgUrl, $width);
            if ($variant !== null) {
                self::send($variant['bytes'], $variant['content_type']);
            }
        } else {
            $cached = ImageCache::read($imgUrl);
            if ($cached !== null) {
                self::send($cached['bytes'], $cached['content_type']);
            }
        }

        // Varian bisa dibuat dari cache gambar asli tanpa mengunduh ulang,
        // jadi tidak dihitung sebagai miss upstream.
        if ($width !== null) {
            $original = ImageCache::read($imgUrl);
            if ($original !== null) {
                self::sendVariantOrOriginal($imgUrl, $width, $original['bytes'], $original['content_type']);
            }
        }

        // Hanya pengambilan ke upstream yang dihitung; batasnya longgar untuk
        // pembaca normal.
        if (!RateLimit::allow('proxy_miss', Http::clientIp(), 1500, 600)) {
            Http::error(429, 'Terlalu banyak permintaan.', ['Retry-After' => '600']);
        }

        // Timeout long enough for a chapter page on a slow mobile connection.
        $remote = self::fetchRemoteImage($imgUrl, $host, 60, 3);
        if ($remote['status'] === self::RESULT_OK) {
            $bytes = (string)$remote['bytes'];
            $contentType = ImageCache::cacheableMime((string)$remote['content_type'], $bytes);
            if ($contentType === null) {
                self::sendStaleFallback($imgUrl, $width);
                Http::error(502, 'Upstream bukan gambar yang valid');
            }
            ImageCache::writeChecked($imgUrl, $bytes, $contentType);
            if ($width !== null) {
                self::sendVariantOrOriginal($imgUrl, $width, $bytes, $contentType);
            }
            self::send($bytes, $contentType);
        }

        self::sendStaleFallback($imgUrl, $width);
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
        if (ImageCache::cacheableMime('', $body) === null) {
            return ['status' => 'failed'];
        }
        return ['status' => 'image', 'bytes' => $body];
    }

    private const PDF_CONCURRENCY = 8;

    /**
     * Download images concurrently for PDF export with a sliding window of
     * eight handles, per-hop redirect validation, DNS pinning, and a total
     * byte budget. Hasil dikembalikan dengan indeks URL asli agar halaman yang
     * terpecah (_part1, _part2, ...) bisa disatukan kembali oleh pemanggil.
     *
     * @param array<int,string> $urls
     * @return array<int,array{status:string,bytes?:string}>
     */
    public static function downloadPageResults(array $urls, ?bool &$truncated = null): array
    {
        $truncated = false;
        $results = [];
        $queue = [];
        $budget = (object)['bytes' => 0, 'max' => self::MAX_PDF_TOTAL_BYTES, 'handles' => [], 'exceeded' => false];
        foreach (array_values($urls) as $index => $url) {
            if (Promo::isPromoUrl($url)) {
                $results[$index] = ['status' => 'promo'];
                continue;
            }
            $cached = ImageCache::read($url);
            if ($cached !== null && !Promo::isPromoImageBytes($cached['bytes'])) {
                $budget->bytes += strlen($cached['bytes']);
                if ($budget->bytes > $budget->max) {
                    $budget->exceeded = true;
                    $truncated = true;
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $results[$index] = ['status' => 'image', 'bytes' => $cached['bytes']];
                continue;
            }
            if (!self::isAllowedImageUrl($url)) {
                $results[$index] = ['status' => 'failed'];
                continue;
            }
            $queue[$index] = ['url' => $url, 'redirects' => 0];
        }

        $multi = curl_multi_init();
        $pending = [];
        while ($queue !== [] || $pending !== []) {
            if ($budget->exceeded) {
                $truncated = true;
                foreach ($queue as $index => $task) {
                    $results[$index] = ['status' => 'failed'];
                }
                $queue = [];
            }
            while (count($pending) < self::PDF_CONCURRENCY && $queue !== []) {
                $index = array_key_first($queue);
                $task = $queue[$index];
                unset($queue[$index]);
                $url = (string)$task['url'];
                if (!self::isAllowedImageUrl($url)) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $target = Util::resolvePublicTarget($url);
                if ($target === null) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $state = new stdClass();
                $state->location = '';
                $ch = curl_init($url);
                if ($ch === false) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $parts = @parse_url($url);
                $host = is_array($parts) ? strtolower((string)($parts['host'] ?? '')) : '';
                curl_setopt_array($ch, self::limits($budget) + [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_FOLLOWLOCATION => false,
                    CURLOPT_MAXREDIRS => 0,
                    CURLOPT_TIMEOUT => 20,
                    CURLOPT_CONNECTTIMEOUT => 10,
                    CURLOPT_RESOLVE => [Util::curlResolveEntry($target)],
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
                $pending[spl_object_id($ch)] = [
                    'handle' => $ch,
                    'index' => $index,
                    'url' => $url,
                    'redirects' => (int)$task['redirects'],
                    'state' => $state,
                ];
            }
            if ($pending === []) {
                continue;
            }
            do {
                $mrc = curl_multi_exec($multi, $running);
            } while ($mrc === CURLM_CALL_MULTI_PERFORM);
            while (($info = curl_multi_info_read($multi)) !== false) {
                $ch = $info['handle'];
                $id = spl_object_id($ch);
                $entry = $pending[$id] ?? null;
                unset($pending[$id], $budget->handles[$id]);
                $errno = (int)$info['result'];
                $http = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                $effective = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
                $primaryIp = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);
                $body = curl_multi_getcontent($ch);
                curl_multi_remove_handle($multi, $ch);
                if ($entry === null) {
                    continue;
                }
                $index = (int)$entry['index'];
                $location = (string)$entry['state']->location;
                if ($errno === 0 && $http >= 300 && $http < 400 && $location !== '') {
                    $redirects = (int)$entry['redirects'] + 1;
                    $next = $redirects <= self::MAX_REDIRECTS
                        ? self::redirectTarget((string)$entry['url'], $location)
                        : null;
                    if ($next === null) {
                        $results[$index] = ['status' => 'failed'];
                    } else {
                        $queue[$index] = ['url' => $next, 'redirects' => $redirects];
                    }
                    continue;
                }
                $result = ['status' => 'failed'];
                $ipBlocked = $primaryIp !== '' && !Util::isPublicIp($primaryIp);
                $valid = $errno === 0 && !$ipBlocked && is_string($body)
                    && $http >= 200 && $http < 300 && $body !== '';
                if ($valid) {
                    if ($effective === '') {
                        $effective = (string)$entry['url'];
                    }
                    if (Promo::isPromoUrl($effective)) {
                        $result = ['status' => 'promo'];
                    } elseif (!self::isAllowedImageUrl($effective)) {
                        $result = ['status' => 'failed'];
                    } elseif (Promo::isPromoImageBytes($body)) {
                        $result = ['status' => 'promo'];
                    } elseif (ImageCache::cacheableMime('', $body) === null) {
                        $result = ['status' => 'failed'];
                    } else {
                        $result = ['status' => 'image', 'bytes' => $body];
                    }
                }
                $results[$index] = $result;
            }
            if ($budget->exceeded) {
                $truncated = true;
            }
            if ($pending !== [] && $running > 0) {
                if (curl_multi_select($multi, 0.2) === -1) {
                    usleep(10000);
                }
            }
        }
        curl_multi_close($multi);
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
