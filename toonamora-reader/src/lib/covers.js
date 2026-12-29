// Stored bookmarks/history from older builds (and synced payloads) can still
// carry raw CDN URLs, so route them through the same-origin proxy too. The
// server rejects unknown hosts, keeping third-party requests out of WebView.
export function coverUrl(src = '') {
  if (!src || typeof src !== 'string') return '';
  const raw = src.trim();
  if (!raw) return '';
  if (raw.startsWith('/api/') || raw.startsWith('data:') || raw.startsWith('blob:')) {
    return raw;
  }
  if (raw.startsWith('//')) {
    return `/api/proxy_image?url=${encodeURIComponent(`https:${raw}`)}`;
  }
  try {
    const url = new URL(raw, window.location.origin);
    if (url.origin === window.location.origin) {
      return `${url.pathname}${url.search}${url.hash}`;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return `/api/proxy_image?url=${encodeURIComponent(url.href)}`;
  } catch {
    return '';
  }
}

const PROXY_IMAGE_PATH = '/api/proxy_image';
const PROXY_VARIANT_WIDTHS = new Set([
  80, 120, 160, 200, 240, 280, 320, 360, 400, 480,
  560, 640, 720, 800, 960, 1080, 1200, 1400, 1600, 1920,
]);

const withProxyWidth = (normalized, width) => {
  if (!normalized || !PROXY_VARIANT_WIDTHS.has(width)) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    if (!url.pathname.endsWith(PROXY_IMAGE_PATH) || !url.searchParams.get('url')) {
      return '';
    }
    url.searchParams.set('w', String(width));
    // Versi varian membedakan cache CDN lama yang belum mendukung resize.
    url.searchParams.set('v', '2');
    return `${url.pathname}${url.search}`;
  } catch {
    return '';
  }
};

/**
 * URL varian WebP dari proxy image. Untuk URL non-proxy (aset statis, offline
 * blob, dll.) mengembalikan URL aslinya tanpa perubahan.
 */
export function proxyImageVariant(src = '', width = 0) {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  return withProxyWidth(normalized, width) || normalized;
}

/** srcset dengan deskriptor lebar untuk gambar yang dilayani proxy. */
export function proxyImageSrcSet(src = '', widths = []) {
  const normalized = coverUrl(src);
  if (!normalized) return undefined;
  const candidates = [];
  for (const width of widths) {
    const variant = withProxyWidth(normalized, width);
    if (variant) candidates.push(`${variant} ${width}w`);
  }
  return candidates.length > 0 ? candidates.join(', ') : undefined;
}

const isKomikuCdn = (hostname) => String(hostname || '').toLowerCase().includes('komiku');

// `thumbnail.komiku.*` only serves its whitelisted resize presets; arbitrary
// `resize`, `quality`, or `w` values come back as 404/400. Drop those hints so
// the CDN returns the original artwork instead of hiding the image.
const stripKomikuSizeHints = (url) => {
  url.searchParams.delete('resize');
  url.searchParams.delete('quality');
  url.searchParams.delete('w');
};

// Feed covers arrive pre-cropped (resize=240,150). The hero needs the full
// poster, so drop that resize hint from the proxied source. Komiku thumbnails
// also reject leftover `quality`/`w` hints, so clear all of them there.
export function coverFullSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    if (!url.pathname.endsWith('/api/proxy_image')) return normalized;
    const inner = url.searchParams.get('url');
    if (!inner) return normalized;
    const target = new URL(inner);
    if (isKomikuCdn(target.hostname)) stripKomikuSizeHints(target);
    else target.searchParams.delete('resize');
    url.searchParams.set('url', target.toString());
    return url.toString();
  } catch (e) {
    return normalized;
  }
}

/**
 * Phone hero used to ask for a 4:3 crop (`resize=1200,900`), which the Komiku
 * thumbnail CDN now rejects. Use the original image for Komiku covers and
 * leave other hosts untouched.
 */
export function coverHeroPhoneSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    const innerParam = url.searchParams.get('url');
    if (url.pathname.endsWith('/api/proxy_image') && innerParam) {
      const inner = new URL(innerParam);
      if (!isKomikuCdn(inner.hostname)) return normalized;
      stripKomikuSizeHints(inner);
      url.searchParams.set('url', inner.toString());
      return url.toString();
    }
    if (!isKomikuCdn(url.hostname)) return normalized;
    stripKomikuSizeHints(url);
    return url.toString();
  } catch (e) {
    return normalized;
  }
}

/**
 * The feed ships tiny cropped thumbnails, which turn into mush when used as a
 * hero plate. Komiku's thumbnail CDN no longer accepts a wider `w` query, so
 * request the original artwork; other hosts are kept as-is.
 */
export function coverHeroSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    const innerParam = url.searchParams.get('url');
    if (url.pathname.endsWith('/api/proxy_image') && innerParam) {
      const inner = new URL(innerParam);
      if (!isKomikuCdn(inner.hostname)) return normalized;
      stripKomikuSizeHints(inner);
      url.searchParams.set('url', inner.toString());
      return url.toString();
    }
    if (!isKomikuCdn(url.hostname)) return normalized;
    stripKomikuSizeHints(url);
    return url.toString();
  } catch (e) {
    return normalized;
  }
}
