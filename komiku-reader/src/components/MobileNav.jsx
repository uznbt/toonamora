import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Bookmark, Download, House, LibraryBig, Search } from 'lucide-react';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import { activeMobileTab, navigateMobileTab } from '../lib/mobileTabs';

const NAV_ITEMS = [
  { to: '/', label: 'Beranda', icon: House, match: 'home' },
  { to: '/cari', label: 'Cari', icon: Search, match: 'cari' },
  { to: '/pustaka', label: 'Pustaka', icon: LibraryBig, match: 'pustaka' },
  { to: '/?mobile_view=bookmark', label: 'Koleksi', icon: Bookmark, match: 'koleksi' },
  { to: '/unduhan', label: 'Unduhan', icon: Download, match: 'unduhan' },
];

export default function MobileNav() {
  const location = useLocation();
  const navigate = useNavigate();
  // Umpan balik tekan instan lewat pointerdown; :active di WebView Android
  // kadang baru muncul setelah jari diangkat atau setelah navigasi selesai.
  const [pressed, setPressed] = useState('');
  const pressTimerRef = useRef(0);
  const clearPressed = () => {
    window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = 0;
    setPressed('');
  };
  const releasePressed = () => {
    window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(() => {
      pressTimerRef.current = 0;
      setPressed('');
    }, 180);
  };

  useEffect(() => {
    window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = 0;
    setPressed('');
  }, [location.pathname, location.search]);

  useEffect(() => () => window.clearTimeout(pressTimerRef.current), []);

  if (location.pathname.startsWith('/read') || location.pathname.startsWith('/local')) {
    return null;
  }

  const navItems = NAV_ITEMS.filter(
    (item) => item.to !== '/unduhan' || supportsOfflineDownloads(),
  );
  const activeMatch = activeMobileTab(location.pathname, location.search);

  return (
    <nav className="mobile-nav md:hidden" aria-label="Navigasi utama">
      {navItems.map(({ to, label, icon: Icon, match }) => {
        const active = activeMatch === match;
        return (
          <Link
            key={label}
            to={to}
            aria-current={active ? 'page' : undefined}
            aria-label={label}
            onClick={(event) => {
              if (
                event.defaultPrevented
                || event.button !== 0
                || event.metaKey
                || event.ctrlKey
                || event.shiftKey
                || event.altKey
              ) return;
              event.preventDefault();
              navigateMobileTab(navigate, location, to, match);
            }}
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse' && event.button !== 0) return;
              window.clearTimeout(pressTimerRef.current);
              pressTimerRef.current = 0;
              setPressed(match);
            }}
            onPointerUp={releasePressed}
            onPointerCancel={clearPressed}
            onPointerLeave={clearPressed}
            onBlur={clearPressed}
            onContextMenu={clearPressed}
            className={`mobile-nav-link ${active || pressed === match ? 'is-active' : ''}`}
          >
            <span className="mobile-nav-icon">
              <Icon strokeWidth={active ? 2.3 : 1.7} aria-hidden="true" />
            </span>
            <span className="mobile-nav-label">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
