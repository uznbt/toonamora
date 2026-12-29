const ORIGINS = {
  manga: { code: 'JP', label: 'Manga', country: 'Jepang' },
  manhwa: { code: 'KR', label: 'Manhwa', country: 'Korea' },
  manhua: { code: 'CN', label: 'Manhua', country: 'Tiongkok' },
};

export const originInfo = (type) => ORIGINS[(type || 'manga').toLowerCase()] || ORIGINS.manga;

export const originCode = (type) => originInfo(type).code;

export const isColored = (manga) => {
  const hint = `${manga?.type || ''} ${manga?.slug || ''} ${manga?.cover || ''}`.toLowerCase();
  if (hint.includes('manhwa') || hint.includes('manhua')) return true;
  const genres = [
    ...(Array.isArray(manga?.genres) ? manga.genres : []),
    ...(Array.isArray(manga?.db_genres) ? manga.db_genres : []),
  ];
  const haystack = [manga?.title, manga?.desc, ...genres]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return /(?:^|[^a-z])(?:berwarna|warna|full[\s-]?colou?r)(?:[^a-z]|$)/.test(haystack);
};

export const sourceLabelFor = (source) => {
  if (source === 'cgbum') return 'CGBUM';
  if (source === 'wurmz') return 'Wurmz';
  if (source === 'komiku') return 'Komiku';
  return source || '';
};

// Komiku items do not carry a `source` field, while Wurmz/CGBUM do. Local
// entries can also be older than the source field, so fall back to the slug
// and URL host before assuming the default source.
export const sourceFor = (manga) => {
  const raw = String(manga?.source || '').toLowerCase();
  if (raw === 'komiku' || raw === 'wurmz' || raw === 'cgbum') return raw;
  const slug = String(manga?.slug || '');
  if (slug.startsWith('wurmz~')) return 'wurmz';
  if (slug.startsWith('cgbum~')) return 'cgbum';
  const url = String(manga?.url || '').toLowerCase();
  if (url.includes('wurmz.net')) return 'wurmz';
  if (url.includes('cgbum.com')) return 'cgbum';
  return 'komiku';
};

export const cleanChapterLabel = (label) => {
  if (!label) return '';
  const cleaned = label.replace(/terbaru/gi, '').replace(/latest/gi, '').replace(/\s+/g, ' ').trim();
  const chapterMatch = cleaned.match(/(?:chapter|ch\.?)\s*([0-9]+(?:\.[0-9]+)?)/i);
  return chapterMatch ? `Ch. ${chapterMatch[1]}` : cleaned;
};

/**
 * Pisahkan deskripsi peringkat ("Aksi · 180,756 views") menjadi genre dan
 * angka view mentah supaya baris peringkat bisa menampilkan metadatanya
 * sendiri tanpa memotong string di JSX.
 */
export const parseRankingMeta = (desc) => {
  const text = String(desc || '').trim();
  if (!text) return { genre: '', views: 0 };

  const viewMatch = text.match(/([\d.,]+)\s*(rb|jt|k|m|b|thousand|million)?\s*views?/i);
  let views = 0;

  if (viewMatch) {
    const raw = viewMatch[1];
    const lastSep = Math.max(raw.lastIndexOf(','), raw.lastIndexOf('.'));
    const tail = lastSep >= 0 ? raw.slice(lastSep + 1) : '';
    const normalized = lastSep < 0
      ? raw
      : (tail.length === 3
        ? raw.replace(/[.,]/g, '')
        : `${raw.slice(0, lastSep).replace(/[.,]/g, '')}.${tail.replace(/[.,]/g, '')}`);
    const unit = (viewMatch[2] || '').toLowerCase();
    let count = Number(normalized);
    if (unit === 'rb' || unit === 'k' || unit === 'thousand') count *= 1000;
    else if (unit === 'jt' || unit === 'm' || unit === 'million') count *= 1000000;
    else if (unit === 'b') count *= 1000000000;
    if (Number.isFinite(count)) views = Math.round(count);
  }

  let genre = text.split(/\s*[·•]\s*/)[0].trim();
  if (!genre || /views?/i.test(genre)) genre = '';

  return { genre, views };
};

export const cleanDescToGenreAndView = (desc) => {
  if (!desc) return '';

  const separator = desc.includes('·') ? '·' : (desc.includes('•') ? '•' : (desc.includes('-') ? '-' : ''));
  const viewPattern = /(\d+(?:\.\d+)?\s*(?:rb|jt|k|m|b|thousand|million)?\s*views?)/i;
  const timePattern = /(\d+\s*(?:menit|jam|hari|minggu|bulan|detik|minute|hour|day|week|month|second)s?\s*(?:lalu|ago|yang\s+lalu))/i;

  if (separator) {
    const parts = desc.split(separator);
    const genre = (parts[0] || '').trim();
    const secondPart = (parts[1] || '').trim();

    const viewMatch = secondPart.match(viewPattern);
    if (viewMatch) {
      const cleanView = viewMatch[1].toLowerCase().replace(/views/g, 'view');
      return `${genre} ${separator} ${cleanView}`;
    }

    const timeMatch = secondPart.match(timePattern);
    if (timeMatch) return `${genre} ${separator} ${timeMatch[1]}`;
    if (genre.length < 20) return genre;
    return '';
  }

  const viewMatch = desc.match(viewPattern);
  if (viewMatch) {
    const cleanView = viewMatch[1].toLowerCase().replace(/views/g, 'view');
    const firstWord = desc.split(/\s+/)[0];
    if (firstWord && firstWord.length < 20 && !/\d/.test(firstWord)) {
      return `${firstWord} · ${cleanView}`;
    }
    return cleanView;
  }

  const timeMatch = desc.match(timePattern);
  if (timeMatch) {
    const firstWord = desc.split(/\s+/)[0];
    if (firstWord && firstWord.length < 20 && !/\d/.test(firstWord)) {
      return `${firstWord} · ${timeMatch[1]}`;
    }
    return timeMatch[1];
  }

  if (desc.length < 20 && !desc.includes(' ') && !desc.includes('.') && !desc.includes(',')) {
    return desc;
  }

  return '';
};

export const MANGA_TYPES = ['manga', 'manhwa', 'manhua'];

export const normalizeMangaType = (value) => {
  const raw = String(value || '').trim().toLowerCase();
  if (raw.includes('manhwa')) return 'manhwa';
  if (raw.includes('manhua')) return 'manhua';
  return 'manga';
};

export const mangaTypeFor = (manga) => {
  if (!manga) return 'manga';
  const explicit = String(manga.canonical_type || manga.type || '').trim().toLowerCase();
  if (MANGA_TYPES.includes(explicit)) return explicit;
  const metaType = manga.metadata?.['Tipe:']
    || manga.metadata?.['Type:']
    || manga.metadata?.tipe
    || manga.metadata?.type;
  if (metaType) return normalizeMangaType(metaType);
  if (explicit) return normalizeMangaType(explicit);
  const slug = normalizeRouteSlug(manga.slug || '');
  if (slug.startsWith('wurmz~')) {
    const rest = slug.slice('wurmz~'.length);
    const typePart = rest.includes('/') ? rest.split('/')[0] : rest.includes('~') ? rest.split('~')[0] : '';
    if (typePart) return normalizeMangaType(typePart);
  }
  return 'manga';
};

export const mangaTypeLabel = (manga) => {
  const explicit = String(manga?.typeLabel || '').trim();
  if (explicit) return explicit;
  const type = mangaTypeFor(manga);
  return type.charAt(0).toUpperCase() + type.slice(1);
};

export const mangaDetailPath = (slug, type = 'manga') => {
  const cleanSlug = normalizeRouteSlug(slug);
  if (!cleanSlug) return '/';
  const rawType = String(type || '').trim().toLowerCase();
  const routeType = MANGA_TYPES.includes(rawType) ? rawType : 'manga';
  return `/${routeType}/${encodeURIComponent(cleanSlug)}`;
};

export const mangaDetailPathFor = (manga) => {
  const slug = manga?.canonical_slug || manga?.slug || '';
  return mangaDetailPath(slug, manga?.canonical_type || mangaTypeFor(manga));
};

export const normalizeRouteSlug = (slug) => {
  let raw = String(slug || '');
  if (raw.startsWith('wurmz~')) {
    raw = raw.replace(/%2f/gi, '/');
    const legacy = raw.match(/^wurmz~([^~/]+)~(.+)$/);
    if (legacy) raw = `wurmz~${legacy[1]}/${legacy[2]}`;
  }
  return raw;
};

export const chapterSegmentFromUrl = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const clean = raw.split(/[?#]/)[0].replace(/\/+$/, '');
  return clean.split('/').filter(Boolean).pop() || '';
};

const decodeChapterSegment = (segment) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

// Sumber berbeda memakai bentuk URL berbeda untuk chapter yang sama:
// Komiku `...-chapter-62`, Wurmz/CGBUM `/chapter/62`. Ambil nomornya supaya
// penanda selesai dan riwayat tetap terbaca saat pembaca berganti sumber.
export const chapterNumberFromUrl = (value) => {
  const segment = decodeChapterSegment(chapterSegmentFromUrl(value));
  if (!segment) return null;
  // Komiku dapat menulis chapter desimal dengan titik atau tanda hubung
  // (`...-chapter-104-5` berarti 104.5), sedangkan sumber lain memakai
  // segmen angka murni (`/chapter/62`).
  const numeric = segment.match(/^([0-9]+(?:[.-][0-9]+)?)$/);
  const suffix = numeric || segment.match(/(?:^|[-_])(?:chapter|ch)[-_]?([0-9]+(?:[.-][0-9]+)?)$/i);
  if (!suffix) return null;
  const number = Number(suffix[1].replace('-', '.'));
  return Number.isFinite(number) ? number : null;
};

export const chapterIdentityFromUrl = (value) => {
  const number = chapterNumberFromUrl(value);
  if (number !== null) return `ch:${number}`;
  return decodeChapterSegment(chapterSegmentFromUrl(value)).toLowerCase();
};

export const sourceQueryValue = (source, primary) => {
  const selected = String(source || '').trim().toLowerCase();
  if (!selected) return '';
  const main = String(primary || '').trim().toLowerCase();
  if (main && selected === main) return '';
  return selected;
};

export const sourceQueryString = (source, primary) => {
  const value = sourceQueryValue(source, primary);
  return value ? `sumber=${encodeURIComponent(value)}` : '';
};

export const selectedSourceFor = (manga) => (
  String(manga?.selected_source || manga?.source || '').toLowerCase() || sourceFor(manga)
);

export const primarySourceFor = (manga) => String(manga?.primary_source || '').toLowerCase();

export const mangaDetailHref = (manga, { includeSource = false } = {}) => {
  const path = mangaDetailPathFor(manga);
  if (!includeSource) return path;
  const query = sourceQueryString(
    manga?.selected_source || manga?.source,
    manga?.primary_source || manga?.primarySource,
  );
  return query ? `${path}?${query}` : path;
};

export const mangaReaderPath = (manga, chapterUrl, { antrean = false } = {}) => {
  const slug = normalizeRouteSlug(manga?.canonical_slug || manga?.slug || '');
  if (!slug) return '/';
  const segment = chapterSegmentFromUrl(chapterUrl);
  if (!segment) return mangaDetailHref(manga, { includeSource: true });
  const params = new URLSearchParams();
  if (antrean) params.set('antrean', '1');
  const sumber = sourceQueryValue(
    manga?.selected_source || manga?.source,
    manga?.primary_source || manga?.primarySource,
  );
  if (sumber) params.set('sumber', sumber);
  const query = params.toString();
  return `/read/${encodeURIComponent(slug)}/${encodeURIComponent(segment)}${query ? `?${query}` : ''}`;
};

export const sourceSlugFromInfo = (info, routeSlug = '', source = '') => {
  const src = String(source || info?.selected_source || info?.source || '').toLowerCase();
  const normalizedRoute = normalizeRouteSlug(routeSlug);
  if (src === 'wurmz') {
    const raw = String(info?.source_slug || '');
    const candidate = raw.startsWith('wurmz~')
      ? raw
      : normalizedRoute.startsWith('wurmz~') ? normalizedRoute : '';
    if (!candidate) return '';
    return candidate.slice('wurmz~'.length).replaceAll('~', '/');
  }
  if (src === 'cgbum') {
    const raw = String(info?.source_slug || '');
    const candidate = raw.startsWith('cgbum~')
      ? raw
      : normalizedRoute.startsWith('cgbum~') ? normalizedRoute : '';
    return candidate.startsWith('cgbum~') ? candidate.slice('cgbum~'.length) : '';
  }
  return '';
};
