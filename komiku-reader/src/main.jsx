import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App.jsx'
import { AccountProviders } from './lib/AccountProviders.jsx'
import { parseDeepLinkRoute } from './lib/deepLink.js'
import { HOME_CACHE_KEY } from './lib/homeCache.js'
import { fetchGenres, invalidateCatalogCache } from './lib/catalogApi.js'
import { DEFAULT_HIDDEN_GENRES } from './lib/genreFilters.js'
import { startCelebrationThemeSync } from './lib/celebrationIcons.js'
import './index.css'
import './HomeMobile.css'
import './AuthShared.css'
import './Catalog.css'
import './components/GenreCard.css'
import './HomeLayout.css'

// Intercept all fetches to inject parental filters (age and blocked genres) to the server
const originalFetch = window.fetch;
window.fetch = async function (resource, options = {}) {
  const urlString = typeof resource === 'string' ? resource : (resource instanceof URL ? resource.toString() : '');
  
  if (urlString.startsWith('/api/') || urlString.includes('/api/')) {
    const age = localStorage.getItem('komiku_user_age') || '99';
    const blocked = localStorage.getItem('hidden_genres') || JSON.stringify(DEFAULT_HIDDEN_GENRES);
    const retention = localStorage.getItem('toonamora_download_retention_days') || '0';
    
    options.headers = {
      ...options.headers,
      'X-User-Age': age,
      'X-Blocked-Genres': blocked,
      'X-Download-Retention-Days': retention
    };
  }
  return originalFetch(resource, options);
};

// Clear dynamically cached blocked slugs when parental controls (age or blocked genres) are updated
const originalSetItem = localStorage.setItem;
localStorage.setItem = function (key, value) {
  if (key === 'komiku_user_age' || key === 'hidden_genres') {
    try {
      localStorage.removeItem('local_blocked_slugs');
      // Filter berubah: section yang tersimpan mungkin memuat judul yang kini
      // diblokir, jadi mulai dari fetch baru pada pembukaan berikutnya.
      localStorage.removeItem(HOME_CACHE_KEY);
      invalidateCatalogCache();
    } catch (e) {}
  }
  originalSetItem.apply(this, arguments);
};

// The upstream genre feed now marks explicit CGBUM tags as sensitive. Hide
// them once for readers who already answered the age gate, then leave the
// choice to the settings page.
const GENRE_FILTER_MIGRATION = 'sensitive-genres-v1';
async function migrateSensitiveGenres() {
  if (localStorage.getItem('genre_filter_migration') === GENRE_FILTER_MIGRATION) return;
  try {
    const data = await fetchGenres();
    const sensitive = (data.genres || [])
      .filter((genre) => genre.sensitive === true)
      .map((genre) => genre.slug)
      .filter(Boolean);
    if (!sensitive.length) return;
    let blocked = [];
    try {
      const stored = JSON.parse(localStorage.getItem('hidden_genres') || '[]');
      if (Array.isArray(stored)) blocked = stored;
    } catch (e) {}
    localStorage.setItem('hidden_genres', JSON.stringify([...new Set([...blocked, ...sensitive])]));
    localStorage.setItem('genre_filter_migration', GENRE_FILTER_MIGRATION);
    window.dispatchEvent(new Event('toonamora:genres-changed'));
    window.dispatchEvent(new Event('toonamora:settings'));
  } catch (e) {}
}
// The genre endpoint is gated until the catalog is installed, so wait for the
// catalog gate to announce readiness before migrating.
let genreMigrationStarted = false;
function runGenreMigration() {
  if (genreMigrationStarted) return;
  genreMigrationStarted = true;
  migrateSensitiveGenres();
}
window.addEventListener('toonamora:catalog-ready', runGenreMigration);

// Android keeps the WebView clear of the system bars and paints the strip with
// this colour. Follow the in-app theme so dark/paper stay consistent.
const nativeShell = Boolean(window.ToonAmoraNative);
if (nativeShell) {
  document.documentElement.classList.add('native-shell');
  // Reader-only window flags do not survive a WebView reload through React
  // cleanup, so clear them when a fresh page boots. The reader reapplies its
  // own preference if the reload happened on a reading route.
  try { window.ToonAmoraNative.setOrientationLock?.('auto'); } catch (e) {}
  try { window.ToonAmoraNative.setKeepScreenOn?.(false); } catch (e) {}
}
const syncNativeChrome = () => {
  const bridge = window.ToonAmoraNative;
  if (!bridge || typeof bridge.setChromeColor !== 'function') return;
  const color = document.documentElement.classList.contains('light') ? '#ffffff' : '#0d0d0f';
  try {
    bridge.setChromeColor(color);
  } catch (e) {}
};
syncNativeChrome();
new MutationObserver(syncNativeChrome).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['class'],
});

// Native shells only render the loopback app inside their WebView. Any link to
// another site goes to the system browser so GitHub or other pages never take
// over the app WebView or store their site data under the app origin.
const desktopShell = !nativeShell && Boolean(
  window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke,
);

function externalHttpUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(String(raw), window.location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.origin === window.location.origin) return null;
    return url;
  } catch {
    return null;
  }
}

function openExternally(url) {
  const bridge = window.ToonAmoraNative;
  if (bridge && typeof bridge.openExternal === 'function') {
    try {
      bridge.openExternal(url.href);
      return true;
    } catch {
      return false;
    }
  }
  const invoke = window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    Promise.resolve(invoke('open_external', { url: url.href })).catch(() => {});
    return true;
  }
  return false;
}

if (nativeShell || desktopShell) {
  const handleExternalActivation = (event) => {
    if (event.defaultPrevented) return;
    if (event.type === 'click') {
      if (event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    } else if (event.type === 'auxclick') {
      if (event.button !== 1) return;
    } else {
      return;
    }
    const anchor = event.target instanceof Element
      ? event.target.closest('a[href]')
      : null;
    if (!anchor || anchor.hasAttribute('download')) return;
    const raw = anchor.getAttribute('href');
    if (!raw || raw.startsWith('#')) return;
    const url = externalHttpUrl(raw);
    if (!url) return;
    if (openExternally(url)) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener('click', handleExternalActivation, true);
  document.addEventListener('auxclick', handleExternalActivation, true);

  const nativeWindowOpen = window.open;
  window.open = function patchedWindowOpen(raw, ...rest) {
    const url = externalHttpUrl(raw);
    if (url && openExternally(url)) return null;
    return nativeWindowOpen.call(window, raw, ...rest);
  };
}

// Links shared from WhatsApp (or any app) arrive through the Android bridge.
// The route handler lives in App; keep the link queued until React is ready so
// a cold start never loses it.
let pendingDeepLinkRoute = null;
window.__toonamoraDeepLink = (raw) => {
  const route = parseDeepLinkRoute(raw);
  if (!route) return false;
  if (window.__toonamoraNavigate) {
    window.__toonamoraNavigate(route);
  } else {
    pendingDeepLinkRoute = route;
  }
  return true;
};
window.__toonamoraTakeDeepLink = () => {
  const route = pendingDeepLinkRoute;
  pendingDeepLinkRoute = null;
  return route;
};
// KatalogGate memanggil `ToonAmoraNative.ready()` setelah pengecekan katalog
// pertama selesai, jadi splash native tidak menutupi layar gate yang salah.

// Server menyisipkan versi UI aktif ke index.html. Kalau pembaruan UI selesai
// diunduh di latar belakang setelah halaman ini dimuat, muat ulang sekali agar
// tampilan baru langsung terpakai.
function watchUiVersion() {
  const meta = document.querySelector('meta[name="toonamora-ui-version"]');
  if (!meta) return;
  const loaded = Number(meta.getAttribute('content') || 0);
  if (!Number.isFinite(loaded)) return;
  let reloading = false;
  const check = async () => {
    if (reloading || document.visibilityState === 'hidden') return;
    try {
      const response = await fetch('/api/ui/status', { cache: 'no-store' });
      if (!response.ok) return;
      const data = await response.json();
      const active = Number(data?.version || 0);
      if (!Number.isFinite(active) || active <= loaded) return;
      const key = 'toonamora_ui_reloaded_version';
      if (sessionStorage.getItem(key) === String(active)) return;
      sessionStorage.setItem(key, String(active));
      reloading = true;
      window.location.reload();
    } catch (e) {}
  };
  for (const delay of [3000, 8000, 20000, 45000]) {
    window.setTimeout(check, delay);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });
}

startCelebrationThemeSync();
watchUiVersion();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <AccountProviders>
        <App />
      </AccountProviders>
    </BrowserRouter>
  </React.StrictMode>,
)
