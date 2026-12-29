// Migrasi key localStorage lama (komiku*) ke namespace toonamora*.
// Data lama disalin lalu key lama dihapus agar preferensi dan rak pengguna
// tetap terbaca setelah rename.

const LEGACY_PREFIX = 'komiku_';
const TARGET_PREFIX = 'toonamora_';
const LEGACY_THEME_KEY = 'komiku-theme';
const THEME_KEY = 'toonamora-theme';
const DISCARD_KEYS = new Set([
  'komiku_user_age',
  'komiku_age_verified',
  'komiku_home_cache_v2',
]);

function migrateKey(storage, sourceKey, targetKey) {
  const value = storage.getItem(sourceKey);
  if (value === null) return;
  if (storage.getItem(targetKey) === null) {
    storage.removeItem(sourceKey);
    try {
      storage.setItem(targetKey, value);
    } catch {
      try {
        storage.setItem(sourceKey, value);
      } catch {
        // Ruang localStorage tidak cukup; biarkan data lama jika masih bisa.
      }
    }
    return;
  }
  storage.removeItem(sourceKey);
}

export function migrateLegacyStorage(storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }

    for (const key of keys) {
      if (DISCARD_KEYS.has(key)) {
        storage.removeItem(key);
        continue;
      }
      if (key === LEGACY_THEME_KEY) {
        migrateKey(storage, key, THEME_KEY);
        continue;
      }
      if (key.startsWith(LEGACY_PREFIX)) {
        migrateKey(storage, key, `${TARGET_PREFIX}${key.slice(LEGACY_PREFIX.length)}`);
      }
    }
  } catch {
    // localStorage diblokir atau tidak tersedia.
  }
}

if (typeof window !== 'undefined') {
  migrateLegacyStorage();
}
