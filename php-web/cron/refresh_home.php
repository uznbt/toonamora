<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/app/bootstrap.php';

/**
 * Perkaya ulang cache beranda dari database (filter default tanpa blokir).
 *
 * @return array<string,mixed>
 */
function toonamora_cron_refresh_home(): array
{
    Config::load();
    if (!Db::catalogReady()) {
        throw new RuntimeException('Katalog belum siap; beranda belum bisa diperkaya.');
    }

    $counts = Catalog::catalogGenreCounts();
    if ($counts === []) {
        $counts = Catalog::readGenreCounts();
    }
    $sources = [
        'counts' => $counts,
        'db_genres' => Catalog::allDbGenres(),
    ];
    $filters = ['age' => 99, 'blocked' => []];

    $cached = Catalog::readHome();
    $fromCache = $cached !== null;
    if ($cached !== null) {
        $sections = is_array($cached[0] ?? null) ? $cached[0] : [];
    } else {
        $genreItems = Filters::genreIndexItems([], $sources, false);
        $sections = Catalog::fallbackHome($genreItems);
    }
    if ($sections === []) {
        $genreItems = Filters::genreIndexItems([], $sources, false);
        $sections = Catalog::fallbackHome($genreItems);
        $fromCache = false;
    }

    $filtered = Filters::filterHomeSections($sections, $filters, $sources, true);
    Catalog::writeHome($filtered);

    $mangas = 0;
    foreach ($filtered as $section) {
        if (!is_array($section)) {
            continue;
        }
        foreach (['mangas', 'mingguan', 'harian', 'total'] as $key) {
            if (isset($section[$key]) && is_array($section[$key])) {
                $mangas += count($section[$key]);
            }
        }
    }

    return [
        'ok' => true,
        'sections' => count($filtered),
        'mangas' => $mangas,
        'source' => $fromCache ? 'cache' : 'fallback',
    ];
}

if (PHP_SAPI === 'cli' && realpath((string)($argv[0] ?? '')) === __FILE__) {
    try {
        $result = toonamora_cron_refresh_home();
        echo json_encode($result, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Refresh beranda gagal: ' . $e->getMessage() . "\n");
        exit(1);
    }
}
