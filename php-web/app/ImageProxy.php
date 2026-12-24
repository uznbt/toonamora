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
            curl_close($ch);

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
            if (Promo::isPromoUrl($effectiveUrl)) {
                return ['status' => self::RESULT_PROMO];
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
        if (Promo::isPromoUrl($imgUrl)) {
            ImageCache::remove($imgUrl);
            Http::error(404, 'Halaman promo tidak tersedia');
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
            $outcome = ImageCache::writeChecked($imgUrl, $bytes, $contentType);
            if ($outcome === ImageCache::OUTCOME_FILTERED) {
                $stale = ImageCache::readStale($imgUrl);
                if ($stale !== null) {
                    self::send($stale['bytes'], $stale['content_type']);
                }
                Http::error(404, 'Halaman promo tidak tersedia');
            }
            self::send($bytes, $contentType);
        }

        if ($remote['status'] === self::RESULT_PROMO) {
            $stale = ImageCache::readStale($imgUrl);
            if ($stale !== null) {
                self::send($stale['bytes'], $stale['content_type']);
            }
            Http::error(404, 'Halaman promo tidak tersedia');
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
        curl_close($ch);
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
     * Download up to eight images concurrently. Failed/promo pages are
     * skipped; successful bytes keep their original relative order.
     *
     * @param array<int,string> $urls
     * @return array<int,string>
     */
    public static function downloadPageImages(array $urls): array
    {
        $results = [];
        $pending = [];
        $queue = array_values($urls);
        $total = count($queue);
        $nextAdd = 0;
        $active = 0;
        $multi = curl_multi_init();
        $addNext = static function () use (&$pending, &$queue, &$nextAdd, &$active, $total, $multi): void {
            while ($active < 8 && $nextAdd < $total) {
                $index = $nextAdd++;
                $url = $queue[$index];
                if (Promo::isPromoUrl($url)) {
                    continue;
                }
                $parts = @parse_url($url);
                $scheme = strtolower((string)($parts['scheme'] ?? ''));
                $host = strtolower((string)($parts['host'] ?? ''));
                if (!is_array($parts) || ($scheme !== 'http' && $scheme !== 'https')
                    || $host === '' || !Util::isAllowedImageHost($host)) {
                    continue;
                }
                $ch = curl_init($url);
                if ($ch === false) {
                    continue;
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
                    if ($valid) {
                        if ($effective === '') {
                            $effective = $entry['url'];
                        }
                        if (Promo::isPromoUrl($effective)) {
                            $valid = false;
                        } else {
                            $finalParts = @parse_url($effective);
                            $finalHost = strtolower((string)($finalParts['host'] ?? ''));
                            if ($finalHost === '' || !Util::isAllowedImageHost($finalHost)) {
                                $valid = false;
                            } elseif (Promo::isPromoImageBytes($body)) {
                                $valid = false;
                            }
                        }
                    }
                    if ($valid) {
                        $results[$entry['index']] = $body;
                    }
                }
                curl_multi_remove_handle($multi, $ch);
                curl_close($ch);
                $addNext();
            }
            if ($running > 0) {
                curl_multi_select($multi, 0.2);
            }
        } while ($running > 0 || $active > 0);
        curl_multi_close($multi);
        ksort($results, SORT_NUMERIC);
        return array_values($results);
    }

    public static function send(string $bytes, string $contentType): void
    {
        Http::raw(200, $bytes, $contentType, [
            'Cache-Control' => 'public, max-age=' . ImageCache::ttlSeconds(),
        ]);
    }
}
