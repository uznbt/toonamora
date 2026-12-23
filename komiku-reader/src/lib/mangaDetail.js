const detailCache = new Map();
const pendingRequests = new Map();

export function readCachedMangaDetail(slug) {
  if (!slug) return null;
  return detailCache.get(slug) || null;
}

export function rememberMangaDetail(slug, data) {
  if (!slug || !data || typeof data !== 'object') return;
  detailCache.set(slug, data);
}

export function loadMangaDetail(slug) {
  if (!slug) return Promise.reject(new Error('Slug judul tidak tersedia.'));
  const cached = detailCache.get(slug);
  if (cached) return Promise.resolve(cached);
  if (pendingRequests.has(slug)) return pendingRequests.get(slug);

  const request = fetch(`/api/manga?slug=${encodeURIComponent(slug)}`, { cache: 'no-store' })
    .then(async (response) => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data?.error) {
        throw new Error(data?.error || `Server membalas ${response.status}.`);
      }
      detailCache.set(slug, data);
      return data;
    })
    .finally(() => {
      pendingRequests.delete(slug);
    });

  pendingRequests.set(slug, request);
  return request;
}
