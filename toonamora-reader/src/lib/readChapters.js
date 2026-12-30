import { chapterIdentityFromUrl } from './format';
import { isIncognito } from './incognito';

// Daftar chapter yang sudah pernah dibuka, dipisah dari toonamora_history agar
// chapter lama tetap bertanda setelah riwayat bergeser ke chapter berikutnya.
const READ_KEY = 'toonamora_read_chapters';
const MAX_CHAPTERS_PER_MANGA = 3000;

const chapterKey = (url) => {
  const clean = String(url || '').split(/[?#]/)[0].replace(/\/+$/, '');
  return clean.split('/').filter(Boolean).pop()?.toLowerCase() || '';
};

const readStore = () => {
  try {
    const parsed = JSON.parse(localStorage.getItem(READ_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

export function readChapterSet(slug) {
  const keys = readStore()[slug];
  const set = new Set();
  if (!Array.isArray(keys)) return set;
  for (const key of keys) {
    if (typeof key !== 'string' || !key.trim()) continue;
    const identity = chapterIdentityFromUrl(key) || chapterKey(key);
    if (identity) set.add(identity);
  }
  return set;
}

export function markChapterRead(slug, url) {
  if (isIncognito()) return;
  const key = chapterKey(url);
  if (!slug || !key) return;

  const identity = chapterIdentityFromUrl(url) || key;
  const store = readStore();
  const keys = Array.isArray(store[slug]) ? store[slug] : [];
  const alreadyRead = keys.some((stored) => (
    (chapterIdentityFromUrl(stored) || chapterKey(stored)) === identity
  ));
  if (alreadyRead) return;

  store[slug] = [...keys, key].slice(-MAX_CHAPTERS_PER_MANGA);
  try {
    localStorage.setItem(READ_KEY, JSON.stringify(store));
    window.dispatchEvent(new Event('toonamora:read-chapters'));
  } catch {
    // localStorage penuh atau diblokir: penanda tidak tersimpan.
  }
}
