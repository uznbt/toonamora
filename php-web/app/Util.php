<?php
declare(strict_types=1);

final class Util
{
    public const WURMZ_IMAGE_HOST_SUFFIXES = [
        'wurmz.net', 'uqni.net', 'img00.org', 'img01.org', 'img02.org',
        'cdn.kiryuu.io', 'hwg.imgsvr.my.id', 'img.klikcdn.com',
        'kiru.kyut.dev', 'srvr1.bid-cdn.cloud', 'blogger.googleusercontent.com',
    ];

    public const ALLOWED_IMAGE_HOST_SUFFIXES = [
        'komiku.org', 'komiku.co.id', 'komiku.id', 'komiku.to', 'mangaku.top',
        'cgb.my.id', 'cgbum.com', 'voratoon.com', 'comicvine.gamespot.com',
    ];

    public const ALLOWED_CHAPTER_HOST_SUFFIXES = [
        'komiku.org', 'komiku.co.id', 'komiku.id', 'komiku.to', 'wurmz.net', 'cgbum.com',
    ];

    public const SENSITIVE_GENRE_SLUGS = [
        'harem', 'ecchi', 'adult', 'smut', 'doujinshi', 'gore', 'yaoi', 'yuri',
        'hentai', 'mature', 'shounen-ai', 'shoujo-ai', 'violence',
    ];

    public const EXPLICIT_GENRE_SLUGS = [
        '18', 'adult-mature', 'ahegao', 'anal', 'aunt', 'bdsm', 'big-ass', 'big-breast',
        'big-breasts', 'big-penis', 'bikini', 'blindfold', 'bloody', 'blowjob', 'bondage',
        'boys', 'collar', 'condom', 'cunnilingus', 'defloration', 'dilf',
        'double-penetration', 'exhibitionism', 'femdom', 'fetish', 'ffm-threesome',
        'fingering', 'foot', 'footjob', 'futanari', 'garter-belt', 'group', 'hairy',
        'handjob', 'huge-breast', 'incest', 'inflation', 'inverted-nipples', 'lactation',
        'lingerie', 'lolicon', 'masturbation', 'milf', 'mind-break', 'mind-control',
        'mmf-threesome', 'mother', 'nakadashi', 'ntr', 'omegaverse', 'oyakodon', 'paizuri',
        'pantyhose', 'pregnant', 'rape', 'sex-toys', 'shotacon', 'sleeping', 'small-breast',
        'sole-female', 'sole-male', 'stocking', 'sumata', 'sweating', 'swimsuit', 'tanlines',
        'tentacles', 'uncensored', 'unusual-pupils', 'virginity', 'x-ray',
    ];

    public const IGNORED_GENRE_SLUGS = [
        'manga', 'manhwa', 'manhua', 'webtoon', 'webtoons', 'web-comic', 'webcomic',
        'comic', 'mangatoon', 'long-strip', 'oneshot', 'one-shot', 'mtl', 'project',
        'full-color', 'story-arc', 'multi-work-series', 'swormanship', 'tess',
    ];

    private const RETIRED_IMAGE_HOSTS = [
        'img.komiku.org' => 'img.mangaku.top',
        'img.komiku.co.id' => 'img.mangaku.top',
        'img.komiku.id' => 'img.mangaku.top',
        'thumbnail.komiku.org' => 'thumbnail.komiku.to',
    ];

    public static function isWurmzImageHost(string $host): bool
    {
        return self::hostMatches($host, self::WURMZ_IMAGE_HOST_SUFFIXES);
    }

    public static function isAllowedImageHost(string $host): bool
    {
        return self::hostMatches($host, self::ALLOWED_IMAGE_HOST_SUFFIXES) || self::isWurmzImageHost($host);
    }

    public static function isAllowedChapterUrl(string $raw): bool
    {
        if (preg_match('/[\x00-\x1F\x7F]/', $raw) === 1 || str_contains($raw, '\\')) {
            return false;
        }
        $parts = @parse_url($raw);
        if (!is_array($parts)) {
            return false;
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            return false;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        return $host !== '' && self::isPlainAuthority($raw, $parts)
            && self::hostMatches($host, self::ALLOWED_CHAPTER_HOST_SUFFIXES);
    }

    /** Tolak user:pass@, port aneh, backslash, dan karakter kontrol (celah beda-parser). */
    public static function isPlainAuthority(string $raw, array $parts): bool
    {
        return !isset($parts['user']) && !isset($parts['pass'])
            && (!isset($parts['port']) || in_array($parts['port'], [80, 443], true))
            && preg_match('~^https?://[^/?#]*[\\\\\x00-\x20]~i', $raw) !== 1;
    }

    /** Komiku memakai URL berbasis path; query/fragment hanya dipakai untuk mengakali cache. */
    public static function canonicalChapterUrl(string $url): string
    {
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return $url;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        $scheme = strtolower((string)($parts['scheme'] ?? 'https'));
        $path = (string)($parts['path'] ?? '/');
        $isKomiku = preg_match('/(^|\.)komiku\.(org|co\.id|id|to)$/', $host) === 1;
        $isExternal = in_array($host, ['wurmz.net', 'www.wurmz.net', 'cgbum.com', 'www.cgbum.com'], true);
        if (!$isKomiku && !$isExternal) {
            return $url;
        }
        $segments = [];
        foreach (explode('/', $path) as $rawSegment) {
            if ($rawSegment === '') {
                continue;
            }
            $segment = rawurldecode($rawSegment);
            if ($segment === '' || $segment === '.') {
                continue;
            }
            if ($segment === '..') {
                array_pop($segments);
                continue;
            }
            if (preg_match('/[\x00-\x1F\x7F\\\\]/', $segment) === 1) {
                return $url;
            }
            $segments[] = rawurlencode($segment);
        }
        $normalized = '/' . implode('/', $segments);
        if ($isExternal) {
            $host = preg_replace('/^www\./', '', $host) ?? $host;
            return 'https://' . $host . rtrim($normalized, '/');
        }
        return $scheme . '://' . $host . $normalized;
    }

    /**
     * Tolak IP privat, loopback, link-local, CGNAT, multicast, dokumentasi,
     * dan IPv4-mapped IPv6 yang mengarah ke rentang tersebut.
     */
    public static function isPublicIp(string $ip): bool
    {
        $ip = trim($ip, '[]');
        if ($ip === '' || filter_var($ip, FILTER_VALIDATE_IP) === false) {
            return false;
        }
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false) {
            return false;
        }
        $packed = @inet_pton($ip);
        if ($packed === false) {
            return false;
        }
        if (strlen($packed) === 4) {
            $n = unpack('N', $packed)[1] ?? 0;
            if (($n & 0xFF000000) === 0x00000000) { // 0.0.0.0/8
                return false;
            }
            if (($n & 0xFF000000) === 0x7F000000) { // 127.0.0.0/8
                return false;
            }
            if (($n & 0xFFFF0000) === 0xA9FE0000) { // 169.254.0.0/16
                return false;
            }
            if (($n & 0xFFC00000) === 0x64400000) { // 100.64.0.0/10
                return false;
            }
            if (($n & 0xFFFFFF00) === 0xC0000000) { // 192.0.0.0/24
                return false;
            }
            if (($n & 0xFFFFFF00) === 0xC0000200) { // 192.0.2.0/24
                return false;
            }
            if (($n & 0xFFFFFF00) === 0xC0586300) { // 192.88.99.0/24
                return false;
            }
            if (($n & 0xFFFE0000) === 0xC6120000) { // 198.18.0.0/15
                return false;
            }
            if (($n & 0xFFFFFF00) === 0xC6336400) { // 198.51.100.0/24
                return false;
            }
            if (($n & 0xFFFFFF00) === 0xCB007100) { // 203.0.113.0/24
                return false;
            }
            if (($n & 0xF0000000) === 0xE0000000) { // 224.0.0.0/4 multicast
                return false;
            }
            if (($n & 0xF0000000) === 0xF0000000) { // 240.0.0.0/4 reserved + broadcast
                return false;
            }
            return true;
        }
        if (strlen($packed) === 16) {
            if (substr($packed, 0, 10) === str_repeat("\0", 10)
                && substr($packed, 10, 2) === "\xff\xff") {
                $mapped = @inet_ntop(substr($packed, 12, 4));
                return is_string($mapped) && self::isPublicIp($mapped);
            }
            // IPv4-compatible (::/96) termasuk :: dan ::1 sudah usang dan
            // berbahaya untuk SSRF; tolak seluruh blok.
            if (substr($packed, 0, 12) === str_repeat("\0", 12)) {
                return false;
            }
            // NAT64 64:ff9b::/96.
            if (substr($packed, 0, 12) === "\x00\x64\xff\x9b" . str_repeat("\0", 8)) {
                return false;
            }
            $first = ord($packed[0]);
            $second = ord($packed[1]);
            if (($first & 0xFE) === 0xFC) { // fc00::/7 unique local
                return false;
            }
            if ($first === 0xFE && ($second & 0xC0) !== 0x00) { // fe80::/10 + fec0::/10
                return false;
            }
            if ($first === 0xFF) { // ff00::/8 multicast
                return false;
            }
            if (substr($packed, 0, 4) === "\x20\x01\x0d\xb8") { // 2001:db8::/32
                return false;
            }
            if (substr($packed, 0, 4) === "\x20\x01\x00\x00") { // 2001::/32 Teredo
                return false;
            }
            if (substr($packed, 0, 2) === "\x20\x02") { // 2002::/16 6to4
                return false;
            }
            if (substr($packed, 0, 8) === "\x01\x00" . str_repeat("\0", 6)) { // 100::/64 discard-only
                return false;
            }
            return true;
        }
        return false;
    }

    /** @return array{host:string,port:int,ip:string}|null */
    public static function resolvePublicTarget(string $url): ?array
    {
        $parts = @parse_url($url);
        if (!is_array($parts)) {
            return null;
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme !== 'http' && $scheme !== 'https') {
            return null;
        }
        if (!self::isPlainAuthority($url, $parts)) {
            return null;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        if ($host === '') {
            return null;
        }
        $port = isset($parts['port']) ? (int)$parts['port'] : ($scheme === 'https' ? 443 : 80);
        if (!in_array($port, [80, 443], true)) {
            return null;
        }
        $ips = [];
        if (filter_var($host, FILTER_VALIDATE_IP) !== false) {
            $ips[] = $host;
        } else {
            $v4 = @gethostbynamel($host);
            if (is_array($v4)) {
                foreach ($v4 as $ip) {
                    if (is_string($ip) && $ip !== '') {
                        $ips[] = $ip;
                    }
                }
            }
            if (function_exists('dns_get_record') && defined('DNS_AAAA')) {
                $aaaa = @dns_get_record($host, DNS_AAAA);
                if (is_array($aaaa)) {
                    foreach ($aaaa as $record) {
                        if (is_array($record) && isset($record['ipv6']) && is_string($record['ipv6'])) {
                            $ips[] = $record['ipv6'];
                        }
                    }
                }
            }
        }
        $ips = array_values(array_unique($ips));
        if ($ips === []) {
            return null;
        }
        $public = [];
        foreach ($ips as $ip) {
            if (self::isPublicIp($ip)) {
                $public[] = $ip;
                continue;
            }
            // Cloudflare bisa mengembalikan AAAA NAT64 (64:ff9b::/96) untuk
            // host yang tetap punya A publik; abaikan record translasi itu,
            // tetapi tolak host yang punya IP privat/reserved sungguhan.
            if (!self::isNat64WellKnownIp($ip)) {
                return null;
            }
        }
        if ($public === []) {
            return null;
        }
        return ['host' => $host, 'port' => $port, 'ip' => $public[0]];
    }

    private static function isNat64WellKnownIp(string $ip): bool
    {
        $packed = @inet_pton(trim($ip, '[]'));
        return is_string($packed)
            && strlen($packed) === 16
            && substr($packed, 0, 12) === "\x00\x64\xff\x9b\x00\x00\x00\x00\x00\x00\x00\x00";
    }

    /** @param array{host:string,port:int,ip:string} $target */
    public static function curlResolveEntry(array $target): string
    {
        $ip = (string)($target['ip'] ?? '');
        if (str_contains($ip, ':')) {
            $ip = '[' . trim($ip, '[]') . ']';
        }
        return (string)$target['host'] . ':' . (int)$target['port'] . ':' . $ip;
    }

    public static function hostMatches(string $host, array $suffixes): bool
    {
        $host = strtolower(trim($host));
        if ($host === '') {
            return false;
        }
        foreach ($suffixes as $suffix) {
            if ($host === $suffix || str_ends_with($host, '.' . $suffix)) {
                return true;
            }
        }
        return false;
    }

    public static function imageRefererForHost(string $host): string
    {
        $host = strtolower($host);
        if (str_ends_with($host, 'voratoon.com')) {
            return 'https://cdn.voratoon.com/';
        }
        if (self::isWurmzImageHost($host)) {
            return 'https://wurmz.net/';
        }
        if (str_ends_with($host, 'cgb.my.id') || str_ends_with($host, 'cgbum.com')) {
            return 'https://cgbum.com/';
        }
        if ($host === 'comicvine.gamespot.com' || str_ends_with($host, '.comicvine.gamespot.com')) {
            return 'https://comicvine.gamespot.com/';
        }
        if ($host === 'komiku.to' || str_ends_with($host, '.komiku.to')
            || $host === 'mangaku.top' || str_ends_with($host, '.mangaku.top')) {
            return 'https://komiku.to/';
        }
        return 'https://komiku.org/';
    }

    public static function normalizeLegacyImageUrl(string $raw): string
    {
        $parts = @parse_url($raw);
        if (!is_array($parts) || empty($parts['host'])) {
            return $raw;
        }
        $host = strtolower($parts['host']);
        $path = (string)($parts['path'] ?? '');
        // Chapter lama ada di img.mangaku.top/upload5, sedangkan chapter baru
        // memakai img.komiku.to/pub. Jangan pindahkan host baru ke host lama,
        // dan pulihkan URL /pub yang sempat tersimpan dengan host lama.
        if ($host === 'img.komiku.to') {
            if (str_starts_with($path, '/pub/')) {
                return $raw;
            }
            $newHost = 'img.mangaku.top';
        } elseif ($host === 'img.mangaku.top' && str_starts_with($path, '/pub/')) {
            $newHost = 'img.komiku.to';
        } elseif (isset(self::RETIRED_IMAGE_HOSTS[$host])) {
            $newHost = self::RETIRED_IMAGE_HOSTS[$host];
        } else {
            return $raw;
        }
        $rebuilt = ($parts['scheme'] ?? 'https') . '://';
        if (isset($parts['user'])) {
            $rebuilt .= $parts['user'] . (isset($parts['pass']) ? ':' . $parts['pass'] : '') . '@';
        }
        $rebuilt .= $newHost;
        if (isset($parts['port'])) {
            $rebuilt .= ':' . $parts['port'];
        }
        if (isset($parts['path'])) {
            $rebuilt .= $parts['path'];
        }
        if (isset($parts['query'])) {
            $rebuilt .= '?' . $parts['query'];
        }
        if (isset($parts['fragment'])) {
            $rebuilt .= '#' . $parts['fragment'];
        }
        return $rebuilt;
    }

    public static function toProxyImageUrl(string $raw): string
    {
        $raw = trim($raw);
        if ($raw === '' || str_starts_with($raw, '/api/')) {
            return $raw;
        }
        if (str_starts_with($raw, '//')) {
            return '';
        }
        if (str_starts_with($raw, '/')) {
            return '';
        }
        $raw = self::normalizeLegacyImageUrl($raw);
        $parts = @parse_url($raw);
        if (!is_array($parts)) {
            return '';
        }
        $scheme = strtolower((string)($parts['scheme'] ?? ''));
        if ($scheme === 'http' || $scheme === 'https') {
            $host = strtolower((string)($parts['host'] ?? ''));
            if ($host !== '' && self::isAllowedImageHost($host)) {
                return '/api/proxy_image?url=' . rawurlencode($raw);
            }
            return '';
        }
        if ($scheme === 'data' || $scheme === 'blob') {
            return $raw;
        }
        return '';
    }

    public static function translateCovers(mixed &$value): void
    {
        if (is_array($value)) {
            $isList = array_is_list($value);
            foreach ($value as $key => &$child) {
                if (!$isList && $key === 'cover' && is_string($child)) {
                    $child = self::toProxyImageUrl($child);
                    continue;
                }
                self::translateCovers($child);
            }
            unset($child);
        } elseif ($value instanceof stdClass) {
            foreach (get_object_vars($value) as $key => $child) {
                if ($key === 'cover' && is_string($child)) {
                    $value->$key = self::toProxyImageUrl($child);
                    continue;
                }
                self::translateCovers($value->$key);
            }
        }
    }

    public static function genreSlug(string $name): string
    {
        $slug = preg_replace('/[^a-z0-9]+/', '-', strtolower($name)) ?? '';
        return trim($slug, '-');
    }

    public static function normalizeGenreKey(string $slug): string
    {
        $parts = explode('/', $slug);
        $key = self::genreSlug((string)end($parts));
        $aliases = [
            'advanture' => 'adventure',
            'aksi' => 'action',
            'fantasi' => 'fantasy',
            'horor' => 'horror',
            'komedi' => 'comedy',
            'misteri' => 'mystery',
            'olahraga' => 'sports', 'sport' => 'sports',
            'petualangan' => 'adventure',
            'psikologis' => 'psychological',
            'romantis' => 'romance',
            'sejarah' => 'historical',
            'parodi' => 'parody',
            'demon' => 'demons',
            'monster' => 'monsters',
            'beast' => 'beasts',
            'ghost' => 'ghosts',
            'vampire' => 'vampires',
            'alien' => 'aliens',
            'animal' => 'animals',
            'dungeon' => 'dungeons',
            'game' => 'game', 'games' => 'game', 'video-games' => 'game',
            'yakuza' => 'yakuza', 'yakuzas' => 'yakuza',
            'martial-art' => 'martial-arts', 'bela-diri' => 'martial-arts',
            'genderswap' => 'gender-bender',
            'supranatural' => 'supernatural',
            'fiksi-ilmiah' => 'sci-fi',
            'shoujog' => 'shoujo', 'shoujo-g' => 'shoujo',
            'shounenb' => 'shounen', 'shounen-b' => 'shounen',
            'seinenm' => 'seinen', 'seinen-m' => 'seinen',
            'joseiw' => 'josei', 'josei-w' => 'josei',
            'mc-rebirth' => 'reincarnation',
            'crossdress' => 'crossdressing',
            'nonhuman' => 'non-human',
            'office' => 'office-workers',
            "emperor-s-daughter" => 'emperors-daughter',
            'emperor-s-daughte' => 'emperors-daughter',
            'emperors-daughter' => 'emperors-daughter',
            'obssesive' => 'obsession', 'obsessive-love' => 'obsession',
            'delinguents' => 'delinquents',
            'cheating-infidelity' => 'cheating', 'infidelity' => 'cheating',
            'criminal' => 'crime',
            'fight' => 'fight', 'fighting' => 'fight',
            'netorare' => 'ntr',
            'yaoi-bl' => 'yaoi',
            'yuri-gl' => 'yuri', 'girls-love' => 'yuri',
            'xray' => 'x-ray',
            'adultmature' => 'adult-mature',
            'omegavers-smut' => 'omegaverse', 'omegaverse-smut' => 'omegaverse',
            'webcomic' => 'webtoons', 'web-comic' => 'webtoons', 'webtoon' => 'webtoons', 'webtoons' => 'webtoons',
            'tamat' => 'end',
            'kehidupan-sekolah' => 'school-life',
            'potongan-kehidupan' => 'slice-of-life',
            'one-shot' => 'one-shot',
        ];
        return $aliases[$key] ?? $key;
    }

    public static function isIndexableGenre(string $slug): bool
    {
        $key = self::normalizeGenreKey($slug);
        return $key !== '' && !in_array($key, self::IGNORED_GENRE_SLUGS, true);
    }

    public static function genreDisplayName(string $slug): string
    {
        $special = [
            '4-koma' => '4-Koma',
            'bdsm' => 'BDSM',
            'dilf' => 'DILF',
            'ffm-threesome' => 'FFM Threesome',
            'milf' => 'MILF',
            'mmf-threesome' => 'MMF Threesome',
            'ntr' => 'NTR',
            'sci-fi' => 'Sci-Fi',
            'school-life' => 'School Life',
            'slice-of-life' => 'Slice of Life',
            'martial-arts' => 'Martial Arts',
            'gender-bender' => 'Gender Bender',
            'one-shot' => 'One Shot',
            'super-power' => 'Super Power',
            'shoujo-ai' => 'Shoujo Ai',
            'shounen-ai' => 'Shounen Ai',
            'x-ray' => 'X-Ray',
        ];
        if (isset($special[$slug])) {
            return $special[$slug];
        }
        $words = [];
        foreach (explode('-', $slug) as $part) {
            if ($part === '') {
                continue;
            }
            $words[] = mb_strtoupper(mb_substr($part, 0, 1)) . mb_substr($part, 1);
        }
        return implode(' ', $words);
    }

    public static function genreNameOverride(string $slug): ?string
    {
        static $map = [
            '18' => '18+',
            'fantasy' => 'Fantasi',
            'romance' => 'Romantis',
            'comedy' => 'Komedi',
            'horror' => 'Horor',
            'mystery' => 'Misteri',
            'adventure' => 'Petualangan',
            'historical' => 'Sejarah',
            'psychological' => 'Psikologis',
            'sports' => 'Olahraga',
            'sport' => 'Olahraga',
            'school-life' => 'School Life',
            'slice-of-life' => 'Slice of Life',
            'sci-fi' => 'Sci-Fi',
            'martial-arts' => 'Martial Arts',
            'super-power' => 'Super Power',
            'gender-bender' => 'Gender Bender',
            'one-shot' => 'One Shot',
            'shoujo-ai' => 'Shoujo Ai',
            'shounen-ai' => 'Shounen Ai',
            'emperors-daughter' => "Emperor's Daughter",
        ];
        return $map[$slug] ?? null;
    }

    public static function isSensitiveGenre(string $slug): bool
    {
        $key = self::normalizeGenreKey($slug);
        return in_array($key, self::SENSITIVE_GENRE_SLUGS, true)
            || in_array($key, self::EXPLICIT_GENRE_SLUGS, true);
    }

    /** @return array{age:int,blocked:array<int,string>} */
    public static function userFilters(array $query = [], array $headers = []): array
    {
        $ageRaw = trim((string)($query['user_age'] ?? ''));
        $blockedRaw = trim((string)($query['blocked_genres'] ?? ''));
        $header = static function (string $name) use ($headers): string {
            $key = 'HTTP_' . strtoupper(str_replace('-', '_', $name));
            return trim((string)($headers[$key] ?? $headers[$name] ?? ''));
        };
        if ($ageRaw === '') {
            $ageRaw = $header('x-user-age');
            if ($ageRaw === '') {
                $ageRaw = '99';
            }
        }
        if ($blockedRaw === '') {
            $blockedRaw = $header('x-blocked-genres');
            if ($blockedRaw === '') {
                $blockedRaw = '[]';
            }
        }
        $age = is_numeric($ageRaw) ? (int)$ageRaw : 99;
        $decoded = json_decode($blockedRaw, true);
        $parts = [];
        if (is_array($decoded)) {
            foreach ($decoded as $item) {
                if (is_string($item)) {
                    $parts[] = $item;
                }
            }
        } else {
            foreach (explode(',', $blockedRaw) as $part) {
                $part = strtolower(trim($part, " \t\n\r\0\x0B\""));
                if ($part !== '') {
                    $parts[] = $part;
                }
            }
        }
        $blocked = [];
        foreach ($parts as $part) {
            $key = self::normalizeGenreKey(trim($part));
            if ($key !== '') {
                $blocked[] = $key;
            }
        }
        $blocked = array_values(array_unique($blocked));
        sort($blocked);
        return ['age' => $age, 'blocked' => $blocked];
    }

    public static function ratingRequiredAge(string $rating): ?int
    {
        if (preg_match('/(\d+)\+/', $rating, $m)) {
            return (int)$m[1];
        }
        return null;
    }

    public static function isMangaBlocked(array $genres, array $metadata, array $filters): ?string
    {
        $adultRaw = strtolower(trim((string)($metadata['_is_adult'] ?? '')));
        $isAdult = in_array($adultRaw, ['1', 'true', 'yes'], true);
        if ($isAdult) {
            if ((int)($filters['age'] ?? 99) < 18 || in_array('adult', $filters['blocked'] ?? [], true)) {
                return 'Konten 18+ diblokir';
            }
        }
        foreach ($genres as $genre) {
            $key = self::normalizeGenreKey((string)$genre);
            foreach ($filters['blocked'] as $blocked) {
                if (self::normalizeGenreKey((string)$blocked) === $key) {
                    return 'Genre diblokir: ' . $genre;
                }
            }
        }
        $rating = (string)($metadata['Rating:'] ?? $metadata['Rating'] ?? '');
        $required = self::ratingRequiredAge($rating);
        if ($required !== null && $filters['age'] < $required) {
            return sprintf('Rating usia diblokir: %s (Usia Anda: %d)', $rating, $filters['age']);
        }
        return null;
    }

    /**
     * Daftar genre pada judul yang sedang diblokir filter pengguna.
     *
     * @param array<int,mixed> $genres
     * @param array<string,mixed> $metadata
     * @param array{age:int,blocked:array<int,string>} $filters
     * @return array<int,string>
     */
    public static function blockedGenreNames(array $genres, array $metadata, array $filters): array
    {
        $blocked = [];
        foreach (($filters['blocked'] ?? []) as $item) {
            $key = self::normalizeGenreKey((string)$item);
            if ($key !== '') {
                $blocked[$key] = true;
            }
        }
        $names = [];
        $seen = [];
        foreach ($genres as $genre) {
            if (!is_string($genre)) {
                continue;
            }
            $label = trim($genre);
            $key = self::normalizeGenreKey($label);
            if ($label === '' || $key === '' || !isset($blocked[$key]) || isset($seen[$key])) {
                continue;
            }
            $seen[$key] = true;
            $names[] = $label;
        }
        $adultRaw = strtolower(trim((string)($metadata['_is_adult'] ?? '')));
        $isAdult = in_array($adultRaw, ['1', 'true', 'yes'], true);
        if ($isAdult && ((int)($filters['age'] ?? 99) < 18 || isset($blocked['adult'])) && !isset($seen['adult'])) {
            $names[] = 'Adult';
        }
        return $names;
    }

    /**
     * Identitas ringan judul untuk layar terblokir, tanpa sinopsis atau chapter.
     *
     * @param array<string,mixed> $detail
     * @param array<string,mixed> $metadata
     * @param array<int,mixed> $sources
     * @return array{title?:string,cover?:string,type?:string}
     */
    private static function blockedIdentity(array $detail, array $metadata, array $sources = []): array
    {
        $identity = [];
        $title = trim((string)($detail['title'] ?? ''));
        if ($title !== '') {
            $identity['title'] = $title;
        }
        $cover = self::toProxyImageUrl((string)($detail['cover'] ?? ''));
        if ($cover !== '') {
            $identity['cover'] = $cover;
        }
        $type = trim((string)($detail['type'] ?? $detail['canonical_type'] ?? ''));
        if ($type === '') {
            foreach (['Tipe:', 'Tipe', 'Type:', 'Type'] as $key) {
                $candidate = trim((string)($metadata[$key] ?? ''));
                if ($candidate !== '') {
                    $type = $candidate;
                    break;
                }
            }
        }
        if ($type !== '') {
            $identity['type'] = $type;
        }
        $desc = trim((string)($detail['desc'] ?? ''));
        if ($desc !== '') {
            $identity['desc'] = $desc;
        }
        $genres = [];
        foreach ((array)($detail['genres'] ?? []) as $genre) {
            $name = trim((string)$genre);
            if ($name !== '' && !in_array($name, $genres, true)) {
                $genres[] = $name;
            }
        }
        if ($genres !== []) {
            $identity['genres'] = $genres;
        }
        $publicMeta = [];
        foreach ($metadata as $key => $value) {
            $key = (string)$key;
            if ($key === '' || str_starts_with($key, '_')) {
                continue;
            }
            if (is_string($value) || is_int($value) || is_float($value)) {
                $publicMeta[$key] = (string)$value;
            }
        }
        if ($publicMeta !== []) {
            $identity['metadata'] = $publicMeta;
        }
        $source = trim((string)($detail['source'] ?? ''));
        if ($source !== '') {
            $identity['source'] = $source;
        }
        $sourceLabel = trim((string)($detail['source_label'] ?? $detail['sourceLabel'] ?? ''));
        if ($sourceLabel !== '') {
            $identity['sourceLabel'] = $sourceLabel;
        }
        $publicSources = [];
        foreach ($sources as $option) {
            if (!is_array($option)) {
                continue;
            }
            $optionSource = trim((string)($option['source'] ?? ''));
            if ($optionSource === '') {
                continue;
            }
            $publicSources[] = [
                'source' => $optionSource,
                'label' => trim((string)($option['label'] ?? '')),
                'slug' => trim((string)($option['slug'] ?? '')),
                'type' => trim((string)($option['type'] ?? '')),
                'chapter_count' => (int)($option['chapter_count'] ?? 0),
                'canonical' => (bool)($option['canonical'] ?? false),
                'title' => trim((string)($option['title'] ?? '')),
            ];
        }
        if ($publicSources !== []) {
            $identity['sources'] = $publicSources;
        }
        return $identity;
    }

    /**
     * @param array<int,mixed> $genres
     * @param array<string,mixed> $metadata
     * @param array{age:int,blocked:array<int,string>} $filters
     * @param array<string,mixed> $detail
     * @param array<int,mixed> $sources
     * @return array{error:string,code:string,blocked_genres:array<int,string>}
     */
    public static function blockedPayload(
        array $genres,
        array $metadata,
        array $filters,
        array $detail = [],
        array $sources = []
    ): array {
        $reason = self::isMangaBlocked($genres, $metadata, $filters);
        $names = self::blockedGenreNames($genres, $metadata, $filters);
        if ($names !== []) {
            return [
                'error' => 'Genre terblokir: ' . implode(', ', $names),
                'code' => 'genre_blocked',
                'blocked_genres' => $names,
            ] + self::blockedIdentity($detail, $metadata, $sources);
        }
        return [
            'error' => 'Konten terblokir: ' . ($reason ?? 'Konten tidak tersedia'),
            'code' => 'content_blocked',
            'blocked_genres' => [],
        ] + self::blockedIdentity($detail, $metadata, $sources);
    }

    public static function stripTitlePrefix(string $raw): string
    {
        $raw = trim($raw);
        foreach (['Baca Komik ', 'Baca Manga ', 'Baca Manhwa ', 'Baca Manhua '] as $prefix) {
            if (str_starts_with($raw, $prefix)) {
                $raw = substr($raw, strlen($prefix));
                break;
            }
        }
        return trim($raw);
    }

    public static function decodeSlug(string $raw): string
    {
        return rawurldecode($raw);
    }

    public static function isMangaCompleted(array $metadata): bool
    {
        foreach ($metadata as $key => $value) {
            $key = strtolower(trim((string)$key));
            if (!str_starts_with($key, 'status')) {
                continue;
            }
            $v = strtolower(trim((string)$value));
            if (in_array($v, ['tamat', 'completed', 'complete', 'finished', 'end'], true)) {
                return true;
            }
        }
        return false;
    }

    public static function absoluteUrl(string $base, string $href): string
    {
        $href = trim($href);
        if ($href === '') {
            return '';
        }
        if (preg_match('~^https?://~i', $href)) {
            return $href;
        }
        if (str_starts_with($href, '//')) {
            $scheme = parse_url($base, PHP_URL_SCHEME) ?: 'https';
            return $scheme . ':' . $href;
        }
        $b = @parse_url($base);
        if (!is_array($b) || empty($b['scheme']) || empty($b['host'])) {
            return $href;
        }
        $scheme = $b['scheme'];
        $origin = $scheme . '://' . $b['host'] . (isset($b['port']) ? ':' . $b['port'] : '');
        if (str_starts_with($href, '/')) {
            return $origin . $href;
        }
        $basePath = $b['path'] ?? '/';
        if (str_starts_with($href, '?')) {
            return $origin . $basePath . $href;
        }
        if (str_starts_with($href, '#')) {
            return $origin . $basePath . $href;
        }
        $dir = preg_replace('~/[^/]*$~', '/', $basePath);
        if ($dir === '' || $dir === null) {
            $dir = '/';
        }
        $path = $dir . $href;
        // Normalize dot segments.
        $segments = [];
        foreach (explode('/', $path) as $seg) {
            if ($seg === '..') {
                array_pop($segments);
            } elseif ($seg !== '.') {
                $segments[] = $seg;
            }
        }
        $normalized = implode('/', $segments);
        if (!str_starts_with($normalized, '/')) {
            $normalized = '/' . $normalized;
        }
        return $origin . $normalized;
    }

    public static function jsonEncode(mixed $value): string
    {
        $flags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE;
        return json_encode($value, $flags) ?: 'null';
    }

    public static function isoNow(): string
    {
        return gmdate('Y-m-d\TH:i:s\Z');
    }
}
