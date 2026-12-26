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

// Feed covers arrive pre-cropped (resize=240,150). The hero needs the full
// poster, so drop that resize hint from the proxied source.
export function coverFullSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    if (!url.pathname.endsWith('/api/proxy_image')) return normalized;
    const inner = url.searchParams.get('url');
    if (!inner) return normalized;
    const target = new URL(inner);
    target.searchParams.delete('resize');
    url.searchParams.set('url', target.toString());
    return url.toString();
  } catch (e) {
    return normalized;
  }
}

/**
 * Phone hero keeps the v0.1.38 4:3 crop (`resize=1200,900`). The source now
 * rejects the old `quality=85` value, so let it use its default quality.
 */
export function coverHeroPhoneSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    const innerParam = url.searchParams.get('url');
    if (url.pathname.endsWith('/api/proxy_image') && innerParam) {
      const inner = new URL(innerParam);
      if (!inner.hostname.includes('komiku')) return normalized;
      inner.searchParams.set('resize', '1200,900');
      inner.searchParams.delete('quality');
      url.searchParams.set('url', inner.toString());
      return url.toString();
    }
    if (!url.hostname.includes('komiku')) return normalized;
    url.searchParams.set('resize', '1200,900');
    url.searchParams.delete('quality');
    return url.toString();
  } catch (e) {
    return normalized;
  }
}

/**
 * The feed ships tiny cropped thumbnails, which turn into mush when used as a
 * hero plate. Ask the CDN for a wider version with `w` (aspect preserved)
 * instead of a fixed crop, so portrait covers keep the art phones need.
 */
export function coverHeroSize(src = '') {
  const normalized = coverUrl(src);
  if (!normalized) return '';
  try {
    const url = new URL(normalized, window.location.origin);
    const innerParam = url.searchParams.get('url');
    if (url.pathname.endsWith('/api/proxy_image') && innerParam) {
      const inner = new URL(innerParam);
      if (!inner.hostname.includes('komiku')) return normalized;
      inner.searchParams.delete('resize');
      inner.searchParams.set('w', '900');
      url.searchParams.set('url', inner.toString());
      return url.toString();
    }
    if (!url.hostname.includes('komiku')) return normalized;
    url.searchParams.delete('resize');
    url.searchParams.set('w', '900');
    return url.toString();
  } catch (e) {
    return normalized;
  }
}
