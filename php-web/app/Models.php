<?php
declare(strict_types=1);

final class Models
{
    public static function trailingNumberSuffix(string $text): ?string
    {
        $trimmed = rtrim($text);
        $len = strlen($trimmed);
        $start = $len;
        while ($start > 0) {
            $ch = $trimmed[$start - 1];
            if (($ch >= '0' && $ch <= '9') || $ch === '.') {
                $start--;
            } else {
                break;
            }
        }
        $candidate = substr($trimmed, $start);
        if ($candidate === '' || str_ends_with($candidate, '.') || !preg_match('/\d/', $candidate)) {
            return null;
        }
        return $candidate;
    }

    public static function formatNum(float $num): string
    {
        if (!is_finite($num)) {
            return '0';
        }
        if (floor($num) === $num && abs($num) < 1e15) {
            return sprintf('%.0f', $num);
        }
        return (string)$num;
    }

    public static function chapterNumText(array $chapter): string
    {
        $label = (string)($chapter['label'] ?? '');
        $number = self::trailingNumberSuffix($label);
        if ($number !== null) {
            return $number;
        }
        $url = rtrim((string)($chapter['url'] ?? ''), '/');
        $parts = explode('/', $url);
        $segment = (string)end($parts);
        $number = self::trailingNumberSuffix($segment);
        if ($number !== null) {
            return $number;
        }
        return self::formatNum((float)($chapter['num'] ?? 0));
    }

    public static function commonUrlBase(array $chapters): string
    {
        if ($chapters === []) {
            return '';
        }
        $first = (string)($chapters[0]['url'] ?? '');
        if ($first === '') {
            return '';
        }
        $prefix = $first;
        $count = count($chapters);
        for ($i = 1; $i < $count; $i++) {
            $url = (string)($chapters[$i]['url'] ?? '');
            if ($url === '') {
                return '';
            }
            $keep = 0;
            $max = min(strlen($prefix), strlen($url));
            while ($keep < $max && $prefix[$keep] === $url[$keep]) {
                $keep++;
            }
            $prefix = substr($prefix, 0, $keep);
            if ($prefix === '') {
                break;
            }
        }
        $cut = 0;
        $plen = strlen($prefix);
        for ($i = 0; $i < $plen; $i++) {
            if ($prefix[$i] === '/' || $prefix[$i] === '-') {
                $cut = $i + 1;
            }
        }
        return substr($prefix, 0, $cut);
    }

    public static function labelPrefix(array $chapters): string
    {
        foreach ($chapters as $chapter) {
            $label = rtrim((string)($chapter['label'] ?? ''));
            $number = self::trailingNumberSuffix($label);
            if ($number !== null) {
                return substr($label, 0, strlen($label) - strlen($number));
            }
        }
        return '';
    }

    public static function encodeChapters(array $chapters): string
    {
        $base = self::commonUrlBase($chapters);
        $prefix = self::labelPrefix($chapters);
        $items = [];
        foreach ($chapters as $chapter) {
            $numText = self::chapterNumText($chapter);
            $url = (string)($chapter['url'] ?? '');
            if ($url === '') {
                $suffix = '';
            } elseif ($base !== '' && str_starts_with($url, $base)) {
                $suffix = $url === $base ? $url : substr($url, strlen($base));
            } else {
                $suffix = $url;
            }
            if (str_starts_with($suffix, 'http://') || str_starts_with($suffix, 'https://')) {
                $suffix = $url;
            }
            $label = (string)($chapter['label'] ?? '');
            $date = (string)($chapter['date'] ?? '');
            $expectedLabel = $prefix . $numText;
            $labelDiff = $label !== $expectedLabel;
            $parsed = is_numeric($numText) ? (float)$numText : null;
            $num = (float)($chapter['num'] ?? 0);
            $numDiff = $parsed === null || $parsed !== $num;
            $item = [$numText, $date, $suffix];
            if ($labelDiff || $numDiff) {
                $item[] = $labelDiff ? $label : null;
            }
            if ($numDiff) {
                $item[] = is_finite($num) ? $num : 0.0;
            }
            $items[] = $item;
        }
        $object = ['v' => 2];
        if ($base !== '') {
            $object['b'] = $base;
        }
        if ($prefix !== '') {
            $object['p'] = $prefix;
        }
        $object['c'] = $items;
        return Util::jsonEncode($object);
    }

    /** @return array<int,array{num:float,url:string,label:string,date:string}> */
    public static function decodeChapters(?string $raw): array
    {
        $raw = trim((string)$raw);
        if ($raw === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        if (!is_array($decoded)) {
            return [];
        }
        if (str_starts_with($raw, '{')) {
            $base = is_string($decoded['b'] ?? null) ? $decoded['b'] : '';
            $prefix = is_string($decoded['p'] ?? null) ? $decoded['p'] : '';
            $items = $decoded['c'] ?? null;
            if (!is_array($items)) {
                return [];
            }
            $chapters = [];
            foreach ($items as $entry) {
                if (!is_array($entry)) {
                    continue;
                }
                $numText = is_string($entry[0] ?? null) ? $entry[0] : '';
                $date = is_string($entry[1] ?? null) ? $entry[1] : '';
                $suffix = is_string($entry[2] ?? null) ? $entry[2] : '';
                $label = isset($entry[3]) && is_string($entry[3])
                    ? $entry[3]
                    : $prefix . $numText;
                $num = null;
                if (isset($entry[4]) && (is_int($entry[4]) || is_float($entry[4]))) {
                    $num = (float)$entry[4];
                } elseif (is_numeric($numText)) {
                    $num = (float)$numText;
                }
                $num ??= 0.0;
                if ($suffix === '') {
                    $url = '';
                } elseif (str_starts_with($suffix, 'http://') || str_starts_with($suffix, 'https://')) {
                    $url = $suffix;
                } else {
                    $url = $base . $suffix;
                }
                $chapters[] = ['num' => $num, 'url' => $url, 'label' => $label, 'date' => $date];
            }
            return $chapters;
        }
        $chapters = [];
        foreach ($decoded as $entry) {
            if (!is_array($entry)) {
                continue;
            }
            $chapters[] = [
                'num' => (float)($entry['num'] ?? 0),
                'url' => (string)($entry['url'] ?? ''),
                'label' => (string)($entry['label'] ?? ''),
                'date' => (string)($entry['date'] ?? ''),
            ];
        }
        return $chapters;
    }

    /** @return array<string,string> */
    public static function parseMetadata(?string $raw): array
    {
        $decoded = json_decode((string)$raw, true);
        if (!is_array($decoded)) {
            return [];
        }
        $metadata = [];
        foreach ($decoded as $key => $value) {
            $key = (string)$key;
            if (is_string($value)) {
                $text = $value;
            } elseif ($value === null) {
                $text = '';
            } elseif (is_bool($value)) {
                $text = $value ? 'true' : 'false';
            } elseif (is_int($value)) {
                $text = (string)$value;
            } elseif (is_float($value)) {
                $text = is_finite($value) && floor($value) === $value && abs($value) < 1e15
                    ? sprintf('%.0f', $value)
                    : (string)$value;
            } else {
                $text = Util::jsonEncode($value);
            }
            $metadata[$key] = $text;
        }
        return $metadata;
    }

    /** @param array<string,string> $metadata */
    public static function metadataToArray(array $metadata): array
    {
        $out = [];
        foreach ($metadata as $key => $value) {
            $value = (string)$value;
            if ($key === '_chapter_count' && preg_match('/^-?\d+$/', $value)) {
                $out[$key] = (int)$value;
                continue;
            }
            if ($key === '_last_updated') {
                if (preg_match('/^-?\d+$/', $value)) {
                    $out[$key] = (int)$value;
                    continue;
                }
                if (is_numeric($value)) {
                    $out[$key] = (float)$value;
                    continue;
                }
            }
            $out[$key] = $value;
        }
        return $out;
    }

    /** @return array<string,mixed> */
    public static function emptyDetail(): array
    {
        return [
            'title' => '',
            'cover' => '',
            'desc' => '',
            'genres' => [],
            'chapters' => [],
            'metadata' => [],
            'source' => '',
            'source_label' => '',
            'external_url' => '',
            'reader_external' => false,
            'is_adult' => null,
        ];
    }

    /** @return array<string,mixed> */
    public static function detailToValue(array $detail): array
    {
        $chapters = $detail['chapters'] ?? [];
        if (!is_array($chapters)) {
            $chapters = [];
        }
        $metadata = $detail['metadata'] ?? [];
        if (!is_array($metadata)) {
            $metadata = [];
        }
        $genres = array_values(array_map('strval', $detail['genres'] ?? []));
        $value = [
            'title' => (string)($detail['title'] ?? ''),
            'cover' => (string)($detail['cover'] ?? ''),
            'desc' => (string)($detail['desc'] ?? ''),
            'genres' => $genres,
            'chapters' => array_values($chapters),
            'metadata' => $metadata,
        ];
        $source = (string)($detail['source'] ?? '');
        if ($source !== '') {
            $value['source'] = $source;
            $value['sourceLabel'] = (string)($detail['source_label'] ?? '');
        }
        $externalUrl = (string)($detail['external_url'] ?? '');
        if ($externalUrl !== '') {
            $value['externalUrl'] = $externalUrl;
        }
        $value['readerExternal'] = (bool)($detail['reader_external'] ?? false);
        if (isset($detail['is_adult']) && is_bool($detail['is_adult'])) {
            $value['is_adult'] = $detail['is_adult'];
        }

        $get = static function (string $key) use ($metadata): string {
            if (array_key_exists($key, $metadata)) {
                return (string)$metadata[$key];
            }
            $trimmed = rtrim($key, ':');
            if ($trimmed !== $key && array_key_exists($trimmed, $metadata)) {
                return (string)$metadata[$trimmed];
            }
            return '';
        };
        $first = static function (array $keys) use ($get): string {
            foreach ($keys as $key) {
                $val = $get($key);
                if ($val !== '') {
                    return $val;
                }
            }
            return '';
        };

        $value['chapter_count'] = count($chapters);
        $value['latest_chapter'] = $chapters[0] ?? null;
        $value['first_chapter'] = $chapters === [] ? null : $chapters[count($chapters) - 1];
        $value['author'] = $first(['Author:', 'Pengarang:']);
        $value['alt_title'] = $first(['Judul Alternatif:', 'Judul alternatif:']);
        $value['status'] = $get('Status:');
        $value['type'] = $first(['Tipe:', 'Type:']);
        $value['theme'] = $first(['Tema:', 'Theme:']);
        $value['reading_dir'] = $first(['Cara Baca:', 'Reading Direction:']);
        $value['rating'] = $get('Rating:');

        $pembaca = $first(['Pembaca:']);
        $weekly = '';
        $total = '';
        if ($pembaca !== '') {
            foreach (preg_split('/[\n|]/', $pembaca) ?: [] as $line) {
                $line = trim($line);
                if ($line === '') {
                    continue;
                }
                $lower = strtolower($line);
                if (str_contains($lower, 'minggu') || str_contains($lower, 'week')) {
                    $weekly = $line;
                } elseif (str_contains($lower, 'total')) {
                    $total = $line;
                }
            }
        }
        $value['views_weekly'] = $weekly;
        $value['views_total'] = $total;
        return $value;
    }

    public static function metadataWithExtra(array &$detail): void
    {
        $chapters = $detail['chapters'] ?? [];
        $metadata = $detail['metadata'] ?? [];
        $metadata['_chapter_count'] = (string)count($chapters);
        $first = $chapters[0] ?? null;
        $metadata['_latest_chapter'] = $first ? (string)($first['label'] ?? '') : '';
        $chapterDate = $first ? (string)($first['date'] ?? '') : '';
        if ($chapterDate !== '' || !array_key_exists('_latest_chapter_date', $metadata)) {
            $metadata['_latest_chapter_date'] = $chapterDate;
        }
        $metadata['_last_updated'] = (string)time();
        $detail['metadata'] = $metadata;
    }
}
