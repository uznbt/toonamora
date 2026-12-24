export const SITE_URL = 'https://toonamora.my.id';
export const SITE_NAME = 'ToonAmora';
export const DEFAULT_TITLE = 'ToonAmora — Baca Manga, Manhwa, Manhua Indonesia';
export const DEFAULT_DESCRIPTION = 'Baca manga, manhwa, dan manhua bahasa Indonesia gratis di ToonAmora. Jelajahi katalog lengkap, update chapter terbaru, tanpa akun, langsung dari HP.';
export const DEFAULT_ROBOTS = 'index, follow, max-image-preview:large';

export function excerpt(text, limit = 155) {
  const clean = String(text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return '';
  if (clean.length <= limit) return clean;
  let cut = clean.slice(0, limit - 1);
  const space = cut.lastIndexOf(' ');
  if (space > Math.floor(limit * 0.6)) cut = cut.slice(0, space);
  return `${cut.replace(/[\s.,;:—-]+$/, '')}…`;
}

export function encodePathSegment(value) {
  return encodeURIComponent(String(value ?? '')).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

export function absoluteUrl(value) {
  const url = String(value || '').trim();
  if (!url) return null;
  if (url.startsWith('//')) return `https:${url}`;
  if (url.startsWith('/')) return `${SITE_URL}${url}`;
  if (/^https?:\/\//i.test(url)) return url;
  return null;
}

function ensureMeta(attr, key) {
  let element = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!element) {
    element = document.createElement('meta');
    element.setAttribute(attr, key);
    document.head.appendChild(element);
  }
  return element;
}

function removeMeta(attr, key) {
  document.head.querySelectorAll(`meta[${attr}="${key}"]`).forEach((element) => element.remove());
}

function setMeta(attr, key, content) {
  ensureMeta(attr, key).setAttribute('content', content);
}

function setCanonical(href) {
  let element = document.head.querySelector('link[rel="canonical"]');
  if (!href) {
    element?.remove();
    return;
  }
  if (!element) {
    element = document.createElement('link');
    element.setAttribute('rel', 'canonical');
    document.head.appendChild(element);
  }
  element.setAttribute('href', href);
}

function setRouteJsonLd(jsonLd) {
  let element = document.getElementById('route-jsonld');
  if (!jsonLd) {
    element?.remove();
    return;
  }
  if (!element) {
    element = document.createElement('script');
    element.type = 'application/ld+json';
    element.id = 'route-jsonld';
    document.head.appendChild(element);
  }
  element.textContent = JSON.stringify(jsonLd);
}

export function applySeo({
  title,
  description = DEFAULT_DESCRIPTION,
  canonicalPath = null,
  robots = DEFAULT_ROBOTS,
  type = 'website',
  jsonLd = null,
}) {
  if (!title) return;
  const canonical = canonicalPath ? `${SITE_URL}${canonicalPath}` : null;
  document.title = title;
  setMeta('name', 'description', description);
  setMeta('name', 'robots', robots);
  setCanonical(canonical);
  setMeta('property', 'og:title', title);
  setMeta('property', 'og:description', description);
  setMeta('property', 'og:type', type);
  if (canonical) setMeta('property', 'og:url', canonical);
  else removeMeta('property', 'og:url');
  setMeta('name', 'twitter:title', title);
  setMeta('name', 'twitter:description', description);
  setRouteJsonLd(jsonLd);
}

export function breadcrumbList(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: url,
    })),
  };
}

export function pageGraph(type, name, description, url, breadcrumbs = [], extra = []) {
  const graph = [{
    '@type': type,
    '@id': `${url}#webpage`,
    url,
    name,
    description,
    inLanguage: 'id-ID',
    isPartOf: { '@id': `${SITE_URL}/#website` },
  }];
  if (breadcrumbs.length) {
    graph[0].breadcrumb = { '@id': `${url}#breadcrumb` };
    graph.push({ ...breadcrumbList(breadcrumbs), '@id': `${url}#breadcrumb` });
  }
  graph.push(...extra.filter(Boolean));
  return { '@context': 'https://schema.org', '@graph': graph };
}
