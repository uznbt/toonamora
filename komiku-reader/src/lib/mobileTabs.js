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
