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

$searchQueries = new ReflectionMethod(Mal::class, 'searchQueries');
$searchQueries->setAccessible(true);

$long = 'Global Superpowers: Awakening the Zixiao Divine Thunder at the Beginning';
$queries = $searchQueries->invoke(null, [$long]);
check(count($queries) === 1, 'judul panjang menghasilkan satu kueri');
check(strlen($queries[0]) <= 64, 'kueri judul panjang maksimal 64 byte');
check(str_starts_with($long, $queries[0]), 'kueri tetap awalan judul asli');
check(!str_ends_with($queries[0], ' '), 'kueri tidak berakhir spasi');

$exact = str_repeat('a', 64);
check($searchQueries->invoke(null, [$exact]) === [$exact], 'judul 64 byte tidak dipotong');

$unicode = '日本語のとても長いタイトル' . str_repeat('あ', 40);
$queries = $searchQueries->invoke(null, [$unicode]);
check(count($queries) === 1, 'judul UTF-8 panjang menghasilkan satu kueri');
check(strlen($queries[0]) <= 64, 'kueri UTF-8 maksimal 64 byte');
check(preg_match('//u', $queries[0]) === 1, 'kueri UTF-8 tidak memotong karakter');

$singleWord = str_repeat('x', 100);
$queries = $searchQueries->invoke(null, [$singleWord]);
check(count($queries) === 1 && strlen($queries[0]) === 64, 'kata tunggal panjang dipotong 64 byte');

check($searchQueries->invoke(null, ['   ']) === [], 'judul kosong dilewati');
check(
    $searchQueries->invoke(null, ['Solo Leveling', '  solo   leveling  ']) === ['Solo Leveling'],
    'alias yang sama setelah normalisasi tidak diduplikasi'
);

echo "OK: tes kueri pencarian MyAnimeList lulus\n";
