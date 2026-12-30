import { useSyncExternalStore } from 'react';

// Mode incognito: activity during reading is not written to localStorage or
// synced, and only the flag itself is stored so the mode survives reloads.
const STORAGE_KEY = 'toonamora_incognito';
const CHANGE_EVENT = 'toonamora:incognito';

let memoryValue = false;

function readStored() {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return memoryValue;
  }
}

let snapshot = readStored();

function refreshSnapshot() {
  const next = readStored();
  if (next === snapshot) return false;
  snapshot = next;
  return true;
}

export function isIncognito() {
  refreshSnapshot();
  return snapshot;
}

export function setIncognito(next) {
  const value = Boolean(next);
  memoryValue = value;
  try {
    if (value) localStorage.setItem(STORAGE_KEY, '1');
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // localStorage blocked or full: keep the mode for this session only.
  }
  const changed = snapshot !== value;
  snapshot = value;
  if (changed && typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return value;
}

export function toggleIncognito() {
  return setIncognito(!isIncognito());
}

export function subscribeIncognito(listener) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event) => {
    if (event.key !== null && event.key !== STORAGE_KEY) return;
    const previous = snapshot;
    refreshSnapshot();
    if (snapshot !== previous) listener();
  };
  window.addEventListener(CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useIncognito() {
  return useSyncExternalStore(subscribeIncognito, isIncognito, () => false);
}
