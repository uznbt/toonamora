// Cache + in-flight dedupe untuk endpoint katalog yang dipakai banyak layar.
// Permintaan yang sama tidak diulang saat berpindah tab; retry atau reload
// paksa bisa memakai opsi { force: true }.
const CACHE_TTL_MS = 5 * 60 * 1000;

const cache = new Map();
const inFlight = new Map();
const requestVersions = new Map();
let cacheEpoch = 0;
let requestSequence = 0;

async function fetchCatalog(url, { force = false } = {}) {
  const cached = cache.get(url);
  if (!force && cached && Date.now() - cached.savedAt < CACHE_TTL_MS) {
    return cached.data;
  }
  const pending = inFlight.get(url);
  if (pending) return pending;

  const epoch = cacheEpoch;
  const version = ++requestSequence;
  requestVersions.set(url, version);

  const request = (async () => {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) {
      throw new Error(`Server membalas ${response.status}`);
    }
    const data = await response.json();
    if (epoch === cacheEpoch && requestVersions.get(url) === version) {
      cache.set(url, { data, savedAt: Date.now() });
    }
    return data;
  })();

  inFlight.set(url, request);

  try {
    return await request;
  } finally {
    if (inFlight.get(url) === request) inFlight.delete(url);
  }
}

export function fetchHome(options) {
  return fetchCatalog('/api/home', options);
}

export function fetchGenres(options) {
  return fetchCatalog('/api/genres', options);
}

export function invalidateCatalogCache() {
  cacheEpoch += 1;
  cache.clear();
  inFlight.clear();
  requestVersions.clear();
}
