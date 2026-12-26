export const READER_KEEP_AWAKE_KEY = 'toonamora_reader_keep_awake';
export const READER_ORIENTATION_KEY = 'toonamora_reader_orientation';
export const READER_ORIENTATIONS = ['auto', 'portrait', 'landscape'];

export function normalizeReaderOrientation(value) {
  return READER_ORIENTATIONS.includes(value) ? value : 'auto';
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
