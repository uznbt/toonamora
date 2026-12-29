// Migrasi key localStorage lama (komiku*) ke namespace toonamora*.
// Data lama disalin lalu key lama dihapus setelah salinan baru benar-benar
// tersimpan, sehingga kegagalan kuota tidak menghilangkan data pengguna.

const LEGACY_PREFIX = 'komiku_';
const TARGET_PREFIX = 'toonamora_';
const LEGACY_THEME_KEY = 'komiku-theme';
const THEME_KEY = 'toonamora-theme';
const DISCARD_KEYS = new Set([
  'komiku_user_age',
  'komiku_age_verified',
  'komiku_home_cache_v2',
]);

const JSON_ARRAY_KEYS = new Set([
  'toonamora_bookmarks',
  'toonamora_history',
  'toonamora_visits',
]);

const JSON_OBJECT_KEYS = new Set([
  'toonamora_read_chapters',
  'toonamora_reader_positions_v1',
  'toonamora_reader_page_sizes_v1',
  'toonamora_recommendations',
  'toonamora_genre_covers_v1',
  'toonamora_daily_hero',
  'toonamora_hero_detail_v1',
  'toonamora_home_cache_v3',
  'toonamora_notify_prefs_v1',
  'toonamora_topic_subs_v1',
]);

function safeGet(storage, key) {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(storage, key, value) {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(storage, key) {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function isValidJson(raw, kind) {
  try {
    const parsed = JSON.parse(raw);
    if (kind === 'array') return Array.isArray(parsed);
    return Boolean(parsed) && typeof parsed === 'object' && !Array.isArray(parsed);
  } catch {
    return false;
  }
}

function isUsableTargetValue(targetKey, value) {
  if (typeof value !== 'string' || value.trim() === '') return false;
  if (targetKey === THEME_KEY) return value === 'light' || value === 'dark';
  if (JSON_ARRAY_KEYS.has(targetKey)) return isValidJson(value, 'array');
  if (JSON_OBJECT_KEYS.has(targetKey)) return isValidJson(value, 'object');
  if (targetKey === 'toonamora_smart_recommendation' || targetKey === 'toonamora_reader_keep_awake') {
    return value === 'true' || value === 'false';
  }
  if (targetKey === 'toonamora_autoscroll_speed') return /^\d+$/.test(value);
  return true;
}

function migrateKey(storage, sourceKey, targetKey) {
  const value = safeGet(storage, sourceKey);
  if (value === null) return;

  const existing = safeGet(storage, targetKey);
  if (isUsableTargetValue(targetKey, existing)) {
    safeRemove(storage, sourceKey);
    return;
  }

  // Target kosong/rusak tidak berguna; buang dulu agar ruangnya bisa dipakai
  // menulis salinan lama.
  if (existing !== null) safeRemove(storage, targetKey);

  if (safeSet(storage, targetKey, value)) {
    safeRemove(storage, sourceKey);
    return;
  }

  // Kemungkinan kuota penuh: sumber masih memakan ruang. Lepas sumber lalu
  // coba sekali lagi; jika tetap gagal, pulihkan sumber agar data tidak hilang.
  const sourceRemoved = safeRemove(storage, sourceKey);
  if (safeSet(storage, targetKey, value)) return;
  if (sourceRemoved) safeSet(storage, sourceKey, value);
}

export function migrateLegacyStorage(storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    // Bersihkan key yang memang dibuang lebih dulu supaya ruang kuota lega
    // sebelum menyalin data yang masih dipakai.
    for (const key of DISCARD_KEYS) safeRemove(storage, key);

    const keys = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.push(key);
    }

    for (const key of keys) {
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
