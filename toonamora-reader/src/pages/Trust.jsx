import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import './Trust.css';

const GITHUB_URL = 'https://github.com/uznbt/toonamora';
const ISSUES_URL = `${GITHUB_URL}/issues`;
const RELEASES_URL = `${GITHUB_URL}/releases`;
const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;

function TrustLayout({ title, lede, children }) {
  return (
    <main className="trust-page">
      <div className="trust-inner">
        <p className="kicker">ToonAmora / Informasi</p>
        <h1>{title}</h1>
        <p className="trust-lede">{lede}</p>
        <div className="trust-body">{children}</div>
        <nav className="trust-links" aria-label="Halaman informasi">
          <Link to="/privasi">Kebijakan Privasi</Link>
          <Link to="/ketentuan">Ketentuan Layanan</Link>
          <Link to="/tentang">Tentang</Link>
          <Link to="/kontak">Kontak</Link>
        </nav>
      </div>
    </main>
  );
}

function ExternalAnchor({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLink className="trust-ext" aria-hidden="true" />
    </a>
  );
}

export function PrivacyPage() {
  return (
    <TrustLayout
      title="Kebijakan Privasi"
      lede="ToonAmora berjalan lokal-first. Tanpa akun, kamu tetap bisa membaca dan menyimpan koleksi hanya di perangkatmu."
    >
      <section>
        <h2>Data yang tersimpan di perangkat</h2>
        <p>
          ToonAmora menyimpan pengaturan tampilan, filter genre,
          daftar blokir lokal, bookmark, riwayat baca, antrean baca, posisi halaman,
          unduhan offline, serta preferensi notifikasi di penyimpanan lokal browser
          atau aplikasi. Data ini tidak dikirim ke server kecuali kamu masuk ke akun.
        </p>
      </section>
      <section>
        <h2>Mode incognito</h2>
        <p>
          Saat mode incognito aktif, ToonAmora tidak mencatat riwayat baca, chapter
          terbaca, posisi halaman, kunjungan judul, maupun progres ke MyAnimeList.
          Aktivitas baca selama mode ini tidak masuk ke sinkronisasi akun. Status
          mode hanya disimpan di perangkat dan bisa dimatikan kapan saja dari
          Pengaturan atau reader.
        </p>
      </section>
      <section>
        <h2>Akun opsional</h2>
        <p>
          Jika kamu membuat akun, ToonAmora menyinkronkan bookmark, riwayat baca,
          daftar chapter terbaca, dan pengaturan akun melalui Supabase. Akun memakai
          username dan kata sandi; alamat email internal hanya dipakai untuk autentikasi
          dan tidak ditampilkan sebagai kontak. Kamu bisa keluar kapan saja dari halaman Akun.
        </p>
      </section>
      <section>
        <h2>Notifikasi dan permintaan jaringan</h2>
        <p>
          Saat aplikasi membuka katalog, chapter, atau gambar, server menerima data
          teknis standar seperti alamat IP, waktu akses, dan agen pengguna untuk
          melayani permintaan dan menjaga keamanan. Notifikasi browser atau Android
          hanya aktif kalau kamu mengizinkannya, dan bisa dimatikan dari Pengaturan.
        </p>
      </section>
      <section>
        <h2>Menghapus data</h2>
        <p>
          Kamu dapat menghapus data lokal dengan membersihkan data situs di browser,
          atau lewat menu penyimpanan di Pengaturan aplikasi. Unduhan offline dapat
          dihapus dari halaman Unduhan. Untuk meminta penghapusan akun beserta data
          sinkronisasinya, buka laporan di
          {' '}
          <ExternalAnchor href={ISSUES_URL}>GitHub Issues</ExternalAnchor>
          {' '}
          tanpa menyertakan kata sandi.
        </p>
      </section>
      <section>
        <h2>Pihak ketiga</h2>
        <p>
          ToonAmora tidak menjual data pengguna. Layanan hosting, Supabase untuk akun,
          dan Firebase untuk notifikasi push dapat memproses data teknis sebatas yang
          diperlukan layanan tersebut. Tautan ke GitHub mengikuti kebijakan privasi GitHub.
        </p>
      </section>
    </TrustLayout>
  );
}

export function TermsPage() {
  return (
    <TrustLayout
      title="Ketentuan Layanan"
      lede="Dengan memakai ToonAmora, kamu setuju memakai layanan ini secara wajar dan menghormati hak pembuat karya."
    >
      <section>
        <h2>Penggunaan layanan</h2>
        <p>
          ToonAmora adalah pembaca katalog manga, manhwa, dan manhua bahasa Indonesia
          untuk penggunaan pribadi. Jangan memakai layanan untuk menyebarkan konten
          melanggar hukum, mengganggu server, atau mencoba mengakses akun orang lain.
        </p>
      </section>
      <section>
        <h2>Konten dan hak cipta</h2>
        <p>
          Katalog dan gambar berasal dari sumber publik pihak ketiga. Hak cipta tetap
          milik pembuat dan penerbit masing-masing. ToonAmora tidak mengklaim kepemilikan
          atas karya tersebut. Pemilik hak yang menemukan konten bermasalah dapat
          mengirim laporan lewat
          {' '}
          <ExternalAnchor href={ISSUES_URL}>GitHub Issues</ExternalAnchor>
          {' '}
          untuk ditinjau.
        </p>
      </section>
      <section>
        <h2>Akun</h2>
        <p>
          Kamu bertanggung jawab menjaga kerahasiaan kata sandi akunmu. Kehilangan
          kata sandi tidak bisa dipulihkan lewat email; pengelola dapat membantu
          reset akun melalui laporan di GitHub Issues setelah verifikasi yang wajar.
        </p>
      </section>
      <section>
        <h2>Ketersediaan dan lisensi</h2>
        <p>
          Layanan disediakan apa adanya tanpa jaminan ketersediaan atau kebebasan
          dari kesalahan. Kode aplikasi ToonAmora dirilis di bawah GNU General Public
          License v3.0; lihat
          {' '}
          <ExternalAnchor href={LICENSE_URL}>berkas lisensi</ExternalAnchor>.
          Ketentuan ini dapat diperbarui dan perubahan penting akan tercantum di halaman ini.
        </p>
      </section>
    </TrustLayout>
  );
}

export function AboutPage() {
  return (
    <TrustLayout
      title="Tentang ToonAmora"
      lede="ToonAmora adalah rak baca independen untuk manga, manhwa, dan manhua bahasa Indonesia."
    >
      <section>
        <h2>Apa yang kami bangun</h2>
        <p>
          ToonAmora menyatukan katalog, pencarian, riwayat baca, koleksi, unduhan
          offline, dan reader cepat dalam satu pengalaman yang bisa dipakai di web,
          Android, Windows, macOS, dan Linux. Tanpa akun pun semua fitur baca utama
          tetap berjalan di perangkatmu.
        </p>
      </section>
      <section>
        <h2>Prinsip</h2>
        <ul>
          <li>Gratis dipakai.</li>
          <li>Lokal-first: data bacaan tersimpan di perangkat lebih dulu.</li>
          <li>Akun opsional hanya untuk sinkronisasi antarperangkat.</li>
          <li>Kode terbuka dengan lisensi GPL-3.0.</li>
        </ul>
      </section>
      <section>
        <h2>Ikuti pengembangan</h2>
        <p>
          Kode sumber, catatan rilis, dan laporan bug tersedia di
          {' '}
          <ExternalAnchor href={GITHUB_URL}>GitHub</ExternalAnchor>.
          Unduhan aplikasi resmi tersedia di halaman
          {' '}
          <Link to="/download">Unduh aplikasi</Link>
          {' '}
          dan
          {' '}
          <ExternalAnchor href={RELEASES_URL}>GitHub Releases</ExternalAnchor>.
        </p>
      </section>
    </TrustLayout>
  );
}

export function ContactPage() {
  return (
    <TrustLayout
      title="Kontak"
      lede="Semua laporan, usulan fitur, dan permintaan konten ditangani melalui GitHub Issues resmi ToonAmora."
    >
      <section>
        <h2>Laporan bug dan usulan fitur</h2>
        <p>
          Buka
          {' '}
          <ExternalAnchor href={ISSUES_URL}>GitHub Issues</ExternalAnchor>
          {' '}
          lalu tuliskan halaman atau fitur yang bermasalah, langkah singkat untuk
          mengulang masalah, perangkat atau browser yang dipakai, dan tangkapan layar
          bila ada. Jangan pernah menulis kata sandi atau token akun di laporan.
        </p>
      </section>
      <section>
        <h2>Permintaan konten</h2>
        <p>
          Untuk laporan hak cipta atau koreksi data judul, sertakan tautan halaman
          terkait dan bukti kepemilikan yang cukup. Laporan akan ditinjau sebelum
          tindakan diambil.
        </p>
      </section>
      <section>
        <h2>Tautan resmi</h2>
        <ul>
          <li><ExternalAnchor href={ISSUES_URL}>GitHub Issues</ExternalAnchor></li>
          <li><ExternalAnchor href={RELEASES_URL}>Rilis aplikasi</ExternalAnchor></li>
          <li><ExternalAnchor href={GITHUB_URL}>Repositori sumber</ExternalAnchor></li>
          <li><ExternalAnchor href={LICENSE_URL}>Lisensi GPL-3.0</ExternalAnchor></li>
        </ul>
        <p className="trust-note">
          ToonAmora tidak menerima laporan melalui email.
        </p>
      </section>
    </TrustLayout>
  );
}
