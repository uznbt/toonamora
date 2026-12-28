import { Link } from 'react-router-dom';
import { Bug, MessageCircle, Rocket } from 'lucide-react';
import Wordmark from './Wordmark';
import { supportsOfflineDownloads } from '../lib/mobileApp';

const GITHUB_URL = 'https://github.com/uznbt/toonamora';
const ISSUES_URL = `${GITHUB_URL}/issues`;
const RELEASES_URL = `${GITHUB_URL}/releases`;
const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;

const OTHER_LINKS = [
  { label: 'Aplikasi', to: '/download' },
  { label: 'Tentang', to: '/tentang' },
  { label: 'Privasi', to: '/privasi' },
  { label: 'Ketentuan', to: '/ketentuan' },
  { label: 'Kontak', to: '/kontak' },
];

function GitHubIcon() {
  return (
    <svg
      width="19"
      height="19"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 .5C5.65.5.5 5.65.5 12c0 5.08 3.29 9.39 7.86 10.91.58.11.79-.25.79-.56v-2.01c-3.2.7-3.88-1.54-3.88-1.54-.52-1.33-1.28-1.68-1.28-1.68-1.05-.72.08-.7.08-.7 1.16.08 1.77 1.19 1.77 1.19 1.03 1.77 2.7 1.26 3.36.96.1-.75.4-1.26.73-1.55-2.55-.29-5.23-1.28-5.23-5.7 0-1.26.45-2.29 1.19-3.1-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.18 1.18a11.1 11.1 0 0 1 5.8 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.84 1.19 3.1 0 4.43-2.69 5.41-5.25 5.69.41.36.78 1.06.78 2.14v3.17c0 .31.21.68.8.56A10.51 10.51 0 0 0 23.5 12C23.5 5.65 18.35.5 12 .5Z" />
    </svg>
  );
}

export default function SiteFooter() {
  const appInstalled = supportsOfflineDownloads();
  const exploreLinks = [
    { label: 'Beranda', to: '/' },
    { label: 'Pustaka', to: '/pustaka' },
    { label: 'Koleksi', to: '/bookmark' },
    ...(appInstalled ? [{ label: 'Unduhan', to: '/unduhan' }] : []),
    { label: 'Pengaturan', to: '/pengaturan' },
  ];

  return (
    <footer className="site-footer">
      <div className="footer-mobile">
        <div className="footer-wordmark footer-wrap" aria-hidden="true">
          <img
            className="footer-ink"
            src="/assets/brand/wordmark-all-ink.webp?v=2"
            width="1472"
            height="274"
            alt=""
            loading="lazy"
            decoding="async"
          />
          <img
            className="footer-light"
            src="/assets/brand/wordmark-paper.webp?v=2"
            width="1472"
            height="274"
            alt=""
            loading="lazy"
            decoding="async"
          />
        </div>
      </div>

      <div className="footer-desktop">
        <div className="footer-desktop-inner">
          <div className="footer-desktop-main">
            <div className="footer-desktop-brand">
              <Link to="/" className="footer-brand-link" aria-label="ToonAmora, ke beranda">
                <span className="brand-name footer-brand-name">
                  <Wordmark />
                </span>
              </Link>
              <p>
                Rak baca independen untuk manga, manhwa, dan manhua bahasa Indonesia —
                nyaman di web, Android, dan desktop.
              </p>
              <div className="footer-social" role="group" aria-label="Tautan resmi ToonAmora">
                <a
                  href={GITHUB_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="GitHub"
                  aria-label="GitHub ToonAmora"
                >
                  <GitHubIcon />
                </a>
                <a
                  href={ISSUES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Laporan bug"
                  aria-label="Laporan bug di GitHub Issues"
                >
                  <Bug size={18} strokeWidth={1.9} aria-hidden="true" />
                </a>
                <a
                  href={RELEASES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Rilis aplikasi"
                  aria-label="Rilis aplikasi di GitHub"
                >
                  <Rocket size={18} strokeWidth={1.9} aria-hidden="true" />
                </a>
                <Link to="/kontak" title="Kontak" aria-label="Kontak">
                  <MessageCircle size={18} strokeWidth={1.9} aria-hidden="true" />
                </Link>
              </div>
            </div>

            <nav className="footer-cols" aria-label="Tautan footer">
              <div className="footer-col">
                <h4>Jelajahi</h4>
                {exploreLinks.map((link) => (
                  <Link key={link.label} to={link.to}>
                    {link.label}
                  </Link>
                ))}
              </div>
              <div className="footer-col">
                <h4>Lainnya</h4>
                {OTHER_LINKS.map((link) => (
                  <Link key={link.label} to={link.to}>
                    {link.label}
                  </Link>
                ))}
              </div>
            </nav>
          </div>

          <div className="footer-desktop-bottom">
            <span>© {new Date().getFullYear()} ToonAmora</span>
            <a
              href={LICENSE_URL}
              target="_blank"
              rel="noopener noreferrer"
              title="Lisensi GPL-3.0"
            >
              GPL-3.0
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
