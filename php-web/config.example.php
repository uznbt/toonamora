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

    // Opsional: ganti public key admin push (base64 32 byte).
    'push_public_key' => 'uHNhd0f7dnhdPgztxRy//e0VKOetdqKxJwOeQkalZeo=',

    // Opsional: token GitHub untuk endpoint /api/releases (menaikkan kuota API GitHub).
    'github_token' => '',

    // Opsional: rahasia untuk menjalankan tools lewat web (tidak diaktifkan bila kosong).
    'tool_token' => '',
];
