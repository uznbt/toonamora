<p align="center">
  <img src="assets/banner.webp" alt="ToonAmora — manga dan komik reader" width="100%">
</p>

<p align="center">
  <a href="https://github.com/uznbt/toonamora/releases/latest"><img src="https://img.shields.io/github/v/release/uznbt/toonamora?label=rilis&color=ff4e33" alt="Rilis terbaru"></a>
  <a href="https://github.com/uznbt/toonamora/releases"><img src="https://img.shields.io/github/downloads/uznbt/toonamora/total?label=unduhan&color=ff4e33" alt="Total unduhan"></a>
  <a href="https://toonamora.my.id"><img src="https://img.shields.io/badge/Situs_web-toonamora.my.id-ff4e33?logo=googlechrome&logoColor=white" alt="Situs web ToonAmora"></a>
  <a href="https://download.toonamora.my.id"><img src="https://img.shields.io/badge/Unduh-download.toonamora.my.id-ff4e33?logo=download&logoColor=white" alt="Situs unduh ToonAmora"></a>
  <img src="https://img.shields.io/badge/Android-7.0%2B-3ddc84?logo=android&logoColor=white" alt="Android 7.0+">
  <img src="https://img.shields.io/badge/Windows-10%2F11-0078d4?logo=windows&logoColor=white" alt="Windows 10/11">
  <img src="https://img.shields.io/badge/Linux-x86__64-fcc624?logo=linux&logoColor=black" alt="Linux x86_64">
  <img src="https://img.shields.io/badge/PHP-8.6.1%2B-777bb4?logo=php&logoColor=white" alt="PHP 8.6.1+">
  <img src="https://img.shields.io/badge/Lisensi-GPL--3.0-3b82f6.svg" alt="Lisensi GPL-3.0">
</p>

<h3 align="center">Rak baca manga dan komik, langsung di perangkatmu.</h3>

<p align="center">
  ToonAmora menyatukan katalog manga, manhwa, dan manhua bahasa Indonesia
  dalam satu aplikasi. Lebih dari <b>25.000 judul</b> bisa dijelajahi lewat
  Pustaka terkurasi, pencarian, dan genre pilihan. Aplikasi native Android dan
  desktop memakai backend Rust lokal, web reader di
  <a href="https://toonamora.my.id">toonamora.my.id</a> memakai PHP + MySQL,
  dan halaman unduhan tersedia di
  <a href="https://download.toonamora.my.id">download.toonamora.my.id</a>.
</p>

<p align="center">
  <a href="https://download.toonamora.my.id">
    <img src="https://img.shields.io/badge/Unduh_ToonAmora-ff4e33?style=for-the-badge&logo=github&logoColor=white" alt="Unduh ToonAmora">
  </a>
  <a href="https://toonamora.my.id">
    <img src="https://img.shields.io/badge/Baca_di_web-18181b?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Baca di web">
  </a>
</p>

<p align="center">
  Source reader, backend Rust, web reader PHP, situs unduh, dan aplikasi
  dukungan node tersedia di repositori ini di bawah <b>GPL-3.0</b>. Binary
  siap pakai diterbitkan lewat rilis GitHub, sedangkan data katalog, UI, dan
  node diterbitkan lewat rilis data terpisah.
</p>

## Isi

- [Ringkasan komponen](#ringkasan-komponen)
- [Kenapa ToonAmora?](#kenapa-toonamora)
- [Katalog](#katalog)
- [Akun & sinkronisasi (opsional)](#akun--sinkronisasi-opsional)
- [Tampilan](#tampilan)
- [Unduhan](#unduhan)
- [Pembaruan aplikasi](#pembaruan-aplikasi)
- [Notifikasi](#notifikasi)
- [Web reader PHP & situs unduh](#web-reader-php--situs-unduh)
- [Workflow rilis](#workflow-rilis)
- [Build dari source](#build-dari-source)
- [Struktur repositori](#struktur-repositori)
- [Keamanan & privasi](#keamanan--privasi)
- [Lisensi](#lisensi)

## Ringkasan komponen

| Komponen | Lokasi | Teknologi | Peran |
|---|---|---|---|
| Aplikasi native | `toonamora-reader/` + `rust-server/` | React 19, Vite 8, Tailwind 4, Tauri 2, Rust/Axum | Aplikasi Android, Windows, dan Linux; UI dan katalog diunduh terpisah, mendukung offline, mirror, dan pembaruan aplikasi. |
| Core Rust | `rust-server/` | Rust, Axum, SQLite, container `play.db.omz` | Library `toonamora` untuk shell Tauri dan binary mandiri: API, scraper, katalog, proxy gambar, PDF, sinkronisasi UI/katalog, notifikasi, dan update APK. |
| Web reader | `php-web/` | PHP native 8.6.1+, MySQL/MariaDB, aset React hasil build | Reader online di `toonamora.my.id`: katalog, PDF, web push, SEO, sitemap, share card, impor katalog, dan perawatan lewat CLI/cron/`tool.php`. |
| Situs unduh | `site/` | HTML, CSS, JavaScript, fungsi serverless Vercel | Halaman unduhan di `download.toonamora.my.id`; daftar paket diambil dari GitHub Releases lewat `/api/releases`. |
| Akun & sinkronisasi | `supabase/migrations/` + `docs/SUPABASE.md` | Supabase Auth + Postgres RLS | Sinkronisasi opsional bookmark, riwayat, chapter terbaca, dan pengaturan. |
| Launcher mandiri | `run.sh`, `run.bat` | Bash / Windows batch | Menyiapkan database, membangun/menjalankan backend Rust, dan menjalankan preload katalog. |
| Aplikasi dukungan node | `toonamora-reader/node-helper/` | Android, `cloudflared` | APK tanpa ikon peluncur untuk mirror Cloudflare Tunnel dari aplikasi utama. |

## Kenapa ToonAmora?

| | Fitur | Keterangan |
|:---:|---|---|
| 📚 | **Satu rak, banyak sumber** | Katalog Komiku, Wurmz, dan CGBUM digabung dengan alias kanonik agar judul yang sama tidak muncul berulang. |
| 🗂️ | **Pustaka terkurasi** | 34 genre pilihan dengan tab Manga, Manhwa, dan Manhua. Indeks genre lengkap tetap tersedia, termasuk genre yang disembunyikan. |
| 🛡️ | **Filter genre** | Genre sensitif disembunyikan secara default. Judul yang terblokir menampilkan layar **Genre terblokir** dengan tombol untuk membuka genre di judul itu saja, atau kelola semuanya lewat **Pengaturan → Konten & filter**. |
| 📖 | **Reader yang nyaman** | Mode baca vertikal, riwayat chapter, bookmark lokal, antrean baca sampai 30 chapter, dan pintasan keyboard lengkap (`Spasi`, `+`/`-`, `0`, `A`/`D` atau panah, `F`, `?`). Scroll otomatis berhenti sebentar saat disentuh lalu lanjut sendiri; layar bisa dijaga tetap menyala dan orientasi dikunci di Android. Di akhir chapter ada gerbang bergulir untuk memuat chapter berikutnya. |
| 🔐 | **Akun opsional** | Daftar dan masuk dengan username dan kata sandi (minimal 6 karakter) untuk menyinkronkan bookmark, riwayat, chapter terbaca, dan pengaturan. Reader tetap berjalan penuh tanpa akun. |
| 📥 | **Baca tanpa internet** | Di aplikasi, chapter offline ditandai centang, unduhan massal berjalan berurutan dengan progres halaman, unduhan manual diprioritaskan, dan bab berikutnya bisa diunduh otomatis 1–3 chapter. Di browser, tombol unduh membuat PDF chapter langsung dari server. |
| 🖼️ | **Proxy gambar** | Cover dan halaman dimuat lewat backend sendiri dengan daftar host diizinkan, cache, dan varian WebP responsif di web; gambar yang sudah dibaca tetap bisa dipakai saat offline. |
| ⚡ | **Backend Rust lokal** | Aplikasi native menjalankan server Axum di perangkat, tanpa server terpisah. Mode app-only mewajibkan token sesi acak untuk WebView. |
| 🌐 | **Web reader lengkap** | `toonamora.my.id` memakai PHP + MySQL untuk API, metadata SEO di HTML awal, sitemap dinamis, share card, web push, PDF, dan cache gambar. |
| 🔔 | **Notifikasi** | Push Firebase untuk Android/browser, notifikasi sistem desktop, pemeriksaan chapter dan judul baru di HP tiap ±15 menit, ringkasan judul baru harian, dan pengingat setelah 7 hari tidak membuka aplikasi. Semua bisa diatur di **Pengaturan → Notifikasi**. |
| 🔄 | **Pembaruan terverifikasi** | APK bisa dilanjutkan, dicek SHA-256, lalu dipasang dari cache lokal; katalog, UI, dan aplikasi dukungan node juga punya manifest dan checksum sendiri. |
| 🎨 | **UI terpisah dari APK** | Perubahan tampilan dirilis lewat `ui-data` (zip + SHA-256) dan dipasang otomatis tanpa membangun ulang APK. Nomor versi UI tampil di **Pengaturan → Pembaruan**. |
| 🌐 | **Mirror opsional** | Bagikan rak bacaan lewat Cloudflare Tunnel langsung dari HP atau desktop. Token tunnel tidak pernah ikut di rilis mana pun. |
| 🔋 | **Tetap hidup** | Foreground service opsional menjaga aplikasi Android tetap berjalan setelah keluar atau di-swipe dari Recent Apps. Bisa dinyalakan di **Pengaturan → Latar belakang**. |
| 📱 | **Situs unduh terpisah** | Halaman statis di Vercel menampilkan paket per platform, versi, ukuran, tanggal rilis, checksum, dan panduan pemasangan langsung dari GitHub Releases. |

## Katalog

Katalog bawaan per Desember 2026 berisi **25.071 judul**. Pustaka memakai
34 genre kurasi, sedangkan `/api/genres` menyediakan indeks genre lengkap
dengan penanda `sensitive` untuk konten dewasa. Di container saat ini ada
301 nilai genre dan 278 key genre; pengguna hanya melihat daftar yang sudah
disaring sesuai pengaturan.

- **Aplikasi native:** katalog tidak lagi tertanam di APK atau binary desktop.
  Saat pertama dijalankan, aplikasi mengunduh `catalog-manifest.json` dan
  `play.db.omz` dari rilis `catalog-data` dengan progres, resume, dan
  verifikasi SHA-256. Setelah tersimpan di folder data, aplikasi bisa dibuka
  tanpa internet. Bila katalog lokal sudah lebih baru, baris lokal tidak
  ditimpa saat katalog baru dipasang.
- **Backend Rust mandiri:** `toonamora-server` memakai `play.db.omz` atau
  `play.db` di folder data; bila belum ada, core mengunduh katalog dan
  mengembalikan `503 catalog_required` sampai siap. `run.sh`/`run.bat` memakai
  container lokal bila tersedia. Format container adalah SQLite berchunk zstd
  512 KiB (`toonamora-zstd-v1`) yang dibaca lewat VFS `toonamora` tanpa
  ekstraksi penuh.
- **Web reader PHP:** katalog diimpor ke MySQL/MariaDB dari `catalog.zip`
  (`catalog/manifest.json` + file `*.jsonl.gz`) memakai
  `php-web/tools/import_catalog.php` atau `tool.php`; skema tabel diselaraskan
  otomatis dari `php-web/schema.sql`. Ekspor ulang dari SQLite memakai
  `python3 php-web/tools/export_catalog.py`. Selama katalog belum siap, endpoint
  publik mengembalikan `503` dengan kode `catalog_required`, kecuali
  status/unduh katalog, pembaruan UI, rilis, dan push.

Genre sensitif disembunyikan secara default; judul yang terblokir menampilkan
tombol untuk menampilkan genre pada judul tersebut saja, tanpa perlu mengisi
umur.

## Akun & sinkronisasi (opsional)

Login memakai Supabase Auth dan tabel `user_sync_items` dengan RLS. Aplikasi
menyimpan data ke perangkat lebih dulu; akun hanya menambahkan sinkronisasi
antarperangkat. Yang disinkronkan adalah `bookmarks`, `history`, `read`, dan
`settings` (tema, filter genre, rekomendasi, retensi dan unduh otomatis,
autoscroll, orientasi/layar tetap menyala, preferensi notifikasi). Katalog,
file chapter offline, cache gambar, posisi baca per halaman, status tunnel, dan
`local_blocked_slugs` tidak ikut disinkronkan.

- **Username:** 3–24 karakter, huruf/angka/titik/garis bawah/tanda hubung,
  tidak diawali atau diakhiri titik/tanda hubung, dan tidak peka huruf besar.
  Supabase memakai alamat internal `<username>@users.toonamora.my.id`.
- **Kata sandi:** minimal **6 karakter**, sama dengan default Supabase. Tidak
  ada pemulihan kata sandi lewat email karena mode username tidak memakai email
  sungguhan; kata sandi bisa diganti dari `/akun` selama masih masuk, atau
  admin mereset akun lewat dashboard Supabase.
- **Keamanan akun:** matikan **Confirm email** di provider Email Supabase agar
  akun baru langsung aktif; jangan pernah menaruh `service_role`/secret key di
  frontend, APK, atau workflow — cukup publishable key dan RLS. Perlindungan
  kata sandi bocor (HaveIBeenPwned) opsional dan memerlukan Supabase Pro ke atas
  atau self-hosted dengan `GOTRUE_PASSWORD_HIBP_ENABLED=true`.
- **Sinkronisasi:** data lokal ditulis lebih dulu, lalu digabung saat login.
  Perubahan dikirim per item dengan baseline hash, penghapusan bookmark memakai
  tombstone, dan konflik diselesaikan per item. Realtime dipakai saat tersedia;
  bila putus, aplikasi menarik data tiap menit. Data akun lama dibackup lokal
  dengan kunci `toonamora_local_backup_v1:<user-id>` saat berganti akun.
- **Tanpa konfigurasi:** bila `VITE_SUPABASE_URL` dan
  `VITE_SUPABASE_PUBLISHABLE_KEY` kosong, build tetap berjalan dan halaman login
  menampilkan bahwa login belum aktif.

Panduan membuat project, menjalankan migration, mengatur login username, dan
variabel GitHub Actions ada di [`docs/SUPABASE.md`](docs/SUPABASE.md).

## Tampilan

| Beranda desktop | Pustaka |
|:---:|:---:|
| <img src="assets/home-desktop.webp" alt="Beranda ToonAmora di desktop" width="100%"> | <img src="assets/pustaka-desktop.webp" alt="Pustaka dengan genre dan katalog manga" width="100%"> |

| Detail manga | Mode baca |
|:---:|:---:|
| <img src="assets/detail-desktop.webp" alt="Halaman detail manga" width="100%"> | <img src="assets/reader-desktop.webp" alt="Mode baca chapter" width="100%"> |

<table align="center">
  <tr>
    <td align="center"><img src="assets/home-mobile.webp" alt="Beranda ToonAmora di HP" width="300"></td>
    <td align="center"><img src="assets/download-mobile.webp" alt="Halaman unduh APK Android" width="300"></td>
  </tr>
</table>

Arah visual, palet, tipografi, dan aturan interaksi ada di
[`DESIGN.md`](DESIGN.md).

## Unduhan

Halaman unduhan utama ada di
[**download.toonamora.my.id**](https://download.toonamora.my.id), dengan
panduan per platform di `/android`, `/windows`, `/macos`, `/linux`, `/pasang`,
`/faq`, dan `/sumber`. Semua tautan mengarah ke aset rilis GitHub terbaru dan
dilengkapi checksum. Rilis juga bisa dilihat langsung di
[GitHub Releases](https://github.com/uznbt/toonamora/releases/latest).

> [!TIP]
> Belum tahu harus pilih APK yang mana? Ambil **ToonAmora-universal.apk**.
> APK ini berisi arm64-v8a dan armeabi-v7a, jadi cocok untuk hampir semua HP.

### 🤖 Android

| Berkas | Cocok untuk |
| --- | --- |
| [ToonAmora-universal.apk](https://github.com/uznbt/toonamora/releases/latest/download/ToonAmora-universal.apk) | Hampir semua HP. Pilih ini kalau ragu. |
| [ToonAmora-arm64-v8a.apk](https://github.com/uznbt/toonamora/releases/latest/download/ToonAmora-arm64-v8a.apk) | HP Android 64-bit ARM modern. |
| [ToonAmora-armeabi-v7a.apk](https://github.com/uznbt/toonamora/releases/latest/download/ToonAmora-armeabi-v7a.apk) | HP Android 32-bit ARM yang lebih lama. |
| [ToonAmora-x86_64.apk](https://github.com/uznbt/toonamora/releases/latest/download/ToonAmora-x86_64.apk) | Emulator x86_64. Statusnya eksperimental. |

Ukuran APK lebih kecil karena katalog `play.db.omz`, UI, cloudflared, dan token
tidak lagi tertanam. Katalog dan UI diunduh sekali saat aplikasi pertama dibuka;
selama UI belum siap, splash hanya menampilkan logo. Minimal Android 7.0
(`minSdk 24`). APK dipasang di luar Play Store, jadi Android akan meminta izin
pemasangan sekali. Tautan `https://toonamora.my.id/manga/...` juga bisa
membuka aplikasi Android lewat App Links.

### 🪟 Windows

| Berkas | Keterangan |
| --- | --- |
| `ToonAmora_<versi>_x64-setup.exe` | Installer NSIS |
| `ToonAmora_<versi>_x64_en-US.msi` | Installer MSI |
| `ToonAmora-<versi>-windows-x64-portable.zip` | Versi portable |
| [toonamora-desktop.exe](https://github.com/uznbt/toonamora/releases/latest/download/toonamora-desktop.exe) | Binary langsung tanpa installer |

> [!WARNING]
> Paket Windows belum ditandatangani. SmartScreen bisa menampilkan peringatan.
> Verifikasi checksum dulu, lalu pilih **More info → Run anyway** hanya jika
> berkasnya cocok.

### 🐧 Linux

| Berkas | Distro |
| --- | --- |
| `ToonAmora_<versi>_amd64.deb` | Debian, Ubuntu, Kali, Linux Mint |
| `ToonAmora-<versi>-1.x86_64.rpm` | Fedora, openSUSE |
| `ToonAmora_<versi>_amd64.AppImage` | Semua distro x86_64 |
| `ToonAmora-<versi>-linux-x86_64-portable.tar.gz` | Semua distro x86_64 |
| `toonamora-bin-<versi>-1-x86_64.pkg.tar.zst` | Arch, Manjaro |

Contoh pemasangan (ganti `1.0.111` dengan versi terbaru):

```sh
# Debian/Ubuntu
sudo apt install ./ToonAmora_1.0.111_amd64.deb

# Fedora/openSUSE
sudo dnf install ./ToonAmora-1.0.111-1.x86_64.rpm

# Arch/Manjaro
sudo pacman -U toonamora-bin-1.0.111-1-x86_64.pkg.tar.zst

# AppImage
chmod +x ToonAmora_1.0.111_amd64.AppImage
./ToonAmora_1.0.111_amd64.AppImage
```

### 🍎 macOS

Halaman unduh punya bagian macOS untuk paket DMG/zip universal, Apple Silicon,
dan Intel bila tersedia di rilis. Workflow rilis resmi saat ini membangun
Android, Windows, Linux, dan Arch; paket macOS dapat dibangun dari source
dengan ad-hoc signing (`signingIdentity: "-"`) seperti dijelaskan di
[`toonamora-reader/src-tauri/README.md`](toonamora-reader/src-tauri/README.md).
Pada peluncuran pertama, klik kanan aplikasi lalu pilih **Open** untuk melewati
Gatekeeper.

> [!NOTE]
> Jangan jalankan ToonAmora dengan `sudo`. Kalau aplikasi atau `run.sh`
> terlanjur dijalankan lewat `sudo`, ToonAmora akan mengalihkan dirinya ke user
> asal tanpa sudo. Root murni tanpa user asal akan ditolak supaya data tidak
> tertulis ke folder `/root`.

## Memasang di Android

1. Unduh `ToonAmora-universal.apk` dari halaman unduhan atau rilis GitHub.
2. Izinkan browser atau pengelola berkas memasang aplikasi dari sumber tidak dikenal.
3. Buka APK dan tunggu proses pemasangan selesai.
4. Untuk pembaruan berikutnya, buka **Pengaturan → Pembaruan**, lalu tekan
   **Perbarui sekarang**.

Mulai rilis setelah v0.1.8, APK ditandatangani **release key ToonAmora**.
Karena v0.1.8 dan sebelumnya memakai debug key, pengguna lama harus mencadangkan
data lalu **uninstall sekali** sebelum memasang APK baru. Data lokal (bookmark,
riwayat, dan unduhan) ikut terhapus. Rilis setelahnya memakai kunci yang sama,
jadi pembaruan biasa kembali berjalan.

> [!WARNING]
> Kunci tanda tangan berubah setelah v0.1.8. Jangan memasang APK baru di atas
> v0.1.8 tanpa uninstall; Android akan menolak pemasangan karena sertifikatnya
> berbeda.

> [!NOTE]
> Pengguna v0.1.7 perlu memasang v0.1.8 secara manual satu kali. Setelah itu
> pembaruan dalam aplikasi memakai server lokal yang mendukung resume dan
> verifikasi SHA-256.

## Verifikasi checksum

Setiap rilis aplikasi menyertakan dua berkas checksum:

- [SHA256SUMS.txt](https://github.com/uznbt/toonamora/releases/latest/download/SHA256SUMS.txt) untuk semua aset rilis
- [SHA256SUMS-apk.txt](https://github.com/uznbt/toonamora/releases/latest/download/SHA256SUMS-apk.txt) khusus keempat APK Android

Linux:

```sh
sha256sum -c SHA256SUMS.txt
sha256sum -c SHA256SUMS-apk.txt
```

Windows PowerShell:

```powershell
Get-FileHash .\ToonAmora-universal.apk -Algorithm SHA256
```

Bandingkan hasilnya dengan isi berkas checksum. Jangan pasang berkas yang
hash-nya tidak cocok.

## Pembaruan aplikasi

- **Rilis aplikasi:** versi aplikasi saat ini `1.0.111` (lihat
  `toonamora-reader/package.json` dan `tauri.conf.json`). Workflow
  `.github/workflows/release.yml` menerbitkan APK Android (4 varian), paket
  Windows (NSIS, MSI, portable, exe), Linux (deb, rpm, AppImage, tar.gz
  portable), Arch (`.pkg.tar.zst`), checksum, dan data katalog. Tag rilis
  memakai format `vX.Y.Z`.
- **APK:** aplikasi meminta server lokal mengunduh APK dari repositori ini.
  Unduhan bisa dilanjutkan setelah terputus, disimpan per tag, diverifikasi
  ukuran + SHA-256 dari GitHub, lalu disajikan ke Android lewat loopback.
  Pembaruan APK juga memakai jalur ini; cache APK versi yang sudah terpasang
  dibersihkan setelah versi baru terpasang.
- **UI terpisah (`ui-data`):** workflow manual **Build UI**
  (`.github/workflows/ui-release.yml`) membangun frontend Vite, mengemas
  `ui.zip` + `ui-manifest.json` (versi, ukuran, SHA-256, `min_app_version`,
  `commit`), memperbarui rilis `ui-data`, lalu pada branch `main` menyinkronkan
  build ke cPanel (`/frontend`) dan melakukan purge cache Cloudflare. APK dan
  binary desktop tidak dibangun ulang. Aplikasi memeriksa manifest saat startup
  dan tiap 6 jam, menolak versi yang tidak kompatibel, memverifikasi SHA-256,
  mengekstrak dengan aman ke `<folder data>/ui/<versi>/`, lalu menulis
  `active.json` secara atomik. UI aktif tetap disajikan dari origin loopback
  yang sama. Nomor versi UI diambil dari meta `toonamora-ui-version` yang
  disisipkan server lokal/native, dengan fallback konstanta build
  `VITE_UI_VERSION`/timestamp; **Pengaturan → Pembaruan** menampilkan
  `Versi UI <nomor>`. Halaman yang masih terbuka memeriksa `/api/ui/status` dan
  memuat ulang sekali setelah UI baru aktif.
- **Katalog (`catalog-data`):** job `catalog_data` di workflow rilis membangun
  `catalog-manifest.json` dari `play.db.omz` dan mengunggah keduanya ke rilis
  `catalog-data`. Aplikasi mengunduh sekali saat pertama jalan atau saat
  katalog baru dipasang, dengan progress, resume, dan SHA-256.
- **Node (`node-data`):** workflow manual `.github/workflows/node-release.yml`
  membangun APK aplikasi dukungan node (`arm64-v8a`, `armeabi-v7a`, `x86_64`)
  dan menyertakan cloudflared desktop untuk Linux, Windows, dan macOS, lalu
  menerbitkan `node-manifest.json` ke rilis `node-data`. Token tunnel tidak
  pernah disertakan. Aplikasi dukungan Android bisa diperbarui sendiri lewat
  manifest dan `versionCode` tanpa menimpa APK utama.
- **Versi UI di web:** build web statis (`php-web/frontend`) memakai konstanta
  versi build, sedangkan `/api/ui/status` web PHP mengembalikan versi `0`
  (tidak memakai sinkronisasi UI native).
- **Pengaturan → Pembaruan:** menampilkan versi aplikasi dan versi UI,
  memeriksa rilis GitHub, menampilkan catatan rilis, serta menyediakan tombol
  unduh/perintah pemasangan sesuai platform. Pemeriksaan update memakai
  verifikasi TLS normal dan menolak APK tanpa checksum SHA-256.

Endpoint pembaruan native dan `/api/apk` hanya melayani loopback, bukan dari
domain publik. Di web PHP, endpoint storage/unduhan mengembalikan `403`
sedangkan endpoint pembaruan/APK mengembalikan `404`.

## Notifikasi

- **Jenis:** rilis aplikasi, chapter baru dari judul di Pustaka, ringkasan
  judul baru (digabung sekali sehari sekitar pukul 10.00 WIB / 03.00 UTC), dan
  pengingat setelah 7 hari tidak membuka aplikasi. Semua bisa dinyalakan atau
  dimatikan di **Pengaturan → Notifikasi**, lengkap dengan tombol tes dan
  peringatan bila kanal notifikasi diblokir.
- **Android:** menerima push Firebase walau aplikasi ditutup. Selain push dari
  server, aplikasi memeriksa chapter dan judul baru langsung di HP tiap
  ±15 menit (WorkManager) selama aplikasi pernah dibuka dan Pustaka
  tersinkron. Langganan topik FCM yang gagal dicoba ulang saat aplikasi dibuka
  kembali. Pengingat 7 hari dijadwalkan ulang setiap kunjungan; kartu
  notifikasi membuka halaman terkait.
- **Browser/web:** web push memakai Firebase Cloud Messaging dengan service
  worker `/firebase-messaging-sw.js`, topik `toonamora-release`,
  `toonamora-new-series`, dan topik per judul di Pustaka. Pendaftaran dan
  penghapusan langganan lewat `POST /api/push/register` dan
  `POST /api/push/unregister`; di web PHP data langganan disimpan di MySQL.
- **Desktop:** menampilkan notifikasi sistem selama aplikasi berjalan; klik
  notifikasi membuka halaman terkait. Notifikasi desktop Linux memakai ikon
  ToonAmora yang dibundel.
- **Pengiriman:** workflow **Notifikasi pustaka**
  (`.github/workflows/library-updates.yml`) berjalan tiap 30 menit
  (`7,37 * * * *`) dan bisa dijalankan manual; snapshot disimpan di cache
  Actions. Workflow **Kirim notifikasi uji** (`.github/workflows/notify.yml`)
  mengirim notifikasi rilis uji. Server web PHP memverifikasi tanda tangan
  admin Ed25519 untuk endpoint `GET /api/push/subscriptions` dan
  `POST /api/push/prune` yang dipakai workflow; public key ada di
  `php-web/config.example.php` (`push_public_key`) dan harus sama dengan
  secret `PUSH_API_PRIVATE_KEY` di Actions.

## Web reader PHP & situs unduh

### `php-web/` — reader dan API di `toonamora.my.id`

Web reader memakai **PHP native 8.6.1+ tanpa Composer/framework/CMS**, database
MySQL/MariaDB, dan aset frontend React hasil build di `php-web/frontend/`.
Kode sintaks tetap kompatibel dengan PHP 8.1+, tetapi produksi wajib memakai
rilis keamanan terbaru (saat ini PHP 8.6.1, dirilis 17 Desember 2026).
Fitur utamanya:

- Semua fitur reader di browser: beranda, Pustaka, pencarian, detail, reader,
  bookmark, riwayat (lokal + akun opsional Supabase), filter genre, dan tema.
- Metadata SEO diinjeksikan di HTML awal (`index.php`): title, description,
  canonical, Open Graph/Twitter, JSON-LD, redirect URL kanonik/alias, halaman
  status 404 tetap desain lama. `sitemap.php` membuat sitemap index beserta
  sitemap halaman, katalog, dan chapter (maksimal 50.000 URL chapter per file;
  `/sitemap-manga-N.xml` dialihkan ke `/sitemap-katalog-N.xml`).
- `GET /api/share_image` membuat gambar pratinjau tautan (JPEG) dengan logo dan
  wordmark ToonAmora.
- `GET /api/proxy_image?url=...&w=...` mengambil gambar hanya dari host yang
  diizinkan, memblokir SSRF/redirect berbahaya, menyimpan cache di disk dengan
  ETag/304, serta membuat varian WebP responsif untuk lebar terdaftar (80–1920
  px, kualitas 78) memakai GD.
- `GET /api/download_chapter?url=...` membuat PDF chapter: chapter Komiku
  diambil dari cache `web_chapter_pages` (buka chapter dulu di reader agar
  tersimpan), sedangkan Wurmz/CGBUM diambil dari sumber lalu ikut dicache.
  Potongan `*_partN` digabung vertikal, strip terlalu tinggi dipotong di celah
  putih, lebar maksimal 1600 px, JPEG kualitas 90, PDF 1.7 dengan metadata dan
  bookmark. Maksimal 300 halaman dan 128 MB gambar.
  Hanya satu proses PDF global; per IP dibatasi **2 chapter per hari (UTC)**
  dan jeda **120 detik** setelah berhasil (bisa diatur lewat
  `pdf_daily_limit`/`pdf_ip_cooldown_seconds` atau env
  `TOONAMORA_PDF_DAILY_LIMIT`/`TOONAMORA_PDF_IP_COOLDOWN`), dengan respons
  `429` + `Retry-After` saat bentrok.
- **Web push:** endpoint `/api/push/register`, `/api/push/unregister`,
  `/api/push/subscriptions`, dan `/api/push/prune`; nonce dan langganan
  disimpan di MySQL; endpoint admin wajib tanda tangan Ed25519. Rate limit
  berbasis file tersedia untuk endpoint sensitif.
- **Impor katalog:** `php-web/tools/import_catalog.php` (CLI, resume otomatis,
  `--fresh`, `--zip`, `--max-seconds`) atau `tool.php` untuk hosting tanpa SSH.
  `tool.php` hanya aktif bila `tool_token` diisi rahasia minimal 32 karakter,
  hanya menerima `POST`, dan token harus dikirim lewat header
  `X-Toonamora-Tool-Token` atau body — bukan query string. Aksi yang tersedia:
  `status`, `import`, `maintenance`, `refresh_home`, `rebuild_aliases`.
- **Cron:** `cron/maintenance.php` membersihkan nonce push, cache gambar, dan
  file sementara; `cron/refresh_home.php` memperbarui cache beranda.
- **Deploy:** siap untuk cPanel/LiteSpeed dan Cloudflare (SSL Full strict,
  header cache, trusted proxies, `CF-Connecting-IP` hanya dipercaya dari rentang
  edge Cloudflare). Folder `storage/` harus writable dan dilindungi
  `.htaccess`; `.htaccess` juga memblokir `app/`, `tools/`, `cron/`, `schema.sql`,
  `config.example.php`, log, arsip, dan dotfile.
- **Endpoint khusus native** (`/api/storage`, `/api/image_cache`,
  `/api/downloads*`, `/api/offline_image`, `/api/update*`, `/api/apk`) hanya
  berupa stub di web PHP (`403` untuk storage/unduhan, `404` untuk
  pembaruan/APK); web reader online tetap berjalan penuh.
- **Frontend:** folder `php-web/frontend/` adalah salinan build statis yang
  disinkronkan oleh job `deploy-cpanel` pada workflow **Build UI**; jangan edit
  manual. Workflow **Deploy PHP** menyinkronkan source PHP (tanpa menimpa
  `frontend/` dan data runtime `storage/`), dan **Rebuild Alias PHP** membangun
  ulang tabel alias di database produksi.

Prasyarat hosting, ekstensi PHP (`pdo_mysql`, `curl`, `gd`, `mbstring`,
`openssl`, `sodium`, `zip`, `zlib`), konfigurasi `storage/config.php`, impor
katalog, cron, web push, caching Cloudflare, dan daftar secret GitHub Actions
ada di [`php-web/DEPLOY.md`](php-web/DEPLOY.md).

### `site/` — halaman unduh di `download.toonamora.my.id`

Halaman statis untuk Vercel dengan fungsi serverless `site/api/releases.js`
yang mem-proxy GitHub Releases (cache edge 10 menit, fallback ke rilis stabil
sebelumnya untuk platform yang belum ada di rilis terbaru). Halaman yang
tersedia: `/`, `/android`, `/windows`, `/macos`, `/linux`, `/pasang`, `/faq`,
`/sumber`. Variabel `GITHUB_TOKEN` opsional menaikkan kuota GitHub API dari 60
menjadi 5.000 permintaan per jam. Untuk lokal, jalankan `npx vercel dev` di
folder `site/` karena `/api/releases` tidak hidup di server statis biasa.
Detail lain ada di [`site/README.md`](site/README.md).

## Workflow rilis

| Workflow | Berkas | Pemicu | Fungsi |
|---|---|---|---|
| Pemeriksaan build | `.github/workflows/check.yml` | Manual | Build frontend (`npm run build`) dan `cargo check` untuk desktop. |
| Build & Release | `.github/workflows/release.yml` | Push tag `v*` atau manual | Membuat rilis, mempublikasikan `catalog-data`, membangun APK Android (4 varian), paket Linux/Windows/Arch, checksum, catatan rilis, dan notifikasi push. |
| Build UI | `.github/workflows/ui-release.yml` | Manual | Build frontend, kemas `ui.zip` + `ui-manifest.json`, publikasikan ke `ui-data`, lalu deploy frontend ke cPanel dan purge Cloudflare pada branch `main`. |
| Build Node Data | `.github/workflows/node-release.yml` | Manual | Build APK aplikasi dukungan node (3 ABI), unduh cloudflared desktop, terbitkan `node-data` + manifest. |
| Notifikasi pustaka | `.github/workflows/library-updates.yml` | Terjadwal `7,37 * * * *` atau manual | Cek chapter/judul baru dan kirim notifikasi FCM/web push lewat API web. |
| Kirim notifikasi uji | `.github/workflows/notify.yml` | Manual | Mengirim satu notifikasi FCM rilis uji. |
| Deploy PHP | `.github/workflows/deploy-php.yml` | Manual | Menyinkronkan source `php-web/` ke cPanel lewat UAPI Fileman tanpa menyentuh frontend dan data runtime. |
| Rebuild Alias PHP | `.github/workflows/rebuild-php-aliases.yml` | Manual | Membangun ulang tabel alias `web_manga_alias` di MySQL produksi. |

Secret/variable utama yang dipakai workflow: `VITE_SUPABASE_URL`,
`VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_FIREBASE_VAPID_KEY`,
`GOOGLE_SERVICES_JSON_B64`, `ANDROID_RELEASE_KEYSTORE_B64`,
`ANDROID_RELEASE_KEYSTORE_PASSWORD`, `ANDROID_RELEASE_KEY_ALIAS`,
`ANDROID_RELEASE_KEY_PASSWORD`, `FIREBASE_SERVICE_ACCOUNT`,
`PUSH_API_PRIVATE_KEY`, `CPANEL_HOST`, `CPANEL_USER`, `CPANEL_API_TOKEN`,
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ZONE_ID`, dan opsional
`TOONAMORA_API_BASE`. Jangan pernah menaruh nilai secret di repo.

## Build dari source

Prasyarat umum: Node.js 22+, Rust stable (minimal 1.85 untuk edisi 2024 sesuai
pemeriksaan `run.sh`), dependensi Tauri untuk platformmu, dan PHP 8.6.1+ dengan
ekstensi di atas untuk web reader (produksi; sintaks tetap kompatibel dengan
PHP 8.1+). Untuk Android diperlukan Android SDK/NDK atau toolchain portable di
`rust-server/scripts/setup-android-portable.sh`.

### Frontend

```sh
cd toonamora-reader
npm ci
npm run build
```

Hasil build ada di `toonamora-reader/dist/`.

### Backend Rust mandiri

```sh
cd rust-server
cargo build --release
./target/release/toonamora-server
```

`toonamora-server` bind ke `127.0.0.1:8080` secara default. Binary lain:
`toonamora-preload` (pemanas cache metadata/chapter), `toonamora-sync` (sinkron
katalog Komiku/Wurmz/CGBUM ke database mentah), dan `toonamora-dbpack`
(`pack`, `unpack`, `check`, `aliases`, `info`, `compact`, `sql` untuk container
`play.db.omz`). Dokumentasi core dan variabel lingkungan lengkap ada di
[`rust-server/README.md`](rust-server/README.md).

Environment penting:

| Variabel | Fungsi |
|---|---|
| `TOONAMORA_HOST` / `TOONAMORA_PORT` (`PORT`) | Alamat bind server mandiri; default `127.0.0.1:8080`. Alias `MANGATERMUX_*` diterima. |
| `TOONAMORA_BASE_DIR` | Folder data aplikasi (DB, cache, UI, unduhan). |
| `TOONAMORA_DB`, `TOONAMORA_DIST` | Path database dan folder frontend; default mengikuti folder proyek. |
| `TOONAMORA_APP_ONLY=1` | Wajibkan token sesi acak per peluncuran untuk akses loopback (dipakai shell desktop/Android; request proxy tunnel yang sudah dibuka dikecualikan). |
| `TOONAMORA_CATALOG_MANIFEST_URL`, `TOONAMORA_UI_MANIFEST_URL` | Override URL manifest untuk pengujian lokal. |
| `TOONAMORA_UI_AUTO_UPDATE=0` | Matikan pemeriksaan UI otomatis saat pengembangan. |
| `TOONAMORA_IMAGE_CACHE_MB`, `TOONAMORA_IMAGE_CACHE_DAYS` | Batas cache gambar (default 256 MB, segar 30 hari). |
| `MANGATERMUX_*` (`HOST`, `PORT`, `BASE_DIR`, `DB`, `DIST`, `APP_ONLY`) | Nama lama yang tetap didukung. |

### Pengembangan frontend + backend

Vite dev server bind ke `127.0.0.1:5173` dan mem-proxy `/api` ke
`VITE_API_TARGET`, dengan default `http://127.0.0.1:5000`. Bila backend Rust
berjalan di port default `8080`, arahkan proxy secara eksplisit:

```sh
# terminal 1
cd rust-server && cargo run --release

# terminal 2
cd toonamora-reader
VITE_API_TARGET=http://127.0.0.1:8080 npm run dev
```

Atau jalankan backend di port 5000 dengan `PORT=5000 cargo run --release`.
Untuk pengembangan desktop Tauri, `npm run desktop:dev` memakai `npm run dev`
(Otomatis memakai `http://localhost:5173` sebagai `devUrl`). Build debug desktop
masih membaca `dist` lokal; build rilis tidak.

### Desktop Tauri

```sh
cd toonamora-reader
npm ci
npx tauri build --no-bundle   # binary saja
npx tauri build               # plus paket .deb/.AppImage/.rpm dsb.
```

Binary hasil build ada di `src-tauri/target/release/`. Paket AppImage
membutuhkan `patchelf`. Build rilis desktop **tidak** menanam frontend atau
katalog; UI diunduh dari `ui-data` dan katalog dari `catalog-data` saat pertama
jalan. Pada peluncuran pertama tanpa UI tersimpan, jendela desktop menunggu
sinkronisasi UI selesai. Untuk build Windows/macOS, signing, lokasi data
aplikasi, dan detail tunnel, lihat
[`toonamora-reader/src-tauri/README.md`](toonamora-reader/src-tauri/README.md).

### Android dan aplikasi dukungan node

```sh
bash rust-server/scripts/setup-android-portable.sh
source ~/Android/ToonAmora/env.sh
cd toonamora-reader
npm ci
npx tauri android init
npx tauri android build --apk --target aarch64
```

APK debug ada di
`toonamora-reader/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk`.
Untuk aplikasi dukungan node, letakkan cloudflared di
`node-helper/src/main/jniLibs/<abi>/libcloudflared.so` (unduh dari rilis resmi
Cloudflare; file ini diabaikan git), lalu jalankan wrapper Gradle Tauri:

```sh
cd toonamora-reader/node-helper
../src-tauri/gen/android/gradlew assembleRelease -PtoonamoraAbi=arm64-v8a
```

Build resmi memakai release key dan `node-release.yml` membangun ketiga ABI.
Tanpa keystore rilis, build jatuh ke debug key dan tidak bisa diikat oleh APK
utama rilis. Detail alur token, Keystore, foreground service, dan mirror ada di
[`toonamora-reader/src-tauri/README.md`](toonamora-reader/src-tauri/README.md).

### Web reader PHP

Panduan langkah demi langkah ada di [`php-web/DEPLOY.md`](php-web/DEPLOY.md).
Ringkasnya:

```sh
# 1. Siapkan config dari php-web/config.example.php -> php-web/storage/config.php
# 2. Ekspor katalog dari SQLite bila perlu:
python3 php-web/tools/export_catalog.py \
  --db /path/ke/catalog.sqlite \
  --out /tmp/catalog-export \
  --zip php-web/storage/catalog.zip

# 3. Impor katalog (CLI atau tool.php di hosting):
cd /path/document-root
php tools/import_catalog.php --zip=storage/catalog.zip --fresh
```

`php-web/frontend` adalah hasil build frontend yang disinkronkan oleh workflow
`Build UI`; untuk build lokal, jalankan `npm run build` di `toonamora-reader`
lalu salin isi `dist/` ke `php-web/frontend/` bila perlu. Untuk deploy gunakan
`php-web/DEPLOY.md` (termasuk cron, web push, Cloudflare, dan batasan hosting).

### Launcher mandiri dan pengujian

```sh
./run.sh --help     # Linux/macOS
run.bat             # Windows
```

Launcher menyiapkan Rust dan database, lalu menyediakan mode preload
(`--downloadgenre`, `--all`, `--genre <nama>`, `--manga <slug>`, `--chapter`,
`--limit`, dll.).

Pengujian yang tersedia:

```sh
cd rust-server && cargo test                    # test live DNS ditandai ignored
php tests/image_proxy_resize_test.php           # butuh ekstensi GD/WebP
php tests/komiku_chapters_test.php
php tests/mal_search_query_test.php
cd toonamora-reader && npm run build
```

`.github/workflows/check.yml` menjalankan build frontend dan `cargo check`
desktop lewat manual dispatch.

## Struktur repositori

```text
.
├── toonamora-reader/        # Frontend React/Vite + shell Tauri desktop/Android
│   ├── src/                 # Halaman, komponen, lib (auth, sync, notifikasi, dll.)
│   ├── src-tauri/           # Konfigurasi Tauri, Rust shell, Android, capability
│   ├── node-helper/         # Aplikasi dukungan node Android (cloudflared)
│   └── public/              # Aset statis frontend
├── rust-server/             # Core Rust (library toonamora) + binary + skrip
│   ├── src/                 # API, scraper, DB/OMZ, proxy, PDF, sync UI/katalog, dll.
│   └── scripts/             # setup Android portable, panduan sync katalog
├── php-web/                 # Web reader PHP native + MySQL/MariaDB
│   ├── app/                 # Api, Catalog, Scrapers, Seo, Pdf, ImageProxy, WebPush...
│   ├── cron/                # maintenance.php, refresh_home.php
│   ├── tools/               # import/export katalog, build alias
│   ├── frontend/            # Build frontend statis yang disinkronkan workflow
│   ├── schema.sql           # Skema MySQL/MariaDB
│   ├── config.example.php   # Contoh konfigurasi (salin ke storage/config.php)
│   └── DEPLOY.md            # Panduan deploy cPanel/LiteSpeed + Cloudflare
├── site/                    # Situs unduh statis Vercel + /api/releases
├── supabase/migrations/     # Migrasi tabel sinkronisasi + RLS
├── docs/SUPABASE.md         # Panduan akun, login username, RLS, keamanan
├── DESIGN.md                # Arah desain, token, komponen, aksesibilitas
├── tests/                   # Test PHP untuk proxy gambar dan chapter Komiku
├── assets/                  # Banner dan tangkapan layar README
├── .github/workflows/       # Workflow build, rilis, UI, node, notifikasi, deploy
├── .github/scripts/         # Skrip manifest, deploy cPanel, FCM, notifikasi
├── run.sh / run.bat         # Launcher Linux/Windows
├── play.db.omz              # Container katalog SQLite berchunk zstd
├── NOTICE                   # Catatan lisensi dan komponen pihak ketiga
└── LICENSE                  # GNU GPL v3.0
```

## Keamanan & privasi

- **Rilis data publik tanpa rahasia:** rilis `node-data` berisi cloudflared
  (Apache-2.0) dan APK dukungan node; `catalog-data` berisi katalog;
  `ui-data` berisi bundel UI. Tidak ada token rahasia atau kunci privat yang
  disertakan di rilis mana pun. Token Cloudflare Tunnel hanya dimasukkan lewat
  `kunci <token>` di kotak pencarian; di Android token divalidasi formatnya,
  disegel dengan Android Keystore, dan di desktop hanya berada di memori selama
  aplikasi berjalan. Jangan menaruh token asli di dokumentasi, commit, atau
  pesan publik; bila bocor, segera rotasi token di dashboard Cloudflare.
- **Mode app-only:** server lokal aplikasi desktop/Android berjalan dengan token
  sesi acak per peluncuran. WebView dibuka ke `/?token=...`, server menukarnya
  dengan cookie HttpOnly lalu redirect ke `/`; pemanggil native tanpa cookie
  (misalnya DownloadManager Android) memakai header `X-ToonAmora-Token`.
  Browser lain di perangkat yang sama, perangkat LAN, dan aplikasi Android lain
  mendapat `403`. Mirror publik tetap opsional dan hanya terbuka setelah kunci
  tunnel dinyalakan.
- **Mirror & latar belakang:** ingress Cloudflare harus diarahkan ke
  `http://127.0.0.1:8080`. Tunnel tidak menyala saat aplikasi pertama dibuka
  atau saat boot. Setelah token dimasukkan, pasang aplikasi dukungan lewat
  **Pengaturan → Mirror node** bila belum ada; tunnel menyala lagi saat aplikasi
  dibuka. Mirror desktop mematikan tunnel saat aplikasi ditutup. Layanan latar
  belakang mati secara default dan bisa dinyalakan di **Pengaturan → Latar
  belakang** (tersedia di Android tanpa token tunnel); selama mirror aktif
  layanan tetap berjalan. Tombol "Matikan sementara" di notifikasi hanya
  menghentikan sesi itu dan notifikasi kembali saat aplikasi dibuka lagi.
  Panduan OEM (MIUI/HyperOS, ColorOS/realme UI, Funtouch OS, OxygenOS, EMUI)
  tersedia di Pengaturan: aktifkan Autostart, pilih baterai tanpa batasan, dan
  kunci kartu ToonAmora di Recent Apps.
- **Web PHP:** semua aksi `tool.php` wajib `POST` dan token minimal 32 karakter
  lewat header/body; query string ditolak dan percobaan token salah dibatasi.
  `.htaccess` memblokir akses langsung ke `storage/`, `app/`, `tools/`, `cron/`,
  `schema.sql`, `config.example.php`, log, arsip, dan dotfile; `storage/`
  sebaiknya berizin `755`/`775` dan `storage/config.php` `600`. Endpoint publik
  memakai rate limit, header cache yang sesuai, pengecekan `CF-Connecting-IP`
  hanya dari rentang Cloudflare, dan penolakan POST non-HTTPS ke domain kanonik
  (`426`). PDF dibatasi kuota harian + cooldown per IP, proxy gambar memakai
  daftar host diizinkan dan batas ukuran, dan endpoint admin push memakai
  tanda tangan Ed25519.
- **Akun:** publishable/anon Supabase key memang dirancang untuk client;
  perlindungan data ada pada RLS `auth.uid() = user_id`, bukan kerahasiaan key.
  Jangan pernah memakai atau meng-commit `service_role`/secret key. Kata sandi
  di-hash Supabase Auth; aplikasi tidak menyimpan hash. Minimum password di
  frontend dan dashboard Supabase sebaiknya sama-sama 6; bila dashboard dinaikkan,
  panggilan API langsung tetap ditolak sesuai setelan Supabase. Aktifkan
  leaked password protection bila tersedia.
- **Privasi:** halaman unduh tidak memakai analytics atau cookie pelacak.
  Aplikasi menyimpan data membaca di perangkat secara lokal; sinkronisasi cloud
  hanya aktif bila pengguna masuk dengan akun opsional.

## Lisensi

Kode sumber reader, backend Rust, web reader PHP, situs unduh, dan aplikasi
dukungan node di repositori ini dilisensikan di bawah **GNU General Public
License v3.0 (GPL-3.0-only)**. Lihat [`LICENSE`](LICENSE) dan [`NOTICE`](NOTICE).

Rilis [`catalog-data`](https://github.com/uznbt/toonamora/releases/tag/catalog-data)
memuat container katalog `play.db.omz` beserta manifest ukuran/SHA-256 yang
diunduh aplikasi sekali saat pertama jalan. Rilis
[`ui-data`](https://github.com/uznbt/toonamora/releases/tag/ui-data) memuat
bundel tampilan frontend (`ui.zip` + `ui-manifest.json`) yang diperbarui
terpisah dari APK/desktop. Rilis
[`node-data`](https://github.com/uznbt/toonamora/releases/tag/node-data)
memuat komponen terpisah: binary cloudflared (karya Cloudflare, Apache-2.0) dan
APK dukungan node yang dibangun dari source GPL-3.0 di repo ini; cloudflared dan
materi pihak ketiga tidak dilisensikan ulang di bawah GPL-3.0 oleh repositori
ini. Token tunnel tidak disertakan di rilis mana pun.

Manga, cover, dan materi pihak ketiga tetap milik sumber masing-masing.
