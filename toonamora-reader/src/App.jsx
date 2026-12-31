import { Routes, Route, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { createContext, memo, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Navbar from './components/Navbar';
import SiteFooter from './components/SiteFooter';
import MobileNav from './components/MobileNav';
import SideRail from './components/SideRail';
import NotificationCenter from './components/NotificationCenter';
import ReadingQueueToast from './components/ReadingQueueToast';
import MobileTabPager from './components/MobileTabPager';
import WindowControls from './components/WindowControls';
import RouteSeo from './components/RouteSeo';
import { readHomeCache } from './lib/homeCache';
import useMediaQuery from './lib/useMediaQuery';
import { isMobileTabPagerRoute } from './lib/mobileTabs';
import CatalogGate from './components/CatalogGate';
import MangaTileSkeleton from './components/MangaTileSkeleton';
import MangaDetailSkeleton from './components/MangaDetailSkeleton';
import RouteErrorBoundary from './components/RouteErrorBoundary';
import { lazyWithRetry } from './lib/lazyWithRetry';

import ReaderLoadingSkeleton from './components/ReaderLoadingSkeleton';
import AuthLoadingSkeleton from './components/auth/AuthLoadingSkeleton';
import DownloadLoadingSkeleton from './components/DownloadLoadingSkeleton';
import SearchLoadingSkeleton from './components/SearchLoadingSkeleton';
import PustakaLoadingSkeleton from './components/PustakaLoadingSkeleton';
import BookmarkLoadingSkeleton from './components/BookmarkLoadingSkeleton';
import SettingsLoadingSkeleton from './components/SettingsLoadingSkeleton';

// Lazy load pages agar tidak berat di HP saat pertama kali buka
const Home = lazyWithRetry(() => import('./pages/Home'), 'Home');
const Pustaka = lazyWithRetry(() => import('./pages/Pustaka'), 'Pustaka');
const MangaDetail = lazyWithRetry(() => import('./pages/MangaDetail'), 'MangaDetail');
const Reader = lazyWithRetry(() => import('./pages/Reader'), 'Reader');
const NotFound = lazyWithRetry(() => import('./pages/NotFound'), 'NotFound');
const Bookmark = lazyWithRetry(() => import('./pages/Bookmark'), 'Bookmark');
const Notifications = lazyWithRetry(() => import('./pages/Notifications'), 'Notifications');
const SearchMobile = lazyWithRetry(() => import('./pages/SearchMobile'), 'SearchMobile');
const Downloads = lazyWithRetry(() => import('./pages/Downloads'), 'Downloads');
const DownloadApp = lazyWithRetry(() => import('./pages/DownloadApp'), 'DownloadApp');
const Login = lazyWithRetry(() => import('./pages/Login'), 'Login');
const Signup = lazyWithRetry(() => import('./pages/Signup'), 'Signup');
const Account = lazyWithRetry(() => import('./pages/Account'), 'Account');
const SettingsPage = lazyWithRetry(() => import('./pages/Settings'), 'Settings');
const PrivacyPage = lazyWithRetry(() => import('./pages/Trust').then((mod) => ({ default: mod.PrivacyPage })), 'Privacy');
const TermsPage = lazyWithRetry(() => import('./pages/Trust').then((mod) => ({ default: mod.TermsPage })), 'Terms');
const AboutPage = lazyWithRetry(() => import('./pages/Trust').then((mod) => ({ default: mod.AboutPage })), 'About');
const ContactPage = lazyWithRetry(() => import('./pages/Trust').then((mod) => ({ default: mod.ContactPage })), 'Contact');

// Objek halaman harus stabil: kalau dibuat ulang di body App, referensinya
// berubah tiap navigasi dan memaksa pager membandingkan ulang semua pane.
const PAGER_PAGES = { Home, SearchMobile, Pustaka, Downloads };

const MemoWindowControls = memo(WindowControls);
const MemoSiteFooter = memo(SiteFooter);
const MemoNotificationCenter = memo(NotificationCenter);

const PageLoader = () => (
  <main className="page-skeleton" aria-busy="true">
    <span className="sr-only">Memuat halaman</span>
    <div aria-hidden="true">
      <div className="page-skeleton-hero skeleton-shimmer" />
      <div className="page-skeleton-section">
        <div className="page-skeleton-head">
          <span className="skeleton-shimmer" />
          <span className="skeleton-shimmer" />
        </div>
        <div className="page-skeleton-grid">
          {Array.from({ length: 6 }, (_, index) => (
            <MangaTileSkeleton key={index} variant="page" ariaHidden={false} />
          ))}
        </div>
      </div>
    </div>
  </main>
);

// Rail state lives here so expanding or collapsing it never re-renders the
// route tree (Home carries hundreds of cards).
const RailChrome = memo(function RailChrome() {
  const showRail = useMediaQuery('(min-width: 1024px)');
  const [railCollapsed, setRailCollapsed] = useState(() => {
    try {
      return localStorage.getItem('toonamora_rail_collapsed_v2') === '1';
    } catch {
      return false;
    }
  });

  useLayoutEffect(() => {
    document.documentElement.classList.toggle('rail-collapsed', railCollapsed);
    try {
      localStorage.setItem('toonamora_rail_collapsed_v2', railCollapsed ? '1' : '0');
    } catch {
      /* localStorage can be unavailable; the rail still works for this session. */
    }
  }, [railCollapsed]);

  return (
    <>
      {showRail && <SideRail />}
      <Navbar
        railCollapsed={railCollapsed}
        onToggleRail={() => setRailCollapsed((value) => !value)}
      />
    </>
  );
});

// Scroll to top on every page navigation. The reader owns its own scroll
// position, and the mobile tab pager restores the scroll position of each tab
// (including when coming back from a detail page), so both must not be reset
// by the global handler.
function ScrollToTop() {
  const { pathname, search } = useLocation();
  const isMobile = useMediaQuery('(max-width: 767px)');
  useEffect(() => {
    if (pathname.startsWith('/read/')) return;
    if (isMobile && isMobileTabPagerRoute(pathname, search)) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    // Search sengaja tidak jadi dependency: filter desktop di path yang sama
    // tidak boleh tiba-tiba melompat ke atas. Perubahan search tab mobile
    // ditangani oleh MobileTabPager.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, isMobile]);
  return null;
}

// Global keyboard shortcuts
function GlobalShortcuts() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    const handleKeyDown = (e) => {
      const currentLocation = locationRef.current;
      // Cek apakah shortcut pencarian ditekan: '/' atau 'Ctrl+F' / 'Cmd+F'
      const isSearchShortcut = e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f');

      if (isSearchShortcut && !currentLocation.pathname.startsWith('/read')) {
        e.preventDefault();
        if (window.innerWidth >= 1024) {
          const desktopInput = document.getElementById('search-input-desktop');
          if (desktopInput) {
            desktopInput.focus();
            desktopInput.select();
          }
        } else if (window.innerWidth >= 768) {
          const searchBtn = document.getElementById('search-toggle-btn');
          if (searchBtn) {
            searchBtn.click();
            setTimeout(() => {
              const tabletInput = document.getElementById('search-input-tablet');
              if (tabletInput) {
                tabletInput.focus();
                tabletInput.select();
              }
            }, 50);
          }
        } else {
          navigate('/cari');
        }
        return;
      }

      // Jangan trigger shortcut lain jika user sedang mengetik di input/textarea
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
        if (e.key === 'Escape') {
          document.activeElement.blur();
        }
        return;
      }

      // ESC: Kembali. Reader punya penanganan Escape sendiri untuk menutup
      // panel, bantuan, atau keluar layar penuh tanpa keluar dari bacaan.
      if (e.key === 'Escape') {
        if (currentLocation.pathname.startsWith('/read')) return;
        if (currentLocation.pathname !== '/') {
          navigate(-1);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [navigate]);

  return null;
}

export const MangaCacheContext = createContext(null);

function ReaderRoute() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const source = (searchParams.get('sumber') || '').trim().toLowerCase();
  return <Reader key={`${slug || ''}::${source}`} />;
}

function DeepLinkBridge() {
  const navigate = useNavigate();

  useEffect(() => {
    window.__toonamoraNavigate = (route) => navigate(route, { replace: true });
    const pending = window.__toonamoraTakeDeepLink?.();
    if (pending) navigate(pending, { replace: true });
    return () => {
      delete window.__toonamoraNavigate;
    };
  }, [navigate]);

  return null;
}

export default function App() {
  const location = useLocation();
  const routePath = location.pathname !== '/'
    ? location.pathname.replace(/\/+$/, '')
    : '/';
  const locationParams = new URLSearchParams(location.search);
  const mobileView = (locationParams.get('mobile_view') || '').trim().toLowerCase();
  const isReaderPage = location.pathname.startsWith('/read/');
  const isDownloadPage = location.pathname === '/download';
  const isAuthPage = location.pathname === '/masuk' || location.pathname === '/daftar';
  const isDetailPage = ['/manga/', '/manhwa/', '/manhua/'].some((prefix) => location.pathname.startsWith(prefix));
  const isSearchPage = routePath === '/cari';
  const isPustakaPage = routePath === '/pustaka';
  const searchHasQuery = isSearchPage && (locationParams.get('q') || '').trim() !== '';
  const isBookmarkPage = routePath === '/bookmark'
    || (routePath === '/' && (mobileView === 'bookmark' || mobileView === 'history'));
  const isSettingsPage = routePath === '/pengaturan'
    || (routePath === '/' && mobileView === 'settings');
  const isBarePage = isReaderPage || isAuthPage;
  const isAccountPage = routePath === '/akun';
  const rawReaderSlug = isReaderPage ? (location.pathname.split('/')[2] || '') : '';
  let readerSlug = '';
  try {
    readerSlug = rawReaderSlug ? decodeURIComponent(rawReaderSlug) : '';
  } catch {
    readerSlug = rawReaderSlug;
  }
  const readerSource = isReaderPage
    ? (new URLSearchParams(location.search).get('sumber') || '')
    : '';

  const [homeCache, setHomeCache] = useState(() => readHomeCache());
  const [detailCache, setDetailCache] = useState({});

  const pageFallback = useMemo(() => (
    isReaderPage
      ? <ReaderLoadingSkeleton slug={readerSlug} source={readerSource} />
      : isAuthPage
        ? <AuthLoadingSkeleton />
        : isDownloadPage
          ? <DownloadLoadingSkeleton />
          : isDetailPage
            ? <MangaDetailSkeleton />
            : isSearchPage
              ? <SearchLoadingSkeleton hasQuery={searchHasQuery} />
              : isPustakaPage
                ? <PustakaLoadingSkeleton />
                : isBookmarkPage
                  ? <BookmarkLoadingSkeleton />
                  : isSettingsPage
                    ? <SettingsLoadingSkeleton />
                    : <PageLoader />
  ), [
    isReaderPage,
    isAuthPage,
    isDownloadPage,
    isDetailPage,
    isSearchPage,
    isPustakaPage,
    isBookmarkPage,
    isSettingsPage,
    searchHasQuery,
    readerSlug,
    readerSource,
  ]);

  // Fallback Suspense per tab: tiap pane punya kerangka halamannya sendiri
  // saat chunk lazy-nya belum selesai dimuat.
  const pagerFallbacks = useMemo(() => ({
    home: <PageLoader />,
    cari: <SearchLoadingSkeleton hasQuery={searchHasQuery} />,
    pustaka: <PustakaLoadingSkeleton />,
    koleksi: <BookmarkLoadingSkeleton />,
    unduhan: <DownloadLoadingSkeleton />,
  }), [searchHasQuery]);

  const mangaCacheValue = useMemo(() => ({
    homeCache,
    setHomeCache,
    detailCache,
    setDetailCache,
  }), [homeCache, detailCache]);

  return (
    <>
      <MemoWindowControls />
      <CatalogGate>
      <MangaCacheContext.Provider value={mangaCacheValue}>
        <div className={`app ${isAccountPage ? 'is-account-page' : ''} ${isBarePage ? 'p-0' : 'desktop-shell pt-[51px] sm:pt-[61px] md:pt-[65px] pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0'}`}>
          <a href="#main-content" className="skip-link">Lewati ke konten utama</a>
          <RouteSeo />
          <ScrollToTop />
          <DeepLinkBridge />
          <GlobalShortcuts />
          {!isBarePage && <RailChrome />}
          <div id="main-content" className="app-main" tabIndex={-1}>
            <RouteErrorBoundary resetKey={`${location.pathname}${location.search}`}>
            <MobileTabPager
              pages={PAGER_PAGES}
              fallback={pageFallback}
              fallbacks={pagerFallbacks}
            >
              <Suspense fallback={pageFallback}>
                <Routes>
                  <Route path="/" element={<Home />} />
                  <Route path="/pustaka" element={<Pustaka />} />
                  <Route path="/bookmark" element={<Bookmark />} />
                  <Route path="/notifikasi" element={<Notifications />} />
                  <Route path="/masuk" element={<Login />} />
                  <Route path="/daftar" element={<Signup />} />
                  <Route path="/akun" element={<Account />} />
                  <Route path="/pengaturan" element={<SettingsPage />} />
                  <Route path="/cari" element={<SearchMobile />} />
                  <Route path="/unduhan" element={<Downloads />} />
                  <Route path="/download" element={<DownloadApp />} />
                  <Route path="/privasi" element={<PrivacyPage />} />
                  <Route path="/ketentuan" element={<TermsPage />} />
                  <Route path="/tentang" element={<AboutPage />} />
                  <Route path="/kontak" element={<ContactPage />} />
                  <Route path="/manga/:slug" element={<MangaDetail />} />
                  <Route path="/manhwa/:slug" element={<MangaDetail />} />
                  <Route path="/manhua/:slug" element={<MangaDetail />} />
                  <Route path="/read/:slug/:chapterUrl" element={<ReaderRoute />} />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </MobileTabPager>
            </RouteErrorBoundary>
          </div>
          {!isReaderPage && !isAuthPage && <MemoSiteFooter />}
          {!isBarePage && <MobileNav />}
          <MemoNotificationCenter />
          <ReadingQueueToast />
        </div>
      </MangaCacheContext.Provider>
      </CatalogGate>
    </>
  )
}
