# ToonAmora: arah desain

Dokumen ini adalah sumber arah visual untuk ToonAmora. Filter antislop dipakai di atas dokumen ini, bukan sebagai pengganti arah. Token, breakpoint, dan angka konkret di bawah diambil dari implementasi saat ini; kalau kode berubah, perbarui dokumen ini bersama kode.

Sumber utama:

- `toonamora-reader/src/index.css`: token tema, tipografi dasar, tombol, tile, pengaturan, pager, rail, bottom nav, motion, reduced motion, scrollbar, serta kelas lintas halaman dan fallback loading (`.reader-main`, `.reader-loading-*`, `.reader-toast`, `.tunnel-note`, `.downloads-progress`, `.dl-page-loading-*`, `.library-empty`).
- `toonamora-reader/src/HomeLayout.css` dan `HomeMobile.css`: hero, front page desktop, kepadatan dan urutan section mobile.
- `toonamora-reader/src/AuthShared.css` dan `Auth.css`: showcase auth, kartu kaca, form, akun.
- `toonamora-reader/src/Catalog.css`: splash catalog pertama kali.
- CSS per halaman diimpor oleh modul halaman lazy masing-masing agar Vite memecahnya menjadi chunk CSS terpisah dan tidak ikut bundle awal: `pages/Reader.css`, `pages/MangaDetail.css`, `pages/Downloads.css`, `pages/DownloadApp.css`, `pages/Bookmark.css`, `pages/Pustaka.css`, `pages/Notifications.css`, `pages/Settings.css`.
- Komponen terkait: `Navbar`, `SideRail`, `MobileNav`, `MobileTabPager`, `Wordmark`, `HomeMobileHero`, `RailDiamond`, `DiamondAvatar`, `OriginFlag`, `RailOriginIcon`, `SiteFooter`, `Reader`, `Sheet`, `Settings`.

## Design Read

Reading this as: aplikasi rak baca manga dan komik untuk pembaca Indonesia, dengan bahasa visual editorial yang tenang: bidang netral gelap atau terang, tipografi tegas, dan satu aksen vermilion-oranye. Dial **ENERGY 2 / RHYTHM 2 / MOTION 1**.

- **ENERGY 2**: judul besar Bricolage Grotesque, wordmark dengan mata kepiting, dan aksen vermilion-oranye memberi karakter. Tidak ada gradien dekoratif biru-ungu, neon, orb, sparkle, atau glow hias. Gradien, blur, dan bayangan hanya muncul pada kasus fungsional yang tercatat di bawah.
- **RHYTHM 2**: hero sampul, rak horizontal, grid katalog, halaman detail, daftar chapter, pengaturan dua kolom di desktop dan satu kolom di ponsel, serta reader punya komposisi yang konsisten namun berbeda sesuai tugasnya. Bukan satu template yang diulang ke semua halaman.
- **MOTION 1**: hover, focus, dan fade 150 sampai 180 ms. Gerak lebih panjang hanya untuk fungsi: swipe tab mengikuti jari, bar reader menyusun diri, shimmer loading, kilau meter gate, dan salinan hero yang masuk. Semua berhenti atau diperpendek pada `prefers-reduced-motion`.

## Identitas

ToonAmora adalah rak baca yang tenang untuk sesi membaca panjang. Ada dua edisi warna:

- **Ink edition** (default, gelap): tinta solid `#0d0d0f` dan permukaan `#17171a`.
- **Paper edition** (terang): putih `#ffffff` dengan garis `#e4e4e7` dan aksen `#c2410c`.

Nuansanya editorial dan netral: tinta solid di atas bidang gelap atau putih bersih, dengan satu aksen vermilion-oranye seperti stempel editor.

### Wordmark dan lambang

- Wordmark "ToonAmora" memakai dua huruf O pada "Toon" sebagai mata kepiting kawaii: elips putih `#fbfafd` dengan chevron mengarah ke dalam berwarna `#2b2a30`, lalu "Amora" memakai `--ui-accent`.
- Ukuran `.brand-name`: 1.35rem, 1.55rem mulai 768 px, dan 1.18rem di app bar ponsel (639 px ke bawah). Selalu Bricolage Grotesque 800, tracking `-0.06em`, line-height 0.9. `.brand-eye` berukuran 0.548em x 0.556em. Jarak antar huruf sudah dikoreksi manual (`.brand-letter-t` -0.033em, `.brand-letter-n` 0.032em, antar mata 0.064em).
- Wordmark footer memakai gambar `wordmark-all-ink.webp` untuk Paper dan `wordmark-paper.webp` untuk Ink, bertukar lewat `html.light`. Ukuran lebar penuh di dalam kolom maksimal 1160 px.
- Penanda state, avatar, dan lambang sumber memakai **berlian SVG asli** (`M16 0 32 16 16 32 0 16Z`), bukan kotak CSS yang diputar. `RailDiamond` untuk state navigasi SideRail dan menu pengaturan desktop, `DiamondAvatar` untuk akun (dan ikon menu pengaturan ponsel, tone `soft` atau `solid`), `RailOriginIcon` untuk lambang Manga/Manhwa/Manhua.
- Bendera asal di tile memakai artwork SVG lokal (JP, KR, CN), bukan emoji, supaya tampil sama di Windows. Di pojok cover, bendera tampil sebagai bulatan putih kecil di atas penanda warna.
- Kalau nama diganti, kombinasi warna, tipografi, ritme halaman, dan penanda berlian harus tetap terasa milik ToonAmora.

## Palet

Token ada di `:root` dan `html.light` pada `index.css`.

| Peran | Token | Ink edition (gelap) | Paper edition (terang) |
|---|---|---|---|
| Latar | `--ui-bg` | `#0d0d0f` | `#ffffff` |
| Permukaan | `--ui-surface` | `#17171a` | `#ffffff` |
| Permukaan terangkat | `--ui-surface-raised` | `#222226` | `#f4f4f5` |
| Garis | `--ui-line` | `#303036` | `#e4e4e7` |
| Garis lembut | `--ui-line-soft` | `rgba(244, 244, 245, 0.11)` | `rgba(24, 24, 27, 0.12)` |
| Teks | `--ui-text` | `#f4f4f5` | `#18181b` |
| Muted | `--ui-muted` | `#a6a6ad` | `#52525b` |
| Aksen | `--ui-accent` | `#f15a3b` | `#c2410c` |
| Aksen kuat | `--ui-accent-strong` | `#ff7a5c` | `#9a3412` |
| Tinta di atas aksen | `--ui-accent-ink` | `#170703` | `#ffffff` |
| Aksen lembut | `--ui-accent-soft` | `rgba(241, 90, 59, 0.12)` | `rgba(194, 65, 12, 0.10)` |
| Ochre | `--ui-ochre` | `#d3b072` | `#7a5822` |
| Bahaya | `--ui-danger` | `#fda4af` | `#b91c1c` |
| Skeleton | `--ui-skeleton` | `#222226` | `#e4e4e7` |
| Skeleton terang | `--ui-skeleton-strong` | `#333339` | `#f4f4f5` |
| Garis penanda rail | `--rail-mark-line` | `color-mix(text 18%)` | `color-mix(text 36%)` |
| Wajah hover rail | `--rail-hover-face` | `--ui-surface-raised` | `color-mix(text 15%, surface)` |
| Sorotan hover rail | `--rail-hover-wash` | `--ui-surface-raised` | `color-mix(text 8%, surface)` |

Aturan pemakaian:

- Maksimal dua warna inti plus satu aksen. Ochre dan bahaya adalah peran semantik, bukan warna dekoratif.
- Aksen dipakai untuk satu momen penting per layar: CTA utama, item aktif, fokus, indikator progress, atau tautan kunci. Bukan untuk mewarnai banyak elemen sekaligus.
- `--ui-line` membawa struktur utama (batas section, toolbar, tepi cover); `--ui-line-soft` untuk pemisah internal seperti baris pengaturan, meta detail, dan item daftar.
- `::selection` memakai latar aksen dengan `--ui-accent-ink`.
- Kelas Tailwind lama (`slate`, `indigo`, `cyan`, `amber`, `white`) dipetakan di `@theme` ke variabel `--t-*` per edisi, jadi komponen yang masih memakai utility lama tetap mengikuti tema. Jangan menambah warna literal baru di luar palet ini.
- `--card-shadow: transparent` dan utility `shadow-sm` sampai `shadow-2xl` dinetralkan. Elevasi statis dibawa garis, bukan bayangan.

Tema disimpan di `toonamora-theme`. Toggle tema menambah atau menghapus `html.light`, mengubah `colorScheme`, memperbarui `meta[name="theme-color"]` (`#0d0d0f` atau `#ffffff`), lalu memancarkan event `toonamora:settings` supaya kontrol lain ikut segar tanpa reload.

Pengecualian visual yang sah:

- Scrim gradien gelap di atas cover hero dan sampul (`rgba(8, 8, 10, ...)` dan `rgba(5, 7, 10, ...)`) untuk keterbacaan teks putih.
- Halaman auth desktop: gambar showcase dengan mask radial, scrim radial terang/gelap, dan dua radial glow aksen di sudut kiri atas dan kanan bawah. Halaman auth ponsel memakai satu radial `--ui-accent-soft` dari kanan atas. Ini suasana satu halaman, bukan pola latar aplikasi.
- Mask gradien pada artwork genre di kartu index mobile/tablet (gelap di kiri, lebih terbuka di kanan) supaya nama genre putih terbaca.
- `tile-color` memakai `conic-gradient` enam warna hanya untuk penanda warna sampul, dan versi monokrom `#d1d5db`.
- Shimmer skeleton dan kilau meter gate.
- Halaman gambar reader yang gagal dimuat memakai pola kotak-kotak 28 px, satu-satunya pola latar yang diizinkan.

## Tipografi

- **Bricolage Grotesque** (400 sampai 800, variable, `font-display: swap`) untuk judul, wordmark, angka display, dan nama merek. Bentuknya punya karakter editorial dan tidak jatuh ke Inter, Geist, atau Space Grotesk.
- **Manrope** (200 sampai 800, variable, `font-display: swap`) untuk body, UI, tile title, dan angka tabel. Base body 16 px, line-height 1.6.
- **Noto Sans JP Manji** (700, hanya `U+5350` untuk glif 卍). Fallback CJK memakai `Noto Sans JP`, `Noto Sans CJK JP`, lalu `Hiragino Sans` di belakang font utama.
- Heading `h1` sampai `h4`, `.manga-title`, dan `.font-display` memakai Bricolage Grotesque dengan `text-wrap: balance` dan tracking default `-0.025em`.

Skala aktual (nilai CSS, bukan perkiraan):

| Peran | Desktop / umum | Ponsel (639 px ke bawah) |
|---|---|---|
| Judul halaman `.page-title` | `clamp(1.8rem, 5.4vw, 2.75rem)`, `-0.045em` | 1.65rem, `-0.04em` |
| Judul hero generik `.hero-title` | `clamp(2.3rem, 5.6vw, 4rem)`, `-0.045em`, line-height 0.98 |ikuti aturan hero di bawah |
| Hero beranda desktop `.home-hero-title` | dasar `clamp(2rem, 7vw, 2.7rem)`; `clamp(2.4rem, 5vw, 3.3rem)` mulai 768; `clamp(2.8rem, 4.6vw, 3.6rem)` mulai 900 | hero ponsel memakai `.mobile-hero-title` |
| Hero beranda ponsel `.mobile-hero-title` | `clamp(1.7rem, 6.4vw, 2.7rem)`, `-0.04em`, line-height 1.02 | sama |
| Judul detail `.detail-title` | `clamp(1.9rem, 4.6vw, 3.25rem)`, `-0.05em`, line-height 0.98 | sama, panel section 1.1rem |
| Judul section | `clamp(1.2rem, 2.4vw, 1.5rem)`, 800, line-height 1.1 | 1.15rem, `-0.03em` |
| Judul section beranda `.home-sections` | 1.32rem, 1.5rem mulai 640 | 1.15rem |
| `.feed-title` | `clamp(1.25rem, 2.6vw, 1.55rem)` | 1.15rem |
| Kicker | 0.74rem, 800, aksen, kalimat biasa (tanpa uppercase) | 0.62rem, uppercase, tracking 0.14em, line-height 1.4 |
| Lede `.page-lede` | 0.92rem, line-height 1.65, maks 58ch | 0.8rem, line-height 1.6 |
| Body UI / paragraf | 0.76 sampai 0.95rem, line-height 1.5 sampai 1.7 | mayoritas 0.74 sampai 0.8rem |
| Judul tile | Manrope 0.78rem, 700, line-height 1.35 | 0.74rem (katalog/cari 0.72rem, rail beranda 0.74rem) |
| Deskripsi tile | 0.58rem, line-height 1.35, 1 baris | 0.62rem di rail beranda |
| Meta tile `.manga-tile-foot-text` | 0.62rem, 600 | 0.62rem |
| Label mikro | 0.52 sampai 0.68rem, uppercase, tracking 0.06 sampai 0.16em | 0.62rem untuk kicker, 0.63rem untuk `.settings-label` |
| Tombol `.btn-primary` / `.btn-secondary` | 0.78rem, 800 / 700 | 0.78rem |
| Judul auth | `clamp(1.75rem, 3vw, 2.2rem)`, `-0.045em` | `clamp(2rem, 8.8vw, 2.55rem)`, `-0.05em` |
| Search ponsel | `clamp(1.4rem, 4vw, 2rem)` Bricolage 700, `-0.03em`; mulai 768 menjadi Manrope 1rem di field tablet berbingkai dengan kaca pembesar di kiri dan panah di kanan | 1.05rem mulai 639 ke bawah |
| 404 `.notfound-code` | `clamp(6rem, 24vw, 12rem)`, 800, `-0.09em`, line-height 0.75 | sama |

Catatan tracking:

- Default heading `-0.025em`; hero `-0.045em`; halaman detail `-0.05em`; auth ponsel `-0.05em`; 404 `-0.09em`; wordmark `-0.06em`.
- Body base memang 16 px, tetapi mayoritas teks UI memakai rem kecil di atas. Jangan mengklaim atau memaksakan "semua teks minimal 16 px di perangkat sentuh"; keterbacaan di ponsel dijaga lewat kontras, hierarki, bobot, dan target sentuh 2.3 sampai 2.75 rem.
- Label mikro memakai uppercase dan tracking lebar (navigasi mobile 0.08em, label rail 0.1em, settings 0.08em, detail 0.09 sampai 0.13em). Kicker desktop sengaja kalimat biasa dengan warna aksen; di ponsel 639 px ke bawah ia berubah menjadi uppercase 0.62rem tracking 0.14em. Kicker di heading section beranda/beranda mobile disembunyikan oleh konteks.

## Bentuk, garis, bayangan, dan gulir

### Radius

Token resmi:

| Token | Nilai |
|---|---|
| `--ui-radius-xs` | 4px |
| `--ui-radius-sm` | 8px |
| `--ui-radius` | 12px |
| `--ui-radius-lg` | 18px |
| `--ui-radius-xl` | 24px |

Pemakaian dan pengecualian:

- Tombol, field, chip, tile, dan popover umumnya 8 px. Kartu dan panel 12 sampai 18 px. Hero ponsel 24 px. Kartu auth 20 px. Gate reader `1.1rem` di dua sudut atas. Sheet reader 8 px di sudut atas.
- Radius 2 px hanya untuk CTA hero dan kotak panah kecil di tablet; 3 px untuk chip genre hero; 4 px untuk `.cover-origin`, `.pustaka-type`, dan beberapa penanda kecil; 6 px untuk field pengaturan, input akun, dan tombol di dalam pengaturan; `0.35rem` untuk `kbd` di dialog bantuan.
- Pil penuh (`999px` atau `50%`) hanya untuk switch, meter, dot status, titik indikator hero, dan tombol ikon bulat (retry halaman reader, share detail, back pengaturan, clear pencarian). Avatar dan penanda state memakai berlian, bukan pil. Bukan untuk tombol utama atau kartu.

### Ruang dan lebar

- Beranda: `.home-main` maksimal 1180 px, menjadi 1320 px mulai 1024 px. Gutter `--home-gutter` 0.875rem di ponsel dan 1.5rem mulai 640 px. Padding mobile 0.85rem atas, 0.875rem samping.
- Pustaka: maksimal 1320 px, padding samping 1rem, 1.5rem mulai 768 px. Layout desktop mulai 900 px: kolom index 218 px dan celah `clamp(1.75rem, 3.5vw, 3rem)`.
- Detail: maksimal 1320 px, padding 1.25rem 1rem 4rem; mulai 768 px 1.75rem 1.5rem 5rem; ponsel 0.6rem 0.9rem 2.5rem.
- Pengaturan: ponsel satu kolom, `.settings-page` maksimal 760 px, padding 1.5rem 1rem 7rem. Desktop mulai 768 px memakai `.settings-desktop-main` maksimal 1160 px dengan grid sidebar 224 px (204 px di bawah 1024 px) dan panel isi.
- Pencarian: maksimal 1040 px. Akun: maksimal 760 px. Unduhan: maksimal 1320 px. Footer: maksimal 1160 px.
- Celah grid tile: katalog/cari/koleksi ponsel 3 kolom dengan gap 0.55rem horizontal dan 1.0 sampai 1.15rem vertikal; Pustaka 1.4rem 0.7rem di ponsel, 1.8rem 1rem mulai 768 px.

### Garis, bayangan, blur

- Garis 1 px membawa struktur. Aksen 2 px dipakai untuk underline tab aktif, progress bar, meter gate/ranking, dan aksen tipis pada top border beberapa blok.
- Bayangan hanya untuk lapisan yang benar-benar mengambang atau menonjol:
  - `nav-pop`: `0 18px 40px rgba(0,0,0,0.22)` (Paper `rgba(23,19,15,0.12)`).
  - `.reader-bottom-nav`: `0 -12px 28px rgba(0,0,0,0.28)`; `.reader-mobile-top`: `0 12px 28px rgba(0,0,0,0.28)`; aktif hanya saat bar terlihat dan dihapus saat tersembunyi.
  - `.reader-gate`: `0 -18px 44px rgba(0,0,0,0.42)`.
  - `.reader-page-retry`: `0 12px 28px rgba(0,0,0,0.35)`.
  - `.auth-card`: `0 28px 80px rgba(0,0,0,0.48)` plus inset highlight 1 px; Paper `0 24px 64px rgba(24,24,27,0.12)` plus inset putih.
  - `.home-hero-cta`: `0 10px 28px rgba(0,0,0,0.24)`; chip genre hero `0 1px 3px rgba(0,0,0,0.16)`.
  - `catalog-logo`: `drop-shadow(0 10px 24px rgba(241,90,59,0.25))`.
  - Badge tile: `drop-shadow(0 1px 2px rgba(0,0,0,0.7))` pada bendera; `tile-color` tanpa filter.
  - Toast reader dan overlay sheet/dialog memakai latar redup `rgba(0,0,0,0.58)` sampai `0.62`.
- Blur hanya ada di dua tempat:
  - Kartu auth desktop: `backdrop-filter: blur(24px) saturate(120%)` di atas showcase sampul.
  - Tombol panah hero di bawah 900 px: `backdrop-filter: blur(4px)` pada latar `rgba(8,10,14,0.5)`. Di 900 px ke atas panah menjadi kotak 4.125rem yang diputar 45° dengan permukaan halaman solid, tanpa blur.
- Navbar, rail, sheet, dialog, popover, dan halaman utama tetap permukaan solid.
- Tanpa background grid, noise, atau pola dot. Pola kotak-kotak hanya di halaman gambar reader yang gagal.

### Scrollbar

Scrollbar disembunyikan di seluruh aplikasi lewat `scrollbar-width: none`, `-ms-overflow-style: none`, dan `::-webkit-scrollbar { display: none }`. Gulir tetap berjalan lewat wheel, sentuh, pan, dan keyboard. Ini keputusan tampilan, bukan tanda area tidak bisa di-scroll.

## Komponen inti

### Tombol dan aksi

- `.btn-primary`: min-height 2.65rem, padding 0 1rem, radius 8 px, latar dan border `--ui-accent`, teks `--ui-accent-ink`, 0.78rem 800, hover `--ui-accent-strong`. Varian kontekstual: submit auth 3rem (ponsel 3.4rem), apply pengaturan 3rem, retry catalog 2.75rem, tombol detail 2.45rem font 0.68rem.
- `.btn-secondary`: min-height 2.65rem, transparan, border `--ui-line`, teks utama 700; hover border muted dan teks aksen. Varian `.is-active` di detail memakai border dan teks aksen.
- `.btn-text`: min-height 2.65rem, border bawah 1 px, 700; hover aksen.
- `.icon-btn`: kotak 2.75rem, radius 8 px, transparan, ikon muted; hover `--ui-surface-raised` dan teks utama; `.is-active` memakai `--ui-accent-soft` dan teks aksen.
- `.nav-rail-toggle`: 2.75rem, radius 0.55rem, ikon 1.15rem stroke 1.9; hanya tampil mulai 1024 px.
- Di perangkat sentuh (767 px ke bawah), tombol utama, ikon, chip, dan bottom nav mendapat `:active` scale 0.96 dengan durasi transisi 0.08s agar umpan balik terasa sebelum navigasi selesai.

### Tab, chip, dan filter

- `.segmented`: deretan tab underline, gap 1.15rem, border bawah `--ui-line`, tombol min-height 2.25rem, 0.73rem 700, label rata tengah vertikal (inline-flex center, padding bawah 2 px setebal indikator); aktif memakai teks utama dan `inset 0 -2px 0 var(--ui-accent)`. Di beranda ponsel tab melebar sama rata, min-height 2.5rem.
- `.detail-tabs` hanya tampil di 767 px ke bawah: scroll horizontal, gap 1.2rem, min-height 2.5rem, underline aksen 2 px.
- `.chip`: min-height 1.9rem, radius 8 px, border `--ui-line`, 0.58rem 800; pressed mengisi aksen penuh dengan tinta aksen. Dipakai untuk filter chapter.
- Chip genre detail `.detail-genre`: radius 4 px, 0.55rem 700 uppercase, border garis; berupa tautan ke `/pustaka?genre=<slug>` memakai normalisasi `normalizeGenreKey` sehingga mengetuk genre langsung membuka Pustaka dengan filter genre tersebut.
- Chip genre hero desktop: latar putih, teks `#d9362a`, radius 3 px, min-height 1.9rem (2rem mulai 768 px), capitalize.
- `.pustaka-type`: min-height 2.2rem, radius 4 px, 0.7rem 800 uppercase tracking 0.06em, border transparan; pressed memakai `--ui-accent-soft` dan teks aksen tanpa border. Di bawah 768 px keempat tombol melebar sama rata.

### Field dan switch

- Field pengaturan: select min-width 7.5rem, tinggi 2.5rem, radius 6 px, 0.8rem 700. Fokus memakai border aksen tanpa outline tambahan.
- Input akun: tinggi 2.8rem, radius 6 px, 0.85rem; fokus border aksen plus `box-shadow: 0 0 0 3px var(--ui-accent-soft)`.
- Switch pengaturan: 2.6rem x 1.5rem, padding 0.2rem, thumb 1.1rem, radius pil, border garis saat mati; saat aktif latar dan border aksen, thumb `--ui-accent-ink` bergeser ke kanan.
- Field auth memakai label mengambang di dalam control. Desktop (`>=901px`): tinggi control 3rem, label 0.88rem di tengah lalu naik ke border menjadi 0.7rem 700 saat fokus atau terisi, latar label memotong border dengan gradien dua warna permukaan. Ikon dekoratif di dalam field disembunyikan; tombol reveal tetap ada. Fokus memakai border aksen dan `inset 0 0 0 1px` aksen. Ponsel (`<=900px`): tinggi 3.35rem, radius 8 px, latar `--ui-surface-raised`, border `--ui-line-soft`, input 1rem, label awal 1rem, reveal 2.75rem.
- Search desktop di navbar: `.search-shell` memakai `--ui-surface-raised`, radius 8 px, input tinggi 2.25rem 0.8rem; fokus mengubah border menjadi aksen dan latar menjadi `--ui-bg`. Tombol submit berupa ikon panah.
- Search halaman: ponsel bergaya editorial, input Bricolage besar tanpa garis bawah dan tombol submit berlian aksen 2.5rem; mulai 768 px menjadi field tablet radius 12 px, latar `--ui-surface-raised`, lebar penuh konten, ikon kaca pembesar di kiri, input Manrope 1rem, tombol panah di kanan, dan jarak atas diperdekat ke navbar; fokus memakai border aksen. Form halaman disembunyikan mulai 1024 px karena navbar sudah punya field.

### Tile manga

- Cover rasio 3:4, radius 8 px, border 1 px `--ui-line`, latar surface. Di rak beranda (`home-sections` dan ranking beranda) cover tampil tanpa border dengan radius 12 px; di Pustaka, katalog, pencarian, dan rail lain memakai default 8 px.
- Badge pojok kiri atas berukuran 1.25rem: `tile-color` (belah ketupat dengan sudut kanan bawah membulat, isi conic-gradient atau monokrom) sebagai latar dan bendera asal 1rem di bulatan putih berborder putih di atasnya.
- Judul Manrope 700, clamp 2 baris, `min-height: 2.7em` di rail/grid supaya baris meta sejajar. Deskripsi 1 baris; di katalog dan pencarian ponsel deskripsi disembunyikan.
- Foot meta 0.62rem 600 satu baris. Progress baca berupa garis 2 px `--ui-line` dengan isian aksen.
- Hover: cover `opacity: 0.9` dan judul berubah aksen; transisi cover 0.16s opacity dan 0.25s transform. Focus-visible tile memakai outline aksen 2 px offset 3 px.
- Kepadatan grid: katalog/cari/koleksi ponsel 3 kolom; Pustaka 3 kolom (2 kolom di bawah 360 px, 4 mulai 768 px, 3 mulai 900 px karena ada kolom index, 4 mulai 1200 px, 5 mulai 1500 px). Di beranda ponsel tile rail selebar `clamp(88px, 23vw, 116px)`; desktop rail 142 sampai 188 px, feed 152 sampai 196 px.

### Popover, sheet, dan dialog

- Popover pengaturan desktop `.nav-pop`: lebar 340 px, permukaan solid, border `--ui-line`, radius 8 px, tinggi maksimal `min(78dvh, 560px)`, shadow 18/40 px, animasi `ui-fade-in-up` 0.16s. Isinya daftar genre dengan switch, tautan "Semua pengaturan" ke `/pengaturan`, dan tombol penuh "Terapkan perubahan".
- Sheet reader ponsel: radius atas 8 px, tinggi maksimal `min(86dvh, 640px)`, permukaan solid, header sticky, padding bawah safe area, transisi transform 0.2s ease-out. Overlay `rgba(0,0,0,0.58)` dengan fade 0.18s.
- Template `Sheet` (`components/Sheet.jsx`): satu komponen bersama untuk sheet aksi kartu judul dan daftar chapter reader. Di ponsel tampil sebagai bottom sheet penuh dengan pegangan seret, latar `--ui-surface`, radius atas 8 px, tinggi maksimal `min(86dvh, 640px)`, animasi masuk 0.28s cubic-bezier(0.22, 1, 0.36, 1), animasi keluar 0.2s ease-in, dan dapat ditutup dengan menyeret pegangan/header, mengetuk overlay, atau Escape. Mulai 768 px menjadi dialog tengah lebar maksimal 28rem. Header standar berisi judul, kicker opsional, lead opsional, dan tombol tutup; fokus terkunci di dalam dialog, scroll halaman dikunci, dan fokus dikembalikan saat ditutup. Selama terbuka, `Sheet` menyisipkan satu entri riwayat sementara sehingga gestur kembali Android atau tombol back browser menutup sheet lebih dulu tanpa berpindah halaman atau keluar aplikasi; menutup lewat tombol, overlay, seret, atau Escape juga membersihkan entri tersebut.
- Sheet aksi kartu judul: baris aksi diganti di tempat oleh pemilih chapter saat "Pilih Chapter" ditekan, tanpa berpindah ke halaman detail. Daftar chapter dua kolom (tinggi maksimal `min(50dvh, 400px)`, scroll internal), baris 2.65rem dengan cek bulat berarea sentuh diperluas. Di sentuh, ketuk singkat di mana pun pada baris (termasuk di luar lingkaran cek) langsung toggle chapter itu saat jari diangkat; sentuh lingkaran cek langsung toggle saat jari masih menempel. Jika jari lalu digeser ≥12 px dari lingkaran, gestur yang sama berubah menjadi seleksi rentang dari chapter awal sampai chapter di bawah jari (melepas rentang bila chapter awal tadinya terpilih), dan menyeret balik ke arah chapter awal langsung menyusutkan rentang walaupun jari belum terangkat — menggeser lagi ke arah lain tetap dalam gestur pertama. Menggeser di luar lingkaran cek tanpa tahan lama selalu menggulir daftar tanpa menyeleksi; menahan ±450 ms di luar lingkaran lalu menggeser masuk mode seleksi rentang yang sama seperti menyentuh lingkaran. Rentang selalu dihitung dari snapshot pilihan awal sehingga tidak menumpuk; dekat tepi atas atau bawah daftar menggulir otomatis saat menyeleksi. Di desktop, klik baris untuk toggle dan seret untuk rentang. Baris atas berisi jumlah dipilih, "Pilih semua", "Kosongkan", dan footer berisi "Batal" di kiri serta aksi "Unduh (n)" (bila perangkat mendukung unduhan offline) dan "Antre (n)" sama lebar.
- Toast antrean baca: permukaan solid `--ui-surface`, border 1 px `--ui-line`, radius 8 px, bayangan `nav-pop`, penanda status berlian kecil (aksen untuk berhasil, ochre untuk peringatan, muted untuk netral), judul dan detail satu baris, satu aksi teks aksen (`Lihat antrean` atau `Urungkan`). Lebar maksimal 23 rem, berada di atas bottom nav ponsel dan 1.5 rem dari bawah mulai 768 px.
- Baris antrean di Koleksi mengikuti baris tersimpan halaman Unduhan: sampul persegi 4.5 rem tanpa radius dan tanpa garis tepi, judul Bricolage Grotesque 800 1 rem, meta 0.77 rem, garis bawah 1 px `--ui-line`. Di bawah 640 px daftar melebar ke tepi layar dengan sampul rata kiri; nomor urutan tidak ditampilkan karena urutan dibaca dari atas ke bawah.
- Dialog bantuan reader: lebar maksimal 28rem, tinggi maksimal `min(86dvh, 38rem)`, radius 8 px, permukaan solid, overlay `rgba(0,0,0,0.62)`. Tombol `kbd` memakai border bawah 2 px, radius 0.35rem, tinggi minimal 1.6rem.

### Fokus

- Default global `:where(a, button, input, select, textarea, [tabindex]):focus-visible` memakai outline 2 px `--ui-accent` dengan offset 2 px.
- Pengecualian yang disengaja: item rail dan penanda tablet tidak memakai kotak fokus; fokus menyalakan outline berlian plus `drop-shadow(0 0 2px var(--ui-accent))`, sama seperti ikon berkas. Tile memakai offset 3 px. Beberapa kontrol di dalam daftar memakai offset -2 px atau 1 px agar outline tidak terpotong.
- `touch-action: manipulation` pada tombol, tautan, dan `[role="button"]`. Matikan ketukan highlight bawaan hanya di ponsel.

## Ikon

- Ikon antarmuka memakai Lucide karena stroke konsisten dan setiap glif punya hubungan langsung dengan tujuan: House untuk Beranda, Search untuk Cari, LibraryBig untuk Pustaka, Bookmark untuk Koleksi, Download untuk Unduhan, Settings untuk Pengaturan, Play/Pause untuk auto-scroll.
- Stroke ikon bottom nav: 1.7 saat diam, 2.3 saat aktif. Rail dan tautan tablet: 1.8. Ikon rail dan tautan tablet berukuran 1rem; ikon bottom nav 1.35rem di dalam wadah 2.6rem x 1.5rem; ikon panah CTA hero stroke 3.
- Tidak ada sparkle, star, magic, atau orb dekoratif. Bintang hanya muncul di artwork bendera China di `RailOriginIcon`/`OriginFlag`.
- Lambang asal Manga, Manhwa, Manhua di rail memakai bingkai berlian yang sama dengan penanda state.

## Shell dan navigasi

Root `.app` adalah kolom flex setinggi minimal viewport. Halaman non-bare memakai kelas `desktop-shell` dengan `pt-[51px] sm:pt-[61px] md:pt-[65px] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0`. Halaman bare (reader, auth, catalog) melepas padding itu beserta navbar, rail, footer, dan bottom nav.

### Ringkasan breakpoint

| Rentang | Navigasi |
|---|---|
| `<768px` | Top bar ponsel: wordmark, lonceng Notifikasi dengan badge belum dibaca, tombol tema, tautan Pengaturan. Bottom nav 5 tujuan. Rail belum ada. |
| `768–1023px` | Top bar tablet: wordmark plus tautan ikon Pustaka, Cari, Koleksi, Notifikasi, tema, Pengaturan. Bottom nav dan rail tersembunyi. |
| `>=1024px` | Rail samping 248 px (80 px saat ciut). Top bar membentang penuh: merek di kiri di atas rail, search di tengah, aksi kanan termasuk lonceng Notifikasi. Bottom nav hilang. |

### Top bar

- Fixed penuh, `z-50`, latar `--nav-bg` (sama dengan `--ui-bg`), border bawah 1 px `--nav-border`, padding 0.4rem di bawah 640 px, 0.5rem mulai 640 px, dan 0.625rem 1.5rem mulai 768 px. Tinggi total yang dikompensasi shell: 51 px di bawah 640 px, 61 px mulai 640 px, 65 px `md+`.
- Desktop memakai grid `1fr minmax(0, 320px) 1fr`; mulai 1280 px kolom tengah melebar menjadi maksimal 440 px. Brand group selebar rail (248 px minus 1.5rem) saat rail terbuka, sehingga toggle rail sejajar dengan tepi rail. Saat ciut, toggle kembali di samping merek.
- Ponsel: merek 1.18rem, tombol ikon 2.3rem dengan ikon 1rem. Di kanan ada lonceng Notifikasi dengan badge jumlah belum dibaca, tema, dan Pengaturan; lonceng aktif memakai sorotan aksen saat berada di `/notifikasi`.
- Tablet: `.nav-actions` menampilkan Pustaka, Cari, Koleksi, Notifikasi, tema, dan Pengaturan sebagai `.nav-mark-btn` 2.75rem dengan berlian `RailDiamond` di belakang ikon 1rem. Pencarian memakai rute `/cari`; pengaturan memakai rute `/pengaturan`. Search field desktop, popover pengaturan, dan akun disembunyikan.
- Desktop: aksi kanan berisi tautan akun/avatar berlian, lonceng Notifikasi dengan badge belum dibaca, toggle tema, dan tombol pengaturan yang membuka popover "Umur & filter" dengan tautan "Semua pengaturan" ke `/pengaturan`. Tautan Koleksi di bar disembunyikan karena sudah ada di rail.
- `data-tauri-drag-region` dipasang di navbar dan kontainer dalam untuk jendela native.

### Bottom nav ponsel

- Fixed bawah, `z-999`, latar `--ui-bg`, border atas 1 px campuran garis, padding 0.3rem 0.35rem plus safe area. Di bawah 768 px saja.
- Tujuan: Beranda (`/`), Cari (`/cari`), Pustaka (`/pustaka`), Koleksi (`/?mobile_view=bookmark`), Unduhan (`/unduhan`, hanya jika `supportsOfflineDownloads()`); web publik menyembunyikan Unduhan.
- Ikon 1.35rem di atas label uppercase 0.58rem 600 tracking 0.08em. Item aktif memakai warna aksen, ikon naik 1 px, stroke lebih tebal, tanpa latar pil. Tidak ada item yang disembunyikan secara total saat rute tidak dikenal.
- Umpan balik tekan memakai `pointerdown` dengan timer rilis 180 ms, karena `:active` di WebView Android sering terlambat. Ini disengaja.

### Rail samping desktop

- Fixed mulai `top: 65px`, lebar 248 px (80 px ciut), latar solid `--ui-surface`, border kanan `--ui-line-soft`, padding 1.15rem 0.75rem 1.25rem (ciut 0.5rem). State disimpan di `toonamora_rail_collapsed_v2`; `.desktop-shell` mendapat padding kiri 248 px atau 80 px.
- Grup "Menu": Beranda, Cari, Koleksi, Unduhan (bila didukung), Pengaturan. Grup "Jelajahi": Pustaka, Manga, Manhwa, Manhua dengan lambang asal.
- Label grup uppercase 0.68rem 800 tracking 0.1em, margin kiri 0.55rem. Panah/tautan min-height 2.5rem, gap 0.9rem, teks 0.88rem 600, ikon 1rem stroke 1.8. Antar grup dipisah border `--ui-line-soft` dan jarak 1.1rem.
- Penanda aktif adalah berlian SVG di belakang ikon: outline `--rail-mark-line` saat diam (Paper lebih pekat agar tidak hilang di putih), isi `--rail-hover-face` dengan sorotan `--rail-hover-wash` saat hover, isi aksen penuh saat aktif. Di rail terbuka, berlian membesar menjadi 2.625rem setinggi baris dan latar `--ui-accent-soft` dimulai dari pusat ikon (`left: 1.5625rem`) sehingga membentuk takik di tepi kiri baris. Teks aktif memakai `--ui-text`, ikon aktif `#fff` (khusus rail terbuka; di Paper pun tetap putih di atas wajah aksen).
- Saat ciut: label, foot, dan panah grup hilang; baris menjadi ikon terpusat tanpa kotak latar di belakang berlian, sehingga skala berlian (1.125 hover, 1.3125 aktif) sama dengan rail terbuka. Tooltip kustom `data-label` muncul saat hover/focus. Lebar rail tidak bertransisi; yang bertransisi hanya warna hover dan skala berlian 0.15s lewat `transform` (bukan lebar/tinggi) agar tetap halus di halaman berat. Baris muncul belakangan setelah berlian (fade 0.16s dengan jeda 0.1s), dan memudar lebih dulu saat state dilepas.
- Focus rail menyorot outline berlian dan tidak menampilkan kotak fokus.
- Foot rail: label "Katalog", teks "Komiku, Wurmz, CGBUM".

### Footer

- Border atas `--ui-line`, wordmark gambar besar dengan padding atas 3rem (1.75rem di ponsel), baris tautan dan deskripsi kecil 0.8125rem.
- Baris tautan disembunyikan di bawah 768 px. Tautan eksternal mencakup Android, Windows, macOS, Linux, Cara pasang, FAQ, Sumber, GitHub, Rilis, dan Lisensi.

## Pager tab mobile

Satu pager bersama menangani rute tab ponsel (`<768px`): Beranda, Cari, Pustaka, Koleksi, dan Unduhan bila didukung. `/bookmark` bukan rute pager.

### Susunan dan siklus hidup

- Tab dengan route `/` + `mobile_view=settings` tidak memakai pager; pengaturan ponsel dirender di shell beranda biasa. Rute `/pengaturan` adalah versi desktop dan mengarahkan layar ponsel ke rute ponsel tersebut dengan parameter `section` yang sama.
- Hanya pane aktif yang dipasang saat awal. Tetangga kiri/kanan dipasang 450 ms setelah tab aktif stabil. Tidak ada prewarm semua tab.
- Setiap pane punya konteks location sendiri yang stabil. Pane nonaktif tidak ikut me-render ulang saat tab lain aktif.
- Membuka detail `/manga/:slug` mempertahankan pane tab yang sudah terpasang tetapi menyembunyikannya (`aria-hidden`, `inert`, `hidden` pada viewport), sehingga data, kartu, dan scroll tidak dibangun ulang saat kembali. Pengaturan, reader, dan auth melepas pane dan mengosongkan memori scroll.
- Tinggi viewport pager mengikuti tinggi pane aktif lewat `ResizeObserver` dan dibulatkan ke atas. `.tab-pane` memakai `contain: layout style`, posisi absolut, dan `visibility: hidden` sampai aktif atau menjadi peek.
- Posisi scroll tiap tab diingat via listener scroll pasif. Saat kembali atau pindah tab, posisi dipulihkan dengan `window.scrollTo({ behavior: 'instant' })` lalu diulang sekali di `requestAnimationFrame` bila tinggi pane belum final.
- `ScrollToTop` global melewati rute pager tab mobile (kecuali `/bookmark`) supaya tidak melawan pemulihan scroll pager.

### Gestur swipe

- Mengetuk bottom nav berpindah tab tanpa animasi geser. Hanya swipe nyata yang memakai transisi.
- Navigasi tab bawah dan swipe memakai aturan riwayat dangkal (`navigateMobileTab`): Beranda ke tab lain menambah satu entri; pindah antar-tab non-beranda mengganti entri tab itu; kembali ke Beranda mem-pop entri tersebut; mengetuk tab yang sudah aktif tidak menambah riwayat. Dengan begitu back dari tab lain menuju Beranda dan back berikutnya dari Beranda keluar aplikasi, bukan berputar kembali ke tab sebelumnya.
- Ambang dan timing: `MIN_SWIPE_PX=48`, `EDGE_GUARD_PX=18` (sentuhan 18 px dari tepi kiri/kanan diabaikan), ambang commit `min(86, max(48, lebar * 16%))`, fast flick bila durasi <260 ms, jarak >28 px, dan kecepatan >0.35 px/ms. Arah horizontal harus dominan.
- Swipe dimulai setelah gerak horizontal 8 px; gerak vertikal 24 px dengan rasio 1.2 membatalkan calon drag, dan 32 px dengan rasio 1.5 saat drag membatalkan dengan snap-back.
- Swipe diblokir di input, textarea, select, contenteditable, navigasi, app nav, dialog modal, `data-swipe-ignore`, dan scroller horizontal nyata (`overflow-x: auto/scroll` dengan isi lebih lebar).
- Saat menyeret, tetangga ditandai `is-peek` dan track mengikuti `translate3d`. Tarikan melewati lebar layar mendapat perlawanan karet 0.15.
- Commit memakai slide 210 ms dengan easing `cubic-bezier(0.22, 0.72, 0.2, 1)`, lalu navigasi setelah 10 ms tambahan. Snap-back 160 ms dengan easing sama. Klik ditahan selama 400 ms setelah swipe agar tidak membuka kartu yang tidak sengaja.
- Track hanya memakai `will-change: transform` selama drag.

## Home

### Hero

- Pemilih hero: pilihan harian berbasis tanggal yang di-cache di `toonamora_daily_hero`, lalu daftar rekomendasi, lalu item terbaru sebagai cadangan dingin. Maksimal 4 slide. Kicker pilihan harian: "Pilihan hari ini".
- **Ponsel (`<=767px`, `HomeMobileHero`)**: `.mobile-hero` min-height 340 px (300 px di 639 px ke bawah), radius 24 px, latar `#131316`, object-position `center 14%`, scrim dua lapis gelap. Judul `clamp(1.7rem, 6.4vw, 2.7rem)`, tracking `-0.04em`. Meta tipe dan chapter 0.76rem (0.72rem di 639 px ke bawah). Deskripsi disembunyikan. Kicker menjadi uppercase `#ffd0c0` 0.62rem tracking 0.14em di 639 px ke bawah. Aksi dua kolom di 639 px ke bawah: "Baca sekarang" (primary) dan "Simpan"/"Tersimpan" (kaca gelap tipis, border putih 48%), masing-masing min-height 2.6rem.
- **Desktop/tablet (`>=768px`)**: `.home-hero` min-height 400 px, 430 px mulai 768 px, 460 px mulai 900 px dengan margin samping 2rem. Latar `#101013`, object-position `center 30%`, scrim gelap dua lapis. Judul mengikuti skala tabel tipografi. Deskripsi 2 baris clamp, min-height 3.1em. Chip genre putih dengan teks `#d9362a`. CTA "Lihat lebih lanjut" berwarna aksen, radius 2 px, uppercase tracking 0.07em, min-height 3.2rem (3.4rem mulai 768 px), ikon chevron di kotak terpisah.
- Navigasi korsel: di bawah 900 px panah berbentuk kotak 2.4rem di kanan atas dengan blur 4 px; mulai 900 px panah menjadi kotak 4.125rem diputar 45° yang menonjol di tepi kiri/kanan hero, inti berwarna aksen gelap, hover putih. Dots tersembunyi di bawah 900 px. Salinan hero memakai animasi `hero-copy-in` 0.35s (`translateY(8px)`), aktif hanya saat slide berganti. Hover zoom cover 1.025 selama 0.35s (ponsel) atau 1.02 selama 0.5s (desktop).
- Skeleton hero memakai tinggi yang sama dan tiga batang shimmer.

### Struktur section

- Section beranda memakai permukaan datar tanpa border atas dan tanpa kotak. Heading section 1.32rem (1.5rem mulai 640 px), mobile 1.15rem. Kicker section disembunyikan di beranda.Tautan section 0.74rem 700 muted, hover aksen.
- Urutan render mencakup browser genre (desktop), rekomendasi, feed Update Terbaru, peringkat, index genre, Baru Ditambahkan, dan rak genre. Di ponsel feed Update Terbaru tampil paling atas, diikuti section lain dengan heading rapat; padding mobile 0.85rem atas, 0.875rem samping, dan gap section 1.2rem di 639 px ke bawah. Nilai dasar `HomeLayout.css` 1.85rem, lalu 2.4rem mulai 640 px; `HomeMobile.css` yang diimpor setelahnya menimpa gap menjadi 1.2rem di ponsel.
- Feed Update Terbaru (`#update-terbaru`): rak horizontal dengan scroll-snap `x mandatory` di bawah 1024 px, judul dan link "Semua". Mulai 1024 px menjadi grid poster di kolom kiri.
- Peringkat (`#ranking-section`): data maksimal 10 item di ponsel, 8 di desktop. Di ponsel berupa rak poster horizontal dengan badge nomor di pojok cover (nomor teratas berwarna aksen), cover 3:4 radius 12 px, lebar `clamp(86px, 23vw, 116px)` di bawah 640 px. Mulai 1024 px menjadi grid 2 kolom di kolom kanan dengan garis kiri `--ui-line`, 3 kolom mulai 1280 px (3 x 3 untuk 8 item). Tiap card memuat cover, nomor, judul 2 baris, chapter, dan di desktop metadata genre, tipe, views, dan meter 2 px.
- Genre index (`#genre-index`): maksimal 12 genre ditampilkan di beranda, sisanya lewat dialog "Genre lainnya" (`role="dialog"`, grid 2 kolom di ponsel, 3 mulai 640 px). Di bawah 1024 px tiap genre adalah kartu gambar `min-height: 4.35rem` dengan artwork object-position `center 22%`, overlay mask kiri-ke-kanan, judul putih uppercase 2 baris, dan outline aksen 2 px saat aktif/pressed; di Paper edition kartu memakai permukaan terangkat dengan gradien terang dari kiri, artwork tanpa mask gelap, dan judul warna teks utama. Grid 2 kolom di ponsel, 4 kolom mulai 768 px. Mulai 1024 px menjadi daftar bernomor satu kolom di kolom kanan dengan border kiri 1.6rem, baris min-height 2.6rem (3.1rem mulai 1280 px) dan border bawah lembut.
- Baru Ditambahkan: tab Semua/Manga/Manhwa/Manhua, maksimal 12 item di ponsel dan 8 item di desktop. Di bawah 480 px grid 3 kolom; mulai 1024 px grid 4 kolom di kolom kiri (6 item di 1024 sampai 1279 px).
- Rekomendasi: rail horizontal; di desktop menjadi blok lebar penuh dan mengikuti aturan rak lain, yaitu grid 6 kolom dengan maksimal 6 tile (5 kolom dan 5 tile di 1024 sampai 1279 px).
- Rak genre: di ponsel/tablet berupa rail horizontal; mulai 1024 px rak genre diganti satu browser genre bertab di kolom kiri dengan tab underline aksen, maksimal 6 tile per genre, grid 6 kolom (5 kolom dan maksimal 5 tile di 1024 sampai 1279 px). Rak genre individual disembunyikan.

### Grid desktop

Mulai 1024 px `.home-main` selebar 1320 px dan `.home-sections` menjadi grid 12 kolom dengan gap `2.6rem 1.75rem`:

- feed `Update Terbaru`: kolom 1 sampai 9, 4 kolom tile (3 kolom di 1024 sampai 1279 px), maksimal tampil 8 item (6 di laptop).
- peringkat: kolom 9 sampai 13, border kiri garis, grid 2 kolom (3 kolom mulai 1280 px).
- `#baru-ditambahkan`: kolom 1 sampai 9, grid 4 kolom, maksimal 8 item (6 di laptop).
- `#genre-index`: kolom 9 sampai 13, padding kiri 1.6rem dan border kiri garis.
- rekomendasi: lebar penuh.
- browser genre: lebar penuh, grid 6 kolom dengan maksimal 6 tile (5 kolom dan maksimal 5 tile di 1024 sampai 1279 px).

Rak lain di desktop menjadi grid 6 kolom dengan maksimal 6 tile (5 kolom dan maksimal 5 di 1024 sampai 1279 px), bukan strip gulir. Rail horizontal hanya tersisa di ponsel/tablet.

### Pencarian dan Koleksi

- Pencarian ponsel memakai `.search-main` maks 1040 px, form editorial besar tanpa garis bawah; kaca pembesar berada di dalam tombol kirim berbentuk berlian aksen isi penuh, bukan di depan input. Grid hasil 3 kolom rapat mulai 639 px ke bawah. Mulai 768 px field menjadi field tablet berbingkai dengan ikon kaca pembesar di kiri dan panah di kanan, grid 4 kolom; mulai 1024 px grid 5 kolom dan form halaman disembunyikan karena field navbar tersedia.
- Koleksi ponsel (`#library-section`) memakai ritme rak beranda: 3 kolom rapat, judul tile 0.74rem, deskripsi disembunyikan, foot 0.62rem. Empty state ringkas tanpa border atas, dengan rekomendasi di bawahnya. Di desktop koleksi memakai baris horizontal untuk kartu pustaka dan tab koleksi menempel ke atas tanpa padding atas halaman (ritme yang sama dengan Pustaka).

## Notifikasi

- Halaman pusat notifikasi (`.notifications-page`, maks 760 px, padding 1.5rem 1rem 7rem) tidak memakai judul halaman besar maupun lede; top bar (`.notifications-topbar`) hanya berisi tombol kembali bulat 2.5rem (2.75rem di ponsel) yang sejajar dalam satu baris dengan tab Semua/Komik/Komunitas/Akun agar tidak ada baris kosong terpisah. Tab memakai underline `.segmented`, dengan penghitung belum dibaca per tab.
- Saat ada notifikasi, tampil filter "Belum dibaca" dan aksi "Tandai semua dibaca" serta "Hapus semua". Notifikasi dikelompokkan per waktu (Hari ini, Kemarin, Lebih lama); tiap baris memakai ikon kategori bulat, meta kategori dan tipe, judul, isi opsional, waktu relatif, penanda belum dibaca, serta tombol tandai dibaca/hapus.
- Empty state memakai `.library-empty` yang sama dengan Koleksi: satu baris teks terpusat tanpa ikon atau paragraf tambahan. Bila filter "Belum dibaca" sedang menyembunyikan item, muncul aksi "Tampilkan semua". Tidak ada tautan preferensi di halaman ini; preferensi notifikasi dibuka dari Pengaturan.

## Pustaka

Pustaka adalah halaman indeks, bukan feed kedua.

- `.pustaka-main` maks 1320 px, padding 0 1rem 4.5rem (1.5rem mulai 768 px). Toolbar atas berisi filter tipe Semua/Manga/Manhwa/Manhua dengan border bawah garis dan padding 0.85rem 0 (diringkas di ponsel), plus tombol teks "Atur ulang" di kanan saat ada filter aktif untuk mengosongkan tipe dan genre sekaligus.
- Tombol tipe aktif memakai latar `--ui-accent-soft` dan teks aksen tanpa border. Di ponsel keempat tombol melebar sama rata dan toolbar lebih rapat.
- Bagian genre punya header "Genre" dengan tombol "Semua" untuk melepas semua genre. Klik kartu genre langsung menerapkan filter tanpa draf: kartu ditandai dan katalog diperbarui saat itu juga. Saat panel genre dibuka kembali, genre terpilih ditampilkan paling atas; genre yang di-unselect langsung kembali ke urutan aslinya, sedangkan genre yang baru dipilih tetap di posisinya sampai panel dibuka ulang.
- **Di bawah 900 px**: daftar genre berupa accordion. Header toggle min-height 2.7rem, chevron berputar 0.16s saat buka. Pencarian genre di dalam panel memakai field radius 4 px dengan ikon dan tombol clear bulat 1.6rem. Daftar genre berupa grid 2 kolom kartu gambar, `min-height: 4.35rem`, latar `#050508`, artwork dengan mask gradien, judul putih uppercase 2 baris, outline aksen 2 px saat dipilih. Tinggi daftar maksimal 55vh dan scroll internal. Saat ada query pencarian, daftar terbuka otomatis.
- Panel aksi "Atur Ulang" dan "Terapkan" tampil saat panel genre dibuka. Di ponsel/tablet panel aksi fixed di atas bottom nav (`bottom: calc(3.24rem + safe-area)`, `z-998`), dua tombol sejajar min-height 2.45rem radius 4 px. "Atur Ulang" membersihkan filter genre (tipe dipertahankan), "Terapkan" langsung menutup panel dan menggulir ke hasil di ponsel.
- **Mulai 900 px**: layout 2 kolom, kolom genre 218 px sticky di `top: 5.25rem`, tinggi maksimal `calc(100vh - 6rem)`, scroll internal, tanpa toggle; panel aksi "Atur Ulang"/"Terapkan" tampil inline dan sticky di atas daftar genre; daftar genre satu kolom baris-baris bernomor kecil warna ochre. Grid hasil di kanan.
- Hasil punya kepala bagian dengan kicker "Hasil saringan"/"Seluruh rak", judul dinamis (tipe dan/atau genre, mis. "Manhwa · Action + Comedy"), dan penghitung judul `aria-live` ("Memuat…" lalu "N judul").
- Grid hasil: 3 kolom (2 kolom di bawah 360 px, 4 mulai 768 px, 3 mulai 900 px, 4 mulai 1200 px, 5 mulai 1500 px). Judul tile dipaksa `min-height: 2.7em` supaya baris sejajar.
- State: skeleton grid dengan rasio cover 3:4 dan shimmer, empty state "Nol judul / Belum ada judul untuk saringan ini." dengan tombol "Buka seluruh katalog", error/inline notice dengan tombol "Coba lagi", tombol muat lebih banyak bergaya teks dengan spinner 1s, dan pesan akhir daftar. Hasil punya `scroll-margin-top: 10rem` agar tidak tertutup navbar saat dilompati.

## Detail manga

- `.detail-main` maks 1320 px. Top bar detail: tombol kembali ikon bulat 2.25rem tanpa label teks dengan panah kembali melengkung pekat yang simetris di tengah lingkaran, breadcrumb uppercase 0.58rem tracking 0.13em yang dipotong ellipsis, tombol share bulat 2.15rem, tanpa garis bawah. Latar hover tombol hanya aktif pada perangkat dengan hover. Di ponsel top bar menempel rapat ke navbar dan sampul tanpa padding vertikal tambahan.
- Hero detail: satu kolom di ponsel, grid `235px minmax(0, 1fr)` mulai 768 px dengan gap 3rem, menjadi `270px` dengan gap 4rem mulai 1120 px.
- Cover: rasio 4:5, radius 8 px, border garis. Batas tinggi dasar 54vh, tetapi pada media query ponsel (`<=767px`) aturan berikutnya menimpanya menjadi `max-height: 50vh` dengan lebar penuh. Mulai 768 px menjadi rasio 3:4 tanpa batas tinggi.
- Aksi utama di bawah cover: tombol primary dan secondary sejajar dengan lebar sama (`flex: 1 1 0`), min-height 2.45rem, font 0.68rem, radius 8 px, label panjang dipotong ellipsis. Lebar tidak berubah saat tombol simpan berubah menjadi tersimpan; status aktif memakai border dan teks aksen.
- Baris sumber memakai label sumber dengan border radius 4 px; CGBUM berwarna ochre, Wurmz memakai aksen kuat.
- Judul `clamp(1.9rem, 4.6vw, 3.25rem)`, tracking `-0.05em`, line-height 0.98. Genre chip uppercase radius 4 px dan dapat ditekan untuk membuka `/pustaka?genre=<slug>` sesuai genre tersebut. Sinopsis maks 72ch, 0.86rem line-height 1.7, clamp 3 baris di desktop dan 4 baris di ponsel, dengan tombol "Selengkapnya" bergaya outline.
- Metadata detail: grid 1 kolom, menjadi 2 kolom mulai 560 px; tiap item border bawah `--ui-line-soft`, key uppercase 0.53rem, value 0.76rem 700.
- Tab `Preview`, `Chapter`, dan `Mirip` hanya muncul di bawah 768 px, berupa tab underline 2 px aksen. Mulai 768 px tab hilang dan panel chapter lalu section "Mungkin Anda suka" tampil berurutan dalam alur halaman.
- Toolbar chapter: link lompat chapter, tombol urut min-height 2.1rem radius 8 px uppercase 0.6rem, filter chip radius 8 px, select chapter radius 8 px. Di ponsel tombol urut 1.9rem dan link lompat disembunyikan. Judul jumlah chapter tampil tanpa kicker di atasnya; saat mode pilih judul berganti menjadi `terpilih/total` (mis. `6/126`). Baris mode pilih ("Pilih semua", "Kosongkan", "Unduh", "Antre") tampil datar tanpa kotak atau garis.
- Grid chapter: 2 kolom di ponsel, 3 mulai 768 px, 4 mulai 1024 px. Item min-height 2.75rem (2.55rem di ponsel), border bawah lembut, hover border dan teks aksen. Label chapter 0.68rem, tanggal 0.5rem di ponsel. Penanda posisi antrean tidak ditampilkan di baris chapter. Pemilih chapter di halaman detail memakai gestur yang sama dengan pemilih chapter di sheet aksi: di mode pilih, ketuk singkat di mana pun pada baris (termasuk di luar lingkaran cek) toggle chapter saat jari diangkat; sentuh lingkaran cek langsung toggle saat jari menempel (lingkaran memakai `touch-action: none` dan area sentuh diperluas); geser ≥12 px dari lingkaran mengubah gestur menjadi seleksi rentang yang dapat dibalik dari snapshot pilihan awal, termasuk melepas rentang bila anchor tadinya terpilih. Menggeser cepat di luar lingkaran selalu menggulir halaman tanpa menyeleksi; menahan ±450 ms di luar lingkaran lalu menggeser masuk mode seleksi rentang yang sama, dan bila mode pilih belum aktif, tahanan tersebut langsung mengaktifkan mode pilih dengan chapter awal terpilih. Saat menyeleksi dekat tepi atas atau bawah layar, halaman menggulir otomatis. Di desktop, klik mouse pada baris toggle dan seret mouse di mode pilih menyeleksi rentang.
- Judul serupa di desktop menjadi grid `repeat(auto-fill, minmax(150px, 1fr))` dengan gap 1.6rem 1rem, bukan rail yang terpotong.
- Panel error memakai catatan terpusat dengan tombol coba lagi. Preview chapter (tab `Preview` di bawah 768 px) maks 720 px dengan bingkai garis, memuat maksimal 15 halaman lalu menautkan ke chapter penuh.

## Pengaturan

### Rute dan pemisahan perangkat

- Ponsel (`<=767px`) memakai `/?mobile_view=settings` (dengan `&section=...` untuk subhalaman) dan tetap satu kolom seperti sebelumnya.
- Mulai 768 px, SideRail, tombol gear navbar, tautan dari Pustaka, deep link, dan notifikasi memakai `/pengaturan` (dengan `?section=...`). Komponen `Settings` menerima `layout="desktop"` dan menampilkan navigasi kiri tetap + panel isi di kanan; menu dan subhalaman tidak lagi saling menggantikan.
- Membuka `/?mobile_view=settings` lama di layar >=768 px diarahkan ke `/pengaturan` sambil mempertahankan `section`; membuka `/pengaturan` di ponsel diarahkan ke rute ponsel.

### Desktop (`>=768px`)

- `.settings-desktop-main` selebar maksimal 1160 px, padding 1.75rem 1.5rem 6rem (2rem 2rem mulai 768 px, 2.25rem 2.5rem mulai 1024 px). Tanpa header judul/lede; halaman langsung dimulai dari navigasi dan section.
- Grid dua kolom: sidebar 224 px (204 px di bawah 1024 px) dan panel isi `minmax(0, 780px)`, gap `clamp(1.75rem, 3.2vw, 2.75rem)`. Sidebar sticky di `top: 5.75rem`.
- Sidebar memuat grup Akun berisi tautan ke `/pengaturan?section=akun` lalu grup Preferensi, Aplikasi, dan Dukungan dengan label `.settings-label` 0.68rem. Semua tautan navigasi—termasuk Akun—memakai pola SideRail yang sama: `RailDiamond` 2rem di belakang ikon Lucide 1rem atau inisial avatar, min-height 2.625rem, teks 0.88rem 600, sorotan hover dan aktif berupa gradien bertakik dengan berlian membesar dan terisi aksen.
- Panel isi tidak dibungkus kartu: tanpa border, latar, atau radius. Header panel menampilkan label grup, judul section (Bricolage Grotesque 800), dan deskripsi item dengan garis bawah `--ui-line-soft`; section Akun tidak memakai header panel karena labelnya sudah ada di sidebar. Baris pengaturan min-height 4rem dengan pemisah internal `--ui-line-soft`.
- Subhalaman dipilih lewat query `?section=...`; section default bila tidak ada adalah item pertama yang tersedia. Section `akun` menampilkan halaman akun di panel isi dengan sidebar pengaturan tetap terlihat, tanpa header panel dan dengan profil satu kolom di atas konten; membuka `/akun` di desktop dialihkan ke section ini, sedangkan di ponsel tetap halaman `/akun` terpisah. Mengganti section menggulir ke atas.
- Panel "Perubahan belum disimpan" menjadi kartu mengambang di kanan bawah (`right: 1.5rem`, `bottom: 1.5rem`, latar `--ui-surface-raised`, border `--ui-line`, shadow fungsional) dengan tombol terapkan min-height 2.4rem; label disembunyikan di bawah 900 px.

### Ponsel (`<=767px`)

- Satu kolom, `.settings-page` maks 760 px, padding 1.5rem 1rem 7rem. Di dalam shell beranda, padding disederhanakan dan lebar tetap 760 px.
- Menu utama: kicker "ToonAmora", h1 "Pengaturan" 1.65rem, lalu grup "Akun", "Preferensi", "Aplikasi", "Dukungan". Baris menu min-height 4.15rem, ikon berlian 2.25rem, judul 0.95rem 650, deskripsi 0.76rem, chevron 1rem. Hover mengubah teks dan wajah berlian menjadi aksen.
- Grup "Akun" membuka `/akun`; baris akun memakai avatar berlian dan status sinkronisasi.
- Grup "Preferensi": Tampilan, Konten & filter, Notifikasi, dan Penyimpanan (hanya bila unduhan offline didukung). Grup "Aplikasi" menyesuaikan kemampuan build: Pembaruan, Latar belakang, Mirror node, Buka tautan. "Dukungan": Traktir kopi dengan QR.
- Subhalaman memakai query `&section=...`, judul detail 1.4rem (1.35rem di ponsel) dengan tombol kembali bulat 2.35rem berisi panah kembali melengkung yang sama seperti halaman lain. Posisi scroll menu diingat saat masuk dan keluar subhalaman.
- Label grup uppercase 0.64rem 800 tracking 0.08em (0.63rem di ponsel). Baris pengaturan min-height 3.5rem, teks 0.95rem, deskripsi 0.76rem. Disclosure min-height 3.4rem dengan chevron berputar 0.18s.
- Switch dan select mengikuti spesifikasi komponen. Tombol aksi kecil pengaturan (bersihkan cache, periksa pembaruan, tautan) memakai radius 6 px, min-height 2.4rem, font 0.78rem 700; aksi destruktif memakai border dan teks `--ui-danger`.
- Panel "Terapkan perubahan" hanya muncul bila ada perubahan dan valid. Fixed di bawah, di ponsel di atas bottom nav (`bottom: calc(4.5rem + safe-area)`, native shell 4.5rem), mulai 768 px `bottom: 1.5rem`. Tombolnya lebar maksimal 560 px, min-height 3rem, radius 8 px, dengan animasi masuk 0.18s.

## Auth dan akun

### Desktop (`>=901px`)

- Latar showcase foto sampul fixed penuh dengan mask radial (`transparent` di 16%, `rgba(0,0,0,0.5)` di 54%, `#000` di 92%), object-position `50% 42%`, filter gelap `saturate(1.02) brightness(0.56)` (Paper `saturate(0.88) brightness(0.9)`), lalu scrim radial dan gradien vertikal. Dua glow radial aksen di kiri atas dan kanan bawah ditempatkan di `z-1`.
- Panel auth di `z-2`, tinggi minimal 100dvh, padding vertikal `clamp(3.5rem, 7vh, 5rem)` dan samping 1.5rem. Kolom form maksimal 25.5rem. Brand di atas kartu 2rem.
- Kartu auth: border 1 px `rgba(255,255,255,0.11)` (Paper `rgba(24,24,27,0.1)`), radius 20 px, latar `rgba(20,20,23,0.76)` (Paper `rgba(255,255,255,0.88)`), `backdrop-filter: blur(24px) saturate(120%)`, shadow besar 28/80 px plus inset highlight 1 px.
- Form `margin-top: 1.65rem` dengan `gap: 1rem`, field tinggi 3rem, radius 8 px, label mengambang, submit min-height 3rem. Alert error/sukses memakai latar semitransparan dan warna semantik.

### Ponsel (`<=900px`)

- Showcase, glow fixed, dan kartu kaca dihapus. Latar halaman memakai radial `--ui-accent-soft` dari kanan atas.
- Top bar auth sticky dengan grid `1fr auto 1fr`: tombol kembali ikon kiri 2.75rem tanpa label teks dengan panah kembali melengkung, wordmark tengah 1.35rem, padding aman atas (native shell tidak menggandakan inset), border bawah `--ui-line-soft`.
- Kartu transparan tanpa border, radius, atau bayangan. Konten form memakai lebar penuh maksimal 30rem, padding samping 1.1rem. Judul `clamp(2rem, 8.8vw, 2.55rem)` dengan `text-wrap: balance`.
- Field tinggi 3.35rem, radius 8 px, latar `--ui-surface-raised`, input 1rem, label mengambang 1rem menjadi 0.7rem, reveal 2.75rem, submit min-height 3.4rem radius 8 px font 0.95rem.
- Tautan bawah dan teks legal tidak memakai garis pemisah lagi; tautan memakai underline tipis. Di bawah 480 px padding bar dan konten mengecil.

### Akun

- `/akun` mengikuti bahasa visual situs: latar datar `--ui-bg`, pemisah rambut `--ui-line-soft`, ikon berlian `RailDiamond` (garis tipis; terisi `--ui-accent` untuk fitur utama), judul Bricolage, aksen oranye, dan salinan sesingkat mungkin. Tidak ada kartu profil berbayang, gradien, atau pola halftone.
- `.account-page` maks 44rem (66rem di ≥1024 px dengan grid `15rem` + main dan aside sticky `top: 5.75rem`), padding 1.15rem 1rem 2.5rem (2rem 1.5rem 4rem mulai 768 px; 1.1rem 0.95rem 2rem di bawah 480 px). Footer disembunyikan di ponsel. Saat tertanam di panel Pengaturan desktop (`.account-page.is-embedded`), padding dihapus dan profil ditempatkan di atas konten dalam satu kolom agar tidak membentuk sidebar kedua.
- Tanpa header terlihat: judul “Akun” hanya untuk pembaca layar (`.account-sr-only`), halaman langsung dibuka oleh profil. Alert sukses/error memakai garis kiri tipis di atas layout.
- Aside profil (tanpa kartu): `DiamondAvatar` solid 4.5rem (4rem ponsel) di tengah, handle `@username` Bricolage, “Sejak …”, lalu strip 3 statistik datar (Bookmark, Riwayat, Chapter) berangka Bricolage dengan garis atas dan pemisah vertikal.
- Heading bagian (“Sinkronisasi”, “Keamanan”) berupa label kapital 0.68rem redup dengan garis rambut memanjang ke kanan.
- Panel MyAnimeList `.account-service`: tanpa kotak (padding 0, tanpa border/background/bayangan). Header grid: medali berlian solid aksen berisi `Link2`, judul Bricolage “MyAnimeList”, dan status teks + berlian `.account-status-mark` tanpa pil (hijau `--account-ok`, aksen berdenyut saat menyinkronkan, bahaya untuk error, kuning untuk offline; ≤379 px status turun sejajar judul). Akun tertaut cukup monogram berlian kecil + username; metadata 2 kolom datar (Terhubung, Sinkron terakhir) dengan garis atas; hasil sync hanya tampil bila ada (`Hasil terakhir: …`). Aksi: tombol utama solid aksen “Sinkronkan”/“Hubungkan MyAnimeList”/“Hubungkan ulang” (min-height 2.75rem, radius 8 px) dan tautan merah tenang “Putuskan koneksi” dalam satu baris mendatar (tidak ditumpuk vertikal; membungkus hanya bila benar-benar sempit). Catatan “Cara kerja” dilipat dalam `<details>` berisi dua kalimat singkat (hanya judul dibaca/selesai yang dikirim, judul tak cocok dilewati, progres tidak diturunkan, memutus koneksi tidak menghapus progres MAL).
- Baris “Akun ToonAmora” datar di bawah panel: medali berlian outline `Cloud`, judul + status `sync.phase`, satu baris “Terakhir sync …” (plus jumlah menunggu hanya bila >0), error inline bila ada, dan tombol sekunder ikon-saja `RefreshCw` 44×44 px di kolom kanan baris (`aria-label` “Sinkronkan”/“Menyinkronkan…”).
- “Keamanan” berupa daftar datar berpemisah rambut dengan medali berlian outline: baris “Kata sandi” (salinan “Tanpa email pemulihan.”, tombol baris “Ubah” + chevron dengan aria-label “Ubah kata sandi”; form datar tanpa kotak pembungkus; field memakai komponen `PasswordField` yang sama dengan halaman daftar/masuk (label mengambang di dalam kontrol input 3rem yang naik memotong garis border saat fokus/terisi, placeholder muncul saat fokus, tombol tampilkan sandi, fokus memakai border aksen dengan inset 1 px tanpa glow); validasi/error/sukses di baris yang sama; tombol “Simpan”/“Batal” sama lebar dalam grid 2 kolom simetris). Blok “Perangkat ini” dihapus.
- Logout berupa tombol kotak oranye solid (“Keluar dari perangkat ini” + ikon `LogOut`) di kaki halaman, tanpa catatan tambahan.
- Semua tombol dan input memiliki target sentuh minimal 44 px (`min-height: 2.75rem`), focus-visible outline aksen 2 px offset 2 px, aria-live pada status, dan `prefers-reduced-motion` mematikan spinner, denyut status, serta transisi chevron. Kontras teks/status/tombol memenuhi WCAG AA di kedua tema (hijau `#34d399`/`#047857`, warning `#fbbf24`/`#b45309`, danger `#fda4af`/`#b91c1c`); tanpa overflow horizontal 320–1440 px.

## Pencarian, catalog, unduhan, dan halaman status

- **Catalog first-run** (`CatalogGate`): halaman splash logo saja, latar `--ui-bg`, logo lebar `clamp(4.5rem, 11vw, 6rem)` dengan drop-shadow aksen. Error memakai teks `--ui-danger` dan tombol aksen min-height 2.75rem radius 8 px. Spinner tombol 0.95s.
- **Aplikasi unduh** (`/download`): hero dua kolom mulai 960 px. Kolom kanan desktop berisi QR statis `/download/qr-android.png` (kotak putih membulat 16rem, latar putih di kedua tema) dengan satu baris `Scan untuk unduh di Android.`; di bawah 960 px kolom itu kembali menampilkan tangkapan layar aplikasi. Fallback lazy route memakai kerangka `.dl-page-loading-*` di `index.css` dengan lebar, padding, hero, statistik, dan kartu yang sejajar halaman unduh, bukan kerangka beranda.
- **Unduhan**: `.downloads-main` maks 1320 px, padding 1.5rem 1rem 7rem (2rem 1.5rem 5rem mulai 768 px). Header border bawah, sub 0.86rem line-height 1.65. Empty state memakai ikon aksen 1.6rem, judul Bricolage 1.35rem, salinan 0.86rem, dan tombol aksi. Progress unduhan 0.32rem radius pil dengan isian aksen (indeterminate 1.2s). Toast reader untuk umpan balik offline.
- **404**: kolom maks 760 px, kicker "Jalan buntu", angka "404." raksasa warna aksen, h1 "Halaman tidak ditemukan", salinan 0.9rem, dua tombol: "Kembali ke beranda" dan "Cari komik".
- **Genre terblokir** (`MangaDetail.jsx`, modifier `.blocked-genre-page` di `pages/MangaDetail.css`): halaman detail tetap dirender sebagai halaman detail, bukan halaman gate terpisah atau 404. Saat filter genre menahan judul, sampul nyata di-blur (`blur(14px) saturate(.7) brightness(.72)`, skala 1.14) dengan lencana `EyeOff` di tengah (kotak `--ui-surface` dengan lencana redup bila tanpa sampul), tombol utama `.btn-primary` "Tampilkan genre" (ikon `Eye`, tanpa panah) di bawah sampul, dan topbar native (tombol kembali 36 px + breadcrumb `Katalog / tipe`). Ukuran dan tipografi mengikuti halaman detail normal: jarak atas halaman dirapatkan (padding atas `.detail-main` 8 px, `.detail-topbar` 4 px, `.detail-hero` 8 px di desktop; ponsel tetap 0), tombol kembali 36 px, baris sumber memakai picker `Sumber` + chip + mode baca yang sama, judul asli `<p class="detail-title blocked-work-title">` memakai font display Bricolage (bukan heading; satu-satunya H1 adalah "Genre terblokir"), tombol utama dan `Info lengkap` memakai tinggi/isi `.btn-primary` dan `.detail-more` bawaan, sinopsis terlipat 3 baris (4 baris di ponsel) dengan tombol `Info lengkap` yang membuka lipatan lalu menggulir kembali ke bagian info, topbar memuat tombol bagikan yang sama, serta chip genre setinggi chip normal; genre terblokir hanya mengganti garis menjadi putus-putus `--ui-accent` + ikon `EyeOff` + teks `--ui-text`, genre lain tetap chip outline biasa non-tautan. Sinopsis dan metadata (`Tipe`, `Status`, `Author`, `Genre`, `Rating`, dst.) tetap tampil; tombol `Info lengkap` membuka entri metadata yang terlipat. Tab Preview/Chapter, preview halaman, dan daftar chapter tidak dirender sama sekali; seluruh garis pemisah dihilangkan (border bawah hero, border atas/bawah metadata, dan border atas footer), setelah hero tidak ada section tambahan, hanya H1 `sr-only` "Genre terblokir" agar struktur heading dan indeks pencarian tetap terjaga tanpa teks atau tautan yang tampil di layar. Reveal hanya menghapus genre milik judul itu dari `hidden_genres`. Data `title`, `cover`, `type`, `desc`, `genres`, `metadata` (tanpa kunci berawalan `_`), `source`, `sourceLabel`, dan `sources` (bila ada) ikut balasan 403 (`Util::blockedPayload` PHP, `blocked_payload` Rust) dan dibaca `blockedContextFromError`; payload lama tanpa field tersebut tetap rapi (chip dari `blocked_genres`, sinopsis kosong, metadata kosong). Bila detail cache sudah memuat genre terblokir, state dicek sebelum fetch agar chapter tidak sempat tampil. Pembaca (`Reader.jsx`) tidak punya layar terblokir sendiri: saat detail atau chapter dibalas 403 genre terblokir, Pembaca langsung redirect (`replace`) ke halaman detail kanonik (`/{tipe}/{slug}` dengan `sumber` bila non-primary) yang lalu menampilkan state terblokir di atas. Semua warna memakai token tema (Ink/Paper), kontras AA (teks muted 7.7–8:1, tombol 5.2–5.9:1, ikon aksen 5.2–5.8:1), target interaktif ≥44 px, fokus keyboard outline 2 px `--ui-accent-strong` offset 3 px, transisi mati pada `prefers-reduced-motion`, dan tanpa overflow horizontal 320–1440 px.

## Reader

Reader adalah shell sendiri: navbar, rail, footer, dan bottom nav tab disembunyikan.

### Halaman dan bingkai

- Halaman mengalir vertikal dalam kolom maksimal 820 px (lebar penuh di ponsel). Latar halaman dan gambar memakai `--t-slate-950` (`#09090b` di Ink, `#e4e4e7` di Paper), sehingga Paper tetap netral terang tanpa membuat tepi gambar menyatu dengan putih murni.
- Desktop: top bar fixed min-height 3.9rem, konten dalam maksimal 1180 px, padding 0.45rem 1.25rem. Berisi tombol kembali ikon outline 2.1rem tanpa label teks dengan panah kembali melengkung terisi, eyebrow 0.52rem uppercase di atas judul 0.78rem, tombol kecepatan gulir, kontrol kenyamanan native, layar penuh, bagikan, unduh/PDF, dan bantuan `?`.
- Bottom nav fixed selebar layar dengan isi maks 820 px: tombol ikon chapter sebelumnya/berikutnya 2.75rem berisi chevron tebal tanpa label teks di kiri dan kanan, tombol ikon daftar chapter 2.75rem di samping tombol sebelumnya untuk membuka daftar chapter, posisi chapter di tengah, dan tombol ikon gulir 2.75rem untuk memulai atau menjeda scroll otomatis, min-height 2.75rem, radius 8 px. Shadow atas hanya saat terlihat.
- Daftar chapter reader memakai template `Sheet`: header berisi kicker `Daftar chapter` dan judul manga, daftar chapter terbaru di atas dengan scroll internal, penanda `Sedang dibaca` pada chapter aktif, dan klik baris langsung berpindah chapter lalu menutup sheet.
- Progress bar 2 px di bawah top bar desktop (`width` bertransisi 0.12s linear). Di ponsel progress bar 2 px tetap menempel di tepi atas layar, `z-70`, tidak ikut tersembunyi.
- Ponsel: top bar dan bottom nav fixed mengambang. Tombol ikon top bar berukuran 2.75rem dengan panah kembali melengkung yang sama dan tombol menu pilihan, meta eyebrow 0.5rem, dan judul 0.7rem. Bottom nav memuat tombol ikon sebelumnya, daftar chapter, posisi chapter, gulir, dan tombol berikutnya; ikon tombol aksi mengecil di layar sempit. Keduanya bersembunyi saat pengguna menggulir ke bawah atau setelah interaksi, dan muncul kembali saat layar diketuk atau menggulir ke atas; transisi transform 0.2s. Stage mengisi penuh tanpa reserve band atas/bawah.
- Bar reader dan mobile memakai permukaan solid dan shadow karena benar-benar mengambang di atas halaman. Native shell dan mode immersive (`html.reader-immersive`) menyesuaikan padding safe area agar tidak dobel.

### Gambar, zoom, dan posisi

- Setiap halaman memakai placeholder rasio aspek dari ukuran yang diketahui (`readPageSizes`) agar gambar tidak menggeser halaman saat selesai dimuat. Preload memakai satu `IntersectionObserver` bersama dengan `rootMargin: 1400px 0px 1400px 0px`; gambar dekat atau halaman aktif dimuat lebih awal. Placeholder loader memakai spinner fungsional.
- Halaman gagal menampilkan latar kotak-kotak 28 px dan tombol retry bulat 3.4rem di tengah, latar `#3f3f46`, ikon putih 1.45rem, shadow 12/28 px, active scale 0.94. Retry menambah parameter `_retry`, bukan me-reload seluruh reader.
- Zoom memakai CSS `zoom` pada stage saja, langkah 0.25 (`READER_ZOOM_STEP`), sehingga bar fixed tidak ikut membesar. Pinch dua jari didukung; saat zoom > 1, stage memakai `touch-action: pan-x pan-y`, cursor grab/grabbing, dan scroll horizontal dimiliki dokumen (`html.reader-zoomed`). Zoom reset ke 1 dengan tombol atau `0`.
- Posisi baca disimpan berdasarkan halaman yang terlihat, bukan persentase kasar, dan dipulihkan sebelum frame pertama. Posisi dihapus saat chapter selesai dibaca sampai habis.

### Auto-scroll dan keyboard

- Kecepatan `AUTO_SCROLL_SPEEDS = [30, 45, 60, 90, 120]` px per detik dengan label `0.5x, 0.75x, 1x, 1.5x, 2x`. Default indeks 2 (1x), disimpan di `toonamora_autoscroll_speed`.
- Auto-scroll dimulai atau dijeda lewat tombol ikon gulir di bottom nav; kecepatannya diatur lewat chip kecepatan di top bar desktop atau grid kecepatan di menu ponsel. Auto-scroll berhenti sendiri di dasar halaman. Menyentuh, menggulir, atau menekan tombol jeda menghentikan sementara, lalu lanjut otomatis setelah 2500 ms (`AUTO_SCROLL_RESUME_DELAY_MS`). Saat auto-scroll aktif di ponsel, ketukan stage menjeda dan menampilkan kontrol; menu ponsel juga menjeda.
- Pintasan keyboard (desktop, diabaikan bila modifier ditekan atau dialog terbuka): Spasi memulai/menjeda, panah kiri/kanan atau A/D pindah chapter, `+`/`-` zoom 0.25, `0` reset zoom, `F` layar penuh, `?` atau Shift+`/` membuka bantuan, `Esc` menutup bantuan atau keluar layar penuh.
- Dialog bantuan: judul "Pintasan reader", daftar `kbd` untuk Spasi, panah/A-D, +/-, 0, F, ?, Esc, dan catatan perilaku auto-scroll, pinch, serta ketuk layar. Overlay `rgba(0,0,0,0.62)`, dialog lebar maksimal 28rem.
- Lembar menu ponsel: header sticky dengan judul chapter dan sub info, berisi posisi chapter, auto-scroll (Mulai/Jeda, kecepatan), dan kontrol kenyamanan native (layar tetap menyala, kunci orientasi). Radius atas 8 px, tinggi maksimal `min(86dvh, 640px)`, latar solid, safe area.

### Gate chapter

- Panel gate fixed di dasar layar, radius atas 1.1rem, border atas garis, latar `--ui-bg`, shadow 0 -18px 44px, transform `translate3d(0, 100%, 0)` saat tertutup dan terbuka penuh saat tarikan dimulai (supaya meter terlihat sejak 0%).
- Konstanta: `GATE_PULL_MAX = 180`, threshold 120 px, hold 220 ms. Tarikan di bawah threshold kembali ke nol. Meter lebar `min(18rem, 100%)` tinggi 0.4rem radius pil dengan isian aksen.
- Di dalam isian meter ada pita kilau shimmer yang makin cepat dan makin terang saat tarikan bertambah: durasi `2.2 - (persen/100 * 1.5)` detik (minimum 0.7s), opacity `0.45 + (persen/100 * 0.35)` (maksimum 0.8). Kilau dan transisi meter dinonaktifkan di reduced-motion.
- Selesai chapter menampilkan blok `.reader-end` dengan border atas, judul Bricolage, salinan 0.74rem, dan aksi chapter berikutnya/beranda; di ponsel tombol menumpuk penuh.

## Motion

| Gerak | Durasi dan easing |
|---|---|
| Hover/focus warna, border, background | 150 ms ease (footer 170 ms) |
| `ui-fade-in` / `ui-fade-in-up` | 0.16s / 0.18s ease-out, fade-up menggeser 5 px |
| Popover `nav-pop` | `ui-fade-in-up` 0.16s |
| Salinan hero | `hero-copy-in` 0.35s, `translateY(8px)` |
| Zoom cover hero | 0.35s (ponsel 1.025) / 0.5s (desktop 1.02) |
| Cover tile | opacity 0.16s, transform 0.25s |
| Chevron disclosure / index | 0.18s / 0.16s |
| Swipe pager | slide 210 ms, snap 160 ms, `cubic-bezier(0.22, 0.72, 0.2, 1)` |
| Bar reader, sheet, overlay | transform 0.2s (overlay fade 0.18s), ease-out |
| Progress bar reader | width 0.12s linear |
| Gate | transform 0.16s ease-out, meter 0.14s linear, kilau 2.2s turun sampai 0.7s |
| Skeleton shimmer | 1.6s linear infinite |
| Spinner | 1s linear (auth 0.8s, catalog 0.95s) |
| Progress unduhan indeterminate | 1.2s ease-in-out |
| Status sinkronisasi | pulse 1.2s ease-in-out |

Tidak ada parallax atau bounce. `prefers-reduced-motion: reduce` menetapkan durasi animasi dan transisi global ke 0.01 ms dengan iterasi 1, mematikan smooth scroll, dan menambahkan aturan khusus untuk hero (animasi salinan dan zoom hover mati), rail (transisi mati), reader (bar, sheet, overlay, gate, meter, kilau mati), auth (spinner dan pulse mati), toast reader, skeleton tombol catalog, progress unduhan, dan transisi lain yang didefinisikan per komponen.

## Copy

- Bahasa Indonesia, spesifik, tanpa kata seperti seamless, revolusioner, atau AI powered.
- Tidak ada angka, statistik, atau testimoni karangan.
- Sumber yang disebut hanya yang benar-benar dipakai: Komiku, Wurmz, CGBUM.
- Tidak ada em dash di teks UI.
- Tombol menyebut aksinya: "Baca sekarang", "Simpan", "Tersimpan", "Lihat lebih lanjut", "Jelajahi pustaka", "Simpan chapter", "Coba lagi", "Mulai", "Jeda", "Terapkan perubahan".
- Label navigasi memakai kata benda singkat: Beranda, Cari, Pustaka, Koleksi, Unduhan, Pengaturan, Manga, Manhwa, Manhua. Heading bisa lebih editorial: "Update Terbaru", "Peringkat ToonAmora", "Baru Ditambahkan", "Jelajahi genre", "Pilihan hari ini".
- Status memakai kalimat yang menjelaskan apa yang terjadi dan langkah berikutnya, misalnya "Dijeda sebentar, scroll akan lanjut sendiri." atau "Semua hasil telah ditampilkan.".

## State

Setiap layar data punya empat state: loading, kosong, error, dan terisi.

- Loading memakai skeleton shimmer (`--ui-skeleton` ke `--ui-skeleton-strong`, 1.6s) untuk halaman, rak, dan grid; spinner fungsional untuk aksi yang sedang berjalan. Skeleton halaman mempertahankan tinggi hero 340 px sebagai dasar, 300 px di bawah 640 px, dan 400 px mulai 1024 px; grid 3 kolom di ponsel dan 6 mulai 768 px.
- Empty state menyebut sebab dan langkah berikutnya, dengan CTA konkret. Di ponsel `.search-empty` dan `.bookmark-empty` terpusat dan ringkas; di koleksi mobile tanpa garis pemisah. Notifikasi memakai `.library-empty` dengan satu baris teks terpusat, tanpa ikon atau deskripsi tambahan.
- Error state menyebut apa yang gagal dan menyediakan tombol coba lagi. Di reader, gambar yang gagal mempertahankan rasio halamannya dengan tombol retry sendiri; di detail, panel error berada di dalam alur panel chapter; di Pustaka, error inline dan tombol retry; di catalog, pesan error dan tombol retry.
- Reader memakai placeholder rasio aspek untuk mencegah layout shift dan memulihkan posisi berbasis halaman terlihat. Halaman yang belum dekat viewport belum diunduh.
- Overlay dialog dan sheet memakai `aria-modal`, peran dialog, dan tombol tutup dengan label; pane pager nonaktif memakai `aria-hidden` dan `inert`.

## Aksesibilitas dan interaksi

- Fokus keyboard memakai outline aksen 2 px; rail dan penanda tablet memakai sorotan berlian sebagai pengganti kotak.
- Semua tombol ikon punya `aria-label` dan `title`; tautan nav memakai `aria-current="page"` saat aktif. Tab memakai `role="tab"`/`aria-selected`, chip dan switch memakai `aria-pressed`/`aria-checked`.
- Target sentuh utama 2.3 sampai 2.75rem (bottom nav, ikon top bar, field auth, tombol pengaturan, sheet). Beberapa kontrol sekunder di dalam baris lebih kecil tetapi tetap dalam area baris yang dapat disentuh.
- `touch-action: manipulation` mengurangi delay ketukan; bottom nav memberi umpan balik `pointerdown`; form auth dan search memakai `font-size: 1rem` di ponsel untuk input utama agar nyaman di layar sentuh.
- Scroll horizontal di rail/tab memakai `scroll-snap-type: x mandatory` dan gutter padding yang sama dengan halaman. Tab pager memakai `inert` pada pane nonaktif dan tidak mengganggu scroller horizontal.
- Reader dapat dipakai tanpa mouse: pintasan keyboard, tombol auto-scroll, tombol zoom, dan dialog bantuan `kbd`.
- Gambar dekoratif memakai `alt=""` dan `aria-hidden`, kecuali bendera asal tanpa mode dekoratif yang memberi label "Manga dari Jepang" dan sejenisnya.

## Keputusan yang mudah disalahpahami

- Penanda aktif rail adalah berlian dan takik aksen di tepi baris, bukan bar 3 px. Bentuk itu penanda lokasi nyata dan tetap terlihat saat rail ciut. Avatar dan ikon pengaturan memakai berlian yang sama, bukan lingkaran.
- Rail memakai permukaan solid, bukan blur. Transisi lebar rail dihapus total; yang bertransisi hanya warna hover dan ukuran berlian.
- Umpan balik tekan bottom nav sengaja memakai `pointerdown`, bukan hanya `:active`, supaya terasa instan di WebView Android. Bottom nav juga tidak memakai pil latar untuk item aktif.
- Tab mobile yang diketuk tidak dianimasikan geser. Hanya swipe nyata yang memakai transisi; perpindahan lewat tombol terasa langsung.
- Pane tab dipertahankan saat masuk detail agar data, posisi baca kartu, dan scroll tidak dibangun ulang. Pane dilepas di reader/pengaturan/auth, dan `ScrollToTop` global tidak mereset rute tab mobile karena pager yang mengelola scroll-nya.
- Pager hanya memasang pane aktif dan tetangga setelah jeda 450 ms. Jangan menambah prewarm semua tab.
- Gradien, bayangan, dan blur bukan larangan mutlak. Semuanya hanya muncul untuk fungsi jelas: keterbacaan di atas gambar, lapisan mengambang, pola status halaman gagal, atau suasana halaman auth. Kartu auth memakai blur 24 px dengan saturasi 120%; tombol panah hero memakai blur 4 px hanya di bawah 900 px.
- Scrollbar tersembunyi di seluruh aplikasi adalah keputusan desain. Jangan menambahkannya kembali hanya karena area tampak "tidak bisa di-scroll".
- Tidak ada aturan "semua teks sentuh minimal 16 px". Body base 16 px, tetapi teks UI, tile, meta, dan label memakai rem kecil (0.58 sampai 0.95rem) dengan kontras yang dijaga. Input utama auth dan search tetap 1rem di ponsel.
- Top bar ponsel tetap menampilkan wordmark lengkap, bukan hanya tombol tema dan Pengaturan. Wordmark mengecil ke 1.18rem di app bar dan tombol ikon menjadi 2.3rem.
- Cover detail di ponsel memakai rasio 4:5 dengan batas tinggi efektif 50vh karena media query ponsel menimpa aturan dasar 54vh. Di 768 px ke atas cover menjadi 3:4 tanpa batas tinggi.
- Peringkat desktop dirender maksimal 8 item (10 di ponsel). Di 1024 px ke atas tampil grid 2 kolom; mulai 1280 px menjadi 3 kolom. Karena hanya 8 item, grid 3 kolom tidak pernah terisi penuh 3 x 3.
- Reader memakai `--t-slate-950` untuk latar halaman, sehingga di Paper edisi terang latarnya `#e4e4e7`, bukan putih murni. Top bar desktop dan bottom nav tetap solid dengan shadow karena mengambang di atas halaman.
- Reader memulihkan posisi berdasarkan halaman yang sedang terlihat sebelum frame pertama, bukan persentase kasar, dan menghapus posisi tersimpan saat chapter sudah dibaca sampai habis.
- Pengaturan desktop memakai bahasa visual SideRail: navigasi kiri memakai `RailDiamond` + sorotan gradien bertakik, isi kanan tampil datar tanpa kartu pembungkus dan tanpa header halaman. Menu pengaturan bukan daftar mobile yang diperlebar.
- Gate chapter terbuka penuh sejak tarikan dimulai dan meter selalu terlihat dari 0%; yang berubah hanyalah tinggi isian, kecepatan, dan kecerahan kilaunya.
