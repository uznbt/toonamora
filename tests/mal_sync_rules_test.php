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

$normalizeSyncItems = new ReflectionMethod(Mal::class, 'normalizeSyncItems');
$normalizeSyncItems->setAccessible(true);

$groups = $normalizeSyncItems->invoke(null, [
    ['slug' => 'judul-a', 'max_read' => 0, 'bookmarked' => true],
    ['slug' => 'judul-a', 'max_read' => 4, 'bookmarked' => false],
    ['slug' => 'judul-b', 'max_read' => 0, 'bookmarked' => false],
]);
check(count($groups) === 1, 'judul bookmark tanpa progres tetap diikutkan dan judul kosong dilewati');
check($groups[0]['max_read'] === 4, 'progres maksimum dipakai saat slug sama');
check($groups[0]['bookmarked'] === true, 'status bookmark digabung OR');

$chooseBestMatch = new ReflectionMethod(Mal::class, 'chooseBestMatch');
$chooseBestMatch->setAccessible(true);

$source = ['Judul Sama'];
$candidates = [
    [
        'id' => 1,
        'title' => 'Judul Sama',
        'media_type' => 'manhwa',
        'num_chapters' => 50,
        'authors' => [['first_name' => 'Budi', 'last_name' => 'Santoso']],
    ],
    [
        'id' => 2,
        'title' => 'Judul Sama',
        'media_type' => 'manga',
        'num_chapters' => 60,
        'authors' => [['first_name' => 'Budi', 'last_name' => 'Santoso']],
    ],
];
$match = $chooseBestMatch->invoke(null, $source, $candidates, 'manhwa', ['Budi Santoso']);
check(is_array($match) && ($match['id'] ?? 0) === 1, 'tipe media menyaring kandidat yang tidak sesuai');

$mismatch = $chooseBestMatch->invoke(null, $source, [[
    'id' => 3,
    'title' => 'Judul Sama',
    'media_type' => 'manga',
    'authors' => [['first_name' => 'Orang', 'last_name' => 'Lain']],
]], 'manga', ['Budi Santoso']);
check($mismatch === null, 'author yang berbeda menolak kandidat');

$ambiguous = $chooseBestMatch->invoke(null, $source, [
    [
        'id' => 4,
        'title' => 'Judul Sama',
        'media_type' => 'manga',
        'authors' => [['first_name' => 'Budi', 'last_name' => 'Santoso']],
    ],
    [
        'id' => 5,
        'title' => 'Judul Sama',
        'media_type' => 'manga',
        'authors' => [['first_name' => 'Budi', 'last_name' => 'Santoso']],
    ],
], 'manga', ['Budi Santoso']);
check(!empty($ambiguous['ambiguous']), 'dua kandidat cocok ditandai ambigu');
check(count($ambiguous['candidates'] ?? []) === 2, 'kandidat ambigu dikembalikan untuk pilihan manual');

$authorPick = $chooseBestMatch->invoke(null, $source, [
    [
        'id' => 6,
        'title' => 'Judul Sama',
        'media_type' => 'manga',
        'authors' => [['first_name' => 'Orang', 'last_name' => 'Lain']],
    ],
    [
        'id' => 7,
        'title' => 'Judul Sama',
        'media_type' => 'manga',
        'authors' => [['first_name' => 'Budi', 'last_name' => 'Santoso']],
    ],
], 'manga', ['Budi Santoso']);
check(is_array($authorPick) && ($authorPick['id'] ?? 0) === 7, 'author cocok memenangkan judul yang sama');

$normalizeMappingRow = new ReflectionMethod(MalStore::class, 'normalizeMappingRow');
$normalizeMappingRow->setAccessible(true);
$row = $normalizeMappingRow->invoke(null, [
    'slug' => 'judul-a',
    'mal_manga_id' => 0,
    'mal_title' => 'unmatched:v2',
    'mapping_status' => '',
    'candidates_json' => json_encode([['id' => 10, 'title' => 'Kandidat']]),
]);
check(($row['mapping_status'] ?? '') === 'unmatched', 'baris negatif lama dikenali sebagai unmatched');
check(count($row['candidates'] ?? []) === 1, 'kandidat JSON diurai kembali');

$chapterKeys = new ReflectionMethod(Mal::class, 'chapterKeysForProgress');
$chapterKeys->setAccessible(true);
$keys = $chapterKeys->invoke(null, [
    'chapters' => [
        ['url' => 'https://contoh.test/judul/chapter-1', 'num' => 1],
        ['url' => 'https://contoh.test/judul/chapter-2', 'num' => 2],
        ['url' => 'https://contoh.test/judul/chapter-3', 'num' => 3],
    ],
], 2);
check($keys === ['chapter-1', 'chapter-2'], 'kunci chapter impor mengikuti target progres');

$importedTarget = new ReflectionMethod(Mal::class, 'importedTargetProgress');
$importedTarget->setAccessible(true);
$target = $importedTarget->invoke(null, 'completed', 0, 0, [
    'chapters' => [['url' => 'a/1'], ['url' => 'a/2'], ['url' => 'a/3']],
]);
check($target === 3, 'status completed MAL tanpa num_chapters memakai jumlah chapter lokal');

check(Mal::normalizeScore(0) === 0, 'rating 0 valid untuk menghapus rating');
check(Mal::normalizeScore(10) === 10, 'rating 10 valid');
check(Mal::normalizeScore('7') === 7, 'rating string angka diterima');
check(Mal::normalizeScore(11) === null, 'rating di atas 10 ditolak');
check(Mal::normalizeScore(-1) === null, 'rating negatif ditolak');
check(Mal::normalizeScore('7.5') === null, 'rating desimal ditolak');
check(Mal::normalizeScore(true) === null, 'boolean bukan rating valid');

echo "OK: tes aturan sinkronisasi MyAnimeList lulus\n";
