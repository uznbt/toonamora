import { supportsOfflineDownloads } from './mobileApp';

const MOBILE_TAB_ROUTES = [
  { key: 'home', to: '/' },
  { key: 'cari', to: '/cari' },
  { key: 'pustaka', to: '/pustaka' },
  { key: 'koleksi', to: '/?mobile_view=bookmark' },
  { key: 'unduhan', to: '/unduhan' },
];

export function activeMobileTab(pathname, search = '') {
  const mobileView = new URLSearchParams(search).get('mobile_view');
  if (pathname === '/unduhan') return 'unduhan';
  if (pathname === '/bookmark' || mobileView === 'bookmark' || mobileView === 'history') {
    return 'koleksi';
  }
  if (pathname === '/cari') return 'cari';
  if (pathname === '/pustaka') return 'pustaka';
  if (pathname === '/' && mobileView !== 'settings') return 'home';
  return '';
}

function mobileTabKeyFromTo(to) {
  const raw = String(to || '/');
  const withoutHash = raw.split('#')[0];
  const queryIndex = withoutHash.indexOf('?');
  const pathname = queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const search = queryIndex >= 0 ? withoutHash.slice(queryIndex) : '';
  return activeMobileTab(pathname || '/', search);
}

// Navigasi tab bawah menjaga riwayat tetap dangkal: Beranda -> tab lain
// menambah satu entri, pindah antar-tab non-beranda mengganti entri itu, dan
// kembali ke Beranda mem-pop entri tersebut sehingga back berikutnya keluar.
export function navigateMobileTab(navigate, location, to, targetKey = '') {
  const nextKey = targetKey || mobileTabKeyFromTo(to);
  if (!nextKey) {
    navigate(to);
    return;
  }
  const currentKey = activeMobileTab(location?.pathname || '', location?.search || '');
  if (currentKey === nextKey) return;
  const currentState = location?.state && typeof location.state === 'object' ? location.state : null;
  const fromHome = Boolean(currentState?.mobileTabFromHome);

  if (nextKey === 'home') {
    const historyIdx = window.history.state?.idx;
    if (fromHome && typeof historyIdx === 'number' && historyIdx > 0) {
      navigate(-1);
      return;
    }
    if (currentKey) {
      navigate(to, { replace: true });
      return;
    }
    navigate(to);
    return;
  }

  if (currentKey === 'home') {
    navigate(to, { state: { ...(currentState || {}), mobileTabFromHome: true } });
    return;
  }

  if (currentKey) {
    navigate(to, {
      replace: true,
      state: fromHome ? { ...(currentState || {}), mobileTabFromHome: true } : undefined,
    });
    return;
  }

  navigate(to);
}

export function mobileTabsForDevice() {
  return MOBILE_TAB_ROUTES.filter(
    (item) => item.key !== 'unduhan' || supportsOfflineDownloads(),
  );
}

// Rute yang benar-benar dirender oleh MobileTabPager di layar ponsel. Dipakai
// ScrollToTop supaya scroll tab tidak dilawan oleh reset global.
export function isMobileTabPagerRoute(pathname, search = '') {
  if (pathname === '/bookmark') return false;
  const key = activeMobileTab(pathname, search);
  if (!key) return false;
  return mobileTabsForDevice().some((item) => item.key === key);
}
