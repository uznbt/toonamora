export const DEFAULT_COLLECTION_TAB = 'lanjut';

export const COLLECTION_TABS = ['lanjut', 'histori', 'bookmark'];

const STORAGE_KEY = 'toonamora_collection_tab_v1';

function isValidTab(value) {
  return COLLECTION_TABS.includes(value);
}

export function collectionTabFromParams(params, mobileView = '') {
  const explicit = params?.get?.('tab');
  if (isValidTab(explicit)) return explicit;
  if (mobileView === 'history') return 'histori';
  return '';
}

export function readStoredCollectionTab() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isValidTab(value) ? value : '';
  } catch {
    return '';
  }
}

export function rememberCollectionTab(tab) {
  if (!isValidTab(tab)) return;
  try {
    localStorage.setItem(STORAGE_KEY, tab);
  } catch {
    /* localStorage can be unavailable; URL state still works. */
  }
}

function tabHasItems(tab, { hasContinue, hasHistory, hasBookmarks }) {
  if (tab === 'lanjut') return hasContinue;
  if (tab === 'histori') return hasHistory;
  if (tab === 'bookmark') return hasBookmarks;
  return false;
}

export function resolveCollectionTab({
  explicit = '',
  stored = '',
  hasContinue = false,
  hasHistory = false,
  hasBookmarks = false,
} = {}) {
  if (isValidTab(explicit)) return explicit;
  const available = { hasContinue, hasHistory, hasBookmarks };
  if (isValidTab(stored) && tabHasItems(stored, available)) return stored;
  if (hasContinue) return 'lanjut';
  if (hasHistory) return 'histori';
  if (hasBookmarks) return 'bookmark';
  return DEFAULT_COLLECTION_TAB;
}
