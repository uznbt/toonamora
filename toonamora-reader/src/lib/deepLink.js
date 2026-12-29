const TOONAMORA_HOSTS = new Set(['toonamora.my.id']);
const KOMIKU_HOSTS = new Set(['komiku.org', 'm.komiku.org']);
const WURMZ_HOSTS = new Set(['wurmz.net']);
const CGBUM_HOSTS = new Set(['cgbum.com']);

const KOMIKU_RESERVED = new Set([
  'api', 'baca', 'berita', 'daftar-komik', 'genre', 'komik', 'manga', 'pustaka', 'search',
]);
const DETAIL_TYPES = new Set(['manga', 'manhwa', 'manhua']);
const SOURCE_VALUES = new Set(['komiku', 'wurmz', 'cgbum']);
const TOONAMORA_QUERY_KEYS = ['sumber', 'antrean', 'pilih'];
const MAL_REASONS = new Set([
  'denied', 'oauth', 'state', 'token', 'profile', 'config', 'rate', 'server',
]);

function withQuery(path, source = '') {
  if (!source) return path;
  return `${path}?sumber=${encodeURIComponent(source)}`;
}

function toonamoraQuery(url) {
  const params = new URLSearchParams();
  for (const key of TOONAMORA_QUERY_KEYS) {
    const value = url.searchParams.get(key);
    if (value === null || value === '') continue;
    if (key === 'sumber') {
      const source = value.trim().toLowerCase();
      if (!SOURCE_VALUES.has(source)) continue;
      params.set(key, source);
    } else {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

function extractUrl(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  if (/^https?:\/\//i.test(text)) return text.replace(/[)\]}>.,!?;:'"]+$/, '');
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  return match[0].replace(/[)\]}>.,!?;:'"]+$/, '');
}

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch (error) {
    return segment;
  }
}

/**
 * Turn a link shared from Komiku, Wurmz, or CGBUM into an in-app route.
 * Returns null when the text is not a link we can open.
 */
export function parseDeepLinkRoute(raw) {
  const candidate = extractUrl(raw);
  if (!candidate) return null;

  let url;
  try {
    url = new URL(candidate);
  } catch (error) {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map(decodeSegment);

  if (TOONAMORA_HOSTS.has(host)) {
    if (segments.length === 0) return '/';
    if (segments.length === 1 && segments[0] === 'akun') {
      const params = new URLSearchParams();
      const mal = url.searchParams.get('mal');
      if (mal === 'connected' || mal === 'error') {
        params.set('mal', mal);
        if (mal === 'error') {
          const reason = (url.searchParams.get('reason') || '').toLowerCase();
          if (MAL_REASONS.has(reason)) params.set('reason', reason);
        }
      }
      const akunQuery = params.toString();
      return `/akun${akunQuery ? `?${akunQuery}` : ''}`;
    }
    const query = toonamoraQuery(url);
    if (DETAIL_TYPES.has(segments[0]) && segments[1]) {
      return `/${segments[0]}/${encodeURIComponent(segments[1])}${query}`;
    }
    if (segments[0] === 'read' && segments[1] && segments[2]) {
      return `/read/${encodeURIComponent(segments[1])}/${encodeURIComponent(segments[2])}${query}`;
    }
    if (segments.length === 1 && ['pustaka', 'bookmark', 'cari', 'unduhan', 'download'].includes(segments[0])) {
      return `/${segments[0]}${query}`;
    }
    if (segments.length === 1 && ['settings', 'pengaturan'].includes(segments[0])) {
      return '/pengaturan';
    }
    return null;
  }

  if (KOMIKU_HOSTS.has(host)) {
    const search = url.searchParams.get('s') || url.searchParams.get('q');
    if (search) return `/?s=${encodeURIComponent(search)}`;
    if (segments[0] === 'manga' && segments[1]) {
      return withQuery(`/manga/${encodeURIComponent(segments[1])}`, 'komiku');
    }
    if (segments[0] === 'pustaka' || segments[0] === 'genre') {
      const genre = segments[0] === 'genre'
        ? segments[1]
        : segments[1] === 'genre' ? segments[2] : segments[1];
      if (!genre) return '/pustaka';
      return `/?genre=${encodeURIComponent(genre)}`;
    }
    if (segments.length === 1 && !KOMIKU_RESERVED.has(segments[0].toLowerCase())) {
      const chapterSlug = segments[0];
      const chapterMatch = chapterSlug.match(/^(.+)-ch(?:apter)?-\d+.*$/i);
      if (chapterMatch) {
        return withQuery(
          `/read/${encodeURIComponent(chapterMatch[1])}/${encodeURIComponent(chapterSlug)}`,
          'komiku',
        );
      }
      return withQuery(`/manga/${encodeURIComponent(chapterSlug)}`, 'komiku');
    }
    return '/';
  }

  if (WURMZ_HOSTS.has(host)) {
    if (segments[0] === 'detail' && segments[1] && segments[2]) {
      const mangaSlug = `wurmz~${segments[1]}/${segments[2]}`;
      if (segments[3] === 'chapter' && segments[4]) {
        return withQuery(
          `/read/${encodeURIComponent(mangaSlug)}/${encodeURIComponent(segments[4])}`,
          'wurmz',
        );
      }
      return withQuery(`/manga/${encodeURIComponent(mangaSlug)}`, 'wurmz');
    }
    return '/';
  }

  if (CGBUM_HOSTS.has(host)) {
    if (segments[0] === 'komik' && segments[1]) {
      return withQuery(`/manga/${encodeURIComponent(`cgbum~${segments[1]}`)}`, 'cgbum');
    }
    if (segments[0] === 'baca' && segments[1]) {
      const mangaSlug = `cgbum~${segments[1]}`;
      if (segments[2] === 'chapter' && segments[3]) {
        return withQuery(
          `/read/${encodeURIComponent(mangaSlug)}/${encodeURIComponent(segments[3])}`,
          'cgbum',
        );
      }
      return withQuery(`/manga/${encodeURIComponent(mangaSlug)}`, 'cgbum');
    }
    return '/';
  }

  return null;
}
