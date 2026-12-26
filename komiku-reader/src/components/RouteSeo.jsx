import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import {
  SITE_URL,
  DEFAULT_TITLE,
  DEFAULT_DESCRIPTION,
  DEFAULT_ROBOTS,
  applySeo,
  pageGraph,
} from '../lib/seo';

const TYPE_LABELS = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
};

const TRUST_PAGES = {
  '/privasi': {
    heading: 'Kebijakan Privasi',
    title: 'Kebijakan Privasi | ToonAmora',
    description: 'Kebijakan privasi ToonAmora: data yang tersimpan di perangkat, akun opsional, notifikasi, dan cara menghapus data kamu.',
  },
  '/ketentuan': {
    heading: 'Ketentuan Layanan',
    title: 'Ketentuan Layanan | ToonAmora',
    description: 'Ketentuan penggunaan ToonAmora untuk membaca manga, manhwa, dan manhua bahasa Indonesia di web dan aplikasi.',
  },
  '/tentang': {
    heading: 'Tentang ToonAmora',
    title: 'Tentang ToonAmora | Rak Baca Manga Indonesia',
    description: 'ToonAmora adalah rak baca independen untuk manga, manhwa, dan manhua bahasa Indonesia di web, Android, dan desktop.',
  },
  '/kontak': {
    heading: 'Kontak',
    title: 'Kontak dan Laporan | ToonAmora',
    description: 'Hubungi pengelola ToonAmora untuk laporan bug, usulan fitur, atau permintaan konten melalui GitHub Issues resmi.',
  },
};

const PRIVATE_PAGES = {
  '/bookmark': ['Koleksi', 'Koleksi manga yang disimpan di perangkat dan akun ToonAmora.'],
  '/notifikasi': ['Notifikasi', 'Notifikasi pembaruan chapter dan pengumuman dari ToonAmora.'],
  '/unduhan': ['Unduhan', 'Kelola unduhan chapter dan PDF dari ToonAmora.'],
  '/pengaturan': ['Pengaturan', 'Pengaturan tampilan, konten, notifikasi, dan akun ToonAmora.'],
  '/masuk': ['Masuk', 'Masuk ke akun ToonAmora untuk menyinkronkan koleksi dan riwayat baca.'],
  '/daftar': ['Daftar', 'Buat akun ToonAmora untuk menyimpan koleksi dan melanjutkan bacaan.'],
  '/akun': ['Akun', 'Profil dan sinkronisasi akun ToonAmora.'],
};

function seoForLocation(pathname, search) {
  const base = SITE_URL;

  if (pathname === '/') {
    return {
      title: DEFAULT_TITLE,
      description: DEFAULT_DESCRIPTION,
      canonicalPath: '/',
      robots: DEFAULT_ROBOTS,
      type: 'website',
      jsonLd: null,
    };
  }

  if (pathname === '/pustaka') {
    const tipe = (new URLSearchParams(search).get('tipe') || '').trim().toLowerCase();
    const label = TYPE_LABELS[tipe];
    if (label) {
      const canonicalPath = `/pustaka?tipe=${encodeURIComponent(tipe)}`;
      const title = `Pustaka ${label} Bahasa Indonesia — ToonAmora`;
      const description = `Baca ${label} bahasa Indonesia terbaru di ToonAmora. Jelajahi katalog ${label} populer, update chapter terbaru, dan temukan bacaan berikutnya.`;
      return {
        title,
        description,
        canonicalPath,
        robots: DEFAULT_ROBOTS,
        type: 'website',
        jsonLd: pageGraph('CollectionPage', title, description, `${base}${canonicalPath}`, [
          ['Beranda', `${base}/`],
          ['Pustaka', `${base}/pustaka`],
          [label, `${base}${canonicalPath}`],
        ]),
      };
    }
    const canonicalPath = '/pustaka';
    const title = 'Pustaka Manga, Manhwa, Manhua — ToonAmora';
    const description = 'Jelajahi pustaka manga, manhwa, dan manhua bahasa Indonesia di ToonAmora. Filter berdasarkan tipe dan genre untuk menemukan bacaan berikutnya.';
    return {
      title,
      description,
      canonicalPath,
      robots: DEFAULT_ROBOTS,
      type: 'website',
      jsonLd: pageGraph('CollectionPage', title, description, `${base}${canonicalPath}`, [
        ['Beranda', `${base}/`],
        ['Pustaka', `${base}/pustaka`],
      ]),
    };
  }

  if (pathname === '/download') {
    const canonicalPath = '/download';
    const title = 'Unduh ToonAmora — Aplikasi Android, Windows, macOS, Linux';
    const description = 'Unduh aplikasi ToonAmora untuk Android, Windows, macOS, dan Linux. Pilih paket dari rilis resmi GitHub lengkap dengan panduan pemasangan.';
    const url = `${base}${canonicalPath}`;
    return {
      title,
      description,
      canonicalPath,
      robots: DEFAULT_ROBOTS,
      type: 'website',
      jsonLd: pageGraph('WebPage', title, description, url, [
        ['Beranda', `${base}/`],
        ['Unduh aplikasi', url],
      ], [{
        '@type': 'SoftwareApplication',
        name: 'ToonAmora',
        operatingSystem: 'Android, Windows, macOS, Linux',
        applicationCategory: 'EntertainmentApplication',
        url,
        downloadUrl: 'https://github.com/uznbt/toonamora/releases',
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'IDR',
        },
      }]),
    };
  }

  if (pathname === '/cari') {
    const hasQuery = Boolean((new URLSearchParams(search).get('q') || '').trim());
    const canonicalPath = '/cari';
    const title = 'Cari Manga, Manhwa, Manhua — ToonAmora';
    const description = 'Cari manga, manhwa, dan manhua bahasa Indonesia di katalog ToonAmora. Temukan judul favoritmu dengan cepat berdasarkan judul atau genre.';
    return {
      title,
      description,
      canonicalPath,
      robots: hasQuery ? 'noindex, follow' : DEFAULT_ROBOTS,
      type: 'website',
      jsonLd: pageGraph('SearchResultsPage', title, description, `${base}${canonicalPath}`, [
        ['Beranda', `${base}/`],
        ['Cari', `${base}${canonicalPath}`],
      ]),
    };
  }

  if (TRUST_PAGES[pathname]) {
    const page = TRUST_PAGES[pathname];
    const canonicalPath = pathname;
    const url = `${base}${canonicalPath}`;
    const pageType = pathname === '/kontak' ? 'ContactPage' : 'WebPage';
    return {
      title: page.title,
      description: page.description,
      canonicalPath,
      robots: DEFAULT_ROBOTS,
      type: 'website',
      jsonLd: pageGraph(pageType, page.heading, page.description, url, [
        ['Beranda', `${base}/`],
        [page.heading, url],
      ]),
    };
  }

  if (PRIVATE_PAGES[pathname]) {
    const [label, description] = PRIVATE_PAGES[pathname];
    return {
      title: `${label} — ToonAmora`,
      description,
      canonicalPath: pathname,
      robots: 'noindex, nofollow',
      type: 'website',
      jsonLd: null,
    };
  }

  // /manga/:slug diurus MangaDetail setelah data katalog tersedia, dan
  // /read/:slug/:chapter mendapat metadata dari server saat halaman dimuat.
  return null;
}

export default function RouteSeo() {
  const { pathname, search } = useLocation();

  useEffect(() => {
    const meta = seoForLocation(pathname, search);
    if (meta) applySeo(meta);
  }, [pathname, search]);

  return null;
}
