import { announceCatalogRequired } from './catalogApi';

const detailCache = new Map();
const pendingRequests = new Map();

const normalizeSource = (source) => String(source || '').trim().toLowerCase();
const cacheKey = (slug, source = '') => `${slug}::${normalizeSource(source)}`;

export function readCachedMangaDetail(slug, source = '') {
  if (!slug) return null;
  return detailCache.get(cacheKey(slug, source)) || null;
}

export function rememberMangaDetail(slug, data, source = '') {
  if (!slug || !data || typeof data !== 'object') return;
  detailCache.set(cacheKey(slug, source), data);
  const canonical = String(data.canonical_slug || '').trim();
  const selected = normalizeSource(data.selected_source || data.source || source);
  const primary = normalizeSource(data.primary_source);
  if (canonical) {
    detailCache.set(cacheKey(canonical, selected), data);
    if (selected && selected === primary) detailCache.set(cacheKey(canonical, ''), data);
  }
}

export function loadMangaDetail(slug, { source = '', refresh = false } = {}) {
  if (!slug) return Promise.reject(new Error('Slug judul tidak tersedia.'));
  const key = cacheKey(slug, source);
  const cached = detailCache.get(key);
  if (cached && !refresh) return Promise.resolve(cached);
  if (pendingRequests.has(key)) return pendingRequests.get(key);

  const normalizedSource = normalizeSource(source);
  const query = `slug=${encodeURIComponent(slug)}${normalizedSource ? `&sumber=${encodeURIComponent(normalizedSource)}` : ''}`;
  const request = fetch(`/api/manga?${query}`, { cache: 'no-store' })
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.error) {
        const code = typeof data?.code === 'string' ? data.code : '';
        if (code === 'catalog_required') announceCatalogRequired();
        const error = new Error(data?.error || `Server membalas ${response.status}.`);
        error.status = response.status;
        error.code = code;
        error.data = data;
        throw error;
      }
      rememberMangaDetail(slug, data, source);
      return data;
    })
    .finally(() => {
      pendingRequests.delete(key);
    });

  pendingRequests.set(key, request);
  return request;
}
