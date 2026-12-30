export const READER_KEEP_AWAKE_KEY = 'toonamora_reader_keep_awake';
export const READER_ORIENTATION_KEY = 'toonamora_reader_orientation';
export const READER_ORIENTATIONS = ['auto', 'portrait', 'landscape'];
export const READER_BRIGHTNESS_KEY = 'toonamora_reader_brightness';
export const READER_BACKGROUND_KEY = 'toonamora_reader_background';
export const READER_COLOR_FILTER_KEY = 'toonamora_reader_color_filter';
export const READER_BRIGHTNESS_MIN = 40;
export const READER_BRIGHTNESS_MAX = 130;
export const READER_BRIGHTNESS_STEP = 5;
export const READER_BRIGHTNESS_DEFAULT = 100;

export const READER_BACKGROUNDS = [
  { id: 'hitam', label: 'Hitam', color: '#09090b', ink: '#f4f4f5' },
  { id: 'abu', label: 'Abu', color: '#3a3a42', ink: '#f4f4f5' },
  { id: 'krem', label: 'Krem', color: '#efe4cd', ink: '#3b2f1c' },
  { id: 'putih', label: 'Putih', color: '#ffffff', ink: '#18181b' },
];

export const READER_COLOR_FILTERS = [
  { id: 'normal', label: 'Normal', css: '' },
  { id: 'sepia', label: 'Sepia', css: 'sepia(0.4) saturate(0.95) contrast(0.98)' },
  { id: 'mono', label: 'Hitam putih', css: 'grayscale(1) contrast(1.06)' },
  { id: 'malam', label: 'Malam', css: 'sepia(0.32) saturate(1.25) hue-rotate(-16deg) brightness(0.9) contrast(1.02)' },
];

const READER_BACKGROUND_IDS = new Set(READER_BACKGROUNDS.map((item) => item.id));
const READER_COLOR_FILTER_IDS = new Set(READER_COLOR_FILTERS.map((item) => item.id));

export function normalizeReaderOrientation(value) {
  return READER_ORIENTATIONS.includes(value) ? value : 'auto';
}

export function normalizeReaderBrightness(value) {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed)) return READER_BRIGHTNESS_DEFAULT;
  const stepped = Math.round(parsed / READER_BRIGHTNESS_STEP) * READER_BRIGHTNESS_STEP;
  return Math.min(READER_BRIGHTNESS_MAX, Math.max(READER_BRIGHTNESS_MIN, stepped));
}

export function normalizeReaderBackground(value) {
  return READER_BACKGROUND_IDS.has(value) ? value : READER_BACKGROUNDS[0].id;
}

export function normalizeReaderColorFilter(value) {
  return READER_COLOR_FILTER_IDS.has(value) ? value : READER_COLOR_FILTERS[0].id;
}

function nativeBridge() {
  return typeof window !== 'undefined' ? window.ToonAmoraNative : null;
}

export function readReaderKeepAwake() {
  try {
    return localStorage.getItem(READER_KEEP_AWAKE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function writeReaderKeepAwake(enabled) {
  try {
    localStorage.setItem(READER_KEEP_AWAKE_KEY, enabled ? 'true' : 'false');
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function readReaderOrientation() {
  try {
    return normalizeReaderOrientation(localStorage.getItem(READER_ORIENTATION_KEY));
  } catch {
    return 'auto';
  }
}

export function writeReaderOrientation(mode) {
  try {
    localStorage.setItem(READER_ORIENTATION_KEY, normalizeReaderOrientation(mode));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function readReaderBrightness() {
  try {
    return normalizeReaderBrightness(localStorage.getItem(READER_BRIGHTNESS_KEY));
  } catch {
    return READER_BRIGHTNESS_DEFAULT;
  }
}

export function writeReaderBrightness(value) {
  try {
    localStorage.setItem(READER_BRIGHTNESS_KEY, String(normalizeReaderBrightness(value)));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function readReaderBackground() {
  try {
    return normalizeReaderBackground(localStorage.getItem(READER_BACKGROUND_KEY));
  } catch {
    return READER_BACKGROUNDS[0].id;
  }
}

export function writeReaderBackground(value) {
  try {
    localStorage.setItem(READER_BACKGROUND_KEY, normalizeReaderBackground(value));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function readReaderColorFilter() {
  try {
    return normalizeReaderColorFilter(localStorage.getItem(READER_COLOR_FILTER_KEY));
  } catch {
    return READER_COLOR_FILTERS[0].id;
  }
}

export function writeReaderColorFilter(value) {
  try {
    localStorage.setItem(READER_COLOR_FILTER_KEY, normalizeReaderColorFilter(value));
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function hasNativeKeepScreenOn() {
  const bridge = nativeBridge();
  return Boolean(bridge && typeof bridge.setKeepScreenOn === 'function');
}

export function hasNativeOrientationLock() {
  const bridge = nativeBridge();
  return Boolean(bridge && typeof bridge.setOrientationLock === 'function');
}

export function supportsReaderKeepAwake() {
  if (hasNativeKeepScreenOn()) return true;
  return typeof navigator !== 'undefined'
    && Boolean(navigator.wakeLock)
    && typeof navigator.wakeLock.request === 'function';
}

export function applyNativeKeepScreenOn(enabled) {
  if (!hasNativeKeepScreenOn()) return false;
  try {
    window.ToonAmoraNative.setKeepScreenOn(Boolean(enabled));
    return true;
  } catch {
    return false;
  }
}

export function applyReaderOrientation(mode) {
  if (!hasNativeOrientationLock()) return false;
  try {
    window.ToonAmoraNative.setOrientationLock(normalizeReaderOrientation(mode));
    return true;
  } catch {
    return false;
  }
}
