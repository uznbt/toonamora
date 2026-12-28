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

$apiBody = json_encode([
    'redirect' => null,
    'chapters' => [
        ['id' => 1, 'number' => 1, 'slug' => 'chapter-1', 'published_at' => '2026-12-17T08:36:36.000Z'],
        ['id' => 2, 'number' => 2.1, 'slug' => 'chapter-2.1', 'published_at' => '2026-12-17T08:36:07.000Z'],
        ['id' => 3, 'number' => 2.2, 'slug' => 'chapter-2.2', 'published_at' => '2026-12-17T08:35:55.000Z'],
    ],
    'total' => 3,
], JSON_UNESCAPED_SLASHES);

$apiChapters = Scrapers::parseKomikuChaptersApi((string)$apiBody, 'bestia-sanda-makoto');
check(count($apiChapters) === 3, 'API chapter count');
check($apiChapters[0]['num'] === 2.2, 'chapter desimal teratas');
check($apiChapters[0]['label'] === 'Chapter 2.2', 'label desimal');
check($apiChapters[0]['date'] === '17/12/2026', 'tanggal ISO ke DD/MM/YYYY');
check(
    $apiChapters[0]['url'] === 'https://komiku.to/bestia-sanda-makoto-chapter-2.2',
    'URL chapter dari slug'
);
check($apiChapters[2]['num'] === 1.0, 'angka bulat chapter');
check(Scrapers::parseKomikuChaptersApi('bukan json', 'judul') === [], 'JSON rusak');
check(Scrapers::parseKomikuChaptersApi('{"chapters":[]}', 'judul') === [], 'chapter kosong');

$merge = new ReflectionMethod(Scrapers::class, 'mergeKomikuChapters');
$merge->setAccessible(true);
$htmlChapters = [
    [
        'num' => 2.0,
        'url' => 'https://komiku.to/judul-chapter-2',
        'label' => 'Chapter 2',
        'date' => '17/12/2026',
    ],
    [
        'num' => 1.0,
        'url' => 'https://komiku.org/judul-chapter-1/',
        'label' => 'Chapter 1 HTML',
        'date' => '24/05/2025',
    ],
];
$apiPartial = [[
    'num' => 1.0,
    'url' => 'https://komiku.to/judul-chapter-1',
    'label' => 'Chapter 1',
    'date' => '',
]];
$merged = $merge->invoke(null, $apiPartial, $htmlChapters);
check(count($merged) === 2, 'merge dedupe dan union');
check($merged[0]['num'] === 2.0, 'merge urut menurun');
check($merged[1]['url'] === 'https://komiku.to/judul-chapter-1', 'field API diutamakan');
check($merged[1]['date'] === '24/05/2025', 'field HTML jadi fallback');

$detail = [
    'title' => 'Judul',
    'cover' => 'https://image.komiku.to/cover.webp',
    'desc' => 'Sinopsis',
    'genres' => ['Action'],
    'chapters' => $htmlChapters,
    'metadata' => ['_last_updated' => (string)time(), '_chapter_interval_days' => '7.00'],
    'source' => 'komiku',
];
check(Freshness::refreshDue($detail, time()), 'baris Komiku lama tanpa penanda harus due');
check(!Freshness::hasCompleteChapterList($detail), 'penanda chapter belum ada');
$detail['metadata']['_chapters_complete'] = 'true';
check(Freshness::hasCompleteChapterList($detail), 'penanda chapter terbaca');
check(!Freshness::refreshDue($detail, time()), 'baris bertanda tidak dipaksa refresh');

$external = $detail;
$external['source'] = 'cgbum';
$external['metadata'] = [];
check(Freshness::hasCompleteChapterList($external), 'source lain tidak butuh penanda');
$externalStale = $external;
$externalStale['metadata'] = [
    '_last_updated' => (string)(time() - 2 * 86400),
    '_latest_chapter_at' => (string)(time() - 5 * 86400),
];
check(Freshness::refreshDue($externalStale, time()), 'source luar dicek ulang setelah sehari');
$externalFresh = $external;
$externalFresh['metadata'] = ['_last_updated' => (string)(time() - 3600)];
check(!Freshness::refreshDue($externalFresh, time()), 'source luar tidak dicek tiap request');

$newPage = 'https://img.komiku.to/pub/job-change-log/chapter-61/01MAY9GGGYFEWRHS4J76A0NRVA/1.webp';
check(Util::normalizeLegacyImageUrl($newPage) === $newPage, 'host gambar baru tidak dipindah');
check(
    Util::normalizeLegacyImageUrl('https://img.mangaku.top/pub/job-change-log/chapter-61/01MAY9GGGYFEWRHS4J76A0NRVA/1.webp') === $newPage,
    'URL pub lama dipulihkan ke host baru'
);
check(
    Util::normalizeLegacyImageUrl('https://img.komiku.org/upload5/manga/1/1.webp') === 'https://img.mangaku.top/upload5/manga/1/1.webp',
    'host gambar lama tetap dipindah ke mirror'
);
check(
    Util::normalizeLegacyImageUrl('https://img.komiku.to/upload5/manga/1/1.webp') === 'https://img.mangaku.top/upload5/manga/1/1.webp',
    'path upload5 tetap memakai host mirror'
);
check(
    Util::normalizeLegacyImageUrl('https://img.mangaku.top/upload5/manga/1/1.webp') === 'https://img.mangaku.top/upload5/manga/1/1.webp',
    'host mirror lama tetap dipertahankan'
);

$coverNeedsPoster = new ReflectionMethod(Catalog::class, 'coverNeedsCatalogPoster');
$coverNeedsPoster->setAccessible(true);
check(
    $coverNeedsPoster->invoke(null, 'https://thumbnail.komiku.to/new/img/a.jpg?resize=240,150') === true,
    'thumbnail feed landscape diganti poster katalog'
);
check(
    $coverNeedsPoster->invoke(
        null,
        '/api/proxy_image?url=' . rawurlencode('https://thumbnail.komiku.to/new/img/a.jpg?resize=450,235&quality=60')
    ) === true,
    'thumbnail landscape lewat proxy juga terdeteksi'
);
check(
    $coverNeedsPoster->invoke(
        null,
        '/api/proxy_image?url=' . rawurlencode('https://thumbnail.komiku.to/uploads/manga/x/manga_thumbnail-a.jpg?resize=240,280')
    ) === false,
    'thumbnail potret tetap dipertahankan'
);
check(
    $coverNeedsPoster->invoke(null, 'https://image.komiku.to/pub/x/cover.webp') === false,
    'poster katalog tidak perlu diganti'
);
check($coverNeedsPoster->invoke(null, '') === true, 'sampul kosong diisi poster katalog');

echo "OK: tes chapter Komiku PHP lulus\n";
