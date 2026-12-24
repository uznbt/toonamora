<?php
declare(strict_types=1);

final class Pdf
{
    /** @param array<int,string> $images */
    public static function buildFromImages(array $images): string
    {
        $pages = [];
        foreach ($images as $bytes) {
            $page = self::prepareImage($bytes);
            if ($page !== null) {
                $pages[] = $page;
            }
        }
        return self::buildFromJpegPages($pages);
    }

    /** @return array{jpeg:string,width:int,height:int}|null */
    public static function prepareImage(string $bytes): ?array
    {
        if ($bytes === '') {
            return null;
        }
        if (function_exists('imagecreatefromstring')) {
            $image = @imagecreatefromstring($bytes);
            if ($image === false) {
                return null;
            }
            try {
                $width = imagesx($image);
                $height = imagesy($image);
                if ($width <= 0 || $height <= 0) {
                    return null;
                }
                if ($width > 1600) {
                    $scale = 1600.0 / (float)$width;
                    $newWidth = 1600;
                    $newHeight = max(1, (int)((float)$height * $scale));
                    $canvas = imagecreatetruecolor($newWidth, $newHeight);
                    if ($canvas === false) {
                        return null;
                    }
                    imagecopyresampled($canvas, $image, 0, 0, 0, 0, $newWidth, $newHeight, $width, $height);
                    imagedestroy($image);
                    $image = $canvas;
                    $width = $newWidth;
                    $height = $newHeight;
                } else {
                    imagepalettetotruecolor($image);
                }
                ob_start();
                $ok = imagejpeg($image, null, 82);
                $jpeg = ob_get_clean();
                imagedestroy($image);
                if (!$ok || !is_string($jpeg) || $jpeg === '') {
                    return null;
                }
                return ['jpeg' => $jpeg, 'width' => $width, 'height' => $height];
            } catch (Throwable) {
                @imagedestroy($image);
                if (ob_get_level() > 0) {
                    @ob_end_clean();
                }
                return null;
            }
        }
        if (class_exists('Imagick')) {
            try {
                $imagick = new Imagick();
                $imagick->readImageBlob($bytes);
                $imagick->setIteratorIndex(0);
                if ($imagick->getImageWidth() > 1600) {
                    $imagick->resizeImage(1600, 0, Imagick::FILTER_LANCZOS, 1);
                }
                $imagick->setImageBackgroundColor('white');
                $imagick->setImageFormat('jpeg');
                $imagick->setImageCompressionQuality(82);
                $width = $imagick->getImageWidth();
                $height = $imagick->getImageHeight();
                $jpeg = $imagick->getImageBlob();
                $imagick->clear();
                $imagick->destroy();
                return $jpeg === '' ? null : ['jpeg' => $jpeg, 'width' => $width, 'height' => $height];
            } catch (Throwable) {
                return null;
            }
        }
        return null;
    }

    /** @param array<int,array{jpeg:string,width:int,height:int}> $pages */
    public static function buildFromJpegPages(array $pages): string
    {
        if ($pages === []) {
            throw new RuntimeException('No valid images could be downloaded');
        }
        $pageCount = count($pages);
        $totalObjects = 2 + $pageCount * 3;
        $out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        $offsets = array_fill(0, $totalObjects + 1, 0);

        $begin = static function (int $id) use (&$out, &$offsets): void {
            $offsets[$id] = strlen($out);
            $out .= $id . " 0 obj\n";
        };
        $end = static function () use (&$out): void {
            $out .= "endobj\n";
        };

        $begin(1);
        $out .= "<< /Type /Catalog /Pages 2 0 R >>\n";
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
            $pageWidth = 595.0;
            $ratio = (float)$page['height'] / max(1, (int)$page['width']);
            $pageHeight = max(100.0, min(12000.0, $pageWidth * $ratio));
            $pageWidthText = number_format($pageWidth, 2, '.', '');
            $pageHeightText = number_format($pageHeight, 2, '.', '');

            $begin($pageId);
            $out .= '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' . $pageWidthText . ' '
                . $pageHeightText . '] /Resources << /XObject << /Im0 ' . $imageId
                . ' 0 R >> >> /Contents ' . $contentId . " 0 R >>\n";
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

        $xrefPosition = strlen($out);
        $out .= 'xref' . "\n" . '0 ' . ($totalObjects + 1) . "\n";
        $out .= "0000000000 65535 f \n";
        for ($id = 1; $id <= $totalObjects; $id++) {
            $out .= sprintf("%010d 00000 n \n", $offsets[$id]);
        }
        $out .= "trailer\n<< /Size " . ($totalObjects + 1) . " /Root 1 0 R >>\nstartxref\n"
            . $xrefPosition . "\n%%EOF\n";
        return $out;
    }
}
