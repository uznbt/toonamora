# ToonAmora core

`rust-server/` berisi dua target:

- **library `toonamora`** — seluruh handler, scraper, database, cache, PDF, dan proxy gambar.
- **binary `toonamora-server`** — shell web mandiri; juga dipakai `run.sh` dan `run.bat`.
- **binary `toonamora-preload`** — pemanas cache metadata dan tautan chapter.

Binary hanyalah pembungkus tipis. Shell Tauri desktop dan Android memakai
library yang sama, jadi perilaku backend tidak perlu ditulis dua kali.

## Inisialisasi untuk shell baru

```rust
use toonamora::{CoreConfig, init, router, start_background_tasks};

fn main() -> Result<(), String> {
    // Folder data aplikasi, bukan folder proyek.
    init(CoreConfig::new("/path/ke/data"))?;
    start_background_tasks();

    // Desktop: bind hanya ke loopback.
    // let app = router();
    // axum::serve(listener, app)...
    Ok(())
}
```

Urutannya penting:

1. `init` — menentukan folder data, membuat `cache/`. Jika container katalog
   `play.db.omz` atau database mentah non-LFS sudah ada, schema SQLite langsung
   dibuka dan core siap melayani. Jika belum, core tidak membuat `play.db`
   kosong; status katalog ditandai belum siap dan route `/api/*` selain
   `/api/catalog/status` serta `/api/catalog/download` menjawab 503
   `catalog_required`.
2. `start_background_tasks` — bila katalog belum ada, memulai unduhan sekali
   jalan dari rilis `catalog-data` (manifest + container, progres, retry/resume,
   verifikasi SHA-256). Setelah terpasang, warmup genre, indeks pencarian,
   cache home eksternal, dan pembersih cache gambar berjalan.
3. `router` — melayani request. Frontend menampilkan gerbang katalog dengan
   progres dan tombol coba lagi sampai katalog siap.

`init` hanya boleh dipanggil sekali per proses. Memanggil dengan path berbeda
akan mengembalikan error, bukan diam-diam memakai path lama.

## Konfigurasi path

Semua path data bisa diatur lewat `CoreConfig` atau environment:

| Kebutuhan | `CoreConfig` | Environment |
|---|---|---|
| Folder data | `base_dir` | `TOONAMORA_BASE_DIR` |
| File SQLite | `db_path` | `TOONAMORA_DB` |
| Folder frontend | `dist_dir` | `TOONAMORA_DIST` |
| Frontend ter-embed | `assets` | — |
| UI hanya dari unduhan (APK & rilis desktop) | `ui_only` | — |
| URL manifest katalog | — | `TOONAMORA_CATALOG_MANIFEST_URL` (khusus pengujian) |
| Berkas katalog seed-only | — | `TOONAMORA_CATALOG_FILE` (dipakai `TOONAMORA_SEED_ONLY`) |
| URL manifest UI | — | `TOONAMORA_UI_MANIFEST_URL` (khusus pengujian) |
| Auto-update UI | — | `TOONAMORA_UI_AUTO_UPDATE=0` untuk mematikan |

Nama `MANGATERMUX_*` juga diterima sebagai alias, tetapi nama resmi aplikasi
tetap **ToonAmora**.

Path relatif diselesaikan dari folder kerja. Untuk aplikasi terpasang, selalu
berikan path absolut dari shell.

## Isi folder data

```
<base_dir>/
  play.db                 # database utama
  cache/                  # cache metadata internal
  downloads/              # chapter offline (opsional)
  ui/                     # UI hasil unduhan (versi + active.json)
```

## Menjalankan shell web

```sh
cargo build --release
./target/release/toonamora-server
```

Server membaca `.env` opsional dari folder proyek. Gambar chapter diambil
lewat endpoint proxy dan tidak disimpan ke disk.

Environment yang didukung:

- `PORT`, `TOONAMORA_PORT`, atau `MANGATERMUX_PORT` — default `8080`
- `TOONAMORA_HOST` atau `MANGATERMUX_HOST` — default `127.0.0.1` (hanya perangkat
  ini). Set `0.0.0.0` secara eksplisit hanya bila ingin membuka server ke LAN.
  Tunnel Cloudflare/ngrok tetap bekerja lewat loopback.
- `TOONAMORA_APP_ONLY=1` atau `MANGATERMUX_APP_ONLY=1` — wajibkan token sesi acak
  untuk semua route. Shell desktop dan Android selalu menyalakan mode ini:
  WebView dibuka ke `/?token=...`, server menukarnya dengan cookie HttpOnly lalu
  redirect ke `/`. Browser lain di perangkat yang sama mendapat 403. Pemanggil
  native yang tidak punya cookie jar WebView (DownloadManager Android) memakai
  header `X-ToonAmora-Token`. Request mirror publik yang datang lewat Cloudflare
  atau ngrok (Host publik + header proxy) tetap dilayani selama mirror memang
  dinyalakan.
- `TOONAMORA_CATALOG_MANIFEST_URL` — URL manifest katalog untuk pengujian lokal.
  Default produksi mengarah ke rilis GitHub `catalog-data`; override ini
  menerima URL HTTP(S) lokal dan aset relatif di sebelah manifest.
- `TOONAMORA_UI_MANIFEST_URL` — URL manifest UI untuk pengujian lokal. Default
  produksi mengarah ke rilis GitHub `ui-data`.
- `TOONAMORA_UI_AUTO_UPDATE=0` — matikan pemeriksaan UI otomatis (misalnya saat
  pengembangan frontend lokal). Build debug desktop juga tidak memeriksa UI
  otomatis kecuali `TOONAMORA_UI_MANIFEST_URL` diisi; Android dan build rilis
  desktop selalu memeriksa karena binary tidak membawa UI ter-embed.

Untuk desktop, shell memakai `127.0.0.1` dan port tetap `47821` supaya origin
WebView (localStorage bookmark, riwayat, tema) bertahan antar peluncuran. Port
acak hanya dipakai bila `47821` sedang terpakai.

## Pembaruan UI terpisah

Frontend dapat diperbarui tanpa membangun ulang APK atau binary desktop.
Rilis GitHub `ui-data` berisi `ui.zip` dan `ui-manifest.json` (skema 1):
`version` (angka naik), `file`, `size`, `sha256`, `min_app_version`, dan
`commit`. Saat startup dan tiap 6 jam, core mengambil manifest, menolak versi
yang tidak kompatibel dengan versi aplikasi, mengunduh zip dengan retry/resume,
memeriksa ukuran + SHA-256, mengekstraknya dengan aman ke
`<base_dir>/ui/<version>/`, lalu menulis `active.json` secara atomik. Di
Android dan build rilis desktop (`ui_only`), core hanya menyajikan UI aktif
dari folder unduhan dan mencoba ulang unduhan dengan jeda pendek selama belum
ada UI. Standalone server dan build debug desktop masih memakai `dist_dir`
lokal bila UI belum/tidak diunduh. UI tetap berasal dari origin loopback yang
sama sehingga token app-only, localStorage, API same-origin, mode offline, dan
jembatan native tidak berubah.

`/api/ui/status` melaporkan versi aktif dan progres pemeriksaan. Halaman
`index.html` yang disajikan menyisipkan meta `toonamora-ui-version`; frontend
memakainya untuk memuat ulang sekali setelah pembaruan selesai terpasang.

## Frontend ter-embed (shell kustom)

Binary APK dan rilis desktop **tidak membawa frontend ter-embed**. Keduanya
mengosongkan `beforeBuildCommand`, mengarahkan `frontendDist` ke URL loopback,
dan menyalakan `CoreConfig::ui_only`, sehingga handler statis hanya menyajikan
UI dari folder unduhan `ui_sync`. Build debug desktop masih mengisi `dist_dir`
lokal (tanpa `assets`) untuk pengembangan frontend; standalone server juga
tetap membaca `dist_dir`. `CoreConfig::assets` masih tersedia untuk shell
kustom yang memang ingin menanam aset, tetapi shell desktop/Android tidak
mengisinya.

Karena `frontendDist` menunjuk ke URL, build rilis tidak perlu menjalankan
`npm run build`; `tauri build` cukup memakai CLI dari `node_modules`. Frontend
dibangun dan dipublikasikan terpisah lewat workflow `Build UI` ke rilis
`ui-data`. Pada peluncuran pertama tanpa UI tersimpan, desktop menunggu
`ui_sync` selesai sebelum menampilkan jendela, sama seperti splash Android.

## Test

```sh
cargo test
```

Test live DNS ditandai `ignored` karena membutuhkan jaringan.
