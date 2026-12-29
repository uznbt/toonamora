# Panduan Deploy PHP Web Reader (cPanel / LiteSpeed)

Panduan ini untuk memasang web reader ToonAmora versi PHP + MySQL di shared
hosting cPanel/LiteSpeed tanpa SSH/root. Frontend statis sudah ikut di folder
`frontend/`.

## 1. Prasyarat hosting

- PHP **8.6.1+** untuk produksi. PHP 8.6.1 adalah rilis keamanan 17 Desember
  2026; semua pengguna PHP 8.6 disarankan segera upgrade. Kode sintaks tetap
  kompatibel dengan PHP 8.1+, tetapi versi lama tidak boleh dipakai di produksi.
- Ekstensi PHP: `pdo_mysql`, `curl`, `gd`, `mbstring`, `openssl`, `sodium`, `zip`, `zlib`.
  Verifikasi tanda tangan admin web push memakai `sodium`; tanpa `sodium`, jalur
  `openssl` membutuhkan OpenSSL 3.0+.
  Cek lewat `tool.php` aksi `status` (bagian `php`, `zip`, `zlib`, `gd`, `curl`,
  `pdo_mysql`, `sodium`).
- MySQL/MariaDB dengan database dan user yang punya hak akses penuh ke database
  tersebut (InnoDB).
- `memory_limit` disarankan **minimal 256M** (512M lebih aman untuk unduh PDF
  chapter panjang) dan `max_execution_time` tidak terlalu kecil. Proses PDF
  sudah memanggil `set_time_limit(0)`, tetapi bila hosting membatasi waktu
  eksekusi secara keras, gunakan batas yang memadai di MultiPHP INI Editor.

### Upgrade PHP di cPanel

1. Buka cPanel → **MultiPHP Manager** (atau **PHP Selector**), lalu pilih
   domain/subdomain ke **PHP 8.6.1**.
2. Pastikan ekstensi PHP di atas tetap aktif dan `memory_limit` sesuai.
3. Sesuaikan cron ke binary PHP 8.6 (misalnya `/usr/local/bin/ea-php86`) seperti
   pada bagian 5.
4. Setelah `tool_token` diisi, panggil `tool.php` aksi `status` untuk memastikan
   field `php` melaporkan `8.6.1` atau lebih baru.
5. Uji halaman utama, `/api/home`, PDF, proxy gambar, dan impor katalog. Bila
   hosting tidak menyediakan PHP 8.6.1, minta penyedia menyediakannya atau
   pindah ke hosting yang mendukung versi tersebut.

## 2. Upload berkas

Upload **isi** folder `php-web/` ke document root situs (misalnya
`public_html/`), bukan foldernya. Pastikan file tersembunyi ikut ter-upload:

- `.htaccess`
- `app/.htaccess`, `cron/.htaccess`, `storage/.htaccess`, `tools/.htaccess`
- `frontend/.well-known/assetlinks.json`

Jangan hapus `.htaccess` karena mengatur rewrite API, SPA, service worker, dan
memblokir akses langsung ke `storage/`, `app/`, `tools/`, `cron/`. Aturan
`.htaccess` hanya berlaku di Apache/LiteSpeed; jika memakai Nginx atau server
lain, blokir path yang sama di konfigurasi server dan pastikan
`storage/config.php` tidak dapat diakses publik.

Folder `storage/` harus dapat ditulis proses PHP (umumnya `755` atau `775`,
jangan `777`). Subfolder `storage/cache`, `storage/tmp`, `storage/logs`, dan
`storage/catalog` dibuat otomatis oleh aplikasi/importer bila belum ada.
Batasi izin `storage/config.php` ke `600` (atau `640` bila perlu dibaca grup
proses PHP) karena berisi kredensial database dan token.

## 3. Konfigurasi

Salin `config.example.php` menjadi `storage/config.php`, lalu sesuaikan:

- `db`: `host`, `port`, `name`, `user`, `pass`, `charset`, dan opsional `socket`
  (kredensial dari cPanel MySQL Databases).
- `site_url`: URL publik tanpa slash akhir, misalnya
  `https://toonamora.my.id`.
- `storage_dir`: biarkan kosong agar memakai `./storage`.
- `image_cache_mb` dan `image_cache_days`: batas cache gambar.
- `pdf_ip_cooldown_seconds` (default 120) dan `pdf_daily_limit` (default 2):
  jeda antar-PDF dan kuota harian PDF per IP (UTC). Bisa juga diatur lewat env
  `TOONAMORA_PDF_IP_COOLDOWN` dan `TOONAMORA_PDF_DAILY_LIMIT`.
- `trusted_proxies`: daftar IP/CIDR proxy tepercaya untuk `X-Forwarded-Proto`
  (Cloudflare edge sudah dikenali otomatis lewat `CF-Visitor`).
- `cors_dev_origins`: origin dev (mis. `http://localhost:5173`) untuk CORS;
  kosongkan di produksi.
- `push_public_key`: public key admin push (32 byte base64). Default sudah
  berisi key produksi ToonAmora; samakan dengan key di GitHub Actions pengirim
  notifikasi.
- `tool_token`: isi dengan rahasia acak **minimal 32 karakter** (mis.
  `php -r 'echo bin2hex(random_bytes(32)), "\n";'`) hanya saat ingin memakai
  `tool.php`. Bila kosong atau kurang dari 32 karakter, `tool.php` mengembalikan
  404. Kosongkan lagi setelah maintenance selesai.

Jangan pernah commit `storage/config.php` atau membagikan token/password.

## 4. Impor katalog

Katalog yang siap diimpor berbentuk `catalog.zip` (berisi `catalog/manifest.json`
dan file `*.jsonl.gz`). Importer otomatis membuat/menyelaraskan tabel dari
`schema.sql`; jadi tidak wajib impor SQL manual lewat phpMyAdmin.

### Opsi A — CLI / cPanel Terminal (jika tersedia)

Dari document root situs:

```bash
php tools/import_catalog.php --zip=storage/catalog.zip --fresh
```

Atau letakkan `catalog.zip` di `storage/catalog.zip` lalu:

```bash
php tools/import_catalog.php --fresh
```

Opsi tambahan:

- `--max-seconds=20`: berhenti sementara setelah 20 detik; jalankan perintah
  yang sama lagi untuk melanjutkan (resume otomatis).
- `--quiet`: keluaran JSON.
- `--dir=storage/catalog`: folder hasil ekstrak katalog.

### Opsi B — Tanpa SSH lewat `tool.php`

1. Isi `tool_token` di `storage/config.php`.
2. Upload `catalog.zip` ke `storage/catalog.zip` melalui File Manager.
3. Panggil lewat header `X-Toonamora-Tool-Token` (token di query string
   ditolak dan tidak boleh dipakai karena tercatat di log server):

   ```sh
   curl -X POST -H 'X-Toonamora-Tool-Token: TOKEN' \
     -d 'action=status' \
     'https://domain-anda/tool.php'
   curl -X POST -H 'X-Toonamora-Tool-Token: TOKEN' \
     -d 'action=import&max_seconds=90' \
     'https://domain-anda/tool.php'
   ```

   Semua aksi `tool.php` wajib **POST**; GET mengembalikan 405. Token juga
   bisa dikirim di body POST (`token=TOKEN`), bukan di URL.

   Panggil `action=import` berulang sampai respons berisi `"done":true`.
   Default satu panggilan bekerja maksimal 20 detik (bisa `max_seconds=90`).
   Jika waktu habis, panggilan berikutnya melanjutkan otomatis dari posisi
   terakhir.

Untuk memperbarui katalog: ganti `storage/catalog.zip` dengan ZIP baru lalu
panggil `action=import` lagi. Importer mendeteksi manifest/ZIP yang lebih baru,
mengosongkan tabel katalog, dan mengimpor ulang. Bila sebelumnya Anda mengekstrak
manual folder `storage/catalog`, pastikan file di folder itu tidak lebih baru
dari ZIP; atau panggil CLI dengan `--zip=storage/catalog.zip`.

Setelah selesai, Anda bisa mengosongkan lagi `tool_token` agar `tool.php`
nonaktif (404).

### Verifikasi impor

- `GET /api/catalog/status` → `ready: true`, `phase: "ready"`, `percent: 100`.
- `GET /api/home`, `/api/genres`, `/api/search?q=naruto`,
  `/api/pustaka?tipe=manhwa` mengembalikan data.
- Bila katalog belum siap, endpoint publik selain `/api/catalog/*`,
  `/api/ui/status`, `/api/releases`, `/api/push/*` akan mengembalikan HTTP 503
  `{"error":"Katalog belum siap diunduh.","code":"catalog_required"}`.

## 5. Cron perawatan

Tambahkan di cPanel → Cron Jobs (sesuaikan path absolut dan binary PHP sesuai
akun, misalnya `/usr/local/bin/ea-php86`):

```cron
0 */6 * * * /usr/local/bin/php /home/USER/public_html/cron/maintenance.php >/dev/null 2>&1
30 */6 * * * /usr/local/bin/php /home/USER/public_html/cron/refresh_home.php >/dev/null 2>&1
```

- `maintenance.php`: membersihkan nonce push kedaluwarsa, cache gambar
  kedaluwarsa, dan file sementara lama di `storage/tmp`.
- `refresh_home.php`: memperbarui cache beranda dari database.

Bisa juga dijalankan manual via `tool.php` (wajib POST):

```sh
curl -X POST -H 'X-Toonamora-Tool-Token: TOKEN' \
  -d 'action=maintenance' 'https://domain-anda/tool.php'
curl -X POST -H 'X-Toonamora-Tool-Token: TOKEN' \
  -d 'action=refresh_home' 'https://domain-anda/tool.php'
```

## 6. Web push (FCM)

- Frontend sudah memuat VAPID public key Firebase project `toonamora`.
- Service worker tersedia di `/firebase-messaging-sw.js` (diarahkan oleh
  `.htaccess` ke `frontend/firebase-messaging-sw.js` dengan header `no-cache`).
- Endpoint pendaftaran: `POST /api/push/register` dan
  `POST /api/push/unregister`.
- Pengiriman notifikasi tetap dilakukan oleh GitHub Actions (v1.0.97+) yang
  membaca `GET /api/push/subscriptions` dan memanggil `POST /api/push/prune`
  dengan tanda tangan admin Ed25519. Pastikan `push_public_key` di
  `storage/config.php` sama dengan public key yang dipakai Actions. Tanda
  tangan mencakup timestamp, nonce, method, path, dan SHA-256 body; workflow
  Actions dan server harus memakai format yang sama.
- Bila memakai domain selain `toonamora.my.id`, sesuaikan `site_url` dan
  tambahkan domain tersebut ke Authorized Domains di Firebase Console.

## 7. Proxy gambar dan unduh PDF

- `GET /api/proxy_image?url=...`: mengambil gambar dari host yang diizinkan,
  memblokir host tidak dikenal/SSRF, dan mencache di `storage/cache/images`.
  Halaman promo tidak diblokir di reader. Respons memakai `Cache-Control`
  publik + `immutable`, `ETag` (mendukung HTTP 304), serta
  `CDN-Cache-Control`/`Cloudflare-CDN-Cache-Control` agar bisa dicache di edge.
- `GET /api/download_chapter?url=...`:
  - Chapter Komiku diambil dari cache `web_chapter_pages` (buka chapter di
    reader terlebih dahulu agar tersimpan di cache).
  - Chapter Wurmz/CGBUM diambil dari sumbernya lalu ikut dicache di
    `web_chapter_pages`; filter konten/usia tetap diterapkan pada detail,
    chapter, dan PDF.
  - Promo/iklan difilter khusus untuk PDF. Potongan gambar `*_partN`
    digabung vertikal menjadi satu halaman, strip yang terlalu tinggi
    dipotong di celah putih, lebar maksimal 1600 px, JPEG kualitas 90, dan
    output PDF 1.7 dengan metadata serta bookmark chapter. Maksimal 300
    halaman dan total unduhan gambar dibatasi 128 MB; unduhan dihentikan bila
    klien memutus koneksi.
  - Hanya satu proses PDF global yang boleh berjalan. Per IP dibatasi
    maksimal **2 chapter PDF per hari** (`pdf_daily_limit`, default 2) dan
    diberi jeda setelah berhasil (default 120 detik, atur lewat
    `pdf_ip_cooldown_seconds` di `storage/config.php` atau env
    `TOONAMORA_PDF_IP_COOLDOWN`). Request yang bentrok mendapat HTTP 429 +
    `Retry-After`.
  - Memerlukan ekstensi `gd` dan `curl`; `storage/tmp` harus writable.

## 8. Cloudflare dan cache

Kode sudah siap di belakang Cloudflare: `CF-Connecting-IP` hanya dipercaya
bila koneksi berasal dari rentang IP edge Cloudflare (untuk rate limit dan
kuota PDF per IP), `CF-Visitor`/`X-Forwarded-Proto` hanya dipercaya dari edge
Cloudflare atau `trusted_proxies`, dan endpoint publik mengirim header cache
yang sesuai.

Langkah aktivasi (butuh akses akun Cloudflare + DNS registrar):

1. Tambahkan `toonamora.my.id` ke Cloudflare, lalu ganti nameserver di
   registrar (saat ini `ns1/ns2.domainmurah.net`) ke nameserver Cloudflare.
2. Atur SSL/TLS ke **Full (strict)**.
3. Aktifkan **Always Use HTTPS** (SSL/TLS → Edge Certificates) atau Redirect
   Rule HTTP→HTTPS. Aplikasi juga menolak POST non-HTTPS ke domain kanonik
   dengan `426`, karena redirect 301 pada POST akan menghilangkan body.
4. Buat **Cache Rules**:
   - `/api/proxy_image*` → cache eligible, Edge TTL dan Browser TTL
     **respect origin** (origin mengirim cache publik + `immutable`).
   - Opsional endpoint publik: `/api/genres`, `/api/catalog/status`,
     `/api/ui/status`, `/api/releases` → cache eligible, respect origin.
   - **Jangan** cache di edge: `/api/home`, `/api/pustaka`, `/api/search`,
     `/api/manga`, `/api/chapter`, `/api/download_chapter`, `/api/push/*`.
     Responsnya bergantung pada header filter genre pengguna;
     endpoint tersebut memakai `Cache-Control: private` agar aman di cache
     browser saja.
   - Aset statis `/assets/*` sudah memakai `immutable` 1 tahun dan bisa
     dicache otomatis oleh Cloudflare.
5. Setelah aktif, uji header respons: gambar harus memiliki `cf-cache-status`
   dan request kedua sebaiknya `HIT`.

## 9. Cek pasca-deploy

1. Buka `/` → halaman SPA tampil dan aset termuat.
2. `/api/catalog/status` → siap.
3. `/api/home`, `/api/search?q=naruto`, `/api/manga?slug=...` berjalan.
4. `/robots.txt` merespons dengan benar; `/sitemap.xml` adalah sitemap index
   yang menautkan `/sitemap-pages.xml`, `/sitemap-katalog-N.xml`, dan
   `/sitemap-chapter-N.xml` (maksimal 50.000 URL chapter per sitemap). Rute SPA
   seperti `/pustaka?tipe=manga`, `/download`, dan `/manga/<slug>` harus
   mengembalikan `<title>`, canonical, dan metadata yang sesuai di HTML awal.
5. `/storage/config.php`, `/tools/import_catalog.php`, `/cron/maintenance.php`
   harus **403/404** (tidak bisa diakses publik).
6. `/tool.php` tanpa token → 404 bila token kosong, 401 JSON bila token
   salah, dan token lewat query string tidak diterima. Semua aksi lewat GET
   mengembalikan 405.
7. Coba daftar web push di browser dan cek `POST /api/push/register`
   berhasil, lalu buka chapter dan uji unduh PDF.

## 10. Update katalog (developer)

Ekspor ulang dari database SQLite katalog:

```bash
python3 tools/export_catalog.py \
  --db /path/ke/catalog.sqlite \
  --out /tmp/catalog-export \
  --zip storage/catalog.zip
```

Upload `catalog.zip` baru ke `storage/catalog.zip`, lalu jalankan impor ulang
(CLI atau `tool.php`) seperti pada bagian 4.

## 11. Deploy UI otomatis ke cPanel

Workflow `.github/workflows/ui-release.yml` menjalankan job `Deploy UI ke cPanel`
setelah build UI dan publikasi `ui-data` sukses di branch `main`. Job tersebut
menjalankan `.github/scripts/deploy-cpanel.mjs` untuk:

1. Mengunggah hanya file yang baru/berubah ke
   `/home/omnitoon/public_html/frontend` lewat cPanel UAPI Fileman.
2. Menulis ulang `index.html` paling akhir.
3. Menghapus aset lama di `/frontend/assets` yang tidak ada di build baru.
4. Mem-push purge URL yang berubah ke Cloudflare Cache API.

Isi secrets repositori GitHub (jangan pernah menaruh nilainya di repo/log):

- `CPANEL_HOST` — host cPanel, misalnya `domain:2083` atau URL lengkap.
- `CPANEL_USER` — username cPanel.
- `CPANEL_API_TOKEN` — token UAPI cPanel dengan akses Fileman.
- `CLOUDFLARE_API_TOKEN` — token API Cloudflare berizin **Zone → Cache Purge**.
- `CLOUDFLARE_ZONE_ID` — Zone ID domain di Cloudflare.

Bila secret Cloudflare belum lengkap, upload ke cPanel tetap berjalan dan
langkah purge dilewati dengan peringatan. Kredensial hanya dibaca dari env
GitHub Actions; skrip tidak mencetak token ke log.

## Catatan batasan

Endpoint khusus aplikasi native/desktop (`/api/update*`, `/api/apk`,
`/api/storage`, `/api/image_cache`, `/api/downloads*`, `/api/offline_image`)
hanya berupa stub 403/404; web reader online tetap berjalan penuh. Cache gambar
dibersihkan oleh cron `maintenance.php`.
