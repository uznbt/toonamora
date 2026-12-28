<?php
declare(strict_types=1);

final class Freshness
{
    private const MIN_INTERVAL_DAYS = 1.0;
    private const MAX_INTERVAL_DAYS = 30.0;
    private const DEFAULT_INTERVAL_DAYS = 7.0;
    private const MANHUA_INTERVAL_DAYS = 3.0;
    private const EXTERNAL_INTERVAL_DAYS = 1.0;
    private const DORMANT_AFTER_DAYS = 90;
    private const DORMANT_INTERVAL_DAYS = 30.0;
    private const SECONDS_PER_DAY = 86400;

    public static function now(): int
    {
        return time();
    }

    /**
     * Kunci single-flight sederhana berbasis flock untuk mencegah banyak
     * request memicu refresh upstream yang sama bersamaan.
     *
     * @return resource|null
     */
    public static function acquireLock(string $key)
    {
        $dir = Config::storageDir('tmp/locks');
        if (!Config::ensureDir($dir)) {
            return null;
        }
        $path = $dir . '/' . substr(hash('sha256', $key), 0, 32) . '.lock';
        $handle = @fopen($path, 'c');
        if ($handle === false) {
            return null;
        }
        if (!@flock($handle, LOCK_EX | LOCK_NB)) {
            @fclose($handle);
            return null;
        }
        return $handle;
    }

    /** @param resource|null $handle */
    public static function releaseLock($handle): void
    {
        if (is_resource($handle)) {
            @flock($handle, LOCK_UN);
            @fclose($handle);
        }
    }

    public static function parseDate(string $text, ?int $reference = null): ?int
    {
        $text = trim($text);
        if ($text === '') {
            return null;
        }
        $absolute = self::parseAbsoluteDate($text);
        if ($absolute !== null) {
            return $absolute;
        }
        if ($reference === null) {
            return null;
        }
        return self::parseRelativeDate($text, $reference);
    }

    private static function parseAbsoluteDate(string $text): ?int
    {
        if (preg_match('/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/', $text, $m)) {
            return self::civilTimestamp((int)$m[3], (int)$m[2], (int)$m[1]);
        }
        if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $text, $m)) {
            return self::civilTimestamp((int)$m[1], (int)$m[2], (int)$m[3]);
        }
        if (preg_match('/^(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember|january|february|march|may|june|july|august|october|december)\s+(\d{4})$/i', $text, $m)) {
            $month = self::monthNumber($m[2]);
            if ($month !== null) {
                return self::civilTimestamp((int)$m[3], $month, (int)$m[1]);
            }
        }
        return null;
    }

    private static function monthNumber(string $name): ?int
    {
        $map = [
            'januari' => 1, 'january' => 1,
            'februari' => 2, 'february' => 2,
            'maret' => 3, 'march' => 3,
            'april' => 4,
            'mei' => 5, 'may' => 5,
            'juni' => 6, 'june' => 6,
            'juli' => 7, 'july' => 7,
            'agustus' => 8, 'august' => 8,
            'september' => 9,
            'oktober' => 10, 'october' => 10,
            'november' => 11,
            'desember' => 12, 'december' => 12,
        ];
        return $map[strtolower($name)] ?? null;
    }

    private static function parseRelativeDate(string $text, int $reference): ?int
    {
        $lower = strtolower($text);
        if (preg_match('/\b(baru saja|just now)\b/', $lower) || str_contains($lower, 'hari ini') || str_contains($lower, 'today')) {
            return $reference;
        }
        if (str_contains($lower, 'kemarin') || str_contains($lower, 'yesterday')) {
            return max(0, $reference - self::SECONDS_PER_DAY);
        }
        if (!preg_match('/(\d+)\s*(detik|menit|jam|hari|minggu|bulan|tahun|second|minute|hour|day|week|month|year)s?\s+(?:(?:yang|yg)\s+)?(?:lalu|ago)/i', $lower, $m)) {
            return null;
        }
        $count = (int)$m[1];
        $seconds = match (strtolower($m[2])) {
            'detik', 'second' => 1,
            'menit', 'minute' => 60,
            'jam', 'hour' => 3600,
            'hari', 'day' => self::SECONDS_PER_DAY,
            'minggu', 'week' => 7 * self::SECONDS_PER_DAY,
            'bulan', 'month' => 30 * self::SECONDS_PER_DAY,
            'tahun', 'year' => 365 * self::SECONDS_PER_DAY,
            default => null,
        };
        if ($seconds === null) {
            return null;
        }
        return max(0, $reference - $count * $seconds);
    }

    private static function civilTimestamp(int $year, int $month, int $day): ?int
    {
        if ($year < 1970 || $year > 2200 || $month < 1 || $month > 12 || $day < 1 || $day > 31) {
            return null;
        }
        if (!checkdate($month, $day, $year)) {
            return null;
        }
        $timestamp = gmmktime(0, 0, 0, $month, $day, $year);
        return $timestamp === false ? null : $timestamp;
    }

    /** @param array<string,string> $metadata */
    private static function metadataU64(array $metadata, string $key): ?int
    {
        if (!isset($metadata[$key])) {
            return null;
        }
        $raw = trim((string)$metadata[$key]);
        if ($raw === '' || !is_numeric($raw)) {
            return null;
        }
        $value = (float)$raw;
        if (!is_finite($value) || $value <= 0) {
            return null;
        }
        return (int)$value;
    }

    /** @param array<string,mixed> $detail */
    public static function lastUpdated(array $detail): ?int
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        return self::metadataU64($metadata, '_last_updated');
    }

    /** @param array<string,mixed> $detail */
    private static function latestAtWithReference(array $detail, ?int $reference): ?int
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $latest = null;
        if (isset($metadata['_latest_chapter_date'])) {
            $latest = self::parseDate((string)$metadata['_latest_chapter_date'], $reference);
        }
        foreach (($detail['chapters'] ?? []) as $chapter) {
            if (!is_array($chapter)) {
                continue;
            }
            $timestamp = self::parseDate((string)($chapter['date'] ?? ''), $reference);
            if ($timestamp !== null) {
                $latest = $latest === null ? $timestamp : max($latest, $timestamp);
            }
        }
        return $latest;
    }

    /** @param array<string,mixed> $detail */
    public static function latestChapterAt(array $detail): ?int
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $stored = self::metadataU64($metadata, '_latest_chapter_at');
        if ($stored !== null) {
            return $stored;
        }
        return self::latestAtWithReference($detail, self::lastUpdated($detail));
    }

    /** @param array<int,array<string,mixed>> $chapters */
    private static function intervalFromChapters(array $chapters, ?int $reference): ?float
    {
        $days = [];
        foreach ($chapters as $chapter) {
            if (!is_array($chapter)) {
                continue;
            }
            $timestamp = self::parseDate((string)($chapter['date'] ?? ''), $reference);
            if ($timestamp !== null) {
                $days[] = intdiv($timestamp, self::SECONDS_PER_DAY);
            }
        }
        $days = array_values(array_unique($days));
        sort($days, SORT_NUMERIC);
        if (count($days) > 11) {
            $days = array_slice($days, -11);
        }
        $gaps = [];
        for ($i = 1; $i < count($days); $i++) {
            $gap = $days[$i] - $days[$i - 1];
            if ($gap >= 1 && $gap <= 365) {
                $gaps[] = $gap;
            }
        }
        if (count($gaps) < 2) {
            return null;
        }
        sort($gaps, SORT_NUMERIC);
        $middle = intdiv(count($gaps), 2);
        if (count($gaps) % 2 === 0) {
            return ((float)$gaps[$middle - 1] + (float)$gaps[$middle]) / 2.0;
        }
        return (float)$gaps[$middle];
    }

    /** @param array<string,mixed> $detail */
    private static function defaultIntervalDays(array $detail): float
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $kind = strtolower(trim((string)($metadata['Tipe:'] ?? $metadata['Tipe'] ?? $metadata['Type:'] ?? '')));
        return str_contains($kind, 'manhua') ? self::MANHUA_INTERVAL_DAYS : self::DEFAULT_INTERVAL_DAYS;
    }

    /** @param array<string,mixed> $detail */
    private static function typeIntervalDays(array $detail): float
    {
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        if (isset($metadata['_chapter_interval_days'])) {
            $raw = trim((string)$metadata['_chapter_interval_days']);
            if ($raw !== '' && is_numeric($raw)) {
                $value = (float)$raw;
                if (is_finite($value)) {
                    return max(self::MIN_INTERVAL_DAYS, min(self::MAX_INTERVAL_DAYS, $value));
                }
            }
        }
        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        $interval = self::intervalFromChapters($chapters, self::lastUpdated($detail));
        if ($interval === null) {
            $interval = self::defaultIntervalDays($detail);
        }
        return max(self::MIN_INTERVAL_DAYS, min(self::MAX_INTERVAL_DAYS, $interval));
    }

    /** @param array<string,mixed> $detail */
    public static function isDetailComplete(array $detail): bool
    {
        if (trim((string)($detail['title'] ?? '')) === '') {
            return false;
        }
        if (trim((string)($detail['cover'] ?? '')) === '') {
            return false;
        }
        if (trim((string)($detail['desc'] ?? '')) === '') {
            return false;
        }
        $genres = is_array($detail['genres'] ?? null) ? $detail['genres'] : [];
        foreach ($genres as $genre) {
            if (trim((string)$genre) !== '') {
                return true;
            }
        }
        return false;
    }

    /** @param array<string,mixed> $detail */
    private static function isKomikuSource(array $detail): bool
    {
        $source = strtolower(trim((string)($detail['source'] ?? '')));
        return $source === '' || $source === 'komiku';
    }

    /**
     * Penanda ini hanya dipasang setelah API JSON Komiku berhasil memberi
     * daftar chapter; source lain tidak memakai batas HTML 60 baris.
     *
     * @param array<string,mixed> $detail
     */
    public static function hasCompleteChapterList(array $detail): bool
    {
        if (!self::isKomikuSource($detail)) {
            return true;
        }
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $raw = strtolower(trim((string)($metadata['_chapters_complete'] ?? '')));
        return in_array($raw, ['1', 'true', 'yes'], true);
    }

    /**
     * Wurmz/CGBUM tidak memberi tanggal per chapter, jadi ritme dari tanggal
     * tidak bisa dihitung. Cek ulang maksimal sekali sehari supaya chapter baru
     * tidak tertahan seminggu di cache.
     *
     * @param array<string,mixed> $detail
     */
    private static function isExternalSource(array $detail): bool
    {
        $source = strtolower(trim((string)($detail['source'] ?? '')));
        return $source === 'wurmz' || $source === 'cgbum';
    }

    /** @param array<string,mixed> $detail */
    public static function refreshDue(array $detail, int $now): bool
    {
        if (self::isKomikuSource($detail)
            && (!self::isDetailComplete($detail) || !self::hasCompleteChapterList($detail))) {
            return true;
        }
        $intervalSeconds = self::isExternalSource($detail)
            ? (int)round(self::EXTERNAL_INTERVAL_DAYS * self::SECONDS_PER_DAY)
            : (int)round(self::typeIntervalDays($detail) * self::SECONDS_PER_DAY);
        $latest = self::latestChapterAt($detail);
        if ($latest !== null) {
            $latest = min($latest, $now);
        }
        $checked = self::lastUpdated($detail);
        if ($checked !== null) {
            $checked = min($checked, $now);
        }
        if ($latest !== null && $checked !== null) {
            $base = max($latest, $checked);
        } elseif ($latest !== null || $checked !== null) {
            $base = $latest ?? $checked;
        } else {
            return true;
        }
        if (!self::isExternalSource($detail)
            && $latest !== null
            && intdiv(max(0, $now - $latest), self::SECONDS_PER_DAY) >= self::DORMANT_AFTER_DAYS) {
            $intervalSeconds = (int)round(self::DORMANT_INTERVAL_DAYS * self::SECONDS_PER_DAY);
        }
        return max(0, $now - $base) >= $intervalSeconds;
    }

    /** @param array<string,mixed> $detail */
    public static function stampFetched(array &$detail, int $now): void
    {
        $latest = self::latestAtWithReference($detail, $now);
        $chapters = is_array($detail['chapters'] ?? null) ? $detail['chapters'] : [];
        $interval = self::intervalFromChapters($chapters, $now);
        Models::metadataWithExtra($detail);
        $metadata = is_array($detail['metadata'] ?? null) ? $detail['metadata'] : [];
        $metadata['_last_updated'] = (string)$now;
        if ($latest !== null) {
            $metadata['_latest_chapter_at'] = (string)$latest;
        } else {
            unset($metadata['_latest_chapter_at']);
        }
        if ($interval !== null) {
            $metadata['_chapter_interval_days'] = sprintf('%.2f', $interval);
        } else {
            unset($metadata['_chapter_interval_days']);
        }
        $detail['metadata'] = $metadata;
    }
}
