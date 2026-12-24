# ToonAmora desktop

Shell Tauri 2 untuk ToonAmora. Frontend React tetap di `komiku-reader/`, core
Rust tetap di `rust-server/` sebagai crate `toonamora`.

## Cara kerja

Saat aplikasi dibuka:

1. Core diinisialisasi dengan folder data milik OS.
2. Server axum dijalankan di `127.0.0.1:47821`.
3. Jendela Tauri diarahkan ke server lokal itu dan ditampilkan.
4. Saat aplikasi ditutup, server dimatikan.

Port tetap dipakai agar origin WebView (localStorage bookmark, histori, tema)
bertahan antar peluncuran. Bila `47821` sedang terpakai, aplikasi memakai port
acak. Port lokal tidak pernah dibuka ke jaringan dan tidak terlihat pengguna.

Di desktop, frontend di-embed ke binary lewat fitur `custom-protocol`. Shell
juga tetap membaca folder `dist` di samping executable atau resource bundle,
sehingga build portabel Windows bisa diperbarui tanpa kompilasi ulang.

## UI terpisah dari APK

Perubahan tampilan tidak perlu ikut membangun ulang APK. Core mengambil
`ui-manifest.json` dari rilis GitHub `ui-data` saat startup dan berkala,
memeriksa `min_app_version` terhadap versi aplikasi, memverifikasi ukuran +
SHA-256 `ui.zip`, lalu mengekstraknya ke `<data app>/ui/<versi>/`. UI aktif
disajikan dari origin loopback yang sama (`http://127.0.0.1:47821`), jadi
token app-only, localStorage, API, mode offline, dan `window.ToonAmoraNative`
tetap bekerja seperti biasa.

APK Android **tidak membawa salinan frontend/UI sama sekali**:
`tauri.android.conf.json` memakai `frontendDist` URL dan mengosongkan
`beforeBuildCommand`, sementara shell mengaktifkan `CoreConfig::ui_only` agar
core hanya menyajikan UI dari folder unduhan. Saat pertama dibuka, splash logo
Android tetap tampil tanpa timeout tetap sampai UI selesai diunduh lalu
halaman siap; bila unduhan gagal, core mencoba ulang dengan jeda pendek.
Desktop masih memakai UI ter-embed sebagai cadangan offline.

Rilis UI dibuat lewat workflow manual `.github/workflows/ui-release.yml`
(`Build UI`). Workflow itu hanya menjalankan build Vite lalu mengunggah
`ui.zip` + `ui-manifest.json` ke rilis `ui-data`; tidak membangun Gradle,
Rust, atau APK. `min_app_version` default diambil dari versi
`komiku-reader/package.json`, jadi naikkan versi aplikasi lebih dulu bila UI
baru membutuhkan API/jembatan native baru.

Di Android, core tetap hidup setelah task di-swipe. Pemeriksaan berkala
memasang UI baru di latar belakang, dan WebView yang dibuat ulang saat
aplikasi dibuka kembali langsung memuat versi aktif. Halaman yang masih
terbuka memeriksa `/api/ui/status` saat kembali terlihat lalu memuat ulang
sekali bila versi aktif lebih baru.

## Katalog

Paket desktop dan Android tidak lagi membawa `play.db.omz` di dalam binary.
Jika folder data belum memiliki katalog, core membiarkan route API tertutup
(503 `catalog_required`) sambil mengunduh `catalog-manifest.json` dan
`play.db.omz` sekali dari rilis GitHub `catalog-data`. Frontend menampilkan
gerbang katalog dengan progres unduhan, fase verifikasi/pemasangan, dan tombol
coba lagi. Unduhan memakai retry + resume (`Range`) dan memeriksa ukuran serta
SHA-256 sebelum disemai ke folder data. Setelah container valid tersimpan,
peluncuran berikutnya tidak mengunduh ulang.

Untuk pengujian tanpa jaringan, `TOONAMORA_SEED_ONLY=1` bersama
`TOONAMORA_CATALOG_FILE=/path/ke/play.db.omz` (dan `TOONAMORA_BASE_DIR`)
menyemai katalog lokal lalu keluar. `TOONAMORA_CATALOG_MANIFEST_URL` dapat
diarahkan ke server HTTP lokal untuk menguji alur unduh penuh.

## Build Linux

```sh
cd komiku-reader
npm install
npx tauri build --no-bundle
```

Binary hasil build:

```
src-tauri/target/release/toonamora-desktop
```

Untuk paket `.deb`/AppImage:

```sh
npx tauri build
```

Paket AppImage membutuhkan `patchelf`. Jika belum ada dan tidak bisa memakai
`sudo`, build `.deb` saja atau pasang `patchelf` portable lebih dulu.

## Build Windows

Jalankan dari Windows:

```powershell
cd komiku-reader
npm install
npx tauri build
```

Installer ada di `src-tauri\target\release\bundle\`.

## Build macOS

Jalankan dari macOS:

```sh
cd komiku-reader
npm install
npx tauri build --target x86_64-apple-darwin --bundles app,dmg    # Intel
npx tauri build --target aarch64-apple-darwin --bundles app,dmg   # Apple Silicon
npx tauri build --target universal-apple-darwin --bundles app,dmg # Universal
```

Hasilnya ada di `src-tauri/target/<target>/release/bundle/dmg/`: satu DMG
Intel, satu Apple Silicon, dan satu universal.

Build CI memakai ad-hoc signing (`signingIdentity: "-"`) karena tidak ada
sertifikat Apple Developer. Pada peluncuran pertama, klik kanan aplikasi lalu
pilih **Open** untuk melewati Gatekeeper.

## Data aplikasi

| OS | Lokasi |
|---|---|
| Linux | `~/.local/share/com.toonamora.reader/` |
| Windows | `%APPDATA%\com.toonamora.reader\` |
| macOS | `~/Library/Application Support/com.toonamora.reader/` |

Isinya: `play.db` atau container `play.db.omz` (beserta penanda
`.installed`), `cache/` (termasuk `cache/catalog/` untuk sisa unduhan), `ui/`
(versi UI hasil unduhan + `active.json`), dan `.env` opsional. Pada instalasi
baru, container katalog diunduh dari rilis `catalog-data` saat pertama jalan.

## Kunci tunnel di desktop

Jendela desktop memuat UI dari `http://127.0.0.1:47821`, jadi Tauri
menganggapnya sebagai origin remote. IPC dari origin remote hanya diizinkan
kalau capability menyebut command-nya. Command tunnel didaftarkan di
`permissions/tunnel.toml` dan dipakai lewat `allow-tunnel` pada
`capabilities/default.json`. Tanpa izin itu, `invoke('unlock_tunnel')` ditolak
ACL dan kotak pencarian tampak tidak melakukan apa-apa. Pola remote memakai
`http://127.0.0.1:*` karena core pindah ke port acak bila `47821` terpakai.

Ketik `kunci <token>` di kotak pencarian dengan token Cloudflare Tunnel dari
dashboard Cloudflare. Token tidak disimpan ke disk desktop; hanya berada di
memori selama aplikasi berjalan.

> **Jangan taruh token asli di dokumentasi publik, commit, atau pesan publik.**
> Jika token pernah bocor, segera rotasi di dashboard Cloudflare dan perbarui
> `OMNITOON_TUNNEL_TOKEN` di GitHub Secrets bila dipakai.

## Android

Toolchain portable:

```sh
bash ../rust-server/scripts/setup-android-portable.sh
source ~/Android/ToonAmora/env.sh
npx tauri android init
npx tauri android build --apk --target aarch64
```

APK debug:

```
src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
```

Frontend Android tidak di-embed ke `libtoonamora_desktop_lib.so`; UI diunduh
dari rilis `ui-data` saat pertama jalan dan splash logo tetap tampil sampai UI
siap. Build ini sudah diuji di Redmi Note 9 Pro (Android 12): beranda, detail
komik, tema terang/gelap, dan status bar.

Bridge `ToonAmoraNative` juga menyediakan `setOrientationLock` (otomatis,
potret, lanskap) dan `setKeepScreenOn` untuk kontrol reader. Keduanya hanya
berlaku selama halaman reader terbuka, direset saat reader ditutup, dan
dibersihkan lagi saat halaman dimuat ulang. Preferensi pengguna disimpan di
localStorage dan ikut tersinkron bersama pengaturan lain.

### Catatan jaringan

Beberapa jaringan memblokir IPv4 ke Google/Maven/Gradle sementara IPv6 lancar.
`curl` dan Node memilih IPv6 otomatis, tetapi JVM memilih IPv4 dan menggantung.
Jika unduhan Gradle atau `sdkmanager` macet, jalankan:

```sh
export _JAVA_OPTIONS="-Djava.net.preferIPv6Addresses=true"
```

Script `setup-android-portable.sh` mendeteksi kondisi ini sendiri.

### HTTP loopback di Android

WebView Android memblokir HTTP biasa secara default. Setelah `android init`,
pastikan manifest aplikasi memuat `android:usesCleartextTraffic="true"` agar
UI bisa memuat server loopback internal.

### Node mirror Android

Ada dua paket Android terpisah:

- **APK utama** (`com.toonamora.reader`) — reader-only, tanpa cloudflared dan
  tanpa token. Ini yang diunduh dari `/api/apk`, situs, dan rilis utama.
- **Aplikasi dukungan node** (`com.toonamora.reader.node`) — APK terpisah tanpa
  activity dan tanpa ikon peluncur, jadi tidak muncul di daftar aplikasi.
  Isinya hanya `NodeTunnelService` dan `libcloudflared.so`; tidak ada token
  atau UI. Hanya bisa diikat oleh APK utama yang ditandatangani dengan
  release key yang sama lewat izin signature
  `com.toonamora.reader.permission.CONTROL_NODE`.

Alurnya:

1. Pengguna mengetik `kunci <token>` di kotak pencarian. `TokenVault`
   memvalidasi format token Cloudflare Tunnel (20–4096 karakter,
   `[A-Za-z0-9+/=_-]`), menyimpannya di memori, lalu menyegelnya dengan
   Android Keystore. Tidak ada unduhan token saat proses ini.
2. Setelah token valid, menu **Pengaturan → Mirror node** tampil. Bila aplikasi
   dukungan belum terpasang, buka menu itu lalu tekan **Pasang**; `NodeManifest`
   membaca `node-manifest.json`, memilih APK sesuai ABI perangkat, lalu
   meneruskannya ke DownloadManager. Pemasang Android terbuka; setelah terpasang,
   token tetap tersedia lewat Android Keystore dan tunnel dinyalakan otomatis
   saat pengguna kembali ke aplikasi.
3. `NodeService` di APK utama mengikat `NodeTunnelService` di aplikasi
   dukungan, mengirim token lewat Binder, dan menjaga foreground service.
   Aplikasi dukungan menjalankan cloudflared dari
   `applicationInfo.nativeLibraryDir`. Binary tidak pernah diunduh ke folder
   data dan tidak pernah dieksekusi dari sana.
4. Pembaruan aplikasi dukungan juga diambil dari `node-data` (dengan
   `versionCode` di manifest), supaya update tidak menimpa aplikasi utama.
   Aplikasi dukungan mati saat APK utama berhenti mengikatnya, jadi tunnel
   tidak bisa hidup tanpa server loopback yang dilayaninya. cloudflared juga
   dijalankan lewat pengawas kecil yang mematikan connector bila proses
   aplikasi dukungan hilang tanpa sempat menjalankan `onDestroy`, misalnya
   saat aplikasi dicopot.
5. APK pembaruan disimpan per paket di folder unduhan aplikasi. Kalau pengguna
   menutup pemasang Android sebelum menekan Install, tombol pembaruan memakai
   berkas yang sudah diverifikasi itu alih-alih mengunduh ulang.

Token tunnel tidak pernah disertakan di APK atau rilis `node-data`. Di Android
token disegel Android Keystore; berkas cache lama di `filesDir/node/` dihapus
saat aplikasi diperbarui. Token dapat dihapus lewat jembatan `lockNode`.

Membangun aplikasi dukungan secara lokal:

```properties
# src-tauri/gen/android/local.properties
sdk.dir=/path/ke/android-sdk
```

Binary `cloudflared` diletakkan di
`node-helper/src/main/jniLibs/<abi>/libcloudflared.so`. File itu diabaikan git.
Unduh sekali sebelum build:

```sh
base=komiku-reader/node-helper/src/main/jniLibs
mkdir -p "$base/arm64-v8a" "$base/armeabi-v7a" "$base/x86_64"
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm64 \
  -o "$base/arm64-v8a/libcloudflared.so"
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-arm \
  -o "$base/armeabi-v7a/libcloudflared.so"
curl -L https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64 \
  -o "$base/x86_64/libcloudflared.so"
```

Lalu build per ABI. Wrapper Gradle di proyek Tauri dipakai ulang supaya tidak
ada salinan kedua:

```sh
cd komiku-reader/node-helper
../src-tauri/gen/android/gradlew assembleRelease -PtoonamoraAbi=arm64-v8a
```

Untuk build bertanda tangan rilis, isi `TOONAMORA_ANDROID_KEYSTORE`,
`TOONAMORA_ANDROID_KEYSTORE_PASSWORD`, `TOONAMORA_ANDROID_KEY_ALIAS`, dan
`TOONAMORA_ANDROID_KEY_PASSWORD`. Tanpa itu build jatuh ke debug key dan tidak
bisa diikat oleh APK utama rilis.

APK utama selalu reader-only; tidak ada lagi `TOONAMORA_NODE_MODE` atau
`libcloudflared.so` di proyek `gen/android/app`.

Workflow rilis reader (`.github/workflows/release.yml`) membuat APK utama untuk
`universal`, `arm64-v8a`, `armeabi-v7a`, dan `x86_64`. Workflow
`.github/workflows/node-release.yml` membangun aplikasi dukungan
(`arm64-v8a`, `armeabi-v7a`, `x86_64`) dari `node-helper`, lalu
menggabungkannya dengan cloudflared desktop menjadi rilis `node-data` tanpa
token. APK universal tidak dibuat untuk dukungan karena ukurannya
akan menggandakan cloudflared arm64 + armv7.

Catatan x86_64: Cloudflare tidak merilis cloudflared Android x86_64, jadi APK
emulator memakai binary `linux-amd64` statis. Kalau kernel/SELinux emulator
menolaknya, katalog tetap bisa dibaca tetapi tunnel tidak tersambung.

Saat mirror node diaktifkan dari Pengaturan:

1. `NodeService` menjadi foreground service dengan notifikasi tetap, lalu
   mengikat `NodeTunnelService` di aplikasi dukungan.
2. Core Rust melayani WebView di `127.0.0.1:47821` dan trafik tunnel di
   `127.0.0.1:8080` dari router yang sama.
3. `cloudflared` dijalankan oleh aplikasi dukungan dengan token yang sama;
   ingress Cloudflare harus memakai `http://localhost:8080` atau
   `http://127.0.0.1:8080`.
4. Saat default network Android berubah (WiFi ↔ data), service di aplikasi
   dukungan me-restart `cloudflared` supaya socket lama tidak macet dan
   resolver DNS jaringan baru dipakai.
5. `cloudflared` adalah binary Go statis dan tidak bisa memakai resolver netd
   Android. Karena Android tidak punya `/etc/resolv.conf`, resolver Go-nya
   gagal. Service me-resolve `region1/region2.v2.argotunnel.com` lewat resolver
   Android lalu menyerahkan IP-nya ke `cloudflared --edge`.
6. Service tetap hidup setelah task di-swipe. Saat aplikasi dibuka lagi,
   activity baru memasang WebView biasa ke core yang masih berjalan; origin
   `127.0.0.1:47821` tetap sama sehingga localStorage tidak hilang.
7. Setelah reboot, buka aplikasi; mirror menyala lagi otomatis bila token
   tersimpan dan aplikasi dukungan masih terpasang. Core Rust hanya bisa start
   dari activity Tauri.

Karena `node-data` publik tidak memuat token, keamanan bergantung pada token
Cloudflare Tunnel yang dimasukkan pengguna. Jangan membagikan token; rotasi di
dashboard Cloudflare jika pernah bocor.

APK utama tidak memuat token maupun cloudflared sama sekali. Aplikasi
dukungan baru bisa dipasang setelah token dimasukkan dan tidak punya ikon
peluncur; tanpa APK utama yang menandatangani dan mengikatnya, service itu
tidak melakukan apa pun.

### Tunnel desktop

Paket desktop tidak membawa cloudflared atau token. Saat pengguna mengetik
`kunci <token>`:

1. `tunnel.rs` memvalidasi format token lalu menyimpannya hanya di memori.
2. Saat tunnel dinyalakan, `node-manifest.json` diambil dari rilis `node-data`
   (memakai cache bila offline), cloudflared untuk platform diunduh, checksum
   dan ukurannya diverifikasi, lalu disimpan di
   `<app data>/node/cloudflared` (Windows: `cloudflared.exe`). Salinan cache
   dipakai lagi pada unlock berikutnya.
3. Token hanya berada di memori dan cloudflared dijalankan dengan
   `TUNNEL_TOKEN` di environment, bukan argumen proses.

`src-tauri/src/tunnel.rs` mengekspos empat command Tauri (`tunnel_status`,
`unlock_tunnel`, `lock_tunnel`, `set_tunnel_enabled`). WebView desktop
memanggilnya lewat `window.__TAURI__` karena `tauri.conf.json` menyalakan
`withGlobalTauri`; capability `default.json` mengizinkan IPC dari origin
loopback `http://127.0.0.1:47821`.

Build desktop tidak membutuhkan secret. Workflow
`.github/workflows/node-release.yml` membangun APK dukungan, mengunduh
cloudflared resmi untuk Linux/Windows/macOS, dan mempublikasikan semuanya ke
rilis `node-data` tanpa token. Build lokal tanpa akses ke rilis itu
tetap bisa membaca katalog; perintah tunnel akan melaporkan kegagalan unduh
saat `kunci` dipakai.

### Halaman unduh APK

Halaman `/download` dan tautannya hanya muncul di host loopback
(`127.0.0.1`/`localhost`). Situs publik `toonamora.my.id` tidak menampilkan
tautan unduhan, dan deep link `/download` langsung dialihkan ke beranda.
Pilihan "Lanjut baca di browser" disimpan di localStorage
(`toonamora_app_prompt`), dan aplikasi native tidak pernah menampilkan halaman
ini.

`/api/apk` menyajikan APK yang sedang berjalan sebagai streaming tanpa cache.
Endpoint ini menolak semua request yang datang lewat tunnel: `Host` harus
loopback dan header Cloudflare (`CF-Ray`, `CF-Connecting-IP`,
`X-Forwarded-For`) harus tidak ada. Request publik mendapat 404 biasa. Sumber
berkas dicari berurutan:

1. environment `TOONAMORA_APK` atau `MANGATERMUX_APK`
2. `<base_dir>/toonamora.apk`
3. path yang tertulis di `<base_dir>/apk.path`

Di Android, `MainActivity` menulis `applicationInfo.sourceDir` ke `apk.path`
setiap activity dibuat, jadi APK dasar tidak perlu disalin ke folder data. Di
desktop, letakkan `toonamora.apk` di folder data atau set `TOONAMORA_APK`.

Peringatan:

- Rilis `node-data` bersifat publik, tetapi tidak pernah memuat token. Token
  hanya dimasukkan lewat `kunci <token>` dan tidak disimpan ke disk desktop.
- cloudflared diunduh saat runtime di desktop. Jangan menaruh token di
  argumen proses atau berkas teks.
- `cloudflared` bukan binary resmi Android. Uji di HP nyata; beberapa OEM
  mematikan foreground service saat penghemat baterai agresif.
- Kalau ingress tunnel memakai port selain 8080, sesuaikan ingress atau port
  node di `src-tauri/src/lib.rs`.

