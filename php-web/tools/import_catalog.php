<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo "Skrip ini hanya dapat dijalankan lewat CLI.\n";
    exit(1);
}

require_once __DIR__ . '/catalog_import_lib.php';

set_time_limit(0);
ignore_user_abort(true);

$options = [
    'dir' => Config::storageDir('catalog'),
    'zip' => '',
    'fresh' => false,
    'max_seconds' => 0.0,
];
$quiet = false;

foreach (array_slice($argv, 1) as $arg) {
    if ($arg === '--fresh') {
        $options['fresh'] = true;
    } elseif ($arg === '--quiet' || $arg === '-q') {
        $quiet = true;
    } elseif (str_starts_with($arg, '--dir=')) {
        $options['dir'] = substr($arg, 6);
    } elseif (str_starts_with($arg, '--zip=')) {
        $options['zip'] = substr($arg, 6);
    } elseif (str_starts_with($arg, '--max-seconds=')) {
        $options['max_seconds'] = (float)substr($arg, 14);
    } elseif ($arg === '--help' || $arg === '-h') {
        echo " penggunaan:\n";
        echo "   php tools/import_catalog.php [--dir=storage/catalog] [--zip=storage/catalog.zip]\n";
        echo "       [--fresh] [--max-seconds=0] [--quiet]\n";
        exit(0);
    } else {
        fwrite(STDERR, "Argumen tidak dikenal: {$arg}\n");
        exit(2);
    }
}

$lastLine = '';
$options['on_progress'] = static function (array $progress) use ($quiet, &$lastLine): void {
    if ($quiet) {
        return;
    }
    $line = sprintf(
        '[%s] %s%% (%d/%d) %s',
        date('H:i:s'),
        number_format((float)$progress['percent'], 1),
        (int)$progress['imported'],
        (int)$progress['total'],
        (string)$progress['phase']
    );
    if ($line !== $lastLine) {
        echo $line . "\n";
        $lastLine = $line;
    }
};

try {
    $result = toonamora_import_catalog($options);
    if ($quiet) {
        echo json_encode($result, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "\n";
    } else {
        $status = !empty($result['done']) ? 'selesai' : 'dijeda (bisa dilanjutkan)';
        echo sprintf(
            "Impor katalog %s: %d/%d baris dalam %.2f detik.\n",
            $status,
            (int)$result['imported'],
            (int)$result['total'],
            (float)($result['elapsed'] ?? 0)
        );
    }
    exit(0);
} catch (Throwable $e) {
    fwrite(STDERR, 'Impor katalog gagal: ' . $e->getMessage() . "\n");
    exit(1);
}
