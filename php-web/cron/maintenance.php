<?php
declare(strict_types=1);

require_once dirname(__DIR__) . '/app/bootstrap.php';

/**
 * Bersihkan data kedaluwarsa: nonce push, cache gambar, dan berkas sementara.
 *
 * @return array<string,mixed>
 */
function toonamora_cron_maintenance(): array
{
    Config::load();
    $result = [
        'nonces_deleted' => 0,
        'tmp_deleted' => 0,
        'image_cache' => null,
        'errors' => [],
    ];

    try {
        if (Db::tableExists('web_push_nonces')) {
            $result['nonces_deleted'] = Db::execute(
                'DELETE FROM web_push_nonces WHERE seen_at < ?',
                [time() - 600]
            );
        }
    } catch (Throwable $e) {
        $result['errors'][] = 'nonce: ' . $e->getMessage();
    }

    try {
        ImageCache::cleanup();
        $result['image_cache'] = ImageCache::stats();
    } catch (Throwable $e) {
        $result['errors'][] = 'image_cache: ' . $e->getMessage();
    }

    try {
        $result['tmp_deleted'] = toonamora_cron_cleanup_tmp(Config::storageDir('tmp'), 6 * 3600);
    } catch (Throwable $e) {
        $result['errors'][] = 'tmp: ' . $e->getMessage();
    }

    return $result;
}

function toonamora_cron_cleanup_tmp(string $dir, int $maxAgeSeconds): int
{
    $deleted = 0;
    if (!is_dir($dir)) {
        return 0;
    }
    $cutoff = time() - max(60, $maxAgeSeconds);
    $entries = @scandir($dir);
    if (!is_array($entries)) {
        return 0;
    }
    foreach ($entries as $entry) {
        if ($entry === '.' || $entry === '..' || $entry === 'pdf.lock'
            || $entry === 'pdf-ip-quota.json' || $entry === 'pdf-ip-cooldown.json') {
            continue;
        }
        $full = $dir . '/' . $entry;
        if (is_dir($full)) {
            $deleted += toonamora_cron_cleanup_tmp($full, $maxAgeSeconds);
            @rmdir($full);
            continue;
        }
        $mtime = @filemtime($full);
        if ($mtime !== false && $mtime < $cutoff) {
            if (@unlink($full)) {
                $deleted++;
            }
        }
    }
    return $deleted;
}

if (PHP_SAPI === 'cli' && realpath((string)($argv[0] ?? '')) === __FILE__) {
    try {
        $result = toonamora_cron_maintenance();
        echo json_encode($result, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
        exit(empty($result['errors']) ? 0 : 1);
    } catch (Throwable $e) {
        fwrite(STDERR, 'Perawatan gagal: ' . $e->getMessage() . "\n");
        exit(1);
    }
}
