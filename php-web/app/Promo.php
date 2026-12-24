<?php
declare(strict_types=1);

final class Promo
{
    private const GRID_WIDTH = 9;
    private const GRID_HEIGHT = 8;
    private const BLOCK_SIZE = 16;
    private const CANVAS_WIDTH = 144;
    private const CANVAS_HEIGHT = 128;
    private const SIGNATURE_LENGTH = 216;
    private const MAX_TOTAL_DIFFERENCE = 1296;

    /** @var array<int,string>|null */
    private static ?array $signatures = null;
    /** @var array<string,bool> */
    private static array $fileVerdicts = [];

    /** @return array<int,string> */
    private static function signatures(): array
    {
        if (self::$signatures !== null) {
            return self::$signatures;
        }
        $out = [];
        $path = __DIR__ . '/promo_signatures.php';
        if (is_file($path)) {
            $raw = require $path;
            if (is_array($raw)) {
                foreach ($raw as $encoded) {
                    if (!is_string($encoded)) {
                        continue;
                    }
                    $decoded = base64_decode($encoded, true);
                    if (is_string($decoded) && strlen($decoded) === self::SIGNATURE_LENGTH) {
                        $out[] = $decoded;
                    }
                }
            }
        }
        self::$signatures = $out;
        return $out;
    }

    private static function softkomikHost(string $host): bool
    {
        foreach (explode('.', $host) as $label) {
            if ($label === 'softkomik') {
                return true;
            }
        }
        return false;
    }

    public static function isPromoUrl(string $raw): bool
    {
        $trimmed = trim($raw);
        if ($trimmed === '') {
            return false;
        }
        $lower = strtolower($trimmed);
        if (str_contains($lower, 'baca-image.jpeg') || str_contains($lower, 't4kmwztku-977353.png')) {
            return true;
        }
        $parts = @parse_url($trimmed);
        if (!is_array($parts)) {
            return false;
        }
        $host = strtolower((string)($parts['host'] ?? ''));
        if ($host === 'cdn4.wurmz.net' || self::softkomikHost($host)) {
            return true;
        }
        $path = strtolower((string)($parts['path'] ?? ''));
        if (str_contains($path, 'baca-image.jpeg')) {
            return true;
        }
        $segments = explode('/', $path);
        return end($segments) === 't4kmwztku-977353.png';
    }

    private static function signatureFromBytes(string $bytes): ?string
    {
        if ($bytes === '' || !function_exists('imagecreatefromstring')) {
            return null;
        }
        $source = @imagecreatefromstring($bytes);
        if ($source === false) {
            return null;
        }
        $width = imagesx($source);
        $height = imagesy($source);
        if ($width <= 0 || $height <= 0) {
            imagedestroy($source);
            return null;
        }
        $canvas = imagecreatetruecolor(self::CANVAS_WIDTH, self::CANVAS_HEIGHT);
        if ($canvas === false) {
            imagedestroy($source);
            return null;
        }
        imagealphablending($canvas, false);
        imagesavealpha($canvas, false);
        imagefill($canvas, 0, 0, imagecolorallocate($canvas, 0, 0, 0));
        imagecopyresampled(
            $canvas,
            $source,
            0,
            0,
            0,
            0,
            self::CANVAS_WIDTH,
            self::CANVAS_HEIGHT,
            $width,
            $height
        );
        imagedestroy($source);

        $signature = str_repeat("\0", self::SIGNATURE_LENGTH);
        $offset = 0;
        for ($blockY = 0; $blockY < self::GRID_HEIGHT; $blockY++) {
            for ($blockX = 0; $blockX < self::GRID_WIDTH; $blockX++) {
                $sumR = 0;
                $sumG = 0;
                $sumB = 0;
                $baseY = $blockY * self::BLOCK_SIZE;
                $baseX = $blockX * self::BLOCK_SIZE;
                for ($y = 0; $y < self::BLOCK_SIZE; $y++) {
                    for ($x = 0; $x < self::BLOCK_SIZE; $x++) {
                        $rgb = imagecolorat($canvas, $baseX + $x, $baseY + $y);
                        $sumR += ($rgb >> 16) & 0xFF;
                        $sumG += ($rgb >> 8) & 0xFF;
                        $sumB += $rgb & 0xFF;
                    }
                }
                $signature[$offset++] = chr(($sumR + 128) >> 8);
                $signature[$offset++] = chr(($sumG + 128) >> 8);
                $signature[$offset++] = chr(($sumB + 128) >> 8);
            }
        }
        imagedestroy($canvas);
        return $signature;
    }

    public static function isPromoSignature(string $signature): bool
    {
        if (strlen($signature) !== self::SIGNATURE_LENGTH) {
            return false;
        }
        $actual = array_values(unpack('C*', $signature));
        foreach (self::signatures() as $encoded) {
            $expected = array_values(unpack('C*', $encoded));
            $total = 0;
            for ($i = 0; $i < self::SIGNATURE_LENGTH; $i++) {
                $total += abs($actual[$i] - $expected[$i]);
                if ($total > self::MAX_TOTAL_DIFFERENCE) {
                    break;
                }
            }
            if ($total <= self::MAX_TOTAL_DIFFERENCE) {
                return true;
            }
        }
        return false;
    }

    public static function isPromoImageBytes(string $bytes): bool
    {
        $signature = self::signatureFromBytes($bytes);
        return $signature !== null && self::isPromoSignature($signature);
    }

    public static function isPromoFileBytes(string $path, string $bytes): bool
    {
        $key = $path . ':' . strlen($bytes);
        if (array_key_exists($key, self::$fileVerdicts)) {
            return self::$fileVerdicts[$key];
        }
        $verdict = self::isPromoImageBytes($bytes);
        if (count(self::$fileVerdicts) > 4096) {
            self::$fileVerdicts = [];
        }
        self::$fileVerdicts[$key] = $verdict;
        return $verdict;
    }

    public static function isPromoFile(string $path): bool
    {
        $bytes = @file_get_contents($path);
        if (!is_string($bytes)) {
            return false;
        }
        return self::isPromoFileBytes($path, $bytes);
    }
}
