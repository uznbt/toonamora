<?php
declare(strict_types=1);

final class ScraperException extends RuntimeException
{
    public int $status;
    public mixed $payload;

    public function __construct(int $status, mixed $payload, string $message = '')
    {
        $this->status = $status;
        $this->payload = $payload;
        parent::__construct($message !== '' ? $message : (is_string($payload) ? $payload : 'scraper error'));
    }
}

final class Scrapers
{
    public const WURMZ_BASE = 'https://wurmz.net';
    public const CGBUM_BASE = 'https://cgbum.com';
    public const WURMZ_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
    public const CGBUM_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36';
    private const KOMIKU_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0 Safari/537.36';
    private const ADULT_GENRES = [
        'adult', 'mature', 'smut', 'ecchi', 'hentai', '18+', 'yaoi', 'yuri', 'doujinshi',
    ];

    // ---------------------------------------------------------------- helpers

    /** @return array{status:int,body:string,url:string,errno:int,error:string} */
    private static function httpRequest(string $method, string $url, array $opts = []): array
    {
        if (!Util::isAllowedChapterUrl($url)) {
            return ['status' => 0, 'body' => '', 'url' => $url, 'errno' => -1, 'error' => 'blocked url'];
        }
        $target = Util::resolvePublicTarget($url);
        if ($target === null) {
            return ['status' => 0, 'body' => '', 'url' => $url, 'errno' => -1, 'error' => 'blocked internal address'];
        }
        $ch = curl_init($url);
        if ($ch === false) {
            return ['status' => 0, 'body' => '', 'url' => $url, 'errno' => -1, 'error' => 'curl init failed'];
        }
        $headers = $opts['headers'] ?? [];
        if (!empty($opts['user_agent'])) {
            curl_setopt($ch, CURLOPT_USERAGENT, (string)$opts['user_agent']);
        }
        $accept = $opts['accept'] ?? 'text/html,application/xhtml+xml';
        $headers[] = 'Accept: ' . $accept;
        if (!empty($opts['accept_language'])) {
            $headers[] = 'Accept-Language: ' . $opts['accept_language'];
        }
        if (!empty($opts['referer'])) {
            $headers[] = 'Referer: ' . $opts['referer'];
        }
        if (isset($opts['json_body'])) {
            $headers[] = 'Content-Type: application/json';
            $body = Util::jsonEncode($opts['json_body']);
            curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
            curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        } elseif ($method !== 'GET') {
            curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
        }
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            // Redirect diikuti manual supaya tiap tujuan divalidasi SEBELUM dihubungi.
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_RESOLVE => [Util::curlResolveEntry($target)],
            CURLOPT_TIMEOUT => (int)($opts['timeout'] ?? 20),
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_ENCODING => '',
        ]);
        if (!empty($opts['cookies'])) {
            $dir = Config::storageDir('cache');
            if (Config::ensureDir($dir)) {
                $jar = $dir . '/cgbum-cookies.txt';
                curl_setopt($ch, CURLOPT_COOKIEJAR, $jar);
                curl_setopt($ch, CURLOPT_COOKIEFILE, $jar);
            }
        }
        $current = $url;
        for ($hop = 0; ; $hop++) {
            $body = curl_exec($ch);
            $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
            $next = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
            if ($method !== 'GET' || $status < 300 || $status >= 400 || $next === '') {
                break;
            }
            if ($hop >= 10 || !Util::isAllowedChapterUrl($next)) {
                return ['status' => 0, 'body' => '', 'url' => $current, 'errno' => -1, 'error' => 'blocked redirect'];
            }
            $current = $next;
            $nextTarget = Util::resolvePublicTarget($current);
            if ($nextTarget === null) {
                return ['status' => 0, 'body' => '', 'url' => $current, 'errno' => -1, 'error' => 'blocked internal address'];
            }
            curl_setopt($ch, CURLOPT_URL, $current);
            curl_setopt($ch, CURLOPT_RESOLVE, [Util::curlResolveEntry($nextTarget)]);
        }
        $effective = (string)curl_getinfo($ch, CURLINFO_EFFECTIVE_URL);
        $errno = curl_errno($ch);
        $error = curl_error($ch);
        // Upstream yang dibajak bisa redirect ke jaringan internal; jangan
        // pernah pakai respons yang datang dari IP privat/loopback.
        $ip = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);
        if ($ip !== '' && !Util::isPublicIp($ip)) {
            return ['status' => 0, 'body' => '', 'url' => $url, 'errno' => -1, 'error' => 'blocked internal address'];
        }
        return [
            'status' => $status,
            'body' => is_string($body) ? $body : '',
            'url' => $effective !== '' ? $effective : $url,
            'errno' => $errno,
            'error' => $error,
        ];
    }

    private static function loadHtml(string $html): DOMDocument
    {
        $doc = new DOMDocument();
        $previous = libxml_use_internal_errors(true);
        @$doc->loadHTML('<?xml encoding="UTF-8">' . $html, LIBXML_NOCDATA);
        libxml_clear_errors();
        libxml_use_internal_errors($previous);
        return $doc;
    }

    /** @return array<int,DOMNode> */
    private static function xpath(DOMDocument $doc, string $expr, ?DOMNode $context = null): array
    {
        $xp = new DOMXPath($doc);
        $nodes = $context !== null ? @$xp->query($expr, $context) : @$xp->query($expr);
        if (!($nodes instanceof DOMNodeList)) {
            return [];
        }
        $out = [];
        foreach ($nodes as $node) {
            $out[] = $node;
        }
        return $out;
    }

    private static function textOf(?DOMNode $node): string
    {
        if ($node === null) {
            return '';
        }
        $text = $node->textContent;
        $collapsed = preg_replace('/\s+/u', ' ', trim($text));
        return $collapsed ?? trim($text);
    }

    private static function attrOf(?DOMNode $node, string $name): string
    {
        if (!($node instanceof DOMElement)) {
            return '';
        }
        return trim($node->getAttribute($name));
    }

    /** @param array<int,string> $names */
    private static function firstAttr(?DOMNode $node, array $names): string
    {
        foreach ($names as $name) {
            $value = self::attrOf($node, $name);
            if ($value !== '') {
                return $value;
            }
        }
        return '';
    }

    private static function first(array $nodes): ?DOMNode
    {
        return $nodes[0] ?? null;
    }

    /** @param array<int,string> $values @return array<int,string> */
    private static function dedupe(array $values): array
    {
        $seen = [];
        $out = [];
        foreach ($values as $value) {
            if ($value === '' || isset($seen[$value])) {
                continue;
            }
            $seen[$value] = true;
            $out[] = $value;
        }
        return $out;
    }

    private static function cleanTitleId(string $title): string
    {
        $title = preg_replace('/\s+Bahasa Indonesia\s*$/i', '', $title) ?? $title;
        return trim($title);
    }

    private static function capitalize(string $value): string
    {
        if ($value === '') {
            return '';
        }
        $first = mb_substr($value, 0, 1, 'UTF-8');
        return mb_strtoupper($first, 'UTF-8') . mb_substr($value, 1, null, 'UTF-8');
    }

    private static function toNum(string $value): float
    {
        if (preg_match('/(\d+(?:\.\d+)?)/', $value, $m)) {
            return (float)$m[1];
        }
        return 0.0;
    }

    private static function isChallenge(string $text): bool
    {
        $sample = strtolower(mb_substr($text, 0, 4000, 'UTF-8'));
        return str_contains($sample, 'just a moment')
            || str_contains($sample, 'cf-chl')
            || str_contains($sample, 'challenge-platform');
    }

    // ---------------------------------------------------------------- Komiku

    private static function formatKomikuDate(string $text, string $datetime = ''): string
    {
        $text = trim($text);
        if ($text !== '') {
            return $text;
        }
        $datetime = trim($datetime);
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})/', $datetime, $m) === 1) {
            return $m[3] . '/' . $m[2] . '/' . $m[1];
        }
        return '';
    }

    /**
     * Daftar chapter lengkap dari API JSON Komiku. HTML halaman detail hanya
     * merender sebagian chapter terbaru (batas 60 baris).
     *
     * @return array<int,array{num:float,url:string,label:string,date:string}>
     */
    public static function parseKomikuChaptersApi(string $body, string $mangaSlug): array
    {
        $decoded = json_decode($body, true);
        if (!is_array($decoded)) {
            return [];
        }
        $items = $decoded['chapters'] ?? null;
        if (!is_array($items)) {
            return [];
        }
        $mangaSlug = trim($mangaSlug);
        $chapters = [];
        $seen = [];
        foreach ($items as $item) {
            if (!is_array($item)) {
                continue;
            }
            $rawNumber = $item['number'] ?? null;
            if (is_int($rawNumber) || is_float($rawNumber)) {
                $numberValue = (float)$rawNumber;
            } elseif (is_string($rawNumber) && preg_match('/^\d+(?:\.\d+)?$/', trim($rawNumber)) === 1) {
                $numberValue = (float)trim($rawNumber);
            } else {
                continue;
            }
            if (!is_finite($numberValue) || $numberValue < 0) {
                continue;
            }
            $number = rtrim(rtrim(sprintf('%.10F', $numberValue), '0'), '.');
            if ($number === '' || isset($seen[$number])) {
                continue;
            }
            $seen[$number] = true;
            $chapterSlug = trim((string)($item['slug'] ?? ''));
            if ($chapterSlug === '') {
                $chapterSlug = 'chapter-' . $number;
            }
            $path = $chapterSlug;
            if (!preg_match('~^https?://~i', $path)) {
                $path = ltrim($path, '/');
                if ($mangaSlug !== '' && !str_starts_with($path, $mangaSlug . '-')) {
                    $path = $mangaSlug . '-' . $path;
                }
            }
            $date = self::formatKomikuDate('', (string)($item['published_at'] ?? ''));
            $chapters[] = [
                'num' => $numberValue,
                'url' => Util::absoluteUrl('https://komiku.to/', $path),
                'label' => 'Chapter ' . $number,
                'date' => $date,
            ];
        }
        usort($chapters, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);
        return $chapters;
    }

    /**
     * @param array<int,array<string,mixed>> $apiChapters
     * @param array<int,array<string,mixed>> $htmlChapters
     * @return array<int,array{num:float,url:string,label:string,date:string}>
     */
    private static function mergeKomikuChapters(array $apiChapters, array $htmlChapters): array
    {
        $byKey = [];
        foreach ($htmlChapters as $chapter) {
            if (!is_array($chapter)) {
                continue;
            }
            $key = sprintf('%.10f', (float)($chapter['num'] ?? 0));
            if (!isset($byKey[$key])) {
                $byKey[$key] = [
                    'num' => (float)($chapter['num'] ?? 0),
                    'url' => (string)($chapter['url'] ?? ''),
                    'label' => (string)($chapter['label'] ?? ''),
                    'date' => (string)($chapter['date'] ?? ''),
                ];
            }
        }
        foreach ($apiChapters as $chapter) {
            if (!is_array($chapter)) {
                continue;
            }
            $num = (float)($chapter['num'] ?? 0);
            $key = sprintf('%.10f', $num);
            $merged = [
                'num' => $num,
                'url' => (string)($chapter['url'] ?? ''),
                'label' => (string)($chapter['label'] ?? ''),
                'date' => (string)($chapter['date'] ?? ''),
            ];
            $fallback = $byKey[$key] ?? null;
            if ($fallback !== null) {
                foreach (['url', 'label', 'date'] as $field) {
                    if ($merged[$field] === '' && $fallback[$field] !== '') {
                        $merged[$field] = $fallback[$field];
                    }
                }
            }
            $byKey[$key] = $merged;
        }
        $chapters = array_values($byKey);
        usort($chapters, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);
        return $chapters;
    }

    /**
     * @return array<int,array{num:float,url:string,label:string,date:string}>|null
     */
    private static function fetchKomikuChaptersApi(string $slug, int $timeout = 20): ?array
    {
        $url = 'https://komiku.to/api/comics/' . $slug . '/chapters';
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::KOMIKU_UA,
            'timeout' => max(5, $timeout),
            'accept' => 'application/json',
            'referer' => 'https://komiku.to/manga/' . $slug,
        ]);
        if ($res['errno'] !== 0 || $res['status'] < 200 || $res['status'] >= 300 || $res['body'] === '') {
            return null;
        }
        $chapters = self::parseKomikuChaptersApi($res['body'], $slug);
        return $chapters === [] ? null : $chapters;
    }

    /** @return array<int,array{num:float,url:string,label:string,date:string}> */
    private static function parseKomikuChapters(string $html, DOMDocument $doc, string $base = 'https://komiku.org/'): array
    {
        $chapters = [];
        $seen = [];

        $list = self::first(self::xpath($doc, '//*[@data-chapter-list]'));
        if ($list !== null) {
            $rows = self::xpath($doc, ".//li[contains(concat(' ', normalize-space(@class), ' '), ' chapter-row ')]", $list);
            $pairs = [];
            if ($rows !== []) {
                foreach ($rows as $row) {
                    $link = self::first(self::xpath($doc, './/a[@href]', $row));
                    if ($link !== null) {
                        $pairs[] = [$row, $link];
                    }
                }
            } else {
                foreach (self::xpath($doc, './/a[@href]', $list) as $link) {
                    $pairs[] = [$link, $link];
                }
            }
            foreach ($pairs as [$row, $link]) {
                $href = self::attrOf($link, 'href');
                if (!str_contains($href, '-chapter-')) {
                    continue;
                }
                if (preg_match('/-chapter-([0-9]+(?:\.[0-9]+)*)/', $href, $m) !== 1) {
                    continue;
                }
                $number = $m[1];
                if ($number === '' || isset($seen[$number])) {
                    continue;
                }
                $seen[$number] = true;
                $labelNode = self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' visit ')]", $row));
                $label = self::textOf($labelNode);
                if ($label === '') {
                    $label = 'Chapter ' . $number;
                }
                $timeNode = self::first(self::xpath($doc, './/time', $row));
                $date = self::formatKomikuDate(
                    self::textOf($timeNode),
                    $timeNode !== null ? self::attrOf($timeNode, 'datetime') : ''
                );
                if ($date === '') {
                    $dateNode = self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' chapter-date ')]", $row));
                    $date = self::textOf($dateNode);
                }
                $chapters[] = [
                    'num' => (float)trim($number, '.'),
                    'url' => Util::absoluteUrl($base, $href),
                    'label' => $label,
                    'date' => $date,
                ];
            }
        }

        if ($chapters === []) {
            $table = self::first(self::xpath($doc, '//*[@id="Daftar_Chapter"]'));
            if ($table === null) {
                $cell = self::first(self::xpath($doc, "//td[contains(concat(' ', normalize-space(@class), ' '), ' tanggalseries ')]"));
                if ($cell !== null) {
                    $ancestors = self::xpath($doc, 'ancestor::table[1]', $cell);
                    $table = self::first($ancestors);
                }
            }
            if ($table !== null) {
                foreach (self::xpath($doc, './/tr', $table) as $row) {
                    $link = self::first(self::xpath($doc, './/a[@href]', $row));
                    if ($link === null) {
                        continue;
                    }
                    $href = self::attrOf($link, 'href');
                    if (!str_contains($href, '-chapter-')) {
                        continue;
                    }
                    if (!preg_match('/-chapter-([0-9.]+)/', $href, $m)) {
                        continue;
                    }
                    $number = $m[1];
                    if ($number === '' || isset($seen[$number])) {
                        continue;
                    }
                    $seen[$number] = true;
                    $num = (float)trim($number, '.');
                    $dateNode = self::first(self::xpath($doc, ".//td[contains(concat(' ', normalize-space(@class), ' '), ' tanggalseries ')]", $row));
                    $date = self::textOf($dateNode);
                    $label = self::textOf($link);
                    if ($label === '' || strcasecmp($label, 'baca') === 0) {
                        $label = 'Chapter ' . $number;
                    }
                    $chapters[] = [
                        'num' => $num,
                        'url' => Util::absoluteUrl($base, $href),
                        'label' => $label,
                        'date' => $date,
                    ];
                }
            } else {
                if (preg_match_all('/href="([^"]+-chapter-([0-9.]+)\/?)"/', $html, $matches, PREG_SET_ORDER)) {
                    foreach ($matches as $match) {
                        $href = $match[1];
                        $number = $match[2];
                        if ($href === '' || $number === '' || isset($seen[$number])) {
                            continue;
                        }
                        $seen[$number] = true;
                        $chapters[] = [
                            'num' => (float)trim($number, '.'),
                            'url' => Util::absoluteUrl($base, $href),
                            'label' => 'Chapter ' . $number,
                            'date' => '',
                        ];
                    }
                }
            }
        }
        usort($chapters, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);
        return $chapters;
    }

    private static function isComicSeriesNode(array $node): bool
    {
        $type = $node['@type'] ?? null;
        if (is_string($type)) {
            return $type === 'ComicSeries';
        }
        if (is_array($type)) {
            foreach ($type as $value) {
                if ($value === 'ComicSeries') {
                    return true;
                }
            }
        }
        return false;
    }

    /** @return array<string,mixed>|null */
    private static function parseKomikuSeriesJsonLd(DOMDocument $doc): ?array
    {
        foreach (self::xpath($doc, '//script[@type="application/ld+json"]') as $script) {
            $raw = trim((string)$script->textContent);
            if ($raw === '') {
                continue;
            }
            $payload = json_decode($raw, true);
            if (!is_array($payload)) {
                continue;
            }
            $candidates = array_is_list($payload) ? $payload : [$payload];
            foreach ($candidates as $candidate) {
                if (!is_array($candidate)) {
                    continue;
                }
                if (self::isComicSeriesNode($candidate)) {
                    return $candidate;
                }
                $graph = $candidate['@graph'] ?? null;
                if (is_array($graph)) {
                    foreach ($graph as $node) {
                        if (is_array($node) && self::isComicSeriesNode($node)) {
                            return $node;
                        }
                    }
                }
            }
        }
        return null;
    }

    /** @return array<string,string> */
    private static function parseKomikuDefinitionList(DOMDocument $doc, DOMNode $dl): array
    {
        $metadata = [];
        $key = '';
        foreach (self::xpath($doc, './/dt|.//dd', $dl) as $node) {
            if ($node->nodeName === 'dt') {
                $rawKey = self::textOf($node);
                $key = trim(preg_replace('/[\s:：]+$/u', '', $rawKey) ?? $rawKey);
                continue;
            }
            if ($node->nodeName !== 'dd' || $key === '') {
                continue;
            }
            $label = $key;
            $key = '';
            $lower = strtolower($label);
            if (in_array($lower, ['awal', 'terbaru', 'ditambahkan', 'dilihat', 'dibaca', 'views', 'updated', 'added'], true)) {
                continue;
            }
            $value = self::textOf($node);
            if ($lower === 'genre') {
                $anchors = [];
                foreach (self::xpath($doc, './/a', $node) as $anchor) {
                    $genre = self::textOf($anchor);
                    if ($genre !== '') {
                        $anchors[] = $genre;
                    }
                }
                if ($anchors !== []) {
                    $value = implode(', ', array_values(array_unique($anchors)));
                }
            }
            $value = trim($value);
            if ($value !== '') {
                $metadata[$label . ':'] = $value;
            }
        }
        return $metadata;
    }

    /** @param array<string,mixed> $series */
    private static function parseKomikuAlternateNames(array $series): string
    {
        $raw = $series['alternateName'] ?? null;
        $names = [];
        if (is_string($raw)) {
            $names[] = $raw;
        } elseif (is_array($raw)) {
            foreach ($raw as $item) {
                if (is_string($item)) {
                    $names[] = $item;
                }
            }
        }
        $names = array_values(array_filter(array_map('trim', $names), static fn(string $value): bool => $value !== ''));
        return implode(', ', array_values(array_unique($names)));
    }

    /** @return array<string,mixed> */
    public static function parseKomikuDetail(string $html, string $slug): array
    {
        $doc = self::loadHtml($html);
        $series = self::parseKomikuSeriesJsonLd($doc);
        $hasNewDom = self::first(self::xpath(
            $doc,
            '//*[@data-summary-text or @data-summary-details or @data-comic-details or @data-chapter-list]'
        )) !== null;
        $seriesUrl = is_array($series) ? (string)($series['@id'] ?? $series['url'] ?? '') : '';
        $isNewMarkup = $hasNewDom || ($series !== null && str_contains($seriesUrl, 'komiku.to'));
        $base = $isNewMarkup ? 'https://komiku.to/' : 'https://komiku.org/';

        $title = '';
        if (is_array($series)) {
            $title = trim((string)($series['name'] ?? ''));
        }
        if ($title === '') {
            $h1 = self::first(self::xpath($doc, '//h1[@id="comic-title"]'))
                ?? self::first(self::xpath($doc, '//h1'));
            $title = self::textOf($h1);
        }
        if ($title !== '') {
            $title = str_replace(['Komik ', 'Manga ', 'Manhwa ', 'Manhua '], '', $title);
            $title = trim($title);
        }
        if ($title === '') {
            $raw = str_replace('-', ' ', Util::decodeSlug($slug));
            $title = Util::stripTitlePrefix($raw);
        }

        $cover = '';
        if (is_array($series)) {
            $image = $series['image'] ?? null;
            if (is_string($image)) {
                $cover = trim($image);
            } elseif (is_array($image)) {
                $url = $image['url'] ?? $image['@id'] ?? '';
                if (is_string($url)) {
                    $cover = trim($url);
                }
            }
            if ($cover === '') {
                $main = $series['mainEntityOfPage'] ?? null;
                if (is_array($main) && is_array($main['primaryImageOfPage'] ?? null)) {
                    $url = $main['primaryImageOfPage']['url'] ?? '';
                    if (is_string($url)) {
                        $cover = trim($url);
                    }
                }
            }
        }
        if ($cover === '' && $hasNewDom) {
            $coverImg = self::first(self::xpath(
                $doc,
                "//*[contains(concat(' ', normalize-space(@class), ' '), ' comic-cover ')]//img"
            ));
            $cover = self::firstAttr($coverImg, ['src', 'data-src']);
        }
        if ($cover === '' && preg_match('/class="ims".*?<img[^>]+src="([^"]+)"/s', $html, $m)) {
            $cover = trim($m[1]);
        }
        if ($cover !== '' && !preg_match('~^https?://~i', $cover)) {
            $cover = Util::absoluteUrl($base, $cover);
        }

        $desc = '';
        if (is_array($series)) {
            foreach (['description', 'abstract'] as $key) {
                $candidate = $series[$key] ?? '';
                if (is_string($candidate) && trim($candidate) !== '') {
                    $desc = trim($candidate);
                    break;
                }
            }
        }
        if ($desc === '' && $hasNewDom) {
            $desc = self::textOf(self::first(self::xpath($doc, '//*[@data-summary-text]')));
        }
        if ($desc === '' && preg_match('/<p class="desc"[^>]*>([\s\S]*?)<\/p>/', $html, $m)) {
            $desc = html_entity_decode(trim(strip_tags($m[1])), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        }

        $genres = [];
        if (is_array($series)) {
            $rawGenres = $series['genre'] ?? null;
            if (is_string($rawGenres)) {
                foreach (preg_split('/[,;\n]+/', $rawGenres) ?: [] as $part) {
                    $part = trim($part);
                    if ($part !== '') {
                        $genres[] = $part;
                    }
                }
            } elseif (is_array($rawGenres)) {
                foreach ($rawGenres as $part) {
                    if (is_string($part) && trim($part) !== '') {
                        $genres[] = trim($part);
                    }
                }
            }
        }
        $genres = self::dedupe($genres);

        $metadata = [];
        foreach (['//dl[@data-summary-details]', '//dl[@data-comic-details]'] as $query) {
            foreach (self::xpath($doc, $query) as $dl) {
                foreach (self::parseKomikuDefinitionList($doc, $dl) as $key => $value) {
                    $metadata[$key] = $value;
                }
            }
        }
        $newMetadata = $metadata !== [];
        if ($metadata === []) {
            foreach (self::xpath($doc, "//table[contains(concat(' ', normalize-space(@class), ' '), ' inftable ')]//tr") as $row) {
                $cells = self::xpath($doc, './/td', $row);
                if (count($cells) >= 2) {
                    $key = self::textOf($cells[0]);
                    $value = self::textOf($cells[1]);
                    if ($key !== '') {
                        $metadata[$key] = $value;
                    }
                }
            }
        }
        if ($genres === []) {
            foreach (self::xpath($doc, "//ul[contains(concat(' ', normalize-space(@class), ' '), ' genre ')]//li") as $li) {
                $genre = self::textOf($li);
                if ($genre !== '') {
                    $genres[] = $genre;
                }
            }
        }
        if ($genres === []) {
            $raw = (string)($metadata['Genre:'] ?? $metadata['Genre'] ?? '');
            if ($raw !== '') {
                foreach (explode("\n", str_replace(',', "\n", $raw)) as $part) {
                    $part = trim($part);
                    if ($part !== '') {
                        $genres[] = $part;
                    }
                }
            }
        }
        $genres = self::dedupe($genres);
        if ($newMetadata) {
            if ($genres !== []) {
                $metadata['Genre:'] = implode(', ', $genres);
            }
            if (is_array($series)) {
                $alternate = self::parseKomikuAlternateNames($series);
                if ($alternate !== '' && trim((string)($metadata['Judul Alternatif:'] ?? '')) === '') {
                    $metadata['Judul Alternatif:'] = $alternate;
                }
            }
            if ($title !== '' && !isset($metadata['Judul:'])) {
                $metadata['Judul:'] = $title;
            }
            $ordered = [];
            foreach ([
                'Judul:', 'Judul Alternatif:', 'Tipe:', 'Tema:', 'Genre:', 'Status:',
                'Author:', 'Pengarang:', 'Rating:', 'Cara Baca:',
            ] as $key) {
                if (isset($metadata[$key]) && trim((string)$metadata[$key]) !== '') {
                    $ordered[$key] = $metadata[$key];
                }
            }
            foreach ($metadata as $key => $value) {
                if (!array_key_exists($key, $ordered)) {
                    $ordered[$key] = $value;
                }
            }
            $metadata = $ordered;
        }

        $chapters = self::parseKomikuChapters($html, $doc, $base);
        return [
            'title' => $title,
            'cover' => $cover,
            'desc' => $desc,
            'genres' => $genres,
            'chapters' => $chapters,
            'metadata' => $metadata,
            'source' => 'komiku',
            'source_label' => 'Komiku',
            'external_url' => '',
            'reader_external' => false,
            'is_adult' => null,
        ];
    }

    /** @param array<string,mixed> $detail */
    private static function komikuDetailHasContent(array $detail): bool
    {
        if (trim((string)($detail['cover'] ?? '')) !== '') {
            return true;
        }
        if (trim((string)($detail['desc'] ?? '')) !== '') {
            return true;
        }
        if (is_array($detail['genres'] ?? null) && $detail['genres'] !== []) {
            return true;
        }
        if (is_array($detail['chapters'] ?? null) && $detail['chapters'] !== []) {
            return true;
        }
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        foreach ($metadata as $key => $value) {
            if (is_string($key) && !str_starts_with($key, '_') && trim((string)$value) !== '') {
                return true;
            }
        }
        return false;
    }

    /** @return array<string,mixed>|null */
    private static function komikuFetchAndMerge(string $slug, int $timeout = 20): ?array
    {
        $existing = Catalog::readDetailExact($slug);
        $url = 'https://komiku.to/manga/' . $slug;
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::KOMIKU_UA,
            'timeout' => $timeout,
            'accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ]);
        if ($res['errno'] !== 0 || $res['body'] === '') {
            return $existing;
        }
        if ($res['status'] === 404) {
            if ($existing !== null) {
                $metadata = $existing['metadata'];
                $metadata['is_deleted'] = 'true';
                $existing['metadata'] = $metadata;
                try {
                    Catalog::writeDetail($slug, $existing);
                } catch (Throwable) {
                }
                return $existing;
            }
            return null;
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            return $existing;
        }
        $fresh = self::parseKomikuDetail($res['body'], $slug);
        if (!self::komikuDetailHasContent($fresh)) {
            return $existing;
        }
        $apiChapters = self::fetchKomikuChaptersApi($slug, $timeout);
        if ($apiChapters !== null) {
            $fresh['chapters'] = self::mergeKomikuChapters($apiChapters, $fresh['chapters']);
            $metadata = is_array($fresh['metadata'] ?? null) ? $fresh['metadata'] : [];
            $metadata['_chapters_complete'] = 'true';
            $fresh['metadata'] = $metadata;
        }
        if ($existing !== null) {
            $freshByNum = [];
            foreach ($fresh['chapters'] as $chapter) {
                $freshByNum[sprintf('%.10f', (float)$chapter['num'])] = $chapter;
            }
            $merged = [];
            foreach ($existing['chapters'] as $chapter) {
                $key = sprintf('%.10f', (float)$chapter['num']);
                if (!isset($freshByNum[$key])) {
                    $merged[] = $chapter;
                    continue;
                }
                $updated = $freshByNum[$key];
                unset($freshByNum[$key]);
                if (($updated['url'] ?? '') === '') {
                    $updated['url'] = $chapter['url'] ?? '';
                }
                if (($updated['date'] ?? '') === '') {
                    $updated['date'] = $chapter['date'] ?? '';
                }
                if (($updated['label'] ?? '') === '') {
                    $updated['label'] = $chapter['label'] ?? '';
                }
                $merged[] = $updated;
            }
            foreach ($freshByNum as $chapter) {
                $merged[] = $chapter;
            }
            usort($merged, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);
            $fresh['chapters'] = $merged;
            if ($fresh['cover'] === '') {
                $fresh['cover'] = $existing['cover'];
            }
            if ($fresh['desc'] === '') {
                $fresh['desc'] = $existing['desc'];
            }
            if ($fresh['genres'] === []) {
                $fresh['genres'] = $existing['genres'];
            }
            $metadata = is_array($fresh['metadata'] ?? null) ? $fresh['metadata'] : [];
            foreach ((array)($existing['metadata'] ?? []) as $key => $value) {
                if (!is_string($key) || str_starts_with($key, '_') || array_key_exists($key, $metadata)) {
                    continue;
                }
                $text = is_string($value) ? trim($value) : '';
                if ($text !== '') {
                    $metadata[$key] = $text;
                }
            }
            $fresh['metadata'] = $metadata;
            if ($fresh['is_adult'] === null && is_bool($existing['is_adult'] ?? null)) {
                $fresh['is_adult'] = $existing['is_adult'];
            }
        }
        Freshness::stampFetched($fresh, Freshness::now());
        // Judul BARU hanya disimpan bila slug-nya persis kanonik. Tanpa ini siapa pun
        // bisa membuat duplikat katalog lewat variasi huruf besar atau %xx.
        if ($existing === null && !self::isStorableNewSlug($slug, $res['url'], $fresh)) {
            return $fresh;
        }
        try {
            Catalog::writeDetail($slug, $fresh);
        } catch (Throwable) {
        }
        return $fresh;
    }

    private static function isStorableNewSlug(string $slug, string $effectiveUrl, array $detail): bool
    {
        if ($detail['chapters'] === []) {
            return false;
        }
        // %xx yang mengodekan karakter ASCII biasa = alias dari slug lain.
        preg_match_all('/%([0-9A-Fa-f]{2})/', $slug, $m);
        foreach ($m[1] as $hex) {
            if (preg_match('/[A-Za-z0-9._~-]/', chr((int)hexdec($hex)))) {
                return false;
            }
        }
        $path = (string)(parse_url($effectiveUrl, PHP_URL_PATH) ?: '');
        return rtrim($path, '/') === '/manga/' . $slug;
    }

    /** @return array<string,mixed> */
    public static function komikuDetail(string $slug, array $filters, ?int $timeout = null): array
    {
        if (!preg_match('/^[A-Za-z0-9\-_%]+$/', $slug)) {
            throw new ScraperException(400, ['error' => 'Invalid slug']);
        }
        $dbRow = Catalog::readDetailExact($slug);
        $now = Freshness::now();
        $completed = $dbRow !== null && Util::isMangaCompleted($dbRow['metadata']);
        $cacheReady = $dbRow !== null
            && ($completed
                ? (Freshness::isDetailComplete($dbRow) && Freshness::hasCompleteChapterList($dbRow))
                : !Freshness::refreshDue($dbRow, $now));
        if ($cacheReady) {
            $detail = $dbRow;
        } else {
            $lock = Freshness::acquireLock('komiku-detail:' . $slug);
            if ($lock === null) {
                if ($dbRow !== null) {
                    $detail = $dbRow;
                } else {
                    // Request lain sedang mengambil slug baru; tunggu hasilnya sebentar.
                    for ($i = 0; $i < 10; $i++) {
                        usleep(200000);
                        Catalog::forgetDetail($slug);
                        $dbRow = Catalog::readDetailExact($slug);
                        if ($dbRow !== null) {
                            break;
                        }
                    }
                    if ($dbRow !== null) {
                        $detail = $dbRow;
                    } else {
                        $fetched = self::komikuFetchAndMerge($slug, $timeout ?? 20);
                        if ($fetched === null) {
                            throw new ScraperException(503, ['error' => 'Gagal mengambil data dari Komiku dan tidak ada cache.']);
                        }
                        $detail = $fetched;
                    }
                }
            } else {
                try {
                    $fetched = self::komikuFetchAndMerge($slug, $timeout ?? 20);
                } finally {
                    Freshness::releaseLock($lock);
                }
                if ($fetched === null) {
                    if ($dbRow !== null) {
                        $detail = $dbRow;
                    } else {
                        throw new ScraperException(503, ['error' => 'Gagal mengambil data dari Komiku dan tidak ada cache.']);
                    }
                } else {
                    $detail = $fetched;
                }
            }
        }
        $reason = Util::isMangaBlocked($detail['genres'], $detail['metadata'], $filters);
        if ($reason !== null) {
            $sources = [];
            try {
                $sources = Aliases::sourceOptions($slug);
            } catch (Throwable) {
                $sources = [];
            }
            throw new ScraperException(403, Util::blockedPayload($detail['genres'], $detail['metadata'], $filters, $detail, $sources));
        }
        return $detail;
    }

    /** @return array{0:string,1:array<int,string>,2:string} */
    public static function komikuChapterPages(string $url): array
    {
        $cached = Catalog::readChapterPages($url);
        if ($cached !== null) {
            return [$cached[0], $cached[1], ''];
        }
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::KOMIKU_UA,
            'timeout' => 20,
            'accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ]);
        if ($res['errno'] !== 0) {
            throw new RuntimeException($res['error'] !== '' ? $res['error'] : 'Gagal mengambil halaman chapter');
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            $fallback = self::komikuChapterPagesFallback($url);
            if ($fallback !== null) {
                try {
                    Catalog::writeChapterPages($url, $fallback[0], $fallback[1]);
                } catch (Throwable) {
                }
                return [$fallback[0], $fallback[1], ''];
            }
            throw new RuntimeException('Upstream returned HTTP ' . $res['status']);
        }
        $html = $res['body'];
        $mangaSlug = self::komikuChapterMangaSlugFromHtml($html);
        self::writeCachedKomikuMangaSlug($url, $mangaSlug);
        $title = 'Chapter';
        if (preg_match('/<title>([^<]+)<\/title>/', $html, $m)) {
            $candidate = trim(str_replace(' - Komiku', '', $m[1]));
            if ($candidate !== '') {
                $title = $candidate;
            }
        }
        $doc = self::loadHtml($html);
        $pages = [];
        $reader = self::first(self::xpath($doc, '//*[@id="Baca_Komik"]'));
        if ($reader !== null) {
            foreach (self::xpath($doc, ".//img[contains(concat(' ', normalize-space(@class), ' '), ' klazy ') or contains(concat(' ', normalize-space(@class), ' '), ' ww ')]", $reader) as $image) {
                $source = self::firstAttr($image, ['data-src', 'src']);
                if (str_starts_with($source, 'http') && !in_array($source, $pages, true)) {
                    $pages[] = $source;
                }
            }
        }
        if ($pages === []) {
            if (preg_match_all('/src="(https:\/\/img\.komiku\.org\/[^"]+)"/', $html, $matches)) {
                foreach ($matches[1] as $source) {
                    if ($source !== '' && !in_array($source, $pages, true)) {
                        $pages[] = $source;
                    }
                }
            }
        }
        if ($pages === []) {
            $pages = self::parseKomikuPayloadPages($html);
        }
        $pages = array_slice($pages, 0, 300);
        if ($pages === []) {
            $fallback = self::komikuChapterPagesFallback($url);
            if ($fallback !== null) {
                [$title, $pages] = $fallback;
                $pages = array_slice($pages, 0, 300);
            }
        }
        if ($pages !== []) {
            try {
                Catalog::writeChapterPages($url, $title, $pages);
            } catch (Throwable) {
            }
        }
        return [$title, $pages, $mangaSlug];
    }

    /** @return array<int,string> */
    private static function parseKomikuPayloadPages(string $html): array
    {
        $marker = strpos($html, 'pages:{chapter_id');
        if ($marker === false) {
            $marker = strpos($html, '"pages":{');
        }
        if ($marker === false) {
            return [];
        }
        $tail = substr($html, $marker);
        $end = strpos($tail, ',locked:');
        if ($end === false) {
            $end = strpos($tail, '"locked":');
        }
        if ($end !== false) {
            $tail = substr($tail, 0, $end);
        }
        $pages = [];
        foreach ([
            '/\bpage_number:\d+[^}]*?\bsrc:"(https?:\/\/[^"]+)"/',
            '/"page_number":\d+[^}]*?"src":"(https?:\/\/[^"]+)"/',
        ] as $pattern) {
            if (preg_match_all($pattern, $tail, $matches) === 0) {
                continue;
            }
            foreach ($matches[1] as $source) {
                $source = trim($source);
                if ($source === '' || !self::isAllowedImageUrl($source) || in_array($source, $pages, true)) {
                    continue;
                }
                $pages[] = $source;
            }
            if ($pages !== []) {
                return $pages;
            }
        }
        foreach ([
            '/\bsrc:"(https?:\/\/[^"]+)"/',
            '/"src":"(https?:\/\/[^"]+)"/',
        ] as $pattern) {
            if (preg_match_all($pattern, $tail, $matches) === 0) {
                continue;
            }
            foreach ($matches[1] as $source) {
                $source = trim($source);
                if ($source === '' || !self::isAllowedImageUrl($source) || in_array($source, $pages, true)) {
                    continue;
                }
                $pages[] = $source;
            }
        }
        return $pages;
    }

    private static function komikuChapterMangaSlugFromHtml(string $html): string
    {
        if (preg_match('#https?://komiku\.(?:org|co\.id|id|to)/manga/([A-Za-z0-9._~%-]+)/?#i', $html, $m) === 1) {
            $slug = rawurldecode($m[1]);
            return preg_match('/^[A-Za-z0-9._~%-]+$/', $slug) === 1 ? $slug : '';
        }
        if (preg_match('#["\'](?:https?://[^"\']+)?/manga/([A-Za-z0-9._~%-]+)/?["\']#i', $html, $m) === 1) {
            $slug = rawurldecode($m[1]);
            return preg_match('/^[A-Za-z0-9._~%-]+$/', $slug) === 1 ? $slug : '';
        }
        return '';
    }

    private const KOMIKU_SLUG_CACHE_TTL = 604800;

    private static function komikuSlugCachePath(string $url): string
    {
        return Config::storageDir('cache') . '/komiku-slugs/' . sha1($url) . '.txt';
    }

    private static function readCachedKomikuMangaSlug(string $url): string
    {
        $path = self::komikuSlugCachePath($url);
        if (!is_file($path)) {
            return '';
        }
        $mtime = @filemtime($path);
        if ($mtime === false || time() - $mtime > self::KOMIKU_SLUG_CACHE_TTL) {
            return '';
        }
        $slug = trim((string)@file_get_contents($path));
        return preg_match('/^[A-Za-z0-9._~%-]+$/', $slug) === 1 ? $slug : '';
    }

    private static function writeCachedKomikuMangaSlug(string $url, string $slug): void
    {
        if (preg_match('/^[A-Za-z0-9._~%-]+$/', $slug) !== 1) {
            return;
        }
        $dir = Config::storageDir('cache') . '/komiku-slugs';
        if (!Config::ensureDir($dir)) {
            return;
        }
        @file_put_contents($dir . '/' . sha1($url) . '.txt', $slug, LOCK_EX);
        if (random_int(1, 100) !== 1) {
            return;
        }
        $cutoff = time() - self::KOMIKU_SLUG_CACHE_TTL;
        foreach ((array)@scandir($dir) as $file) {
            if (!is_string($file) || $file === '.' || $file === '..') {
                continue;
            }
            $path = $dir . '/' . $file;
            $mtime = @filemtime($path);
            if ($mtime !== false && $mtime < $cutoff) {
                @unlink($path);
            }
        }
    }

    public static function komikuChapterMangaSlug(string $url, int $timeout = 8): string
    {
        $cached = self::readCachedKomikuMangaSlug($url);
        if ($cached !== '') {
            return $cached;
        }
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::KOMIKU_UA,
            'timeout' => $timeout,
            'accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        ]);
        if ($res['errno'] !== 0 || $res['status'] < 200 || $res['status'] >= 300 || $res['body'] === '') {
            return '';
        }
        $slug = self::komikuChapterMangaSlugFromHtml($res['body']);
        self::writeCachedKomikuMangaSlug($url, $slug);
        return $slug;
    }

    private static function isKomikuChapterHost(string $host): bool
    {
        $host = strtolower($host);
        return in_array($host, [
            'komiku.org', 'www.komiku.org',
            'komiku.co.id', 'www.komiku.co.id',
            'komiku.id', 'www.komiku.id',
            'komiku.to', 'www.komiku.to',
        ], true);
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

    private static function headHandle(string $url, int $timeout)
    {
        if (!self::isAllowedImageUrl($url)) {
            return null;
        }
        $target = Util::resolvePublicTarget($url);
        if ($target === null) {
            return null;
        }
        $ch = curl_init($url);
        if ($ch === false) {
            return null;
        }
        curl_setopt_array($ch, [
            CURLOPT_NOBODY => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
            CURLOPT_RESOLVE => [Util::curlResolveEntry($target)],
            CURLOPT_TIMEOUT => $timeout,
            CURLOPT_CONNECTTIMEOUT => 5,
            CURLOPT_USERAGENT => self::KOMIKU_UA,
            CURLOPT_REFERER => Util::imageRefererForHost(strtolower((string)(parse_url($url, PHP_URL_HOST) ?? ''))),
            CURLOPT_HTTPHEADER => ['Accept: image/avif,image/webp,image/apng,image/*,*/*;q=0.8'],
            CURLOPT_ENCODING => '',
        ]);
        return $ch;
    }

    /** @param array<int,string> $urls @return array<string,bool> */
    private static function headOkMap(array $urls, int $concurrency = 16, int $timeout = 8): array
    {
        $batch = array_values(array_unique(array_filter($urls, static function ($url): bool {
            return is_string($url) && $url !== '';
        })));
        $results = [];
        if ($batch === []) {
            return $results;
        }
        if (!function_exists('curl_multi_init')) {
            foreach ($batch as $url) {
                $ch = self::headHandle($url, $timeout);
                if ($ch === null) {
                    $results[$url] = false;
                    continue;
                }
                curl_exec($ch);
                $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                $primaryIp = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);
                $results[$url] = curl_errno($ch) === 0
                    && $status >= 200 && $status < 300
                    && ($primaryIp === '' || Util::isPublicIp($primaryIp));
            }
            return $results;
        }

        $retry = [];
        for ($pass = 0; $pass < 2; $pass++) {
            $current = $pass === 0 ? $batch : $retry;
            $retry = [];
            if ($current === []) {
                break;
            }
            $mh = curl_multi_init();
            $active = [];
            $next = 0;
            $total = count($current);
            $addMore = static function () use (
                &$next,
                &$active,
                &$retry,
                &$results,
                $current,
                $total,
                $mh,
                $concurrency,
                $timeout,
                $pass
            ): void {
                while ($next < $total && count($active) < $concurrency) {
                    $url = $current[$next++];
                    $ch = self::headHandle($url, $timeout);
                    if ($ch === null) {
                        $results[$url] = false;
                        continue;
                    }
                    curl_multi_add_handle($mh, $ch);
                    $active[spl_object_id($ch)] = ['handle' => $ch, 'url' => $url];
                }
            };
            $addMore();
            do {
                do {
                    $mrc = curl_multi_exec($mh, $running);
                } while ($mrc === CURLM_CALL_MULTI_PERFORM);
                if ($running > 0) {
                    $selected = curl_multi_select($mh, 0.5);
                    if ($selected === -1) {
                        usleep(2000);
                    }
                }
                while (($info = curl_multi_info_read($mh)) !== false) {
                    $ch = $info['handle'];
                    $id = spl_object_id($ch);
                    $url = $active[$id]['url'] ?? '';
                    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
                    $errno = curl_errno($ch);
                    $primaryIp = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);
                    if ($url !== '') {
                        $ipBlocked = $primaryIp !== '' && !Util::isPublicIp($primaryIp);
                        $ok = $errno === 0 && $status >= 200 && $status < 300 && !$ipBlocked;
                        $retryable = !$ipBlocked && ($errno !== 0 || $status === 429 || $status >= 500);
                        if (!$ok && $retryable && $pass === 0) {
                            unset($results[$url]);
                            $retry[] = $url;
                        } else {
                            $results[$url] = $ok;
                        }
                    }
                    curl_multi_remove_handle($mh, $ch);
                    unset($active[$id]);
                }
                $addMore();
            } while ($running > 0 || $active !== []);
            curl_multi_close($mh);
        }
        foreach ($batch as $url) {
            if (!isset($results[$url])) {
                $results[$url] = false;
            }
        }
        return $results;
    }

    /**
     * Halaman chapter yang sudah dialihkan/dihapus dari situs tetap bisa
     * dibaca dari berkas gambar CDN-nya dengan metadata tanggal dari WP API.
     *
     * @return array{0:string,1:array<int,string>}|null
     */
    private static function komikuChapterPagesFallback(string $url): ?array
    {
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return null;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        if (!self::isKomikuChapterHost($host)) {
            return null;
        }
        $path = trim((string)($parts['path'] ?? ''), '/');
        if ($path === '') {
            return null;
        }
        $segments = explode('/', $path);
        $chapterSlug = rawurldecode((string)end($segments));
        if (!preg_match('/^(.+)-chapter-([0-9]+(?:[.-][0-9]+)*)$/', $chapterSlug, $matches)) {
            return null;
        }
        $mangaFolder = rtrim(substr($matches[1], 0, 35), '-');
        $chapterFolder = str_replace('-', '.', $matches[2]);
        if ($mangaFolder === '' || $chapterFolder === '') {
            return null;
        }

        $apiUrl = 'https://komiku.org/wp-json/wp/v2/posts?slug=' . rawurlencode($chapterSlug)
            . '&_fields=id,slug,date,date_gmt,title';
        $res = self::httpRequest('GET', $apiUrl, [
            'user_agent' => self::KOMIKU_UA,
            'timeout' => 15,
            'accept' => 'application/json,text/plain,*/*',
            'referer' => 'https://komiku.org/',
        ]);
        if ($res['errno'] !== 0 || $res['status'] !== 200 || $res['body'] === '') {
            return null;
        }
        $posts = json_decode($res['body'], true);
        if (!is_array($posts) || $posts === []) {
            return null;
        }
        $post = null;
        foreach ($posts as $candidate) {
            if (is_array($candidate) && (string)($candidate['slug'] ?? '') === $chapterSlug) {
                $post = $candidate;
                break;
            }
        }
        if ($post === null && is_array($posts[0] ?? null)) {
            $post = $posts[0];
        }
        if ($post === null) {
            return null;
        }

        $title = 'Chapter';
        $renderedTitle = $post['title']['rendered'] ?? '';
        if (is_string($renderedTitle) && $renderedTitle !== '') {
            $decoded = html_entity_decode(strip_tags($renderedTitle), ENT_QUOTES | ENT_HTML5, 'UTF-8');
            $decoded = trim(preg_replace('/\s+/u', ' ', $decoded) ?? $decoded);
            if ($decoded !== '') {
                $title = $decoded;
            }
        }

        $dates = [];
        foreach (['date_gmt', 'date'] as $key) {
            $date = substr((string)($post[$key] ?? ''), 0, 10);
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) && !in_array($date, $dates, true)) {
                $dates[] = $date;
            }
        }
        if ($dates === []) {
            return null;
        }

        $pathPrefix = 'https://img.mangaku.top/upload5/' . rawurlencode($mangaFolder) . '/' . rawurlencode($chapterFolder) . '/';
        $probe = [];
        foreach ($dates as $date) {
            $base = $pathPrefix . $date . '/';
            foreach (['webp', 'jpg'] as $ext) {
                $probe[] = $base . '1.' . $ext;
                $probe[] = $base . '1_part1.' . $ext;
            }
        }
        $probeHits = self::headOkMap($probe, 16, 10);
        $base = null;
        $ext = null;
        foreach ($dates as $date) {
            $candidateBase = $pathPrefix . $date . '/';
            foreach (['webp', 'jpg'] as $candidateExt) {
                if (($probeHits[$candidateBase . '1.' . $candidateExt] ?? false)
                    || ($probeHits[$candidateBase . '1_part1.' . $candidateExt] ?? false)) {
                    $base = $candidateBase;
                    $ext = $candidateExt;
                    break 2;
                }
            }
        }
        if ($base === null || $ext === null) {
            return null;
        }

        $low = 1;
        $high = 300;
        while ($low < $high) {
            $mid = intdiv($low + $high + 1, 2);
            $single = $base . $mid . '.' . $ext;
            $part1 = $base . $mid . '_part1.' . $ext;
            $check = self::headOkMap([$single, $part1], 16, 8);
            if (($check[$single] ?? false) || ($check[$part1] ?? false)) {
                $low = $mid;
            } else {
                $high = $mid - 1;
            }
        }
        $lastPage = $low;

        $fileUrls = [];
        for ($page = 1; $page <= $lastPage; $page++) {
            $fileUrls[] = $base . $page . '.' . $ext;
            $fileUrls[] = $base . $page . '_part1.' . $ext;
        }
        $fileHits = self::headOkMap($fileUrls, 16, 8);
        $pageFiles = [];
        $pendingParts = [];
        for ($page = 1; $page <= $lastPage; $page++) {
            $single = $base . $page . '.' . $ext;
            $part1 = $base . $page . '_part1.' . $ext;
            if ($fileHits[$single] ?? false) {
                $pageFiles[$page] = [$single];
            } elseif ($fileHits[$part1] ?? false) {
                $pageFiles[$page] = [$part1];
                $pendingParts[$page] = 2;
            } else {
                break;
            }
        }
        if ($pageFiles === []) {
            return null;
        }

        $round = 0;
        while ($pendingParts !== [] && $round < 20) {
            $round++;
            $roundUrls = [];
            foreach ($pendingParts as $page => $partNumber) {
                $roundUrls[] = $base . $page . '_part' . $partNumber . '.' . $ext;
            }
            $roundHits = self::headOkMap($roundUrls, 16, 8);
            $nextParts = [];
            foreach ($pendingParts as $page => $partNumber) {
                $partUrl = $base . $page . '_part' . $partNumber . '.' . $ext;
                if ($roundHits[$partUrl] ?? false) {
                    $pageFiles[$page][] = $partUrl;
                    $nextParts[$page] = $partNumber + 1;
                }
            }
            $pendingParts = $nextParts;
        }

        ksort($pageFiles);
        $pages = [];
        foreach ($pageFiles as $files) {
            foreach ($files as $file) {
                $pages[] = $file;
            }
            if (count($pages) >= 300) {
                break;
            }
        }
        return [$title, array_slice($pages, 0, 300)];
    }

    public static function extractKomikuMangaSlug(string $chapterUrl): string
    {
        $parts = @parse_url($chapterUrl);
        if (!is_array($parts) || !isset($parts['path'])) {
            return '';
        }
        $path = trim((string)$parts['path'], '/');
        if ($path === '') {
            return '';
        }
        $segments = explode('/', $path);
        $chapterSlug = (string)end($segments);
        return preg_replace('/-ch(?:apter)?-\d+.*$/', '', $chapterSlug) ?? $chapterSlug;
    }

    // ---------------------------------------------------------------- Wurmz

    public static function wurmzSourceSlug(string $slug): string
    {
        $trimmed = preg_replace('/^wurmz~/', '', $slug) ?? $slug;
        return str_replace('~', '/', $trimmed);
    }

    public static function wurmzSlug(string $sourceSlug): string
    {
        return 'wurmz~' . ltrim($sourceSlug, '/');
    }

    /** @return array<string,mixed> */
    public static function wurmzDetail(string $slug, int $timeout = 15): array
    {
        $sourceSlug = self::wurmzSourceSlug($slug);
        if (!preg_match('~^[^/]+/[^/?#]+$~', $sourceSlug)) {
            throw new RuntimeException('Invalid Wurmz slug');
        }
        $url = self::WURMZ_BASE . '/detail/' . $sourceSlug;
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::WURMZ_UA,
            'referer' => self::WURMZ_BASE . '/',
            'timeout' => $timeout,
            'accept_language' => 'id-ID,id;q=0.9,en;q=0.8',
        ]);
        if ($res['errno'] !== 0) {
            if ($res['errno'] === CURLE_OPERATION_TIMEDOUT) {
                throw new ScraperException(504, ['error' => 'Waktu habis mengambil detail dari Wurmz']);
            }
            throw new RuntimeException($res['error'] !== '' ? $res['error'] : 'Wurmz request failed');
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException('Upstream returned HTTP ' . $res['status']);
        }
        $html = $res['body'];
        $doc = self::loadHtml($html);
        $article = self::first(self::xpath($doc, '//article'));
        if ($article === null) {
            $article = self::first(self::xpath($doc, '//body'));
        }
        $articleNode = $article ?? $doc;

        $title = self::textOf(self::first(self::xpath($doc, './/h1', $articleNode)));
        if ($title === '') {
            $segments = explode('/', $sourceSlug);
            $title = str_replace('-', ' ', (string)end($segments));
        }
        $title = self::cleanTitleId($title);

        $coverNode = self::first(self::xpath($doc, './/img', $articleNode));
        $cover = $coverNode !== null
            ? Util::absoluteUrl(self::WURMZ_BASE . '/', self::attrOf($coverNode, 'src'))
            : '';

        $badgeType = self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' type-badge ')]", $articleNode));
        $itemType = self::textOf($badgeType);
        $itemType = $itemType !== '' ? self::capitalize($itemType) : explode('/', $sourceSlug)[0];
        $statusNode = self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' status-badge ')]", $articleNode));
        $status = self::textOf($statusNode);

        $genres = [];
        foreach (self::xpath($doc, ".//a[starts-with(@href, '/genre/')]", $articleNode) as $link) {
            $genres[] = self::textOf($link);
        }
        $genres = self::dedupe($genres);

        $desc = '';
        foreach (self::xpath($doc, '//h2 | //h3') as $heading) {
            if (!str_contains(strtolower(self::textOf($heading)), 'sinopsis')) {
                continue;
            }
            $sibling = $heading->nextSibling;
            while ($sibling !== null) {
                if ($sibling instanceof DOMElement && strtolower($sibling->nodeName) === 'p') {
                    $desc = self::textOf($sibling);
                    break;
                }
                $sibling = $sibling->nextSibling;
            }
            if ($desc !== '') {
                break;
            }
        }
        if ($desc === '') {
            $p = self::first(self::xpath($doc, "//p[contains(concat(' ', normalize-space(@class), ' '), ' text-muted ') and contains(@class, 'leading-relaxed')]"));
            $desc = self::textOf($p);
        }

        $author = '';
        $updated = '';
        $paragraphs = self::xpath($doc, './/p', $articleNode);
        foreach ($paragraphs as $paragraph) {
            $text = self::textOf($paragraph);
            $lower = strtolower($text);
            if (!str_contains($lower, 'oleh') && !str_contains($lower, 'diperbarui') && !str_contains($lower, 'updated')) {
                continue;
            }
            if (preg_match('/Oleh\s*(.*?)\s*·/i', $text, $m)) {
                $author = trim($m[1]);
                if ($author === '-' || $author === '-?') {
                    $author = '';
                }
            }
            if (preg_match('/(?:diperbarui|updated)\s+(.+)$/i', $text, $m)) {
                $updated = trim($m[1]);
            }
            break;
        }

        $chapters = [];
        $seen = [];
        $chapterPattern = '~^/detail/' . preg_quote($sourceSlug, '~') . '/chapter/([^/?#]+)/?$~';
        foreach (self::xpath($doc, '//a[@href]') as $link) {
            $href = self::attrOf($link, 'href');
            if (!preg_match($chapterPattern, $href, $m)) {
                continue;
            }
            $chapterId = $m[1];
            if ($chapterId === '' || isset($seen[$chapterId])) {
                continue;
            }
            $seen[$chapterId] = true;
            $label = self::textOf(self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ch-num ')]", $link)));
            if ($label === '') {
                $label = self::textOf($link);
            }
            if ($label === '') {
                $label = 'Chapter ' . $chapterId;
            }
            $timeNode = self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' ch-time ')]", $link));
            $chapters[] = [
                'num' => self::toNum($chapterId),
                'url' => Util::absoluteUrl(self::WURMZ_BASE . '/', $href),
                'label' => $label,
                'date' => self::textOf($timeNode),
            ];
        }
        usort($chapters, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);

        $latestDate = '';
        if ($chapters !== [] && (string)($chapters[0]['date'] ?? '') !== '') {
            $latestDate = (string)$chapters[0]['date'];
        } else {
            $latestDate = $updated;
        }
        $firstLabel = $chapters !== [] ? (string)$chapters[0]['label'] : '';
        $isAdult = false;
        foreach ($genres as $genre) {
            if (in_array(strtolower(trim((string)$genre)), self::ADULT_GENRES, true)) {
                $isAdult = true;
                break;
            }
        }
        $metadata = [
            'Tipe:' => $itemType,
            'Status:' => $status,
            'Author:' => $author,
            'Genre:' => implode(', ', $genres),
            'Rating:' => $isAdult ? '18+' : '',
            '_is_adult' => $isAdult ? '1' : '0',
            '_source' => 'wurmz',
            '_chapter_count' => (string)count($chapters),
            '_latest_chapter' => $firstLabel,
            '_latest_chapter_date' => $latestDate,
            '_series_updated' => $updated,
        ];
        return [
            'title' => $title,
            'cover' => $cover,
            'desc' => $desc,
            'genres' => $genres,
            'chapters' => $chapters,
            'metadata' => $metadata,
            'source' => 'wurmz',
            'source_label' => 'Wurmz',
            'external_url' => self::WURMZ_BASE . '/detail/' . $sourceSlug,
            'reader_external' => false,
            'is_adult' => $isAdult,
        ];
    }

    /** @return array{title:string,pages:array<int,string>} */
    public static function wurmzChapter(string $url): array
    {
        $parts = @parse_url($url);
        $host = strtolower((string)($parts['host'] ?? ''));
        $path = (string)($parts['path'] ?? '');
        if (!in_array($host, ['wurmz.net', 'www.wurmz.net'], true) || !str_starts_with($path, '/detail/')) {
            throw new RuntimeException('Invalid Wurmz chapter URL');
        }
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::WURMZ_UA,
            'referer' => self::WURMZ_BASE . '/',
            'timeout' => 15,
            'accept_language' => 'id-ID,id;q=0.9,en;q=0.8',
        ]);
        if ($res['errno'] !== 0) {
            throw new RuntimeException($res['error'] !== '' ? $res['error'] : 'Wurmz chapter request failed');
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException('Upstream returned HTTP ' . $res['status']);
        }
        $html = $res['body'];
        $doc = self::loadHtml($html);
        $title = self::textOf(self::first(self::xpath($doc, '//title')));
        $title = preg_replace('/^Baca\s+/i', '', $title) ?? $title;
        $title = preg_replace('/\s*\|\s*Wurmz\s*$/i', '', $title) ?? $title;
        $title = self::cleanTitleId($title);
        $pages = [];
        $images = self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' reader-page ')]//img | //img[contains(concat(' ', normalize-space(@class), ' '), ' reader-image ')]");
        foreach ($images as $image) {
            $source = self::firstAttr($image, ['src', 'data-src', 'data-lazy-src', 'data-original']);
            if ($source === '' || str_starts_with($source, 'data:')) {
                continue;
            }
            $source = Util::absoluteUrl($url, $source);
            if ((str_starts_with($source, 'http://') || str_starts_with($source, 'https://')) && !in_array($source, $pages, true)) {
                $pages[] = $source;
            }
        }
        if ($pages === []) {
            if (preg_match_all('~https://[^"\'\s<>]+\.(?:jpg|jpeg|png|webp)(?:\?[^"\'\s<>]*)?~i', $html, $matches)) {
                $pages = self::dedupe($matches[0]);
            }
        }
        return ['title' => $title !== '' ? $title : 'Chapter', 'pages' => $pages];
    }

    // ---------------------------------------------------------------- CGBUM

    public static function cgbumSourceSlug(string $slug): string
    {
        return preg_replace('/^cgbum~/', '', $slug) ?? $slug;
    }

    private static function cgbumMinimalDetail(string $slug, ?array $fallback): array
    {
        $sourceSlug = self::cgbumSourceSlug($slug);
        $fallback ??= [];
        $genres = [];
        $fbGenres = $fallback['db_genres'] ?? $fallback['genres'] ?? [];
        if (is_array($fbGenres)) {
            $genres = array_values(array_map('strval', $fbGenres));
        }
        $isAdult = (bool)($fallback['is_adult'] ?? false);
        $hasAdult = false;
        foreach ($genres as $genre) {
            if (strcasecmp($genre, 'adult') === 0) {
                $hasAdult = true;
                break;
            }
        }
        if ($isAdult && !$hasAdult) {
            $genres[] = 'adult';
        }
        $chapterLabel = (string)($fallback['chapter'] ?? '');
        $chapters = [];
        if ($chapterLabel !== '' && preg_match('/(\d+(?:[.-]\d+)?)/', $chapterLabel, $m)) {
            $chapterId = $m[1];
            $chapters[] = [
                'num' => self::toNum($chapterId),
                'url' => self::CGBUM_BASE . '/baca/' . $sourceSlug . '/chapter/' . $chapterId,
                'label' => $chapterLabel !== '' ? $chapterLabel : 'Ch. ' . $chapterId,
                'date' => '',
            ];
        }
        $title = (string)($fallback['title'] ?? '');
        if ($title === '') {
            $words = [];
            foreach (preg_split('/\s+/', str_replace('-', ' ', $sourceSlug)) ?: [] as $word) {
                if ($word !== '') {
                    $words[] = self::capitalize($word);
                }
            }
            $title = implode(' ', $words);
        }
        $typeRaw = (string)($fallback['type'] ?? 'manga');
        $desc = (string)($fallback['desc'] ?? '');
        if ($desc === '') {
            $desc = 'Detail lengkap dan chapter tersedia di CGBUM.';
        }
        return [
            'title' => $title,
            'cover' => (string)($fallback['cover'] ?? ''),
            'desc' => $desc,
            'genres' => $genres,
            'chapters' => $chapters,
            'metadata' => [
                'Tipe:' => self::capitalize($typeRaw !== '' ? $typeRaw : 'manga'),
                'Genre:' => implode(', ', $genres),
                'Rating:' => $isAdult ? '18+' : '',
                '_is_adult' => $isAdult ? '1' : '0',
                '_source' => 'cgbum',
            ],
            'source' => 'cgbum',
            'source_label' => 'CGBUM',
            'external_url' => (string)($fallback['external_url'] ?? (self::CGBUM_BASE . '/komik/' . $sourceSlug)),
            'reader_external' => false,
            'is_adult' => $isAdult,
        ];
    }

    /** @return array<string,mixed>|null */
    private static function cgbumFallbackFromCatalog(string $slug): ?array
    {
        $detail = Catalog::readDetailExact($slug);
        if ($detail === null) {
            return null;
        }
        $metadata = $detail['metadata'];
        $chapter = (string)($metadata['_latest_chapter'] ?? '');
        if ($chapter === '' && $detail['chapters'] !== []) {
            $chapter = (string)($detail['chapters'][0]['label'] ?? '');
        }
        $isAdult = (bool)($detail['is_adult'] ?? false)
            || str_contains((string)($metadata['Rating:'] ?? $metadata['Rating'] ?? ''), '18+');
        return [
            'title' => $detail['title'],
            'cover' => $detail['cover'],
            'desc' => $detail['desc'],
            'db_genres' => $detail['genres'],
            'is_adult' => $isAdult,
            'chapter' => $chapter,
            'type' => (string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? 'manga'),
            'external_url' => $detail['external_url'],
        ];
    }

    /** @return array<string,mixed> */
    public static function cgbumDetail(string $slug, int $timeout = 15): array
    {
        $sourceSlug = self::cgbumSourceSlug($slug);
        if ($sourceSlug === '' || !preg_match('/^[A-Za-z0-9._-]+$/', $sourceSlug)) {
            throw new RuntimeException('Invalid CGBUM slug');
        }
        $fallback = self::cgbumFallbackFromCatalog($slug);
        $res = self::httpRequest('GET', self::CGBUM_BASE . '/komik/' . $sourceSlug, [
            'user_agent' => self::CGBUM_UA,
            'referer' => self::CGBUM_BASE . '/',
            'timeout' => $timeout,
            'accept_language' => 'id-ID,id;q=0.9,en;q=0.8',
            'cookies' => true,
        ]);
        if ($res['errno'] !== 0 || $res['status'] < 200 || $res['status'] >= 300 || self::isChallenge($res['body'])) {
            return self::cgbumMinimalDetail($slug, $fallback);
        }
        $html = $res['body'];
        $doc = self::loadHtml($html);
        $series = [];
        foreach (self::xpath($doc, '//script[@type="application/ld+json"]') as $script) {
            $raw = trim($script->textContent);
            if ($raw === '') {
                continue;
            }
            $payload = json_decode($raw, true);
            if (!is_array($payload)) {
                continue;
            }
            $candidates = array_is_list($payload) ? $payload : [$payload];
            foreach ($candidates as $candidate) {
                if (is_array($candidate) && ($candidate['@type'] ?? null) === 'ComicSeries') {
                    $series = $candidate;
                    break;
                }
            }
            if ($series !== []) {
                break;
            }
        }

        $title = self::textOf(self::first(self::xpath($doc, '//h1')));
        if ($title === '') {
            $title = (string)($series['name'] ?? '');
        }
        if ($title === '') {
            $title = $sourceSlug;
        }
        $title = self::cleanTitleId($title);

        $cover = '';
        $coverImg = self::first(self::xpath($doc, '//img[starts-with(@alt, "Cover ")]'));
        if ($coverImg !== null) {
            $cover = Util::absoluteUrl(self::CGBUM_BASE . '/', self::attrOf($coverImg, 'src'));
        }
        if ($cover === '' && isset($series['image']) && is_string($series['image'])) {
            $cover = $series['image'];
        }

        $badgeType = self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' badge-type-text ')]"));
        $itemType = self::textOf($badgeType);
        if ($itemType !== '') {
            $itemType = self::capitalize($itemType);
        } else {
            $fallbackType = $fallback['type'] ?? null;
            $itemType = is_string($fallbackType) && $fallbackType !== '' ? $fallbackType : 'Manga';
        }
        $status = self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' badge-status ')]")));

        $genres = [];
        foreach (self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' genre-pill ')]") as $pill) {
            $genres[] = self::textOf($pill);
        }
        $genres = self::dedupe($genres);
        if ($genres === [] && isset($series['genre']) && is_array($series['genre'])) {
            $genres = self::dedupe(array_values(array_filter($series['genre'], 'is_string')));
        }
        if ($genres === [] && $fallback !== null && is_array($fallback['db_genres'] ?? null)) {
            $genres = self::dedupe(array_values(array_filter($fallback['db_genres'], 'is_string')));
        }

        $desc = self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' synopsis-content ')]")));
        $desc = trim(preg_replace('/\s*~\s*CGBUM\s*$/i', '', $desc) ?? $desc);
        if ($desc === '') {
            if (isset($series['description']) && is_string($series['description'])) {
                $desc = $series['description'];
            } elseif ($fallback !== null && is_string($fallback['desc'] ?? null)) {
                $desc = (string)$fallback['desc'];
            } else {
                $desc = '';
            }
            $desc = trim(preg_replace('/\s*Baca komik indones.*$/i', '', $desc) ?? $desc);
        }

        $author = '';
        foreach (self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' meta-row ')]") as $row) {
            $label = self::textOf(self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' meta-label ')]", $row)));
            $value = self::textOf(self::first(self::xpath($doc, ".//*[contains(concat(' ', normalize-space(@class), ' '), ' meta-value ')]", $row)));
            if (strcasecmp($label, 'author') === 0 && $value !== '') {
                $author = ($value === '-' || $value === '-?') ? '' : $value;
                break;
            }
        }
        if ($author === '' && isset($series['author']) && is_array($series['author'])) {
            $authorData = $series['author'];
            if (isset($authorData['name']) && is_string($authorData['name'])) {
                $author = $authorData['name'];
            } elseif (array_is_list($authorData) && isset($authorData[0]) && is_array($authorData[0])) {
                $author = (string)($authorData[0]['name'] ?? '');
            }
        }

        $body = self::first(self::xpath($doc, '//body'));
        $bodyAdult = self::attrOf($body, 'data-comic-adult') === '1';
        if ($genres === [] && $body !== null) {
            $rawGenres = self::attrOf($body, 'data-comic-genres');
            if ($rawGenres !== '') {
                $parts = [];
                foreach (explode('|', $rawGenres) as $part) {
                    $part = trim($part);
                    if ($part !== '') {
                        $parts[] = $part;
                    }
                }
                $genres = self::dedupe($parts);
            }
        }
        $badges = strtolower(self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' comic-cover-badges ')]"))));
        $isAdult = $bodyAdult || str_contains($badges, '18+');
        if (!$isAdult) {
            foreach ($genres as $genre) {
                if (in_array(strtolower($genre), self::ADULT_GENRES, true)) {
                    $isAdult = true;
                    break;
                }
            }
        }
        if (!$isAdult && $fallback !== null) {
            $isAdult = (bool)($fallback['is_adult'] ?? false);
        }
        if ($isAdult) {
            $hasAdult = false;
            foreach ($genres as $genre) {
                if (strcasecmp($genre, 'adult') === 0) {
                    $hasAdult = true;
                    break;
                }
            }
            if (!$hasAdult) {
                $genres[] = 'adult';
            }
        }

        $chapters = [];
        $seen = [];
        foreach (self::xpath($doc, "//a[contains(concat(' ', normalize-space(@class), ' '), ' ch-grid-item ')]") as $link) {
            $href = self::attrOf($link, 'href');
            if (!str_contains($href, '/baca/')) {
                continue;
            }
            $chapterId = self::attrOf($link, 'data-chapter');
            if ($chapterId === '') {
                $trimmed = rtrim($href, '/');
                $parts = explode('/', $trimmed);
                $chapterId = (string)end($parts);
            }
            if ($chapterId === '' || isset($seen[$chapterId])) {
                continue;
            }
            $seen[$chapterId] = true;
            $label = self::textOf($link);
            $sort = self::attrOf($link, 'data-chapter-sort');
            $chapters[] = [
                'num' => self::toNum($sort !== '' ? $sort : $chapterId),
                'url' => Util::absoluteUrl(self::CGBUM_BASE . '/', $href),
                'label' => $label !== '' ? $label : 'Ch. ' . $chapterId,
                'date' => '',
            ];
        }
        usort($chapters, static fn(array $a, array $b): int => $b['num'] <=> $a['num']);

        if ($chapters === [] && $fallback !== null) {
            $minimal = self::cgbumMinimalDetail($slug, $fallback);
            $chapters = $minimal['chapters'];
        }

        $chapterLastInfo = self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' chapter-last-info ')]")));
        $latestDate = $chapterLastInfo;
        $openPos = strrpos($chapterLastInfo, '(');
        if ($openPos !== false) {
            $rest = substr($chapterLastInfo, $openPos + 1);
            $closePos = strpos($rest, ')');
            if ($closePos !== false) {
                $inner = trim(substr($rest, 0, $closePos));
                if ($inner !== '') {
                    $latestDate = $inner;
                }
            }
        }

        $episodeCount = $chapters !== [] ? count($chapters) : 0;
        if (array_key_exists('numberOfEpisodes', $series)) {
            $eps = $series['numberOfEpisodes'];
            if (is_int($eps) && $eps >= 0) {
                $episodeCount = $eps;
            } elseif (is_float($eps) && $eps >= 0 && floor($eps) === $eps) {
                $episodeCount = (int)$eps;
            }
        }
        $firstLabel = $chapters !== [] ? (string)$chapters[0]['label'] : '';
        $metadata = [
            'Tipe:' => $itemType,
            'Status:' => $status,
            'Author:' => $author,
            'Genre:' => implode(', ', $genres),
            'Rating:' => $isAdult ? '18+' : '',
            '_is_adult' => $isAdult ? '1' : '0',
            '_source' => 'cgbum',
            '_chapter_count' => (string)$episodeCount,
            '_latest_chapter' => $firstLabel,
            '_latest_chapter_date' => $latestDate,
        ];
        return [
            'title' => $title,
            'cover' => $cover,
            'desc' => $desc,
            'genres' => $genres,
            'chapters' => $chapters,
            'metadata' => $metadata,
            'source' => 'cgbum',
            'source_label' => 'CGBUM',
            'external_url' => self::CGBUM_BASE . '/komik/' . $sourceSlug,
            'reader_external' => false,
            'is_adult' => $isAdult,
        ];
    }

    public static function solvePow(string $seed, int $difficulty): ?string
    {
        if ($difficulty < 0 || $difficulty > 32) {
            return null;
        }
        if ($difficulty === 0) {
            return '0';
        }
        $shift = 32 - $difficulty;
        for ($nonce = 0; $nonce < 2000000; $nonce++) {
            $digest = hash('sha256', $seed . $nonce, true);
            $value = unpack('N', substr($digest, 0, 4))[1] ?? 0;
            if (($value >> $shift) === 0) {
                return (string)$nonce;
            }
        }
        return null;
    }

    /** @return array<string,mixed> */
    private static function cgbumAccessPost(string $referer, string $sid, string $pageToken, ?array $extra = null): array
    {
        $payload = [
            'sid' => $sid,
            'page' => $pageToken,
            'token' => '',
        ];
        if ($extra !== null) {
            foreach ($extra as $key => $value) {
                $payload[$key] = $value;
            }
        }
        $res = self::httpRequest('POST', self::CGBUM_BASE . '/reader-access.php', [
            'user_agent' => self::CGBUM_UA,
            'referer' => $referer,
            'timeout' => 20,
            'accept' => 'application/json, text/plain, */*',
            'accept_language' => 'id-ID,id;q=0.9,en;q=0.8',
            'cookies' => true,
            'json_body' => $payload,
            'headers' => [
                'Origin: ' . self::CGBUM_BASE,
                'X-Reader-Access: 1',
            ],
        ]);
        if ($res['errno'] !== 0) {
            throw new RuntimeException($res['error'] !== '' ? $res['error'] : 'CGBUM access failed');
        }
        if ($res['status'] === 429) {
            throw new RuntimeException('CGBUM rate limit');
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException('CGBUM access returned ' . $res['status']);
        }
        $decoded = json_decode($res['body'], true);
        if (!is_array($decoded)) {
            throw new RuntimeException('CGBUM access response tidak valid');
        }
        return $decoded;
    }

    /** @return array<int,string>|null */
    private static function cgbumResourceImages(string $resources, string $pageToken): ?array
    {
        if (strlen($pageToken) < 64) {
            return null;
        }
        $signature = substr($pageToken, -64);
        if (!ctype_xdigit($signature)) {
            return null;
        }
        if (!str_starts_with($resources, '2.')) {
            return null;
        }
        $payload = substr($resources, 2);
        $encoded = str_replace(['-', '_'], ['+', '/'], $payload);
        while (strlen($encoded) % 4 !== 0) {
            $encoded .= '=';
        }
        $encrypted = base64_decode($encoded, true);
        if (!is_string($encrypted)) {
            return null;
        }
        $key = [];
        for ($i = 0; $i < 32; $i++) {
            $pair = substr($signature, $i * 2, 2);
            if (!ctype_xdigit($pair)) {
                return null;
            }
            $key[] = hexdec($pair);
        }
        $decoded = '';
        $len = strlen($encrypted);
        for ($i = 0; $i < $len; $i++) {
            $decoded .= chr(ord($encrypted[$i]) ^ $key[$i % 32]);
        }
        $packed = json_decode($decoded, true);
        if (!is_array($packed) || count($packed) !== 3 || !array_is_list($packed)) {
            return null;
        }
        $urls = $packed[0] ?? null;
        $entries = $packed[1] ?? null;
        $sigCheck = $packed[2] ?? null;
        if (!is_array($urls) || !is_array($entries) || $entries === [] || $sigCheck !== $signature) {
            return null;
        }
        $images = [];
        foreach ($entries as $entry) {
            if (!is_array($entry) || count($entry) !== 2 || !array_is_list($entry)) {
                return null;
            }
            if (!is_int($entry[0]) && !(is_string($entry[0]) && ctype_digit($entry[0]))) {
                return null;
            }
            $index = (int)$entry[0];
            if (!is_string($entry[1] ?? null) || !isset($urls[$index]) || !is_string($urls[$index])) {
                return null;
            }
            $image = $urls[$index] . $entry[1];
            if (str_starts_with($image, 'http://') || str_starts_with($image, 'https://')) {
                $images[] = $image;
            } else {
                return null;
            }
        }
        return $images !== [] ? $images : null;
    }

    private static function cgbumPageHtml(string $url, string $sourceSlug): string
    {
        $res = self::httpRequest('GET', $url, [
            'user_agent' => self::CGBUM_UA,
            'referer' => self::CGBUM_BASE . '/komik/' . $sourceSlug,
            'timeout' => 20,
            'accept' => 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'accept_language' => 'id-ID,id;q=0.9,en;q=0.8',
            'cookies' => true,
        ]);
        if ($res['errno'] !== 0) {
            throw new RuntimeException($res['error'] !== '' ? $res['error'] : 'CGBUM reader failed');
        }
        if ($res['status'] < 200 || $res['status'] >= 300) {
            throw new RuntimeException('CGBUM reader returned ' . $res['status']);
        }
        if (self::isChallenge($res['body'])) {
            throw new RuntimeException('CGBUM challenge');
        }
        return $res['body'];
    }

    /** @return array{0:string,1:array<int,string>} */
    private static function cgbumResourcePages(string $url, string $sourceSlug): array
    {
        $lastError = 'Gambar CGBUM kosong';
        for ($attempt = 0; $attempt < 2; $attempt++) {
            if ($attempt > 0) {
                usleep(450000);
            }
            $page = self::cgbumPageHtml($url, $sourceSlug);
            if (!preg_match('/window\.__READER_ACCESS\s*=\s*(\{.*?\});/s', $page, $m)) {
                throw new RuntimeException('CGBUM reader config tidak ditemukan');
            }
            $config = json_decode($m[1], true);
            if (!is_array($config)) {
                throw new RuntimeException('CGBUM reader config tidak valid');
            }
            $pageToken = $config['page'] ?? null;
            if (!is_string($pageToken) || $pageToken === '') {
                throw new RuntimeException('CGBUM page token tidak ditemukan');
            }
            $sid = bin2hex(random_bytes(24));
            $data = self::cgbumAccessPost($url, $sid, $pageToken, null);
            if (!empty($data['challenge']) && is_array($data['challenge'])) {
                $challenge = $data['challenge'];
                $seed = is_string($challenge['seed'] ?? null) ? $challenge['seed'] : '';
                $ticket = is_string($challenge['ticket'] ?? null) ? $challenge['ticket'] : '';
                if ($seed === '' || $ticket === '') {
                    throw new RuntimeException('CGBUM challenge tidak valid');
                }
                $difficulty = isset($challenge['difficulty']) && is_int($challenge['difficulty'])
                    ? $challenge['difficulty']
                    : (isset($challenge['difficulty']) && is_numeric($challenge['difficulty']) ? (int)$challenge['difficulty'] : 12);
                $nonce = self::solvePow($seed, $difficulty);
                if ($nonce === null) {
                    throw new RuntimeException('CGBUM proof-of-work timeout');
                }
                $data = self::cgbumAccessPost($url, $sid, $pageToken, ['ticket' => $ticket, 'nonce' => $nonce]);
                if (!empty($data['challenge'])) {
                    throw new RuntimeException('CGBUM challenge gagal');
                }
            }
            $resources = isset($data['resources']) && is_string($data['resources']) ? $data['resources'] : '';
            if ($resources !== '') {
                $pages = self::cgbumResourceImages($resources, $pageToken);
                if ($pages !== null && $pages !== []) {
                    return [$page, $pages];
                }
            }
            $images = isset($data['images']) && is_array($data['images']) ? count($data['images']) : 0;
            $prefix = $resources !== '' ? substr($resources, 0, 2) : '';
            $lastError = 'CGBUM resources tidak terbaca (prefix=' . var_export($prefix, true) . ', images=' . $images . ')';
        }
        throw new RuntimeException($lastError);
    }

    /** @return array{title:string,pages:array<int,string>} */
    public static function cgbumChapter(string $url): array
    {
        $parts = @parse_url($url);
        $host = strtolower((string)($parts['host'] ?? ''));
        if (!in_array($host, ['cgbum.com', 'www.cgbum.com'], true)) {
            throw new RuntimeException('Invalid CGBUM chapter URL');
        }
        $path = (string)($parts['path'] ?? '');
        if (!preg_match('~^/baca/([^/]+)/chapter/([^/?#]+)/?$~', $path, $m)) {
            throw new RuntimeException('Invalid CGBUM chapter URL');
        }
        $sourceSlug = $m[1];
        $chapterId = $m[2];
        $url = rtrim($url, '/');
        [$page, $pages] = self::cgbumResourcePages($url, $sourceSlug);
        $pages = self::dedupe($pages);
        if ($pages === []) {
            throw new RuntimeException('Gambar CGBUM kosong');
        }
        $pages = array_slice($pages, 0, 300);
        $doc = self::loadHtml($page);
        $readerTitle = self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' reader-title ')]")));
        $chapterLabel = self::textOf(self::first(self::xpath($doc, "//*[contains(concat(' ', normalize-space(@class), ' '), ' reader-chapter ')]")));
        if ($chapterLabel === '') {
            $chapterLabel = 'Chapter ' . $chapterId;
        }
        $titleParts = preg_split('/\s+/', trim($readerTitle . ' ' . $chapterLabel), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $title = implode(' ', $titleParts);
        if ($title === '') {
            $title = 'Chapter ' . $chapterId;
        }
        return ['title' => $title, 'pages' => $pages];
    }
}
