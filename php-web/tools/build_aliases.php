<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/app/bootstrap.php';
require_once __DIR__ . '/catalog_import_lib.php';

const TOONAMORA_ALIAS_STOPWORDS = [
    'the', 'and', 'for', 'with', 'from', 'yang', 'dan', 'untuk', 'dari', 'aku', 'you',
    'are', 'not', 'but', 'his', 'her', 'she', 'him', 'who', 'was', 'has', 'have',
    'this', 'that', 'all', 'one', 'two', 'new', 'baca', 'komik', 'manga', 'manhwa', 'manhua',
];

function toonamora_alias_norm_name(string $raw): string
{
    $text = mb_strtolower(trim($raw), 'UTF-8');
    $text = strtr($text, [
        '’' => "'", '‘' => "'", '“' => '"', '”' => '"', '–' => '-', '—' => '-', '&' => ' and ',
    ]);
    if (function_exists('iconv')) {
        $translit = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $text);
        if (is_string($translit) && $translit !== '') {
            $text = $translit;
        }
    }
    $text = preg_replace('/[^a-z0-9]+/', ' ', $text) ?? $text;
    $text = preg_replace('/\b(?:baca komik|baca manga|baca manhwa|baca manhua)\b/', ' ', $text) ?? $text;
    return trim(preg_replace('/\s+/', ' ', $text) ?? $text);
}

function toonamora_alias_compact(string $name): string
{
    return str_replace(' ', '', $name);
}

function toonamora_alias_slug_base(string $slug): string
{
    if (preg_match('/^cgbum~(.*)cgbum$/', $slug, $match) === 1) {
        return strtolower(trim($match[1]));
    }
    if (preg_match('/^wurmz~(?:manga|manhwa|manhua)\/(.+)$/', $slug, $match) === 1) {
        return strtolower(trim($match[1]));
    }
    if (str_starts_with($slug, 'wurmz~') || str_starts_with($slug, 'cgbum~')) {
        return '';
    }
    return strtolower(trim($slug));
}

/**
 * @param array<string,string> $metadata
 * @return array<int,string>
 */
function toonamora_alias_authors(array $metadata): array
{
    $raw = trim((string)($metadata['Author:'] ?? $metadata['Pengarang:'] ?? ''));
    if ($raw === '' || $raw === '-') {
        return [];
    }
    $authors = [];
    foreach (preg_split('/[|,;&\/]+/', $raw) ?: [] as $part) {
        $name = toonamora_alias_norm_name($part);
        if (strlen(toonamora_alias_compact($name)) >= 4) {
            $authors[toonamora_alias_compact($name)] = true;
        }
    }
    return array_map('strval', array_keys($authors));
}

/** @return array<int,string> */
function toonamora_alias_tokens(array $names): array
{
    $tokens = [];
    foreach (array_keys($names) as $name) {
        foreach (explode(' ', (string)$name) as $word) {
            if (strlen($word) >= 3 && !in_array($word, TOONAMORA_ALIAS_STOPWORDS, true)) {
                $tokens[$word] = true;
            }
        }
    }
    return array_map('strval', array_keys($tokens));
}

/**
 * @param array<int,array<string,mixed>> $items
 * @return array<int,string>
 */
function toonamora_alias_source_prio(array $items, array $group): array
{
    return $group;
}

/**
 * Normalisasi peta override manual dan simpan barisnya.
 *
 * @return array<string,array{canonical:string,source:string,updated_at:string}>
 */
function toonamora_alias_manual_seed(bool $enabled): array
{
    if (!$enabled) {
        return [];
    }
    $exists = false;
    try {
        $found = Db::value("SELECT 1 FROM web_manga_detail WHERE slug = 'job-change-log' LIMIT 1");
        $exists = $found !== null && $found !== false;
    } catch (Throwable) {
    }
    if (!$exists) {
        return [];
    }
    $now = gmdate('Y-m-d H:i:s');
    return [
        'job-change-log' => ['canonical' => 'job-change-log', 'source' => 'komiku', 'updated_at' => $now],
        'cgbum~job-change-logcgbum' => ['canonical' => 'job-change-log', 'source' => 'cgbum', 'updated_at' => $now],
        'wurmz~manhwa/log-ganti-pekerjaan' => ['canonical' => 'job-change-log', 'source' => 'wurmz', 'updated_at' => $now],
    ];
}

/**
 * Rebuild tabel alias kanonik dengan pencocokan konservatif.
 *
 * @param array{canonical?:string,aliases?:array<int,string>,seed?:bool,no_seed?:bool} $options
 * @return array<string,mixed>
 */
function toonamora_build_aliases(array $options = []): array
{
    Config::load();
    toonamora_import_ensure_schema();
    Aliases::resetCache();

    $now = gmdate('Y-m-d H:i:s');
    $manual = [];
    try {
        $rows = Db::all("SELECT alias_slug, canonical_slug, source, updated_at FROM web_manga_alias WHERE match_type = 'manual'");
        foreach ($rows as $row) {
            $alias = trim((string)($row['alias_slug'] ?? ''));
            $canonical = trim((string)($row['canonical_slug'] ?? ''));
            if ($alias === '' || $canonical === '') {
                continue;
            }
            $source = Aliases::normalizeSource((string)($row['source'] ?? ''));
            if ($source === '') {
                $source = Aliases::sourceFromSlug($alias);
            }
            $updated = trim((string)($row['updated_at'] ?? ''));
            $manual[$alias] = [
                'canonical' => $canonical,
                'source' => $source,
                'updated_at' => $updated !== '' ? $updated : $now,
            ];
        }
    } catch (Throwable) {
        $manual = [];
    }

    $overrideCanonical = trim((string)($options['canonical'] ?? ''));
    $overrideAliases = $options['aliases'] ?? [];
    if (is_string($overrideAliases)) {
        $overrideAliases = [$overrideAliases];
    }
    if ($overrideCanonical !== '' && is_array($overrideAliases) && $overrideAliases !== []) {
        $cleanAliases = [];
        foreach ($overrideAliases as $alias) {
            $alias = trim((string)$alias);
            if ($alias !== '') {
                $cleanAliases[] = $alias;
            }
        }
        if ($cleanAliases !== []) {
            $manual[$overrideCanonical] = [
                'canonical' => $overrideCanonical,
                'source' => $manual[$overrideCanonical]['source'] ?? Aliases::sourceFromSlug($overrideCanonical),
                'updated_at' => $now,
            ];
            foreach ($cleanAliases as $alias) {
                $manual[$alias] = [
                    'canonical' => $overrideCanonical,
                    'source' => Aliases::sourceFromSlug($alias),
                    'updated_at' => $now,
                ];
            }
        }
    }

    $seed = toonamora_alias_manual_seed(!($options['no_seed'] ?? false) && ($options['seed'] ?? true));
    foreach ($seed as $alias => $entry) {
        if (!isset($manual[$alias])) {
            $manual[$alias] = $entry;
        }
    }

    $rows = Db::all('SELECT slug, title, alt_title, metadata, manga_type, source FROM web_manga_detail');
    $items = [];
    $indexBySlug = [];
    foreach ($rows as $row) {
        $slug = (string)($row['slug'] ?? '');
        if ($slug === '') {
            continue;
        }
        $metadata = Models::parseMetadata((string)($row['metadata'] ?? ''));
        $metaType = Aliases::typeFromRow([
            'slug' => $slug,
            'metadata' => $metadata,
            'manga_type' => (string)($row['manga_type'] ?? ''),
        ]);
        $source = Aliases::normalizeSource((string)($row['source'] ?? ''));
        if ($source === '') {
            $source = Aliases::sourceFromSlug($slug);
        }
        $count = -1;
        if (isset($metadata['_chapter_count']) && is_numeric($metadata['_chapter_count'])) {
            $count = (int)$metadata['_chapter_count'];
        } else {
            $rawChapters = Db::value('SELECT chapters FROM web_manga_detail WHERE slug = ? LIMIT 1', [$slug]);
            $chapters = is_string($rawChapters) ? json_decode($rawChapters, true) : null;
            if (is_array($chapters)) {
                $count = count($chapters);
            }
        }
        $titleNorm = toonamora_alias_norm_name((string)($row['title'] ?? ''));
        $names = [];
        if ($titleNorm !== '') {
            $names[$titleNorm] = 'title';
        }
        $altRaw = trim((string)($row['alt_title'] ?? ''));
        if ($altRaw === '') {
            $altRaw = (string)($metadata['Judul Alternatif:'] ?? $metadata['Judul alternatif:'] ?? '');
        }
        foreach (preg_split('/[,|;]+|\s\/\s/', $altRaw) ?: [] as $alt) {
            $norm = toonamora_alias_norm_name($alt);
            if ($norm !== '' && strlen(toonamora_alias_compact($norm)) >= 3 && !isset($names[$norm])) {
                $names[$norm] = 'alt';
            }
        }
        $index = count($items);
        $items[] = [
            'slug' => $slug,
            'title' => (string)($row['title'] ?? ''),
            'source' => $source,
            'type' => $metaType,
            'count' => $count,
            'names' => $names,
            'title_norm' => $titleNorm,
            'tokens' => toonamora_alias_tokens($names),
            'authors' => toonamora_alias_authors($metadata),
            'slug_base' => toonamora_alias_slug_base($slug),
        ];
        $indexBySlug[$slug] = $index;
    }
    unset($rows);

    $n = count($items);
    $parent = range(0, max(0, $n - 1));
    if ($n === 0) {
        $parent = [];
    }
    $members = [];
    foreach ($parent as $i => $_) {
        $members[$i] = [$i];
    }
    $find = static function (int $x) use (&$parent): int {
        while ($parent[$x] !== $x) {
            $parent[$x] = $parent[$parent[$x]];
            $x = $parent[$x];
        }
        return $x;
    };
    $countsClose = static function (array $a, array $b): bool {
        if ($a['count'] < 0 || $b['count'] < 0) {
            return true;
        }
        $diff = abs($a['count'] - $b['count']);
        $max = max($a['count'], $b['count']);
        if ($max === 0) {
            return true;
        }
        return $diff <= max(4, (int)floor($max * 0.22));
    };
    $authorsOverlap = static function (array $a, array $b): bool {
        if ($a === [] || $b === []) {
            return true;
        }
        foreach ($a as $x) {
            foreach ($b as $y) {
                if ($x === $y) {
                    return true;
                }
                if (strlen($x) >= 5 && strlen($y) >= 5 && (str_contains($x, $y) || str_contains($y, $x))) {
                    return true;
                }
            }
        }
        return false;
    };
    $canUnion = static function (int $a, int $b) use (&$parent, &$members, $items, $find, $countsClose, $authorsOverlap): bool {
        $ra = $find($a);
        $rb = $find($b);
        if ($ra === $rb) {
            return false;
        }
        $srcA = [];
        foreach ($members[$ra] as $m) {
            $srcA[$items[$m]['source']] = true;
        }
        foreach ($members[$rb] as $m) {
            if (isset($srcA[$items[$m]['source']])) {
                return false;
            }
        }
        foreach ($members[$ra] as $x) {
            foreach ($members[$rb] as $y) {
                if ($items[$x]['type'] !== $items[$y]['type']) {
                    return false;
                }
                if (!$countsClose($items[$x], $items[$y])) {
                    return false;
                }
                if (!$authorsOverlap($items[$x]['authors'], $items[$y]['authors'])) {
                    return false;
                }
            }
        }
        return true;
    };
    $canUnionTitle = static function (int $a, int $b) use (&$parent, &$members, $items, $find, $countsClose): bool {
        $ra = $find($a);
        $rb = $find($b);
        if ($ra === $rb) {
            return false;
        }
        foreach ($members[$ra] as $x) {
            foreach ($members[$rb] as $y) {
                if (!$countsClose($items[$x], $items[$y])) {
                    return false;
                }
            }
        }
        return true;
    };
    $union = static function (int $a, int $b) use (&$parent, &$members, $find): void {
        $ra = $find($a);
        $rb = $find($b);
        if ($ra === $rb) {
            return;
        }
        $parent[$rb] = $ra;
        $members[$ra] = array_merge($members[$ra], $members[$rb]);
        unset($members[$rb]);
    };
    $forceUnion = static function (int $a, int $b) use (&$parent, &$members, $find): void {
        $ra = $find($a);
        $rb = $find($b);
        if ($ra === $rb) {
            return;
        }
        if (count($members[$ra]) < count($members[$rb])) {
            [$ra, $rb] = [$rb, $ra];
        }
        $parent[$rb] = $ra;
        $members[$ra] = array_merge($members[$ra], $members[$rb]);
        unset($members[$rb]);
    };

    $stats = [
        'exact_title' => 0,
        'exact_alt' => 0,
        'slug_base' => 0,
        'author_title' => 0,
        'manual_union' => 0,
        'exact_ambiguous' => 0,
        'title_slug' => 0,
    ];

    // 1. Nama persis (judul/alternatif). Judul identik boleh digabung walau
    // author/tipe/sumber sama selama jumlah chapter dekat; nama alternatif
    // tetap memakai aturan ketat.
    $nameIndex = [];
    foreach ($items as $i => $item) {
        foreach ($item['names'] as $name => $kind) {
            $nameIndex[$name][$i] = $kind;
        }
    }
    $edges = [];
    foreach ($nameIndex as $name => $index) {
        $name = (string)$name;
        if (count($index) < 2) {
            continue;
        }
        $bySource = [];
        foreach (array_keys($index) as $i) {
            $bySource[$items[$i]['source']][] = $i;
        }
        $ambiguous = false;
        foreach ($bySource as $list) {
            if (count($list) > 1) {
                $ambiguous = true;
                break;
            }
        }
        if ($ambiguous) {
            $stats['exact_ambiguous']++;
        }
        $list = array_keys($index);
        $total = count($list);
        for ($a = 0; $a < $total; $a++) {
            for ($b = $a + 1; $b < $total; $b++) {
                $ia = $list[$a];
                $ib = $list[$b];
                $ka = $index[$ia];
                $kb = $index[$ib];
                if ($ka === 'title' && $kb === 'title') {
                    $rank = 0;
                } elseif ($ka === 'title' || $kb === 'title') {
                    $rank = 1;
                } else {
                    $rank = 2;
                }
                if ($rank !== 0) {
                    if ($items[$ia]['source'] === $items[$ib]['source']) {
                        continue;
                    }
                    if ($items[$ia]['type'] !== $items[$ib]['type']) {
                        continue;
                    }
                }
                $edges[] = [$rank, strlen(toonamora_alias_compact($name)), $ia, $ib];
            }
        }
    }
    usort($edges, static fn(array $a, array $b): int => [$a[0], -$a[1]] <=> [$b[0], -$b[1]]);
    foreach ($edges as [$rank, , $ia, $ib]) {
        $can = $rank === 0 ? $canUnionTitle($ia, $ib) : $canUnion($ia, $ib);
        if ($can) {
            $union($ia, $ib);
            $stats[$rank === 0 ? 'exact_title' : 'exact_alt']++;
        }
    }
    unset($nameIndex, $edges);

    // 2. Slug base persis dan unik per sumber.
    $slugIndex = [];
    foreach ($items as $i => $item) {
        $base = $item['slug_base'];
        if ($base !== '' && strlen($base) >= 4) {
            $slugIndex[$base][$i] = true;
        }
    }
    foreach ($slugIndex as $base => $index) {
        if (count($index) < 2) {
            continue;
        }
        $list = array_keys($index);
        $bySource = [];
        foreach ($list as $i) {
            $bySource[$items[$i]['source']][] = $i;
        }
        $ambiguous = false;
        foreach ($bySource as $same) {
            if (count($same) > 1) {
                $ambiguous = true;
                break;
            }
        }
        if ($ambiguous) {
            continue;
        }
        $total = count($list);
        for ($a = 0; $a < $total; $a++) {
            for ($b = $a + 1; $b < $total; $b++) {
                $ia = $list[$a];
                $ib = $list[$b];
                if ($items[$ia]['source'] === $items[$ib]['source']) {
                    continue;
                }
                if ($items[$ia]['type'] !== $items[$ib]['type']) {
                    continue;
                }
                if ($canUnion($ia, $ib)) {
                    $union($ia, $ib);
                    $stats['slug_base']++;
                }
            }
        }
    }
    unset($slugIndex);

    // 3. Author sama + jumlah chapter persis + token judul mirip (>=0.8).
    $authorIndex = [];
    foreach ($items as $i => $item) {
        foreach ($item['authors'] as $author) {
            $authorIndex[$author][$i] = true;
        }
    }
    $pairs = [];
    foreach ($authorIndex as $author => $index) {
        if (count($index) < 2 || count($index) > 60) {
            continue;
        }
        $list = array_keys($index);
        $total = count($list);
        for ($a = 0; $a < $total; $a++) {
            for ($b = $a + 1; $b < $total; $b++) {
                $ia = $list[$a];
                $ib = $list[$b];
                if ($items[$ia]['source'] === $items[$ib]['source']) {
                    continue;
                }
                if ($items[$ia]['type'] !== $items[$ib]['type']) {
                    continue;
                }
                if ($items[$ia]['count'] < 0 || $items[$ia]['count'] !== $items[$ib]['count']) {
                    continue;
                }
                $inter = count(array_intersect($items[$ia]['tokens'], $items[$ib]['tokens']));
                if ($inter < 2) {
                    continue;
                }
                $all = array_unique(array_merge($items[$ia]['tokens'], $items[$ib]['tokens']));
                $unionCount = count($all);
                $jaccard = $unionCount > 0 ? $inter / $unionCount : 0.0;
                if ($jaccard < 0.8) {
                    continue;
                }
                $key = $ia < $ib ? $ia . ':' . $ib : $ib . ':' . $ia;
                if (!isset($pairs[$key]) || $pairs[$key][2] < $jaccard) {
                    $pairs[$key] = [$ia, $ib, $jaccard];
                }
            }
        }
    }
    uasort($pairs, static fn(array $a, array $b): int => $b[2] <=> $a[2]);
    foreach ($pairs as [$ia, $ib]) {
        if ($canUnion($ia, $ib)) {
            $union($ia, $ib);
            $stats['author_title']++;
        }
    }
    unset($pairs, $authorIndex);

    // 4. Override manual: paksa gabung bila kedua slug ada di katalog.
    $manualTerminal = [];
    foreach ($manual as $alias => $entry) {
        $target = $entry['canonical'];
        $seen = [$alias => true];
        for ($depth = 0; $depth < 4; $depth++) {
            if (!isset($manual[$target]) || $manual[$target]['canonical'] === $target) {
                break;
            }
            $next = $manual[$target]['canonical'];
            if (isset($seen[$next])) {
                break;
            }
            $seen[$next] = true;
            $target = $next;
        }
        $manualTerminal[$alias] = $target;
        if ($alias === $target) {
            continue;
        }
        if (isset($indexBySlug[$alias], $indexBySlug[$target])) {
            $forceUnion($indexBySlug[$alias], $indexBySlug[$target]);
            $stats['manual_union']++;
        }
    }

    // 5. Tentukan kanonik tiap grup.
    $groups = [];
    foreach ($items as $i => $_) {
        $groups[$find($i)][] = $i;
    }
    $votes = [];
    foreach ($manual as $alias => $entry) {
        $target = $manualTerminal[$alias] ?? $entry['canonical'];
        if (!isset($indexBySlug[$alias], $indexBySlug[$target])) {
            continue;
        }
        $ra = $find($indexBySlug[$alias]);
        $rt = $find($indexBySlug[$target]);
        if ($ra === $rt) {
            $votes[$ra][$target] = ($votes[$ra][$target] ?? 0) + 1;
        }
    }
    $compareMember = static function (int $a, int $b) use ($items): int {
        $pa = $items[$a]['source'] === 'komiku' ? 0 : 1;
        $pb = $items[$b]['source'] === 'komiku' ? 0 : 1;
        if ($pa !== $pb) {
            return $pa <=> $pb;
        }
        $ca = $items[$a]['count'] < 0 ? -1 : $items[$a]['count'];
        $cb = $items[$b]['count'] < 0 ? -1 : $items[$b]['count'];
        if ($ca !== $cb) {
            return $cb <=> $ca;
        }
        $sa = ['komiku' => 0, 'cgbum' => 1, 'wurmz' => 2][$items[$a]['source']] ?? 9;
        $sb = ['komiku' => 0, 'cgbum' => 1, 'wurmz' => 2][$items[$b]['source']] ?? 9;
        if ($sa !== $sb) {
            return $sa <=> $sb;
        }
        return strcmp($items[$a]['slug'], $items[$b]['slug']);
    };
    $rowMap = [];
    $canonicalBySlug = [];
    $groupStats = [];
    foreach ($groups as $root => $memberIndexes) {
        $canonicalSlug = '';
        if (isset($votes[$root]) && $votes[$root] !== []) {
            $candidates = array_keys($votes[$root]);
            usort($candidates, static function (string $a, string $b) use ($votes, $root, $items, $indexBySlug, $compareMember): int {
                $va = $votes[$root][$a];
                $vb = $votes[$root][$b];
                if ($va !== $vb) {
                    return $vb <=> $va;
                }
                return $compareMember($indexBySlug[$a], $indexBySlug[$b]);
            });
            $canonicalSlug = $candidates[0];
        }
        if ($canonicalSlug === '') {
            $sorted = $memberIndexes;
            usort($sorted, $compareMember);
            $canonicalSlug = $items[$sorted[0]]['slug'];
        }
        foreach ($memberIndexes as $memberIndex) {
            $item = $items[$memberIndex];
            $slug = $item['slug'];
            $canonicalBySlug[$slug] = $canonicalSlug;
            if ($slug === $canonicalSlug) {
                $matchType = 'self';
            } elseif ($item['title_norm'] !== '' && $item['title_norm'] === $items[$indexBySlug[$canonicalSlug]]['title_norm']) {
                $matchType = 'exact_title';
            } elseif (
                array_intersect(array_keys($item['names']), array_keys($items[$indexBySlug[$canonicalSlug]]['names'])) !== []
            ) {
                $matchType = 'exact_alt';
            } elseif (
                $item['slug_base'] !== '' && strlen($item['slug_base']) >= 4
                && $item['slug_base'] === $items[$indexBySlug[$canonicalSlug]]['slug_base']
            ) {
                $matchType = 'slug_base';
            } elseif (
                $item['authors'] !== []
                && array_intersect($item['authors'], $items[$indexBySlug[$canonicalSlug]]['authors']) !== []
            ) {
                $matchType = 'author_title';
            } else {
                $matchType = 'auto';
            }
            $rowMap[$slug] = [
                'alias_slug' => $slug,
                'canonical_slug' => $canonicalSlug,
                'source' => $item['source'],
                'match_type' => $matchType,
                'updated_at' => $now,
            ];
        }
        $groupStats[] = count($memberIndexes);
    }

    // 5b. Alias dari slug judul anggota grup (mis. judul Wurmz "Job Switch
    // Log" -> slug "job-switch-log") agar URL judul alternatif diarahkan ke
    // kanonik, bukan dianggap judul baru lalu memicu scrape eksternal.
    $titleSlugOwners = [];
    foreach ($groups as $memberIndexes) {
        if ($memberIndexes === []) {
            continue;
        }
        $firstSlug = (string)($items[$memberIndexes[0]]['slug'] ?? '');
        $canonicalSlug = (string)($canonicalBySlug[$firstSlug] ?? '');
        if ($canonicalSlug === '') {
            continue;
        }
        foreach ($memberIndexes as $memberIndex) {
            $item = $items[$memberIndex];
            $norm = (string)($item['title_norm'] ?? '');
            if ($norm === '') {
                continue;
            }
            $candidate = str_replace(' ', '-', $norm);
            if (strlen($candidate) < 4 || strlen($candidate) > 120) {
                continue;
            }
            if (isset($indexBySlug[$candidate])) {
                $existingCanonical = (string)($canonicalBySlug[$candidate] ?? '');
                if ($existingCanonical !== $canonicalSlug) {
                    $titleSlugOwners[$candidate] = null;
                }
                continue;
            }
            if (!array_key_exists($candidate, $titleSlugOwners)) {
                $titleSlugOwners[$candidate] = [
                    'canonical' => $canonicalSlug,
                    'source' => (string)($item['source'] ?? ''),
                ];
            } elseif (
                is_array($titleSlugOwners[$candidate])
                && $titleSlugOwners[$candidate]['canonical'] !== $canonicalSlug
            ) {
                $titleSlugOwners[$candidate] = null;
            }
        }
    }
    foreach ($titleSlugOwners as $candidate => $owner) {
        if (!is_array($owner) || isset($rowMap[$candidate])) {
            continue;
        }
        $rowMap[$candidate] = [
            'alias_slug' => $candidate,
            'canonical_slug' => $owner['canonical'],
            'source' => $owner['source'],
            'match_type' => 'title_slug',
            'updated_at' => $now,
        ];
        $stats['title_slug']++;
    }

    // 6. Overlay manual (termasuk alias yang belum ada di katalog) agar bertahan.
    foreach ($manual as $alias => $entry) {
        $canonical = $manualTerminal[$alias] ?? $entry['canonical'];
        if (isset($canonicalBySlug[$alias])) {
            $canonical = $canonicalBySlug[$alias];
        }
        $source = Aliases::normalizeSource($entry['source'] ?? '');
        if ($source === '') {
            $source = Aliases::sourceFromSlug($alias);
        }
        $rowMap[$alias] = [
            'alias_slug' => $alias,
            'canonical_slug' => $canonical,
            'source' => $source,
            'match_type' => 'manual',
            'updated_at' => (string)($entry['updated_at'] ?? $now),
        ];
    }

    $rowMap = array_values($rowMap);
    Db::begin();
    try {
        Db::execute('DELETE FROM web_manga_alias');
        $columns = ['alias_slug', 'canonical_slug', 'source', 'match_type', 'updated_at'];
        $placeholder = '(' . implode(', ', array_fill(0, count($columns), '?')) . ')';
        $columnSql = '`' . implode('`, `', $columns) . '`';
        foreach (array_chunk($rowMap, 500) as $chunk) {
            $valuesSql = implode(', ', array_fill(0, count($chunk), $placeholder));
            $params = [];
            foreach ($chunk as $row) {
                foreach ($columns as $column) {
                    $params[] = $row[$column];
                }
            }
            Db::execute(
                'INSERT INTO web_manga_alias (' . $columnSql . ') VALUES ' . $valuesSql,
                $params
            );
        }
        Db::commit();
    } catch (Throwable $e) {
        Db::rollBack();
        throw $e;
    }

    Aliases::resetCache();
    Catalog::clearSearchCache();
    try {
        $sitemapDir = Config::storageDir('cache/sitemaps');
        foreach (glob($sitemapDir . '/*.xml') ?: [] as $file) {
            @unlink($file);
        }
    } catch (Throwable) {
    }

    $multi = 0;
    $merged = 0;
    foreach ($groupStats as $size) {
        if ($size > 1) {
            $multi++;
            $merged += $size - 1;
        }
    }
    return [
        'ok' => true,
        'rows' => count($rowMap),
        'groups' => count($groupStats),
        'multi_groups' => $multi,
        'merged_rows' => $merged,
        'manual' => count($manual),
        'stats' => $stats,
    ];
}

if (PHP_SAPI === 'cli' && realpath((string)($argv[0] ?? '')) === __FILE__) {
    $options = [];
    $args = array_slice($argv ?? [], 1);
    for ($i = 0; $i < count($args); $i++) {
        $arg = (string)$args[$i];
        if ($arg === '--no-seed') {
            $options['no_seed'] = true;
            continue;
        }
        if ($arg === '--seed') {
            $options['seed'] = true;
            continue;
        }
        if (str_starts_with($arg, '--canonical=')) {
            $options['canonical'] = substr($arg, strlen('--canonical='));
            continue;
        }
        if ($arg === '--canonical' && isset($args[$i + 1])) {
            $options['canonical'] = (string)$args[++$i];
            continue;
        }
        if (str_starts_with($arg, '--alias=')) {
            $options['aliases'][] = substr($arg, strlen('--alias='));
            continue;
        }
        if ($arg === '--alias' && isset($args[$i + 1])) {
            $options['aliases'][] = (string)$args[++$i];
            continue;
        }
    }
    if (empty($options['canonical']) !== empty($options['aliases'])) {
        fwrite(STDERR, "--canonical dan --alias harus dipakai bersama.\n");
        exit(2);
    }
    try {
        $result = toonamora_build_aliases($options);
        echo Util::jsonEncode($result) . "\n";
        exit(0);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Rebuild alias gagal: ' . $e->getMessage() . "\n");
        exit(1);
    }
}
