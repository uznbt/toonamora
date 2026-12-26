import { Link } from 'react-router-dom';
import { supportsOfflineDownloads } from '../lib/mobileApp';

const FOOTER_LINKS = [
  { label: 'Android', to: '/download#android', downloadOnly: true },
  { label: 'Windows', to: '/download#windows', downloadOnly: true },
  { label: 'macOS', to: '/download#macos', downloadOnly: true },
  { label: 'Linux', to: '/download#linux', downloadOnly: true },
  { label: 'Cara pasang', to: '/download#pasang', downloadOnly: true },
  { label: 'FAQ', to: '/download#faq', downloadOnly: true },
  { label: 'Sumber', to: '/download#sumber', downloadOnly: true },
  { label: 'GitHub', href: 'https://github.com/uznbt/toonamora' },
  { label: 'Rilis', href: 'https://github.com/uznbt/toonamora/releases' },
  { label: 'Lisensi', href: 'https://github.com/uznbt/toonamora/blob/main/LICENSE' },
  { label: 'Privasi', to: '/privasi' },
  { label: 'Ketentuan', to: '/ketentuan' },
  { label: 'Tentang', to: '/tentang' },
  { label: 'Kontak', to: '/kontak' },
];

export default function SiteFooter() {
  const appInstalled = supportsOfflineDownloads();
  const links = FOOTER_LINKS.filter((link) => !appInstalled || !link.downloadOnly);

  return (
    <footer className="site-footer">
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
      <div className="footer-row footer-wrap">
        <p>ToonAmora. Rak baca manga untuk Android dan desktop.</p>
        <nav aria-label="Tautan footer">
          {links.map((link) => (
            link.to ? (
              <Link key={link.label} to={link.to}>
                {link.label}
              </Link>
            ) : (
              <a
                key={link.label}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
              >
                {link.label}
              </a>
            )
          ))}
        </nav>
      </div>
    </footer>
  );
}
