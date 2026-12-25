<?php
declare(strict_types=1);

final class Pdf
{
    private const MAX_IMAGE_WIDTH = 1600;
    private const JPEG_QUALITY = 90;
    private const PAGE_WIDTH_PT = 595.0;
    // Batas tinggi halaman agar strip webtoon/manhua tidak menjadi satu
    // halaman ekstrem. Halaman yang lebih tinggi dipotong di celah putih.
    private const MAX_PAGE_ASPECT = 2.75;
    private const MIN_SPLIT_HEIGHT_RATIO = 0.5;
    private const MAX_CANVAS_PIXELS = 32_000_000;

    /** @param array<int,string> $images */
    public static function buildFromImages(array $images, string $title = ''): string
    {
        $groups = [];
        foreach ($images as $bytes) {
            if (is_string($bytes) && $bytes !== '') {
                $groups[] = [$bytes];
            }
        }
        return self::buildFromGroups($groups, $title);
    }

    /**
     * Setiap grup berisi potongan vertikal dari satu halaman logis
     * (misalnya 2_part1.webp + 2_part2.webp).
     *
     * @param array<int,array<int,string>> $groups
     */
    public static function buildFromGroups(array $groups, string $title = ''): string
    {
        $pages = [];
        foreach ($groups as $parts) {
            $image = self::composeGroup(is_array($parts) ? $parts : []);
            if ($image === null) {
                continue;
            }
            try {
                foreach (self::splitPage($image) as $segment) {
                    $prepared = self::encodePage($image, (int)$segment['top'], (int)$segment['height']);
                    if ($prepared !== null) {
                        $pages[] = $prepared;
                    }
                }
            } finally {
                imagedestroy($image);
            }
        }
        if ($pages === []) {
            throw new RuntimeException('No valid images could be downloaded');
        }
        return self::buildDocument($pages, $title);
    }

    /** @param array<int,string> $parts */
    private static function composeGroup(array $parts): ?GdImage
    {
        $decoded = [];
        $width = 0;
        $height = 0;
        try {
            foreach ($parts as $bytes) {
                if (!is_string($bytes) || $bytes === '') {
                    continue;
                }
                // Cek dimensi dulu: berkas kecil bisa mengembang jadi ratusan MB di memori.
                $size = @getimagesizefromstring($bytes);
                if ($size !== false && $size[0] * $size[1] > 40_000_000) {
                    continue;
                }
                $image = @imagecreatefromstring($bytes);
                if ($image === false) {
                    continue;
                }
                $partWidth = imagesx($image);
                $partHeight = imagesy($image);
                if ($partWidth <= 0 || $partHeight <= 0) {
                    imagedestroy($image);
                    continue;
                }
                if (!imageistruecolor($image)) {
                    imagepalettetotruecolor($image);
                }
                $decoded[] = [$image, $partWidth, $partHeight];
                $width = max($width, $partWidth);
                $height += $partHeight;
            }
            if ($decoded === [] || $width <= 0 || $height <= 0) {
                return null;
            }
            if ($width * $height > self::MAX_CANVAS_PIXELS) {
                return null;
            }
            if (count($decoded) === 1) {
                $single = $decoded[0][0];
                $decoded = [];
                return $single;
            }
            $canvas = imagecreatetruecolor($width, $height);
            if ($canvas === false) {
                return null;
            }
            imagealphablending($canvas, true);
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $white);
            $offsetY = 0;
            foreach ($decoded as [$part, $partWidth, $partHeight]) {
                $offsetX = intdiv($width - $partWidth, 2);
                imagecopy($canvas, $part, $offsetX, $offsetY, 0, 0, $partWidth, $partHeight);
                $offsetY += $partHeight;
            }
            return $canvas;
        } catch (Throwable) {
            return null;
        } finally {
            foreach ($decoded as [$part]) {
                if ($part instanceof GdImage) {
                    imagedestroy($part);
                }
            }
        }
    }

    /** @return array<int,array{top:int,height:int}> */
    private static function splitPage(GdImage $image): array
    {
        $width = imagesx($image);
        $height = imagesy($image);
        if ($width <= 0 || $height <= 0) {
            return [];
        }
        $maxPageHeight = (float)$width * self::MAX_PAGE_ASPECT;
        $pageCount = (int)ceil((float)$height / max(1.0, $maxPageHeight));
        if ($pageCount <= 1) {
            return [['top' => 0, 'height' => $height]];
        }

        $bands = self::whiteBands($image);
        $cuts = [];
        $previousCut = 0;
        $minSegment = max(180, (int)round((float)$width * self::MIN_SPLIT_HEIGHT_RATIO));
        $average = (float)$height / (float)$pageCount;
        $window = max(80.0, $average * 0.28);

        for ($index = 1; $index < $pageCount; $index++) {
            $target = (float)$height * (float)$index / (float)$pageCount;
            $remaining = $pageCount - $index;
            $minY = $previousCut + $minSegment;
            $maxY = $height - ($remaining * $minSegment);
            if ($maxY <= $minY) {
                $cut = (int)round($target);
            } else {
                $low = max((float)$minY, $target - $window);
                $high = min((float)$maxY, $target + $window);
                $best = null;
                $bestDistance = INF;
                foreach ($bands as [$bandStart, $bandEnd]) {
                    $center = ($bandStart + $bandEnd) / 2.0;
                    if ($center < $low || $center > $high) {
                        continue;
                    }
                    $distance = abs($center - $target);
                    if ($distance < $bestDistance) {
                        $bestDistance = $distance;
                        $best = (int)round($center);
                    }
                }
                if ($best === null) {
                    $cut = (int)round(min((float)$maxY, max((float)$minY, $target)));
                } else {
                    $cut = $best;
                }
            }
            $cut = max($previousCut + 1, min($height - 1, $cut));
            if ($remaining > 0) {
                $minRemaining = $minSegment * $remaining;
                if ($height - $cut < $minRemaining) {
                    $cut = max($previousCut + 1, $height - $minRemaining);
                }
            }
            $cuts[] = $cut;
            $previousCut = $cut;
        }

        $segments = [];
        $top = 0;
        foreach ($cuts as $cut) {
            if ($cut > $top) {
                $segments[] = ['top' => $top, 'height' => $cut - $top];
            }
            $top = $cut;
        }
        if ($top < $height) {
            $segments[] = ['top' => $top, 'height' => $height - $top];
        }
        if ($segments === []) {
            $segments[] = ['top' => 0, 'height' => $height];
        }
        return $segments;
    }

    /** @return array<int,array{0:int,1:int}> */
    private static function whiteBands(GdImage $image): array
    {
        $width = imagesx($image);
        $height = imagesy($image);
        if ($width <= 0 || $height <= 0) {
            return [];
        }
        $probeWidth = min(192, $width);
        $probeHeight = max(1, (int)round((float)$height * (float)$probeWidth / (float)$width));
        if ($probeHeight > 1600) {
            $probeHeight = 1600;
        }
        $probe = imagecreatetruecolor($probeWidth, $probeHeight);
        if ($probe === false) {
            return [];
        }
        $bands = [];
        try {
            imagealphablending($probe, true);
            imagecopyresampled($probe, $image, 0, 0, 0, 0, $probeWidth, $probeHeight, $width, $height);
            $needed = (int)ceil((float)$probeWidth * 0.985);
            $inBand = false;
            $bandStart = 0;
            for ($y = 0; $y < $probeHeight; $y++) {
                $whiteCount = 0;
                for ($x = 0; $x < $probeWidth; $x++) {
                    $rgb = imagecolorat($probe, $x, $y);
                    $red = ($rgb >> 16) & 0xFF;
                    $green = ($rgb >> 8) & 0xFF;
                    $blue = $rgb & 0xFF;
                    if ($red >= 242 && $green >= 242 && $blue >= 242) {
                        $whiteCount++;
                    }
                }
                $isWhite = $whiteCount >= $needed;
                if ($isWhite && !$inBand) {
                    $inBand = true;
                    $bandStart = $y;
                } elseif (!$isWhite && $inBand) {
                    $inBand = false;
                    $bands[] = [$bandStart, $y - 1];
                }
            }
            if ($inBand) {
                $bands[] = [$bandStart, $probeHeight - 1];
            }
        } catch (Throwable) {
            return [];
        } finally {
            imagedestroy($probe);
        }

        $scaleY = (float)$height / (float)$probeHeight;
        $out = [];
        foreach ($bands as [$start, $end]) {
            $origStart = (int)floor((float)$start * $scaleY);
            $origEnd = (int)ceil((float)($end + 1) * $scaleY) - 1;
            if ($origEnd < $origStart) {
                continue;
            }
            $origEnd = min($height - 1, $origEnd);
            if (($origEnd - $origStart + 1) < 4) {
                continue;
            }
            $out[] = [$origStart, $origEnd];
        }
        return $out;
    }

    /** @return array{jpeg:string,width:int,height:int}|null */
    private static function encodePage(GdImage $image, int $top, int $height): ?array
    {
        $sourceWidth = imagesx($image);
        $sourceHeight = imagesy($image);
        if ($sourceWidth <= 0 || $height <= 0 || $top < 0 || $top + $height > $sourceHeight) {
            return null;
        }
        $targetWidth = min($sourceWidth, self::MAX_IMAGE_WIDTH);
        $targetHeight = $targetWidth === $sourceWidth
            ? $height
            : max(1, (int)round((float)$height * ((float)$targetWidth / (float)$sourceWidth)));
        $canvas = imagecreatetruecolor($targetWidth, $targetHeight);
        if ($canvas === false) {
            return null;
        }
        $ok = false;
        $jpeg = '';
        try {
            imagealphablending($canvas, true);
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $white);
            if ($targetWidth === $sourceWidth && $targetHeight === $height) {
                imagecopy($canvas, $image, 0, 0, 0, $top, $sourceWidth, $height);
            } else {
                imagecopyresampled(
                    $canvas,
                    $image,
                    0,
                    0,
                    0,
                    $top,
                    $targetWidth,
                    $targetHeight,
                    $sourceWidth,
                    $height
                );
            }
            ob_start();
            $ok = imagejpeg($canvas, null, self::JPEG_QUALITY);
            $jpeg = (string)ob_get_clean();
        } catch (Throwable) {
            if (ob_get_level() > 0) {
                @ob_end_clean();
            }
            return null;
        } finally {
            imagedestroy($canvas);
        }
        if (!$ok || $jpeg === '') {
            return null;
        }
        return ['jpeg' => $jpeg, 'width' => $targetWidth, 'height' => $targetHeight];
    }

    /** @param array<int,array{jpeg:string,width:int,height:int}> $pages */
    private static function buildDocument(array $pages, string $title): string
    {
        if ($pages === []) {
            throw new RuntimeException('No valid images could be downloaded');
        }
        $pageCount = count($pages);
        $outlineRootId = 3 + $pageCount * 3;
        $outlineItemId = $outlineRootId + 1;
        $infoId = $outlineRootId + 2;
        $totalObjects = $infoId;
        $out = "%PDF-1.7\n%\xE2\xE3\xCF\xD3\n";
        $offsets = array_fill(0, $totalObjects + 1, 0);

        $begin = static function (int $id) use (&$out, &$offsets): void {
            $offsets[$id] = strlen($out);
            $out .= $id . " 0 obj\n";
        };
        $end = static function () use (&$out): void {
            $out .= "endobj\n";
        };

        $begin(1);
        $out .= '<< /Type /Catalog /Pages 2 0 R /Outlines ' . $outlineRootId
            . ' 0 R /PageLayout /OneColumn /ViewerPreferences << /DisplayDocTitle true >> >>' . "\n";
        $end();

        $begin(2);
        $kids = [];
        for ($index = 0; $index < $pageCount; $index++) {
            $kids[] = (3 + $index * 3) . ' 0 R';
        }
        $out .= '<< /Type /Pages /Kids [' . implode(' ', $kids) . '] /Count ' . $pageCount . " >>\n";
        $end();

        foreach ($pages as $index => $page) {
            $pageId = 3 + $index * 3;
            $contentId = $pageId + 1;
            $imageId = $pageId + 2;
            $pageWidth = self::PAGE_WIDTH_PT;
            $ratio = (float)$page['height'] / max(1, (int)$page['width']);
            $pageHeight = max(1.0, min(12000.0, $pageWidth * $ratio));
            $pageWidthText = number_format($pageWidth, 2, '.', '');
            $pageHeightText = number_format($pageHeight, 2, '.', '');

            $begin($pageId);
            $out .= '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' . $pageWidthText . ' '
                . $pageHeightText . '] /Resources << /ProcSet [/PDF /ImageC] /XObject << /Im0 '
                . $imageId . ' 0 R >> >> /Contents ' . $contentId . " 0 R >>\n";
            $end();

            $content = "q\n" . $pageWidthText . ' 0 0 ' . $pageHeightText . " 0 0 cm\n/Im0 Do\nQ\n";
            $begin($contentId);
            $out .= '<< /Length ' . strlen($content) . " >>\nstream\n";
            $out .= $content;
            $out .= "endstream\n";
            $end();

            $jpeg = (string)$page['jpeg'];
            $begin($imageId);
            $out .= '<< /Type /XObject /Subtype /Image /Width ' . (int)$page['width']
                . ' /Height ' . (int)$page['height']
                . ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '
                . strlen($jpeg) . " >>\nstream\n";
            $out .= $jpeg;
            $out .= "\nendstream\n";
            $end();
        }

        $bookmarkTitle = self::pdfString(trim($title) !== '' ? trim($title) : 'Chapter');
        $begin($outlineRootId);
        $out .= '<< /Type /Outlines /First ' . $outlineItemId . ' 0 R /Last ' . $outlineItemId
            . " 0 R /Count 1 >>\n";
        $end();

        $begin($outlineItemId);
        $out .= '<< /Title ' . $bookmarkTitle . ' /Parent ' . $outlineRootId
            . ' 0 R /Dest [3 0 R /Fit] >>' . "\n";
        $end();

        $begin($infoId);
        $out .= '<< /Title ' . $bookmarkTitle
            . ' /Creator (ToonAmora) /Producer (ToonAmora PHP PDF)'
            . ' /CreationDate (D:' . gmdate('YmdHis') . 'Z) >>' . "\n";
        $end();

        $xrefPosition = strlen($out);
        $out .= 'xref' . "\n" . '0 ' . ($totalObjects + 1) . "\n";
        $out .= "0000000000 65535 f \n";
        for ($id = 1; $id <= $totalObjects; $id++) {
            $out .= sprintf("%010d 00000 n \n", $offsets[$id]);
        }
        $out .= 'trailer' . "\n<< /Size " . ($totalObjects + 1) . ' /Root 1 0 R /Info '
            . $infoId . " 0 R >>\nstartxref\n" . $xrefPosition . "\n%%EOF\n";
        return $out;
    }

    private static function pdfString(string $text): string
    {
        $text = str_replace(["\r\n", "\r", "\n"], ' ', $text);
        if (preg_match('/[^\x20-\x7E]/', $text)) {
            $utf16 = function_exists('mb_convert_encoding')
                ? mb_convert_encoding($text, 'UTF-16BE', 'UTF-8')
                : $text;
            return '<FEFF' . strtoupper(bin2hex((string)$utf16)) . '>';
        }
        return '(' . str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $text) . ')';
    }
}
