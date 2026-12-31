export const HOME_CACHE_KEY = 'toonamora_home_cache_v3';

// Data lama tetap ditampilkan saat aplikasi dibuka, lalu diperbarui diam-diam
// dari /api/home. TTL hanya membatasi berapa lama salinan lokal boleh dipakai
// sebelum dianggap terlalu basi.
const HOME_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Pembukaan ulang dalam rentang ini tidak perlu memicu /api/home lagi.
export const HOME_CACHE_FRESH_MS = 15 * 60 * 1000;

export function hasHomeFeedSections(sections) {
  if (!Array.isArray(sections) || sections.length === 0) return false;
  return sections.some((section) => {
    if (!section || typeof section !== 'object') return false;
    if (Array.isArray(section.mangas) && section.mangas.length > 0) return true;
    if (section.isRanking) {
      return ['mingguan', 'harian', 'total'].some((key) => (
        Array.isArray(section[key]) && section[key].length > 0
      ));
    }
    return false;
  });
}

export function hasHomeGenreSection(sections) {
  if (!Array.isArray(sections)) return false;
  return sections.some((section) => (
    section?.isGenre && Array.isArray(section.items) && section.items.length > 0
  ));
}

function readHomeCacheEntry() {
  try {
    const raw = localStorage.getItem(HOME_CACHE_KEY);
    if (!raw) return null;

    const cached = JSON.parse(raw);
    if (!cached || !Array.isArray(cached.sections) || cached.sections.length === 0) {
      return null;
    }

    const savedAt = Number(cached.savedAt) || 0;
    if (!savedAt || Date.now() - savedAt > HOME_CACHE_TTL_MS) {
      localStorage.removeItem(HOME_CACHE_KEY);
      return null;
    }

    return { sections: cached.sections, savedAt };
  } catch {
    return null;
  }
}

export function readHomeCacheState() {
  const entry = readHomeCacheEntry();
  if (!entry) return { sections: null, savedAt: 0, fresh: false };
  const fresh = Date.now() - entry.savedAt < HOME_CACHE_FRESH_MS
    && hasHomeFeedSections(entry.sections);
  return { ...entry, fresh };
}

export function readHomeCache() {
  return readHomeCacheEntry()?.sections || null;
}

export function writeHomeCache(sections) {
  if (!Array.isArray(sections) || sections.length === 0) return;

  try {
    localStorage.setItem(HOME_CACHE_KEY, JSON.stringify({
      savedAt: Date.now(),
      sections,
    }));
  } catch {
    // localStorage penuh atau diblokir: cache hanya berlaku untuk sesi ini.
  }
}
