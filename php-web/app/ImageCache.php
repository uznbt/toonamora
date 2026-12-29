<?php
declare(strict_types=1);

final class ImageCache
{
    public const OUTCOME_STORED = 'stored';
    public const OUTCOME_FILTERED = 'filtered';
    public const OUTCOME_FAILED = 'failed';

    public static function ttlSeconds(): int
    {
        $days = (int)(Config::get('image_cache_days', 30));
        if ($days <= 0) {
            $env = getenv('TOONAMORA_IMAGE_CACHE_DAYS');
            $days = ($env !== false && ctype_digit(trim($env)) && (int)$env > 0) ? (int)$env : 30;
        }
        return $days * 86400;
    }

    private static function maxBytes(): int
    {
        $mb = (int)(Config::get('image_cache_mb', 512));
        if ($mb <= 0) {
            $env = getenv('TOONAMORA_IMAGE_CACHE_MB');
            $mb = ($env !== false && ctype_digit(trim($env)) && (int)$env > 0) ? (int)$env : 512;
        }
        return $mb * 1024 * 1024;
    }

    public static function pathFor(string $url, ?int $width = null): string
    {
        $key = $width === null ? $url : $url . "\n#w=" . $width . '&f=webp';
        $digest = hash('sha256', $key);
        return Config::imageCacheDir() . '/' . substr($digest, 0, 2) . '/' . $digest . '.img';
    }

    public static function detectMime(string $bytes): ?string
    {
        if (str_starts_with($bytes, "\xFF\xD8\xFF")) {
            return 'image/jpeg';
        }
        if (str_starts_with($bytes, "\x89PNG\r\n\x1A\n")) {
            return 'image/png';
        }
        if (str_starts_with($bytes, 'GIF8')) {
            return 'image/gif';
        }
        if (strlen($bytes) > 12 && substr($bytes, 0, 4) === 'RIFF' && substr($bytes, 8, 4) === 'WEBP') {
            return 'image/webp';
        }
        if (strlen($bytes) > 12 && substr($bytes, 4, 4) === 'ftyp') {
            $brands = substr($bytes, 8, 24);
            if (str_contains($brands, 'avif') || str_contains($brands, 'avis')) {
                return 'image/avif';
            }
        }
        return null;
    }

    private const SAFE_MIMES = [
        'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/avif',
    ];

    /**
     * Content-Type dari upstream tidak boleh diteruskan mentah: nilai seperti
     * "image/png, text/html" dibaca browser sebagai HTML (XSS di origin ini).
     * MIME akhir selalu ditentukan dari magic bytes; SVG dan format lain yang
     * tidak punya validasi magic ditolak.
     */
    public static function cacheableMime(string $contentType, string $bytes): ?string
    {
        if ($bytes === '') {
            return null;
        }
        return self::detectMime($bytes);
    }

    public static function looksLikeImage(string $contentType, string $bytes): bool
    {
        return self::cacheableMime($contentType, $bytes) !== null;
    }

    private static function encode(string $mime, string $bytes): string
    {
        return $mime . "\n" . $bytes;
    }

    /** @return array{bytes:string,content_type:string}|null */
    private static function decode(string $raw): ?array
    {
        $headerEnd = strpos($raw, "\n");
        if ($headerEnd === false || $headerEnd === 0 || $headerEnd > 64) {
            return null;
        }
        $contentType = strtolower(substr($raw, 0, $headerEnd));
        $bytes = substr($raw, $headerEnd + 1);
        // Validasi ulang supaya entri cache lama yang teracuni ikut ditolak.
        $contentType = self::cacheableMime($contentType, $bytes);
        if ($contentType === null) {
            return null;
        }
        return ['bytes' => $bytes, 'content_type' => $contentType];
    }

    private static function touch(string $path): void
    {
        @touch($path);
    }

    /** @return array{bytes:string,content_type:string}|null */
    public static function read(string $url, ?int $width = null): ?array
    {
        $path = self::pathFor($url, $width);
        if (!is_file($path)) {
            return null;
        }
        $mtime = @filemtime($path);
        if ($mtime === false || (time() - $mtime) > self::ttlSeconds()) {
            return null;
        }
        $raw = @file_get_contents($path);
        if (!is_string($raw)) {
            return null;
        }
        $cached = self::decode($raw);
        if ($cached === null) {
            return null;
        }
        self::touch($path);
        return $cached;
    }

    /** @return array{bytes:string,content_type:string}|null */
    public static function readStale(string $url, ?int $width = null): ?array
    {
        $path = self::pathFor($url, $width);
        if (!is_file($path)) {
            return null;
        }
        $raw = @file_get_contents($path);
        if (!is_string($raw)) {
            return null;
        }
        $cached = self::decode($raw);
        if ($cached === null) {
            return null;
        }
        self::touch($path);
        return $cached;
    }

    public static function writeChecked(string $url, string $bytes, string $contentType, ?int $width = null): string
    {
        $mime = self::cacheableMime($contentType, $bytes);
        if ($mime === null) {
            return self::OUTCOME_FAILED;
        }
        $path = self::pathFor($url, $width);
        $dir = dirname($path);
        if (!Config::ensureDir($dir)) {
            return self::OUTCOME_FAILED;
        }
        $temp = $path . '.tmp-' . getmypid() . '-' . bin2hex(random_bytes(5));
        if (@file_put_contents($temp, self::encode($mime, $bytes), LOCK_EX) === false) {
            @unlink($temp);
            return self::OUTCOME_FAILED;
        }
        if (!@rename($temp, $path)) {
            @unlink($temp);
            return self::OUTCOME_FAILED;
        }
        return self::OUTCOME_STORED;
    }

    public static function write(string $url, string $bytes, string $contentType, ?int $width = null): bool
    {
        return self::writeChecked($url, $bytes, $contentType, $width) === self::OUTCOME_STORED;
    }

    public static function remove(string $url, ?int $width = null): void
    {
        $path = self::pathFor($url, $width);
        if (is_file($path)) {
            @unlink($path);
        }
    }

    /** @return array{bytes:int,files:int} */
    public static function stats(): array
    {
        $root = Config::imageCacheDir();
        $bytes = 0;
        $files = 0;
        if (!is_dir($root)) {
            return ['bytes' => 0, 'files' => 0];
        }
        $stack = [$root];
        while ($stack !== []) {
            $dir = array_pop($stack);
            $entries = @scandir($dir);
            if (!is_array($entries)) {
                continue;
            }
            foreach ($entries as $entry) {
                if ($entry === '.' || $entry === '..') {
                    continue;
                }
                $full = $dir . '/' . $entry;
                if (is_dir($full)) {
                    $stack[] = $full;
                    continue;
                }
                $size = @filesize($full);
                if ($size !== false) {
                    $bytes += $size;
                }
                if (str_ends_with($entry, '.img')) {
                    $files++;
                }
            }
        }
        return ['bytes' => $bytes, 'files' => $files];
    }

    public static function clear(): void
    {
        $root = Config::imageCacheDir();
        if (!is_dir($root)) {
            return;
        }
        $stack = [$root];
        while ($stack !== []) {
            $dir = array_pop($stack);
            $entries = @scandir($dir);
            if (!is_array($entries)) {
                continue;
            }
            foreach ($entries as $entry) {
                if ($entry === '.' || $entry === '..') {
                    continue;
                }
                $full = $dir . '/' . $entry;
                if (is_dir($full)) {
                    $stack[] = $full;
                } else {
                    @unlink($full);
                }
            }
            if ($dir !== $root) {
                @rmdir($dir);
            }
        }
    }

    /** @param callable(string,int,int):void $visitor */
    private static function walkFiles(string $root, callable $visitor): void
    {
        $stack = [$root];
        while ($stack !== []) {
            $dir = array_pop($stack);
            $entries = @scandir($dir);
            if (!is_array($entries)) {
                continue;
            }
            foreach ($entries as $entry) {
                if ($entry === '.' || $entry === '..') {
                    continue;
                }
                $full = $dir . '/' . $entry;
                if (is_dir($full)) {
                    $stack[] = $full;
                    continue;
                }
                $mtime = @filemtime($full);
                $size = @filesize($full);
                if ($mtime === false || $size === false) {
                    continue;
                }
                $visitor($full, $mtime, $size);
            }
        }
    }

    public static function cleanup(): void
    {
        $root = Config::imageCacheDir();
        if (!is_dir($root)) {
            return;
        }
        $max = self::maxBytes();
        $total = 0;
        $byDay = [];
        self::walkFiles($root, static function (string $path, int $mtime, int $size) use (&$total, &$byDay): void {
            $total += $size;
            $day = intdiv($mtime, 86400);
            if (!isset($byDay[$day])) {
                $byDay[$day] = ['bytes' => 0];
            }
            $byDay[$day]['bytes'] += $size;
        });
        if ($total <= $max) {
            return;
        }
        ksort($byDay, SORT_NUMERIC);
        $remaining = $total - $max;
        $boundaryDay = null;
        foreach ($byDay as $day => $stat) {
            if ($stat['bytes'] < $remaining) {
                $remaining -= $stat['bytes'];
                continue;
            }
            $boundaryDay = (int)$day;
            break;
        }
        if ($boundaryDay === null) {
            return;
        }
        $boundaryFiles = [];
        self::walkFiles($root, static function (string $path, int $mtime, int $size) use (
            &$total,
            $boundaryDay,
            &$boundaryFiles
        ): void {
            $day = intdiv($mtime, 86400);
            if ($day < $boundaryDay) {
                if (@unlink($path)) {
                    $total -= $size;
                }
                return;
            }
            if ($day === $boundaryDay) {
                $boundaryFiles[] = [$path, $mtime, $size];
            }
        });
        usort($boundaryFiles, static fn(array $a, array $b): int => $a[1] <=> $b[1]);
        foreach ($boundaryFiles as [$path, , $size]) {
            if ($total <= $max) {
                break;
            }
            if (@unlink($path)) {
                $total -= $size;
            }
        }
    }
}
