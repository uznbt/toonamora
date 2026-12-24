<?php
declare(strict_types=1);

final class ImageProxy
{
    public const RESULT_OK = 'ok';
    public const RESULT_PROMO = 'promo';
    public const RESULT_FAILED = 'failed';

    /** @return array{status:string,bytes?:string,content_type?:string,error?:string} */
    public static function fetchRemoteImage(string $url, string $host): array
    {
        $timeout = 60;
        $attempts = 3;
        $lastError = 'Upstream tidak merespons';

        for ($attempt = 0; $attempt < $attempts; $attempt++) {
            if ($attempt > 0) {
                $base = $attempt === 1 ? 300 : 900;
                $jitter = ((int)(microtime(true) * 1000)) % 250;
                usleep(($base + $jitter) * 1000);
            }

            $ch = curl_init($url);
            if ($ch === false) {
                return ['status' => self::RESULT_FAILED, 'error' => 'Gagal memulai permintaan gambar'];
            }
            $contentType = '';
            curl_setopt_array($ch, [
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_FOLLOWLOCATION => true,
                CURLOPT_MAXREDIRS => 10,
                CURLOPT_TIMEOUT => $timeout,
                CURLOPT_CONNECTTIMEOUT => 15,
                CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                CURLOPT_HTTPHEADER => [
                    'Referer: ' . Util::imageRefererForHost($host),
                    'Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
                ],
                CURLOPT_ENCODING => '',
                CURLOPT_HEADERFUNCTION => static function ($curl, string $line) use (&$contentType): int {
                    $trimmed = trim($line);
                    if (stripos($trimmed, 'content-type:') === 0) {
                        $contentType = trim(substr($trimmed, 13));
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
                    break;
                }
                continue;
            }

            if ($status < 200 || $status >= 300) {
                $lastError = 'Upstream returned ' . $status;
                $retryable = $status === 429 || $status >= 500;
                if ($retryable && $attempt + 1 < $attempts) {
                    continue;
                }
                break;
            }

            if ($effectiveUrl === '') {
                $effectiveUrl = $url;
            }
            $finalParts = @parse_url($effectiveUrl);
            $finalHost = strtolower((string)($finalParts['host'] ?? ''));
            if ($finalHost === '' || !Util::isAllowedImageHost($finalHost)) {
                return ['status' => self::RESULT_FAILED, 'error' => 'Host gambar tujuan tidak diizinkan'];
            }
            if ($contentType === '') {
                $contentType = 'image/jpeg';
            }
            if ($body !== '') {
                return ['status' => self::RESULT_OK, 'bytes' => $body, 'content_type' => $contentType];
            }
            $lastError = 'Upstream returned an empty image';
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
        if ($host === '' || !Util::isAllowedImageHost($host)) {
            Http::error(403, 'Domain not allowed (SSRF Protection)');
        }

        $cached = ImageCache::read($imgUrl);
        if ($cached !== null) {
            self::send($cached['bytes'], $cached['content_type']);
        }

        $remote = self::fetchRemoteImage($imgUrl, $host);
        if ($remote['status'] === self::RESULT_OK) {
            $bytes = (string)$remote['bytes'];
            $contentType = (string)$remote['content_type'];
            if (!ImageCache::looksLikeImage($contentType, $bytes)) {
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
        Http::error(502, (string)($remote['error'] ?? 'Gagal mengambil gambar'));
    }

    /** @return array{status:string,bytes?:string} */
    public static function downloadPageImage(string $url): array
    {
        if (Promo::isPromoUrl($url)) {
            return ['status' => 'promo'];
        }
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return ['status' => 'failed'];
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            return ['status' => 'failed'];
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        if ($host === '' || !Util::isAllowedImageHost($host)) {
            return ['status' => 'failed'];
        }
        $ch = curl_init($url);
        if ($ch === false) {
            return ['status' => 'failed'];
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 10,
            CURLOPT_TIMEOUT => 15,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            CURLOPT_HTTPHEADER => [
                'Referer: ' . Util::imageRefererForHost($host),
            ],
            CURLOPT_ENCODING => '',
        ]);
        $body = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
        $effectiveUrl = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
        $errno = curl_errno($ch);
        if ($errno !== 0 || !is_string($body) || $status < 200 || $status >= 300) {
            return ['status' => 'failed'];
        }
        if ($effectiveUrl === '') {
            $effectiveUrl = $url;
        }
        if (Promo::isPromoUrl($effectiveUrl)) {
            return ['status' => 'promo'];
        }
        $finalParts = @parse_url($effectiveUrl);
        $finalHost = strtolower((string)($finalParts['host'] ?? ''));
        if ($finalHost === '' || !Util::isAllowedImageHost($finalHost)) {
            return ['status' => 'failed'];
        }
        if ($body === '') {
            return ['status' => 'failed'];
        }
        if (Promo::isPromoImageBytes($body)) {
            return ['status' => 'promo'];
        }
        return ['status' => 'image', 'bytes' => $body];
    }

    /**
     * Download up to eight images concurrently for PDF export. Hasil
     * dikembalikan dengan indeks URL asli agar halaman yang terpecah
     * (_part1, _part2, ...) bisa disatukan kembali oleh pemanggil.
     *
     * @param array<int,string> $urls
     * @return array<int,array{status:string,bytes?:string}>
     */
    public static function downloadPageResults(array $urls): array
    {
        $results = [];
        $pending = [];
        $queue = array_values($urls);
        $total = count($queue);
        $nextAdd = 0;
        $active = 0;
        $multi = curl_multi_init();
        $addNext = static function () use (&$results, &$pending, &$queue, &$nextAdd, &$active, $total, $multi): void {
            while ($active < 8 && $nextAdd < $total) {
                $index = $nextAdd++;
                $url = $queue[$index];
                if (Promo::isPromoUrl($url)) {
                    $results[$index] = ['status' => 'promo'];
                    continue;
                }
                $cached = ImageCache::read($url);
                if ($cached !== null && !Promo::isPromoImageBytes($cached['bytes'])) {
                    $results[$index] = ['status' => 'image', 'bytes' => $cached['bytes']];
                    continue;
                }
                $parts = @parse_url($url);
                $scheme = strtolower((string)($parts['scheme'] ?? ''));
                $host = strtolower((string)($parts['host'] ?? ''));
                if (!is_array($parts) || ($scheme !== 'http' && $scheme !== 'https')
                    || $host === '' || !Util::isAllowedImageHost($host)) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                $ch = curl_init($url);
                if ($ch === false) {
                    $results[$index] = ['status' => 'failed'];
                    continue;
                }
                curl_setopt_array($ch, [
                    CURLOPT_RETURNTRANSFER => true,
                    CURLOPT_FOLLOWLOCATION => true,
                    CURLOPT_MAXREDIRS => 10,
                    CURLOPT_TIMEOUT => 20,
                    CURLOPT_CONNECTTIMEOUT => 10,
                    CURLOPT_USERAGENT => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                    CURLOPT_HTTPHEADER => [
                        'Referer: ' . Util::imageRefererForHost($host),
                    ],
                    CURLOPT_ENCODING => '',
                ]);
                curl_multi_add_handle($multi, $ch);
                $pending[(int)$ch] = ['index' => $index, 'url' => $url, 'handle' => $ch];
                $active++;
            }
        };

        $addNext();
        do {
            $status = curl_multi_exec($multi, $running);
            while ($info = curl_multi_info_read($multi)) {
                $ch = $info['handle'];
                $id = (int)$ch;
                $entry = $pending[$id] ?? null;
                unset($pending[$id]);
                $active = max(0, $active - 1);
                if ($entry !== null) {
                    $errno = (int)$info['result'];
                    $http = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                    $effective = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
                    $body = curl_multi_getcontent($ch);
                    $valid = $errno === 0 && is_string($body) && $http >= 200 && $http < 300 && $body !== '';
                    $result = ['status' => 'failed'];
                    if ($valid) {
                        if ($effective === '') {
                            $effective = $entry['url'];
                        }
                        if (Promo::isPromoUrl($effective)) {
                            $result = ['status' => 'promo'];
                        } else {
                            $finalParts = @parse_url($effective);
                            $finalHost = strtolower((string)($finalParts['host'] ?? ''));
                            if ($finalHost === '' || !Util::isAllowedImageHost($finalHost)) {
                                $result = ['status' => 'failed'];
                            } elseif (Promo::isPromoImageBytes($body)) {
                                $result = ['status' => 'promo'];
                            } else {
                                $result = ['status' => 'image', 'bytes' => $body];
                            }
                        }
                    }
                    $results[$entry['index']] = $result;
                }
                curl_multi_remove_handle($multi, $ch);
                unset($ch);
                $addNext();
            }
            if ($running > 0) {
                curl_multi_select($multi, 0.2);
            }
        } while ($running > 0 || $active > 0);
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
