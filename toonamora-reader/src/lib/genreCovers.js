import { normalizeGenreKey } from './genreFilters';

// Cover genre yang tidak bisa diandalkan dari CDN upstream (BERWARNA/TAMAT)
// memakai aset lokal yang ikut terbawa di bundel UI.
const GENRE_COVERS_KEY = 'toonamora_genre_covers_v1';
const GENRE_COVERS_TTL_MS = 24 * 60 * 60 * 1000;
const LOCAL_COVER_OVERRIDES = {
  berwarna: '/genre-covers/berwarna.webp?v=1',
  'full-color': '/genre-covers/berwarna.webp?v=1',
  end: '/genre-covers/tamat.webp?v=1',
  tamat: '/genre-covers/tamat.webp?v=1',
};

export function normalizeGenreCoverKey(value) {
  const raw = String(value || '').trim();
  const tail = raw.split('/').filter(Boolean).pop() || '';
  return tail
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function genreCoverOverride(slug) {
  const key = normalizeGenreCoverKey(slug);
  const canonical = normalizeGenreKey(slug);
  return LOCAL_COVER_OVERRIDES[key] || LOCAL_COVER_OVERRIDES[canonical] || '';
}

function sanitizeCovers(raw) {
  const covers = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return covers;
  for (const [slug, cover] of Object.entries(raw)) {
    if (typeof slug !== 'string' || typeof cover !== 'string' || !cover) continue;
    const key = normalizeGenreCoverKey(slug);
    if (key) covers[key] = cover;
  }
  return covers;
}

/**
 * Baca cache cover genre. Format lama (map datar tanpa timestamp) tetap
 * dipakai untuk tampilan awal, tetapi dianggap basi agar bisa disegarkan.
 */
export function readGenreCoverCache() {
  try {
    const raw = localStorage.getItem(GENRE_COVERS_KEY);
    if (!raw) return { covers: {}, savedAt: 0 };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { covers: {}, savedAt: 0 };
    }
    if (parsed.covers && typeof parsed.covers === 'object' && !Array.isArray(parsed.covers)) {
      return {
        covers: sanitizeCovers(parsed.covers),
        savedAt: Number(parsed.savedAt) || 0,
      };
    }
    return { covers: sanitizeCovers(parsed), savedAt: 0 };
  } catch {
    return { covers: {}, savedAt: 0 };
  }
}

export function isGenreCoverCacheFresh(state) {
  if (!state || !state.savedAt || !state.covers) return false;
  if (Object.keys(state.covers).length === 0) return false;
  return Date.now() - state.savedAt < GENRE_COVERS_TTL_MS;
}

export function writeGenreCoverCache(covers) {
  const cleaned = sanitizeCovers(covers);
  if (Object.keys(cleaned).length === 0) return;
  try {
    localStorage.setItem(GENRE_COVERS_KEY, JSON.stringify({
      savedAt: Date.now(),
      covers: cleaned,
    }));
  } catch {
    /* localStorage penuh atau diblokir: cover genre tetap tampil untuk sesi ini. */
  }
}

export function coversFromGenres(genres) {
  const covers = {};
  if (!Array.isArray(genres)) return covers;
  for (const item of genres) {
    if (!item?.slug || !item?.cover) continue;
    const key = normalizeGenreCoverKey(item.slug);
    if (key) covers[key] = item.cover;
  }
  return covers;
}

export function resolveGenreCover(slug, fallbackCover = '', covers = {}) {
  const override = genreCoverOverride(slug);
  if (override) return override;
  const key = normalizeGenreCoverKey(slug);
  const cached = key ? covers?.[key] : '';
  return cached || fallbackCover || '';
}
