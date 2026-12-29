import { isAbortError, isCatalogRequiredError, readCatalogJson } from './catalogApi';
import { normalizeGenreKey, readCatalogFilterSettings } from './genreFilters';

export const RECOMMENDATION_STORAGE_KEY = 'toonamora_recommendations';
export const RECOMMENDATION_GENRE_LIMIT = 8;
export const RECOMMENDATION_MAX_GENRES = 8;
export const RECOMMENDATION_CANDIDATES_PER_GENRE = 24;
export const RECOMMENDATION_SIMILAR_CANDIDATES_PER_GENRE = 48;

export function recommendationSeed(date = Date.now()) {
  return Math.floor(date / 86400000);
}

function normalizeSignatureItems(items) {
  if (!Array.isArray(items)) return '';
  return items
    .map((item) => {
      const genres = Array.isArray(item?.genres)
        ? [...new Set(
          item.genres
            .map((genre) => normalizeGenreKey(genre))
            .filter(Boolean),
        )].sort()
        : [];
      return JSON.stringify([
        String(item?.slug || ''),
        String(item?.type || item?.canonical_type || '').trim().toLowerCase(),
        genres,
      ]);
    })
    .sort()
    .join('|');
}

/**
 * Sidik jari filter katalog. Perubahan genre tersembunyi atau slug terblokir
 * membatalkan cache rekomendasi agar kandidat pengganti diambil ulang.
 */
export function buildCatalogFilterSignature(settings = readCatalogFilterSettings()) {
  const hiddenSource = Array.isArray(settings?.hiddenGenres) ? settings.hiddenGenres : [];
  const blockedSource = settings?.blockedSlugs instanceof Set
    ? [...settings.blockedSlugs]
    : (Array.isArray(settings?.blockedSlugs) ? settings.blockedSlugs : []);
  const hidden = hiddenSource.map((genre) => String(genre)).join('\u0001');
  const blocked = [...new Set(blockedSource.map((slug) => String(slug)))].sort().join('\u0001');
  return `${hidden}|${blocked}`;
}

/**
 * Sidik jari profil pembaca berbasis judul dan genre, bukan timestamp/progres.
 * Membaca chapter, menggulir, atau mengunjungi ulang judul yang sama tidak
 * membatalkan cache rekomendasi; perubahan daftar koleksi atau filter tetap
 * menghasilkannya ulang.
 */
export function buildProfileSignature(
  history = [],
  bookmarks = [],
  visits = [],
  filterSignature = '',
) {
  const historyPart = normalizeSignatureItems(history);
  const bookmarkPart = normalizeSignatureItems(bookmarks);
  const visitPart = normalizeSignatureItems(visits);
  return `${historyPart}#${bookmarkPart}#${visitPart}#${filterSignature}`;
}

function readStoredList(key) {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Signature profil saat ini langsung dari localStorage. */
export function readCurrentProfileSignature() {
  return buildProfileSignature(
    readStoredList('toonamora_history'),
    readStoredList('toonamora_bookmarks'),
    readStoredList('toonamora_visits'),
    buildCatalogFilterSignature(readCatalogFilterSettings()),
  );
}

/**
 * Cache rekomendasi disimpan di localStorage dengan bentuk:
 * { seed, signature, data: { genre, list } }.
 * Cache terikat pada signature profil/filter; seed tetap ditulis untuk
 * kompatibilitas format, tetapi tidak lagi membuang cache setiap ganti hari.
 * Mengembalikan null jika kosong, rusak, atau signature tidak cocok.
 */
export function readRecommendationCache(expectedSignature) {
  try {
    const raw = localStorage.getItem(RECOMMENDATION_STORAGE_KEY);
    if (!raw) return null;

    const cached = JSON.parse(raw);
    if (!cached || !cached.data) return null;
    if (typeof expectedSignature === 'string') {
      if (cached.signature !== expectedSignature) return null;
    } else if (cached.seed !== recommendationSeed()) {
      return null;
    }

    return cached;
  } catch {
    return null;
  }
}

export function writeRecommendationCache(data, signature) {
  try {
    localStorage.setItem(RECOMMENDATION_STORAGE_KEY, JSON.stringify({
      seed: recommendationSeed(),
      signature,
      data,
    }));
  } catch {
    // localStorage penuh / diblokir: rekomendasi tetap tampil untuk sesi ini.
  }
}

function abortError() {
  const error = new Error('Permintaan dibatalkan.');
  error.name = 'AbortError';
  return error;
}

const LEGACY_PAGE_SIZE = 24;

async function fetchLegacyCandidateGroup(slug, depth, signal) {
  const results = [];
  const seen = new Set();
  const maxPages = Math.max(1, Math.ceil(depth / LEGACY_PAGE_SIZE));

  for (let page = 1; page <= maxPages; page += 1) {
    if (signal?.aborted) throw abortError();
    const pageQuery = page > 1 ? `&page=${page}` : '';
    const res = await fetch(
      `/api/pustaka?genre=${encodeURIComponent(`genre/${slug}`)}${pageQuery}`,
      { signal },
    );
    const data = await readCatalogJson(res);
    const batch = Array.isArray(data?.results) ? data.results : [];
    for (const item of batch) {
      const identity = item?.slug ? String(item.slug) : '';
      if (identity) {
        if (seen.has(identity)) continue;
        seen.add(identity);
      }
      results.push(item);
      if (results.length >= depth) break;
    }
    if (results.length >= depth || data?.has_more === false || batch.length < LEGACY_PAGE_SIZE) {
      break;
    }
  }

  return { genre: slug, results: results.slice(0, depth) };
}

async function fetchLegacyCandidateGroups(genres, depth, signal, primaryError) {
  let cursor = 0;
  const groups = new Map();
  let firstError = null;

  const worker = async () => {
    while (cursor < genres.length) {
      const slug = genres[cursor];
      cursor += 1;
      if (signal?.aborted) throw abortError();
      try {
        groups.set(slug, await fetchLegacyCandidateGroup(slug, depth, signal));
      } catch (err) {
        if (isAbortError(err) || isCatalogRequiredError(err)) throw err;
        if (!firstError) firstError = err;
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(3, genres.length) }, () => worker()),
  );
  if (signal?.aborted) throw abortError();
  if (groups.size === 0) {
    throw firstError || primaryError || new Error('Gagal memuat kandidat rekomendasi.');
  }
  return genres.map((slug) => groups.get(slug)).filter(Boolean);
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

const inFlightChunks = new Map();

async function fetchCombinedCandidateChunk(chunk, depth, signal) {
  if (signal?.aborted) throw abortError();
  const url = `/api/recommendations?genres=${encodeURIComponent(chunk.join(','))}&limit=${depth}`;
  let pending = inFlightChunks.get(url);
  if (!pending) {
    pending = (async () => {
      const res = await fetch(url);
      const data = await readCatalogJson(res);
      if (!Array.isArray(data?.groups)) {
        throw new Error('Respons kandidat rekomendasi tidak valid.');
      }
      return data.groups;
    })();
    inFlightChunks.set(url, pending);
    const cleanup = () => {
      if (inFlightChunks.get(url) === pending) inFlightChunks.delete(url);
    };
    pending.then(cleanup, cleanup);
  }

  // Pembatalan satu pemanggil hanya menghentikan penantiannya; request
  // bersama tetap selesai untuk pemanggil lain (mis. effect ganda).
  const groups = await waitWithSignal(pending, signal);
  const wanted = new Set(chunk);
  return groups
    .map((group) => ({
      genre: normalizeGenreKey(group?.genre || ''),
      results: Array.isArray(group?.results) ? group.results : [],
    }))
    .filter((group) => group.genre && wanted.has(group.genre));
}

/**
 * Ambil kandidat untuk beberapa genre dalam satu request per 8 genre.
 * Endpoint baru mengembalikan kandidat lebih dalam dari 24 terbaru per genre;
 * server lama otomatis memakai fallback per genre dengan pagination.
 */
export async function fetchRecommendationCandidates(
  genres,
  { limit = RECOMMENDATION_CANDIDATES_PER_GENRE, signal } = {},
) {
  const requested = [];
  const seen = new Set();
  for (const raw of Array.isArray(genres) ? genres : []) {
    const slug = normalizeGenreKey(raw);
    if (!slug || slug === 'populer-update' || seen.has(slug)) continue;
    seen.add(slug);
    requested.push(slug);
  }
  if (requested.length === 0) return [];

  const depth = Math.max(1, Math.min(60, Number(limit) || RECOMMENDATION_CANDIDATES_PER_GENRE));
  let primaryError = null;
  try {
    const chunks = [];
    for (let index = 0; index < requested.length; index += RECOMMENDATION_GENRE_LIMIT) {
      chunks.push(requested.slice(index, index + RECOMMENDATION_GENRE_LIMIT));
    }
    const settled = await Promise.all(
      chunks.map((chunk) => fetchCombinedCandidateChunk(chunk, depth, signal)),
    );
    return settled.flat();
  } catch (err) {
    if (isAbortError(err) || isCatalogRequiredError(err) || signal?.aborted) throw err;
    primaryError = err;
  }

  return fetchLegacyCandidateGroups(requested, depth, signal, primaryError);
}
