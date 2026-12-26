<?php
// Salin berkas ini ke storage/config.php lalu sesuaikan kredensial hosting.
return [
    // Koneksi MySQL/MariaDB dari cPanel.
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'toonamora',
        'user' => 'toonamora',
        'pass' => '',
        'charset' => 'utf8mb4',
        // Opsional: path socket unix, misalnya /var/lib/mysql/mysql.sock
        'socket' => '',
    ],

    // URL publik website (tanpa slash di akhir), dipakai untuk share image/sitemap.
    'site_url' => 'https://toonamora.my.id',

    // Folder penyimpanan cache/import. Kosongkan untuk memakai ./storage.
    'storage_dir' => '',

    // Batas cache gambar (MB) dan masa segar cache gambar (hari).
    'image_cache_mb' => 512,
    'image_cache_days' => 30,

    // Jeda unduh PDF per IP dalam detik setelah satu PDF selesai dibuat.
    // Slot PDF global tetap 1 proses agar shared hosting tidak terbebani.
    'pdf_ip_cooldown_seconds' => 120,

    // Kuota harian unduh PDF per IP (UTC). Default 2 chapter per hari.
    // Setel 0 hanya bila ingin menonaktifkan kuota harian.
    'pdf_daily_limit' => 2,

    // Proxy tepercaya (IP/CIDR) yang boleh mengirim X-Forwarded-Proto.
    // Cloudflare edge sudah dikenali otomatis lewat CF-Visitor.
    'trusted_proxies' => [],

    // Origin dev (mis. http://localhost:5173) untuk CORS; kosongkan di produksi.
    'cors_dev_origins' => [],

    // Opsional: ganti public key admin push (base64 32 byte).
    'push_public_key' => 'uHNhd0f7dnhdPgztxRy//e0VKOetdqKxJwOeQkalZeo=',

    // Opsional: token GitHub untuk endpoint /api/releases (menaikkan kuota API GitHub).
    'github_token' => '',

    // Opsional: rahasia acak minimal 32 karakter untuk tools lewat web
    // (tidak diaktifkan bila kosong atau kurang dari 32 karakter).
    'tool_token' => '',
];
