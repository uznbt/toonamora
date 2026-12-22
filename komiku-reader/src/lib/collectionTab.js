export const DEFAULT_COLLECTION_TAB = 'lanjut';

const COLLECTION_TABS = ['lanjut', 'histori', 'bookmark'];

export function collectionTabFromParams(params, mobileView = '') {
  const explicit = params.get('tab');
  if (COLLECTION_TABS.includes(explicit)) return explicit;
  if (mobileView === 'history') return 'histori';
  return DEFAULT_COLLECTION_TAB;
}
