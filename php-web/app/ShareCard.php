<?php
declare(strict_types=1);

final class ShareCard
{
    public const WIDTH = 1200;
    public const HEIGHT = 630;

    private const JPEG_QUALITY = 88;
    private const LOW_WIDTH = 160;
    private const LOW_HEIGHT = 84;
    private const LOW_SCALE = 7.5;
    private const FONT_FILE = __DIR__ . '/bricolage-grotesque-latin.ttf';

    public static function decodeText(string $raw): string
    {
        $clean = html_entity_decode(strip_tags($raw), ENT_QUOTES | ENT_HTML5, 'UTF-8');
        $clean = trim(preg_replace('/\s+/u', ' ', $clean) ?? $clean);
        if ($clean === '') {
            return '';
        }
        if (str_contains($clean, '%')) {
            $decoded = rawurldecode($clean);
            if ($decoded !== '') {
                $clean = trim(preg_replace('/\s+/u', ' ', $decoded) ?? $decoded);
            }
        }
        return $clean;
    }

    public static function truncateText(string $text, int $limit): string
    {
        if ($limit <= 0) {
            return '';
        }
        if (mb_strlen($text, 'UTF-8') <= $limit) {
            return $text;
        }
        $truncated = mb_substr($text, 0, $limit - 1, 'UTF-8');
        $space = mb_strrpos($truncated, ' ', 0, 'UTF-8');
        if ($space !== false && $space > intdiv($limit, 2)) {
            $truncated = mb_substr($truncated, 0, $space, 'UTF-8');
        }
        return $truncated . '…';
    }

    public static function typeLabelFromMetadata(array $metadata): string
    {
        $raw = strtolower(trim((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? $metadata['Type:'] ?? '')));
        if (str_contains($raw, 'manhwa')) {
            return 'Manhwa';
        }
        if (str_contains($raw, 'manhua')) {
            return 'Manhua';
        }
        return 'Manga';
    }

    public static function render(
        string $coverBytes,
        ?string $logoBytes,
        string $title,
        ?string $subtitle,
        bool $isChapter,
        string $typeLabel = 'Manga'
    ): ?string {
        if (
            !function_exists('imagecreatetruecolor')
            || !function_exists('imagettftext')
            || !is_file(self::FONT_FILE)
        ) {
            return null;
        }
        $cover = self::loadImage($coverBytes);
        if ($cover === null) {
            return null;
        }
        $coverWidth = imagesx($cover);
        $coverHeight = imagesy($cover);
        if ($coverWidth <= 0 || $coverHeight <= 0) {
            return null;
        }

        $scale = min(420.0 / $coverWidth, 500.0 / $coverHeight);
        $drawWidth = max(1, (int)round($coverWidth * $scale));
        $drawHeight = max(1, (int)round($coverHeight * $scale));
        $coverLeft = self::WIDTH - 64 - $drawWidth;
        $coverTop = intdiv(self::HEIGHT - $drawHeight, 2);

        $canvas = self::buildBackground($cover);
        self::applyShadow($canvas, $coverLeft, $coverTop, $drawWidth, $drawHeight);
        self::applyCover($canvas, $cover, $coverLeft, $coverTop, $drawWidth, $drawHeight);
        self::applyLogo($canvas, $logoBytes);
        self::drawTextLayer($canvas, $title, $subtitle, $isChapter, $coverLeft, $typeLabel);

        ob_start();
        $encoded = imagejpeg($canvas, null, self::JPEG_QUALITY);
        $bytes = ob_get_clean();
        if (!$encoded || !is_string($bytes) || $bytes === '') {
            return null;
        }
        return $bytes;
    }

    /** @return false|\GdImage|resource */
    private static function loadImage(string $bytes)
    {
        if ($bytes === '') {
            return null;
        }
        // Cek dimensi dulu: berkas kecil bisa mengembang jadi ratusan MB di memori.
        $size = @getimagesizefromstring($bytes);
        if ($size !== false && $size[0] * $size[1] > 40_000_000) {
            return null;
        }
        $image = @imagecreatefromstring($bytes);
        if ($image === false) {
            return null;
        }
        if (!imageistruecolor($image)) {
            imagepalettetotruecolor($image);
        }
        imagesavealpha($image, true);
        return $image;
    }

    /** @param \GdImage|resource $cover */
    private static function buildBackground($cover)
    {
        $sourceWidth = imagesx($cover);
        $sourceHeight = imagesy($cover);
        $scale = max(self::WIDTH / $sourceWidth, self::HEIGHT / $sourceHeight);
        $cropWidth = min($sourceWidth, max(1, (int)round(self::WIDTH / $scale)));
        $cropHeight = min($sourceHeight, max(1, (int)round(self::HEIGHT / $scale)));
        $sourceX = (int)floor(($sourceWidth - $cropWidth) / 2);
        $sourceY = (int)floor(($sourceHeight - $cropHeight) / 2);

        $current = imagecreatetruecolor(self::WIDTH, self::HEIGHT);
        imagecopyresampled(
            $current,
            $cover,
            0,
            0,
            $sourceX,
            $sourceY,
            self::WIDTH,
            self::HEIGHT,
            $cropWidth,
            $cropHeight
        );

        foreach ([[600, 315], [300, 158], [self::LOW_WIDTH, self::LOW_HEIGHT]] as [$width, $height]) {
            $next = imagecreatetruecolor($width, $height);
            imagecopyresampled(
                $next,
                $current,
                0,
                0,
                0,
                0,
                $width,
                $height,
                imagesx($current),
                imagesy($current)
            );
            $current = $next;
        }

        $width = self::LOW_WIDTH;
        $height = self::LOW_HEIGHT;
        $count = $width * $height;
        $red = [];
        $green = [];
        $blue = [];
        for ($y = 0; $y < $height; $y++) {
            for ($x = 0; $x < $width; $x++) {
                $color = imagecolorat($current, $x, $y);
                $index = $y * $width + $x;
                $red[$index] = (float)(($color >> 16) & 0xFF);
                $green[$index] = (float)(($color >> 8) & 0xFF);
                $blue[$index] = (float)($color & 0xFF);
            }
        }

        for ($pass = 0; $pass < 3; $pass++) {
            $red = self::boxBlur($red, $width, $height, 3);
            $green = self::boxBlur($green, $width, $height, 3);
            $blue = self::boxBlur($blue, $width, $height, 3);
        }

        $small = imagecreatetruecolor($width, $height);
        for ($y = 0; $y < $height; $y++) {
            for ($x = 0; $x < $width; $x++) {
                $index = $y * $width + $x;
                $r = $red[$index] * 0.30;
                $g = $green[$index] * 0.30;
                $b = $blue[$index] * 0.30;

                $darkness = 0.94 - 0.55 * (($x + 0.5) / $width);
                if ($darkness < 0.35) {
                    $darkness = 0.35;
                } elseif ($darkness > 0.94) {
                    $darkness = 0.94;
                }
                $r = $r * (1.0 - $darkness) + 13.0 * $darkness;
                $g = $g * (1.0 - $darkness) + 13.0 * $darkness;
                $b = $b * (1.0 - $darkness) + 15.0 * $darkness;

                $fullX = ($x + 0.5) * self::LOW_SCALE;
                $fullY = ($y + 0.5) * self::LOW_SCALE;
                $deltaX = $fullX - (self::WIDTH / 2.0);
                $deltaY = $fullY - (self::HEIGHT / 2.0);
                $distance = sqrt($deltaX * $deltaX + $deltaY * $deltaY);
                if ($distance < 560.0) {
                    $strength = 1.0 - $distance / 560.0;
                    $alpha = 0.16 * $strength * $strength;
                    $r = $r * (1.0 - $alpha) + 241.0 * $alpha;
                    $g = $g * (1.0 - $alpha) + 90.0 * $alpha;
                    $b = $b * (1.0 - $alpha) + 59.0 * $alpha;
                }

                $r = max(0, min(255, (int)$r));
                $g = max(0, min(255, (int)$g));
                $b = max(0, min(255, (int)$b));
                imagesetpixel($small, $x, $y, ($r << 16) | ($g << 8) | $b);
            }
        }
        unset($red, $green, $blue);

        $canvas = $small;
        foreach ([[320, 168], [640, 336], [self::WIDTH, self::HEIGHT]] as [$targetWidth, $targetHeight]) {
            $next = imagecreatetruecolor($targetWidth, $targetHeight);
            imagecopyresampled(
                $next,
                $canvas,
                0,
                0,
                0,
                0,
                $targetWidth,
                $targetHeight,
                imagesx($canvas),
                imagesy($canvas)
            );
            $canvas = $next;
        }
        return $canvas;
    }

    /**
     * @param array<int,float> $values
     * @return array<int,float>
     */
    private static function boxBlur(array $values, int $width, int $height, int $radius): array
    {
        $window = $radius * 2 + 1;
        $temporary = array_fill(0, $width * $height, 0.0);
        $output = array_fill(0, $width * $height, 0.0);

        for ($y = 0; $y < $height; $y++) {
            $row = $y * $width;
            $sum = 0.0;
            for ($offset = -$radius; $offset <= $radius; $offset++) {
                $x = $offset < 0 ? 0 : ($offset >= $width ? $width - 1 : $offset);
                $sum += $values[$row + $x];
            }
            for ($x = 0; $x < $width; $x++) {
                $temporary[$row + $x] = $sum / $window;
                $outX = $x - $radius;
                if ($outX < 0) {
                    $outX = 0;
                }
                $inX = $x + $radius + 1;
                if ($inX >= $width) {
                    $inX = $width - 1;
                }
                $sum += $values[$row + $inX] - $values[$row + $outX];
            }
        }

        for ($x = 0; $x < $width; $x++) {
            $sum = 0.0;
            for ($offset = -$radius; $offset <= $radius; $offset++) {
                $y = $offset < 0 ? 0 : ($offset >= $height ? $height - 1 : $offset);
                $sum += $temporary[$y * $width + $x];
            }
            for ($y = 0; $y < $height; $y++) {
                $output[$y * $width + $x] = $sum / $window;
                $outY = $y - $radius;
                if ($outY < 0) {
                    $outY = 0;
                }
                $inY = $y + $radius + 1;
                if ($inY >= $height) {
                    $inY = $height - 1;
                }
                $sum += $temporary[$inY * $width + $x] - $temporary[$outY * $width + $x];
            }
        }
        return $output;
    }

    /** @param \GdImage|resource $canvas */
    private static function applyShadow(
        $canvas,
        int $coverLeft,
        int $coverTop,
        int $coverWidth,
        int $coverHeight
    ): void {
        $width = 300;
        $height = 158;
        $scaleX = self::WIDTH / $width;
        $scaleY = self::HEIGHT / $height;
        $left = $coverLeft + 8;
        $top = $coverTop + 14;
        $alphas = array_fill(0, $width * $height, 0.0);

        for ($y = 0; $y < $height; $y++) {
            $fullY = ($y + 0.5) * $scaleY;
            if ($fullY < $top || $fullY >= $top + $coverHeight) {
                continue;
            }
            for ($x = 0; $x < $width; $x++) {
                $fullX = ($x + 0.5) * $scaleX;
                if ($fullX < $left || $fullX >= $left + $coverWidth) {
                    continue;
                }
                $mask = self::roundedCornerAlpha(
                    $fullX - $left,
                    $fullY - $top,
                    (float)$coverWidth,
                    (float)$coverHeight,
                    20.0
                );
                if ($mask <= 0) {
                    continue;
                }
                $alphas[$y * $width + $x] = ($mask / 255.0) * 0.70;
            }
        }
        for ($pass = 0; $pass < 3; $pass++) {
            $alphas = self::boxBlur($alphas, $width, $height, 6);
        }

        $small = imagecreatetruecolor($width, $height);
        imagealphablending($small, false);
        imagesavealpha($small, true);
        for ($y = 0; $y < $height; $y++) {
            for ($x = 0; $x < $width; $x++) {
                $alpha = $alphas[$y * $width + $x];
                if ($alpha < 0.0) {
                    $alpha = 0.0;
                } elseif ($alpha > 1.0) {
                    $alpha = 1.0;
                }
                $gdAlpha = 127 - (int)round($alpha * 127.0);
                if ($gdAlpha < 0) {
                    $gdAlpha = 0;
                } elseif ($gdAlpha > 127) {
                    $gdAlpha = 127;
                }
                imagesetpixel($small, $x, $y, $gdAlpha << 24);
            }
        }

        $full = imagecreatetruecolor(self::WIDTH, self::HEIGHT);
        imagealphablending($full, false);
        imagesavealpha($full, true);
        $transparent = imagecolorallocatealpha($full, 0, 0, 0, 127);
        imagefilledrectangle($full, 0, 0, self::WIDTH - 1, self::HEIGHT - 1, $transparent);
        imagecopyresampled($full, $small, 0, 0, 0, 0, self::WIDTH, self::HEIGHT, $width, $height);
        imagealphablending($canvas, true);
        imagecopy($canvas, $full, 0, 0, 0, 0, self::WIDTH, self::HEIGHT);
    }

    /**
     * @param \GdImage|resource $canvas
     * @param \GdImage|resource $cover
     */
    private static function applyCover(
        $canvas,
        $cover,
        int $left,
        int $top,
        int $width,
        int $height
    ): void {
        $resized = imagecreatetruecolor($width, $height);
        imagealphablending($resized, false);
        imagesavealpha($resized, true);
        imagefilledrectangle(
            $resized,
            0,
            0,
            $width - 1,
            $height - 1,
            imagecolorallocatealpha($resized, 0, 0, 0, 127)
        );
        imagecopyresampled(
            $resized,
            $cover,
            0,
            0,
            0,
            0,
            $width,
            $height,
            imagesx($cover),
            imagesy($cover)
        );

        for ($y = 0; $y < $height; $y++) {
            for ($x = 0; $x < $width; $x++) {
                $mask = self::roundedCornerAlpha(
                    $x + 0.5,
                    $y + 0.5,
                    (float)$width,
                    (float)$height,
                    20.0
                );
                if ($mask <= 0) {
                    continue;
                }
                $source = imagecolorat($resized, $x, $y);
                $sourceAlpha = (127 - (($source >> 24) & 0x7F)) / 127.0;
                $alpha = ($mask / 255.0) * $sourceAlpha;
                if ($alpha <= 0.0) {
                    continue;
                }
                $sourceRed = ($source >> 16) & 0xFF;
                $sourceGreen = ($source >> 8) & 0xFF;
                $sourceBlue = $source & 0xFF;
                $target = imagecolorat($canvas, $left + $x, $top + $y);
                $targetRed = ($target >> 16) & 0xFF;
                $targetGreen = ($target >> 8) & 0xFF;
                $targetBlue = $target & 0xFF;
                $red = (int)($sourceRed * $alpha + $targetRed * (1.0 - $alpha));
                $green = (int)($sourceGreen * $alpha + $targetGreen * (1.0 - $alpha));
                $blue = (int)($sourceBlue * $alpha + $targetBlue * (1.0 - $alpha));
                imagesetpixel($canvas, $left + $x, $top + $y, ($red << 16) | ($green << 8) | $blue);
            }
        }
    }

    /** @param \GdImage|resource $canvas */
    private static function applyLogo($canvas, ?string $logoBytes): void
    {
        if ($logoBytes === null || $logoBytes === '') {
            return;
        }
        $logo = self::loadImage($logoBytes);
        if ($logo === null) {
            return;
        }
        $sourceWidth = imagesx($logo);
        $sourceHeight = imagesy($logo);
        if ($sourceWidth <= 0 || $sourceHeight <= 0) {
            return;
        }
        $targetWidth = 350;
        $targetHeight = max(1, (int)round($sourceHeight * $targetWidth / $sourceWidth));
        $resized = imagecreatetruecolor($targetWidth, $targetHeight);
        imagealphablending($resized, false);
        imagesavealpha($resized, true);
        imagefilledrectangle(
            $resized,
            0,
            0,
            $targetWidth - 1,
            $targetHeight - 1,
            imagecolorallocatealpha($resized, 0, 0, 0, 127)
        );
        imagecopyresampled(
            $resized,
            $logo,
            0,
            0,
            0,
            0,
            $targetWidth,
            $targetHeight,
            $sourceWidth,
            $sourceHeight
        );
        imagealphablending($canvas, true);
        imagecopy($canvas, $resized, 70, 82, 0, 0, $targetWidth, $targetHeight);
    }

    /** @param \GdImage|resource $canvas */
    private static function drawTextLayer(
        $canvas,
        string $title,
        ?string $subtitle,
        bool $isChapter,
        int $coverLeft,
        string $typeLabel
    ): void {
        $orange = imagecolorallocate($canvas, 241, 90, 59);
        $white = imagecolorallocate($canvas, 246, 246, 248);
        $muted = imagecolorallocate($canvas, 170, 170, 178);

        $normalizedType = trim($typeLabel) === '' ? 'Manga' : trim($typeLabel);
        $kicker = $isChapter ? 'BACA CHAPTER' : 'BACA ' . strtoupper($normalizedType);
        self::drawText($canvas, $orange, $kicker, 20.0, 74.0, 206.0, 3.2);

        $maxWidth = min((float)($coverLeft - 72 - 28), 660.0);
        [$titleSize, $lines] = self::fitTitle($title, $maxWidth);
        $lineHeight = $titleSize * 1.06;
        $lineCount = count($lines);
        if ($subtitle !== null) {
            $firstBaseline = match ($lineCount) {
                1 => 310.0,
                2 => 268.0,
                default => 260.0,
            };
        } else {
            $firstBaseline = match ($lineCount) {
                1 => 340.0,
                2 => 300.0,
                default => 280.0,
            };
        }
        foreach ($lines as $index => $line) {
            if ($line === '') {
                continue;
            }
            self::drawText(
                $canvas,
                $white,
                $line,
                $titleSize,
                72.0,
                $firstBaseline + $index * $lineHeight,
                0.0
            );
        }

        if ($subtitle !== null) {
            $baseline = $firstBaseline + ($lineCount - 1) * $lineHeight + 92.0;
            [$subtitleSize, $subtitleText] = self::fitSubtitle($subtitle, $maxWidth);
            if ($subtitleText !== '') {
                self::drawText($canvas, $orange, $subtitleText, $subtitleSize, 74.0, $baseline, 0.0);
            }
        }

        $dotX = 82;
        $dotY = self::HEIGHT - 64;
        for ($y = $dotY - 7; $y <= $dotY + 7; $y++) {
            for ($x = $dotX - 7; $x <= $dotX + 7; $x++) {
                $deltaX = $x - $dotX;
                $deltaY = $y - $dotY;
                $distance = sqrt((float)($deltaX * $deltaX + $deltaY * $deltaY));
                if ($distance > 6.0) {
                    continue;
                }
                $alpha = max(0.0, min(1.0, 6.5 - $distance));
                $target = imagecolorat($canvas, $x, $y);
                $targetRed = ($target >> 16) & 0xFF;
                $targetGreen = ($target >> 8) & 0xFF;
                $targetBlue = $target & 0xFF;
                $red = (int)($targetRed * (1.0 - $alpha) + 241.0 * $alpha);
                $green = (int)($targetGreen * (1.0 - $alpha) + 90.0 * $alpha);
                $blue = (int)($targetBlue * (1.0 - $alpha) + 59.0 * $alpha);
                imagesetpixel($canvas, $x, $y, ($red << 16) | ($green << 8) | $blue);
            }
        }

        self::drawText(
            $canvas,
            $muted,
            'toonamora.my.id',
            22.0,
            100.0,
            self::HEIGHT - 56.0,
            0.0
        );
    }

    private static function roundedCornerAlpha(
        float $px,
        float $py,
        float $width,
        float $height,
        float $radius
    ): int {
        $corner = ($px < $radius || $px > $width - $radius)
            && ($py < $radius || $py > $height - $radius);
        if (!$corner) {
            return 255;
        }
        $centerX = $px < $radius ? $radius : $width - $radius;
        $centerY = $py < $radius ? $radius : $height - $radius;
        $deltaX = $px - $centerX;
        $deltaY = $py - $centerY;
        $distance = sqrt($deltaX * $deltaX + $deltaY * $deltaY);
        $value = max(0.0, min(1.0, $radius + 0.5 - $distance));
        return (int)($value * 255.0);
    }

    private static function textWidth(string $text, float $size): float
    {
        if ($text === '') {
            return 0.0;
        }
        $box = @imagettfbbox($size * 0.625, 0, self::FONT_FILE, $text);
        if (!is_array($box)) {
            return 0.0;
        }
        $minX = min($box[0], $box[2], $box[4], $box[6]);
        $maxX = max($box[0], $box[2], $box[4], $box[6]);
        return (float)($maxX - $minX);
    }

    private static function charAdvance(string $char, float $size): float
    {
        $with = self::textWidth('H' . $char . 'H', $size);
        $base = self::textWidth('HH', $size);
        return max(0.0, $with - $base);
    }

    /** @return array<int,string> */
    private static function wrapLines(string $text, float $size, float $maxWidth): array
    {
        $lines = [];
        $current = '';
        $words = preg_split('/\s+/u', trim($text), -1, PREG_SPLIT_NO_EMPTY);
        if (!is_array($words)) {
            $words = [];
        }
        foreach ($words as $word) {
            $candidate = $current === '' ? $word : $current . ' ' . $word;
            if ($current === '' && self::textWidth($word, $size) > $maxWidth) {
                $chunk = '';
                foreach (mb_str_split($word, 1, 'UTF-8') as $char) {
                    $test = $chunk . $char;
                    if ($chunk !== '' && self::textWidth($test, $size) > $maxWidth) {
                        $lines[] = $chunk;
                        $chunk = '';
                    }
                    $chunk .= $char;
                }
                $current = $chunk;
            } elseif (self::textWidth($candidate, $size) <= $maxWidth) {
                $current = $candidate;
            } else {
                $lines[] = $current;
                $current = $word;
            }
        }
        if ($current !== '') {
            $lines[] = $current;
        }
        if ($lines === []) {
            $lines[] = '';
        }
        return $lines;
    }

    /** @return array{0:float,1:array<int,string>} */
    private static function fitTitle(string $text, float $maxWidth): array
    {
        foreach ([62.0, 58.0, 54.0, 50.0, 46.0] as $size) {
            $lines = self::wrapLines($text, $size, $maxWidth);
            if (count($lines) <= 2) {
                return [$size, $lines];
            }
        }
        foreach ([54.0, 50.0, 46.0] as $size) {
            $lines = self::wrapLines($text, $size, $maxWidth);
            if (count($lines) <= 3) {
                return [$size, $lines];
            }
        }
        $size = 46.0;
        $lines = array_slice(self::wrapLines($text, $size, $maxWidth), 0, 3);
        if ($lines !== []) {
            $lastIndex = count($lines) - 1;
            $last = $lines[$lastIndex];
            while ($last !== '' && self::textWidth($last . '…', $size) > $maxWidth) {
                $last = mb_substr($last, 0, -1, 'UTF-8');
            }
            $lines[$lastIndex] = $last . '…';
        }
        return [$size, $lines];
    }

    /** @return array{0:float,1:string} */
    private static function fitSubtitle(string $text, float $maxWidth): array
    {
        foreach ([34.0, 31.0, 28.0, 25.0] as $size) {
            if (self::textWidth($text, $size) <= $maxWidth) {
                return [$size, $text];
            }
        }
        $size = 25.0;
        $result = $text;
        while ($result !== '' && self::textWidth($result . '…', $size) > $maxWidth) {
            $result = mb_substr($result, 0, -1, 'UTF-8');
        }
        return [$size, $result . '…'];
    }

    /** @param \GdImage|resource $canvas */
    private static function drawText(
        $canvas,
        int $color,
        string $text,
        float $size,
        float $left,
        float $baseline,
        float $tracking
    ): void {
        $pointSize = $size * 0.625;
        if ($tracking == 0.0) {
            @imagettftext(
                $canvas,
                $pointSize,
                0,
                (int)round($left),
                (int)round($baseline),
                $color,
                self::FONT_FILE,
                $text
            );
            return;
        }
        $caret = $left;
        foreach (mb_str_split($text, 1, 'UTF-8') as $char) {
            if ($char !== ' ') {
                @imagettftext(
                    $canvas,
                    $pointSize,
                    0,
                    (int)round($caret),
                    (int)round($baseline),
                    $color,
                    self::FONT_FILE,
                    $char
                );
            }
            $caret += self::charAdvance($char, $size) + $tracking;
        }
    }
}
