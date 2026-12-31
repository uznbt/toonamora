// Cache + in-flight dedupe untuk endpoint katalog yang dipakai banyak layar.
// Permintaan yang sama tidak diulang saat berpindah tab; retry atau reload
// paksa bisa memakai opsi { force: true }.
const CACHE_TTL_MS = 5 * 60 * 1000;
const GENRES_CACHE_KEY = 'toonamora_genres_cache_v1';
const GENRES_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

const cache = new Map();
const inFlight = new Map();
const requestVersions = new Map();
let cacheEpoch = 0;
let requestSequence = 0;

function abortError() {
  const error = new Error('Permintaan dibatalkan.');
  error.name = 'AbortError';
  return error;
}

function catalogError(message, status = 0, code = '') {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

export function isAbortError(error) {
  return error?.name === 'AbortError';
}

export function isCatalogRequiredError(error) {
  return Boolean(error && error.code === 'catalog_required');
}

export function announceCatalogRequired() {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event('toonamora:catalog-required'));
}

export function catalogErrorText(error, fallback = 'Katalog tidak dapat dimuat.') {
  if (isCatalogRequiredError(error)) {
    return 'Katalog sedang disiapkan. Halaman akan memuat ulang otomatis setelah siap.';
  }
  return error?.message || fallback;
}

export async function readCatalogJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const code = typeof data?.code === 'string' ? data.code : '';
    if (code === 'catalog_required') {
      announceCatalogRequired();
    }
    const error = catalogError(
      data?.error || `Server membalas ${response.status}`,
      response.status,
      code,
    );
    error.data = data;
    throw error;
  }
  return data;
}

function waitWithSignal(promise, signal) {
  if (!signal) return promise;
  if (signal.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}

async function fetchCatalog(url, { force = false, signal } = {}) {
  if (signal?.aborted) throw abortError();
  const cached = cache.get(url);
  if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  let pending = force ? null : inFlight.get(url);
  if (!pending) {
    const epoch = cacheEpoch;
    const version = ++requestSequence;
    requestVersions.set(url, version);
    pending = (async () => {
      const response = await fetch(url, { cache: 'no-store' });
      const data = await readCatalogJson(response);
      if (epoch === cacheEpoch && requestVersions.get(url) === version) {
        cache.set(url, { data, savedAt: Date.now() });
      }
      return data;
    })();
    inFlight.set(url, pending);
    const cleanup = () => {
      if (inFlight.get(url) === pending) inFlight.delete(url);
    };
    pending.then(cleanup, cleanup);
  }

  // Pembatalan satu konsumen hanya menghentikan penantiannya. Permintaan
  // bersama tetap selesai untuk konsumen lain dan mengisi cache.
  return waitWithSignal(pending, signal);
}

// Urutan genre populer untuk server lama yang belum menyertakan section
// genre di /api/home; server baru tetap memakai hitungan katalognya sendiri.
const FALLBACK_GENRE_ORDER = [
  'romance', 'fantasy', 'drama', 'action', 'comedy', 'shounen', 'adventure',
  'adult', 'slice-of-life', 'shoujo', 'berwarna', 'end', 'seinen', 'josei',
  'supernatural', 'historical', 'mature', 'school-life', 'isekai', 'harem',
];

function genreIndexItemsFromCatalog(data) {
  const genres = Array.isArray(data?.genres) ? data.genres : [];
  const items = [];
  const seen = new Set();
  for (const genre of genres) {
    const rawSlug = typeof genre?.slug === 'string' ? genre.slug.trim() : '';
    const name = typeof genre?.name === 'string' ? genre.name.trim() : '';
    if (!rawSlug || !name) continue;
    const key = rawSlug.replace(/^genre\//i, '').toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    items.push({
      slug: rawSlug.startsWith('genre/') ? rawSlug : `genre/${rawSlug}`,
      name,
      cover: typeof genre.cover === 'string' ? genre.cover : '',
    });
  }
  const priority = new Map(FALLBACK_GENRE_ORDER.map((slug, index) => [slug, index]));
  const rank = (item) => {
    const key = item.slug.replace(/^genre\//i, '').toLowerCase();
    return priority.has(key) ? priority.get(key) : Number.MAX_SAFE_INTEGER;
  };
  items.sort((a, b) => rank(a) - rank(b));
  return items;
}

function withGenreDiscovery(data, genresData) {
  const sections = data.sections;
  if (sections.some((section) => section?.isGenre)) return data;
  const items = genreIndexItemsFromCatalog(genresData);
  if (items.length === 0) return data;
  const section = { title: 'Jelajahi Genre', isGenre: true, items };
  const insertAt = sections.findIndex((entry) => (
    /^komik\s+/i.test(String(entry?.title || ''))
  ));
  const nextSections = [...sections];
  nextSections.splice(insertAt === -1 ? nextSections.length : insertAt, 0, section);
  return { ...data, sections: nextSections };
}

function readGenresStorage() {
  try {
    const raw = localStorage.getItem(GENRES_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    if (!parsed.data || !Array.isArray(parsed.data.genres)) return null;
    return {
      data: parsed.data,
      savedAt: Number(parsed.savedAt) || 0,
    };
  } catch {
    return null;
  }
}

function writeGenresStorage(data) {
  if (!data || !Array.isArray(data.genres)) return;
  try {
    localStorage.setItem(GENRES_CACHE_KEY, JSON.stringify({
      savedAt: Date.now(),
      data,
    }));
  } catch {
    /* localStorage penuh atau diblokir: daftar genre tetap dipakai untuk sesi ini. */
  }
}

/** Daftar genre terakhir yang tersimpan, untuk render awal sebelum fetch. */
export function readCachedGenres() {
  return readGenresStorage()?.data || null;
}

export async function fetchHome(options) {
  const data = await fetchCatalog('/api/home', options);
  if (!data || !Array.isArray(data.sections)) return data;
  if (data.sections.some((section) => section?.isGenre)) return data;
  // Server aplikasi versi lama bisa menyajikan cache beranda tanpa section
  // genre. Susun indeksnya dari /api/genres agar kartu genre tetap muncul.
  try {
    const genres = await fetchGenres({ signal: options?.signal });
    return withGenreDiscovery(data, genres);
  } catch (error) {
    if (isAbortError(error)) throw error;
    return data;
  }
}

export async function fetchGenres(options = {}) {
  if (!options.force) {
    const cached = readGenresStorage();
    if (cached && cached.savedAt > 0 && Date.now() - cached.savedAt < GENRES_CACHE_TTL_MS) {
      return cached.data;
    }
  }
  const data = await fetchCatalog('/api/genres', options);
  writeGenresStorage(data);
  return data;
}

export function invalidateCatalogCache() {
  cacheEpoch += 1;
  cache.clear();
  inFlight.clear();
  requestVersions.clear();
}
