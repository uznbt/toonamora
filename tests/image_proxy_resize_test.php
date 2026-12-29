<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require_once dirname(__DIR__) . '/php-web/app/bootstrap.php';

function check(bool $condition, string $message): void
{
    if (!$condition) {
        fwrite(STDERR, "GAGAL: {$message}\n");
        exit(1);
    }
}

$requestedWidth = new ReflectionMethod(ImageProxy::class, 'requestedWidth');
$requestedWidth->setAccessible(true);
check($requestedWidth->invoke(null, '320') === 320, 'lebar 320 diterima');
check($requestedWidth->invoke(null, ' 1200 ') === 1200, 'spasi dipangkas');
check($requestedWidth->invoke(null, '321') === null, 'lebar di luar daftar diabaikan');
check($requestedWidth->invoke(null, '0') === null, 'lebar nol diabaikan');
check($requestedWidth->invoke(null, '-320') === null, 'lebar negatif diabaikan');
check($requestedWidth->invoke(null, '') === null, 'lebar kosong diabaikan');

$resize = new ReflectionMethod(ImageProxy::class, 'resizeToWebp');
$resize->setAccessible(true);
check(function_exists('imagewebp') && function_exists('imagecreatefromstring'), 'GD WebP tersedia');

$source = imagecreatetruecolor(800, 400);
imagealphablending($source, false);
imagesavealpha($source, true);
$transparent = imagecolorallocatealpha($source, 0, 0, 0, 127);
imagefilledrectangle($source, 0, 0, 799, 399, $transparent);
$red = imagecolorallocatealpha($source, 255, 0, 0, 0);
imagefilledrectangle($source, 200, 100, 599, 299, $red);
ob_start();
imagepng($source);
$png = (string)ob_get_clean();
imagedestroy($source);

$webp = $resize->invoke(null, $png, 'image/png', 320);
check(is_string($webp) && $webp !== '', 'resize PNG menghasilkan WebP');
check(ImageCache::detectMime((string)$webp) === 'image/webp', 'magic bytes WebP valid');
$info = getimagesizefromstring((string)$webp);
check(is_array($info) && $info[0] === 320 && $info[1] === 160, 'dimensi proporsional');
$decoded = imagecreatefromstring((string)$webp);
check($decoded !== false, 'WebP hasil bisa dibaca ulang');
$corner = imagecolorsforindex($decoded, imagecolorat($decoded, 0, 0));
check($corner['alpha'] >= 120, 'transparansi dipertahankan');
$center = imagecolorsforindex($decoded, imagecolorat($decoded, 160, 80));
check($center['red'] > 200 && $center['alpha'] < 20, 'area opaque dipertahankan');
imagedestroy($decoded);

check($resize->invoke(null, $png, 'image/png', 800) === null, 'lebar >= sumber tidak di-upscale');
check($resize->invoke(null, $png, 'image/png', 1200) === null, 'lebar lebih besar dari sumber dilewati');
check($resize->invoke(null, $png, 'image/gif', 160) === null, 'GIF dilewati agar animasi aman');
check($resize->invoke(null, 'bukan gambar', 'image/png', 160) === null, 'byte rusak ditolak');

$url = 'https://image.komiku.to/pub/contoh/cover.webp';
check(ImageCache::pathFor($url) !== ImageCache::pathFor($url, 320), 'cache varian terpisah dari asli');
check(ImageCache::pathFor($url, 320) === ImageCache::pathFor($url, 320), 'key varian stabil');
check(ImageCache::pathFor($url, 320) !== ImageCache::pathFor($url, 480), 'key varian berbeda per lebar');

echo "OK: tes resize proxy gambar lulus\n";
