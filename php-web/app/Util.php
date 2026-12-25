<?php
declare(strict_types=1);

final class Util
{
    public const WURMZ_IMAGE_HOST_SUFFIXES = [
        'wurmz.net', 'uqni.net', 'img00.org', 'img01.org', 'img02.org',
        'cdn.kiryuu.io', 'hwg.imgsvr.my.id', 'img.klikcdn.com',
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
        'img.komiku.to' => 'img.mangaku.top',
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
        $host = strtolower((string)($parts['host'] ?? ''));
        if (!preg_match('/(^|\.)komiku\.(org|co\.id|id|to)$/', $host)) {
            return $url;
        }
        return strtolower((string)$parts['scheme']) . '://' . $host . ($parts['path'] ?? '/');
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
        return 'https://komiku.org/';
    }

    public static function normalizeLegacyImageUrl(string $raw): string
    {
        $parts = @parse_url($raw);
        if (!is_array($parts) || empty($parts['host'])) {
            return $raw;
        }
        $host = strtolower($parts['host']);
        if (!isset(self::RETIRED_IMAGE_HOSTS[$host])) {
            return $raw;
        }
        $newHost = self::RETIRED_IMAGE_HOSTS[$host];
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
