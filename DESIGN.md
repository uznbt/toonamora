# ToonAmora: arah desain

Dokumen ini adalah sumber arah visual untuk ToonAmora. Filter antislop dipakai di atas dokumen ini, bukan sebagai pengganti arah. Token warna, radius, dan tipografi yang dipakai aplikasi ada di `komiku-reader/src/index.css`; kalau kode berubah, perbarui dokumen ini bersama kode.

## Design Read

Reading this as: aplikasi rak baca manga dan komik untuk pembaca Indonesia, dengan bahasa visual editorial yang tenang: bidang netral gelap atau terang, tipografi tegas, dan satu aksen vermilion-oranye. Dial **ENERGY 2 / RHYTHM 2 / MOTION 1**.

- **ENERGY 2**: judul besar Bricolage Grotesque, wordmark dengan mata kepiting, dan aksen vermilion-oranye memberi karakter, tanpa gradien dekoratif, neon, atau glow.
- **RHYTHM 2**: hero sampul, rak horizontal, grid katalog, halaman detail, rak unduhan, dan reader punya komposisi yang konsisten dengan beberapa variasi sesuai tugasnya, bukan satu template berulang.
- **MOTION 1**: hover, focus, dan fade 150 sampai 180 ms. Gerak yang lebih panjang hanya untuk fungsi: swipe tab mengikuti jari, bar reader menyusun diri, shimmer loading, kilau meter gate, dan salinan hero yang masuk. Semuanya berhenti atau diperpendek pada `prefers-reduced-motion`. Tidak ada parallax atau bounce.

## Identitas

ToonAmora adalah rak baca yang tenang untuk sesi membaca panjang. Ada dua edisi warna: **Ink edition** (default, gelap) dan **Paper edition** (terang). Nuansanya editorial dan netral: tinta solid di atas bidang gelap atau putih bersih, dengan satu aksen vermilion-oranye seperti stempel editor.

Wordmark "ToonAmora" memakai dua huruf O pada "Toon" sebagai mata kepiting kawaii: lingkaran putih dengan chevron mengarah ke dalam, sedangkan "Amora" memakai warna aksen. Nama, logo teks, penanda berlian, dan aksen tidak boleh terasa seperti produk lain. Kalau nama diganti, kombinasi warna, tipografi, dan ritme halaman harus tetap terasa milik ToonAmora.

## Palet

| Peran | Ink edition (gelap) | Paper edition (terang) | Alasan |
|---|---|---|---|
| Latar | `#0d0d0f` | `#ffffff` | Netral gelap atau putih bersih, nyaman untuk membaca lama. |
| Permukaan | `#17171a` | `#ffffff` | Membedakan panel dari latar tanpa bayangan. |
| Permukaan terangkat | `#222226` | `#f4f4f5` | Hover, input, dan lapisan kedua. |
| Garis | `#303036` | `#e4e4e7` | Garis membawa struktur dan hierarki. |
| Teks | `#f4f4f5` | `#18181b` | Kontras tinggi untuk teks utama. |
| Muted | `#a6a6ad` | `#52525b` | Metadata tetap terbaca, tidak bersaing dengan judul. |
| Aksen | `#f15a3b` | `#c2410c` | Vermilion-oranye dipakai di satu momen penting per layar. |
| Aksen kuat | `#ff7a5c` | `#9a3412` | Hover dan penegasan aksen. |
| Aksen lembut | `rgba(241, 90, 59, 0.12)` | `rgba(194, 65, 12, 0.10)` | Latar item aktif dan sorotan halus. |
| Ochre | `#d3b072` | `#7a5822` | Sekunder, hanya untuk penanda sumber dan detail kecil. |
| Bahaya | `#fda4af` | `#b91c1c` | Hanya untuk error dan aksi merusak. |

Maksimal dua warna inti plus satu aksen. Ochre dan bahaya adalah peran semantik, bukan warna dekoratif. Tidak ada gradien biru-ungu, orb, atau glow dekoratif. Gradien gelap di atas gambar sampul atau hero dan cahaya lembut di halaman auth adalah pengecualian untuk keterbacaan dan suasana, bukan pola latar umum.

Tema disimpan di `komiku-theme`; kelas `html.light` menandai Paper edition. `meta theme-color` mengikuti latar: `#0d0d0f` untuk Ink dan `#ffffff` untuk Paper.

## Tipografi

- **Bricolage Grotesque** untuk judul, wordmark, dan nama merek. Bentuknya punya karakter editorial dan tidak jatuh ke Inter, Geist, atau Space Grotesk. Tracking judul rapat, sekitar -0.025 sampai -0.045 em.
- **Manrope** untuk body dan UI. Angka dan huruf kecilnya jelas di ukuran 13 sampai 16 px.
- **Noto Sans JP Manji** untuk glif 卍, dengan fallback sistem untuk aksara Jepang.
- Kicker di atas judul section memakai warna aksen dan kalimat biasa, bukan huruf kapital. Huruf kapital dengan tracking 0.06 sampai 0.16 em hanya untuk label mikro, eyebrow, dan navigasi.
- Body minimal 16 px di perangkat sentuh. Metadata minimal 11 sampai 12 px.

## Bentuk dan bahan

- Token radius: 4, 8, 12, 18, dan 24 px. Tombol, field, dan chip umumnya 8 px; kartu dan panel 12 sampai 18 px; hero 24 px. Radius 2, 3, 5, atau 6 px hanya untuk kasus kecil di tepi. Pil penuh (`999px`) hanya untuk status, switch, meter, dan penanda bulat, bukan untuk tombol utama atau kartu.
- Garis tipis membawa struktur. Utility shadow dinetralkan pada kartu dan tombol biasa. Bayangan hanya untuk lapisan yang benar-benar mengambang di atas konten: bar dan gate reader, sheet, kartu auth, serta tombol coba lagi di atas halaman yang gagal.
- Shell utama solid, tanpa glassmorphism. Dua pengecualian: kartu auth memakai panel blur 20 px di atas kolase sampul, dan tombol panah hero memakai blur tipis di atas gambar. Navbar, rail, sheet, dan dialog tetap permukaan solid.
- Tanpa background grid, noise, atau pola dot. Pola kotak-kotak hanya muncul di halaman gambar reader yang gagal dimuat sebagai penanda status.
- Scrollbar disembunyikan di seluruh aplikasi; gulir tetap berjalan lewat wheel, sentuh, dan keyboard. Ini keputusan tampilan, bukan tanda area tidak bisa di-scroll.

## Shell dan navigasi

- **Mobile (di bawah 768 px)**: bottom nav tetap berisi lima tujuan: Beranda, Cari, Pustaka, Koleksi, dan Unduhan. Unduhan hanya tampil di shell yang mendukung unduhan offline; web publik menyembunyikannya. Koleksi dibuka lewat `/?mobile_view=bookmark`. Top bar diringkas menjadi wordmark, tombol tema, dan Pengaturan.
- Bottom nav memberi umpan balik tekan instan lewat `pointerdown` karena `:active` di WebView Android sering terlambat. Item aktif memakai aksen, ikon naik 1 px, dan stroke lebih tebal. Tidak ada latar pil di item aktif.
- **Tablet (768 sampai 1023 px)**: top bar menampilkan tautan ikon untuk Pustaka, Cari, Koleksi, tema, dan Pengaturan. Rail samping belum muncul dan bottom nav sudah hilang.
- **Desktop (1024 px ke atas)**: rail samping 248 px, ciut menjadi 80 px. State ciut disimpan di `toonamora_rail_collapsed_v2`. Top bar membentang selebar jendela: merek di kiri di atas rail, pencarian di tengah, aksi di kanan.
- Rail punya grup "Menu" (Beranda, Cari, Koleksi, Unduhan bila didukung, Pengaturan) dan "Jelajahi" (Pustaka, Manga, Manhwa, Manhua dengan lambang asal). Jika rail ciut, label hilang, tooltip kustom muncul, dan penanda aktif tetap terlihat. Foot rail menyebut sumber katalog: Komiku, Wurmz, CGBUM.
- Penanda tujuan aktif adalah **berlian SVG** di belakang ikon: garis tipis saat diam, terisi aksen saat hover atau aktif. Di rail terbuka, berlian membesar setinggi baris dan membentuk takik di tepi kiri baris dengan latar aksen lembut. Berlian digambar sebagai SVG asli, bukan kotak CSS yang diputar, supaya tepinya tidak berat sebelah.
- Setiap tujuan rail dan bottom nav punya halaman nyata. Tidak ada tautan mati. Footer memakai wordmark besar yang berganti versi tinta atau terang mengikuti tema.

## Pager tab mobile

- Rute tab mobile memakai satu pager bersama. Mengetuk bottom nav berpindah tab tanpa animasi geser; swipe horizontal mengikuti jari lalu snap. Swipe diabaikan di input, dialog, area gulir horizontal, dan navigasi. Ambang geser 48 px dan penjaga tepi 18 px.
- Hanya pane aktif dan tetangganya yang dipasang; tetangga dipasang setelah jeda 450 ms. Tidak ada prewarm semua tab saat awal.
- Saat membuka detail `/manga/:slug`, pane tab tetap terpasang tetapi disembunyikan. Posisi scroll tiap tab dikembalikan saat kembali ke tab, dan pindah tab juga mengembalikan posisi scroll masing-masing tanpa animasi. Route pengaturan, reader, dan auth melepas pane agar memori tidak menumpuk.
- Pager mengukur tinggi pane aktif dan memakai `contain: layout style` pada pane, jadi perpindahan tab tidak menggeser layout halaman lain.

## Reader

- Reader adalah shell sendiri: navbar, footer, dan bottom nav tab disembunyikan. Halaman mengalir vertikal di kolom tengah maksimal 820 px dengan latar baca yang tenang.
- Di desktop, top bar berisi tombol detail, judul, auto-scroll, kontrol kenyamanan bila didukung, layar penuh, bagikan, unduh, dan bantuan pintasan. Di ponsel, kontrol atas dan bawah mengambang, menghilang saat menggulir, dan muncul lagi saat layar diketuk. Garis kemajuan 2 px di tepi atas layar tetap terlihat saat bar disembunyikan. Bar reader memakai permukaan solid dan bayangan tipis hanya karena mengambang di atas halaman.
- Auto-scroll punya lima kecepatan (0.5x sampai 2x) yang diingat, berhenti sendiri di dasar halaman, dan jeda sebentar lalu lanjut setelah disentuh atau digulir. Zoom memakai gestur cubit dan pintasan keyboard. Halaman yang gagal dimuat menampilkan tombol coba lagi di tengah bidang kotak-kotak.
- Lembar pilihan ponsel memakai panel permukaan dengan sudut atas 8 px dan safe area. Dialog bantuan pintasan memakai latar redup, permukaan solid, dan tombol `kbd` bergaris. Di batas chapter, panel gate di dasar layar terbuka saat ditarik ke atas dan menampilkan meter progres aksen sebelum melanjutkan ke chapter berikutnya.
- Fitur reader (auto-scroll, zoom, layar penuh, kunci orientasi dan layar tetap menyala di shell native, filter promo, pintasan keyboard) tetap mengikuti palet, radius, dan tipografi yang sama.

## Ikon

Ikon antarmuka memakai set Lucide karena stroke-nya konsisten dan setiap glif punya hubungan langsung dengan tujuan: House untuk beranda, Search untuk cari, LibraryBig untuk pustaka, Bookmark untuk koleksi, Download untuk unduhan, Settings untuk pengaturan, Play/Pause untuk auto-scroll. Ikon navigasi memakai stroke 1.7 saat diam dan 2.3 saat aktif. Tidak ada sparkle, star, magic, atau orb. Lambang sumber Manga, Manhwa, dan Manhua memakai bingkai berlian yang sama dengan penanda state.

## Copy

- Bahasa Indonesia, spesifik, tanpa kata seperti seamless, revolusioner, atau AI powered.
- Tidak ada angka, statistik, atau testimoni karangan.
- Sumber yang disebut hanya yang benar-benar dipakai: Komiku, Wurmz, CGBUM.
- Tidak ada em dash di teks UI.
- Tombol menyebut aksinya: "Jelajahi pustaka", "Simpan chapter", "Coba lagi", "Baca sekarang", "Mulai", "Jeda".
- Label navigasi memakai kata benda singkat. Status memakai kalimat yang menjelaskan apa yang terjadi dan langkah berikutnya.

## State

Setiap layar data punya empat state: loading, kosong, error, dan terisi. Loading memakai skeleton shimmer atau spinner fungsional, bukan animasi dekoratif. Empty state menyebut sebab dan langkah berikutnya. Error state menyebut apa yang gagal dan menyediakan tombol coba lagi. Gambar reader memakai rasio aspek yang diketahui sebelumnya supaya memuat gambar tidak menggeser halaman, dan halaman yang gagal punya state coba lagi sendiri.

## Keputusan yang mudah disalahpahami

- Penanda aktif rail adalah berlian dan takik aksen di tepi baris, bukan bar 3 px. Bentuk itu penanda lokasi nyata dan tetap terlihat saat rail ciut.
- Rail memakai permukaan solid, bukan blur. Transisi lebar rail dihapus total; yang bertransisi hanya warna hover dan ukuran berlian.
- Umpan balik tekan bottom nav sengaja memakai `pointerdown`, bukan hanya `:active`, supaya terasa instan di WebView Android.
- Tab mobile yang diketuk tidak dianimasikan geser. Hanya swipe nyata yang memakai transisi; ini membuat perpindahan lewat tombol terasa langsung.
- Pane tab dipertahankan saat masuk detail agar data, posisi baca kartu, dan scroll tidak dibangun ulang. Pane dilepas di reader/pengaturan/auth, dan global `ScrollToTop` tidak mereset rute tab mobile karena pager yang mengelola scroll-nya.
- Gradien, bayangan, dan blur bukan larangan mutlak tanpa konteks. Semuanya hanya boleh muncul untuk fungsi yang jelas: keterbacaan di atas gambar, lapisan mengambang, atau suasana halaman auth.
- Scrollbar tersembunyi di seluruh aplikasi adalah keputusan desain. Jangan menambahkannya kembali hanya karena area tampak "tidak bisa di-scroll".
- Reader memulihkan posisi berdasarkan halaman yang sedang terlihat sebelum frame pertama, bukan persentase kasar, dan menghapus posisi tersimpan saat chapter sudah dibaca sampai habis.
