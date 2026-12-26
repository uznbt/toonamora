import { useSyncExternalStore } from 'react';
import { cleanChapterLabel, mangaTypeFor, normalizeRouteSlug, sourceQueryValue } from './format';

export const READING_QUEUE_MAX = 30;
export const READING_QUEUE_KEY = 'toonamora_reading_queue_v1';
export const READING_QUEUE_EVENT = 'toonamora:reading-queue';

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

export function chapterPathFromUrl(url) {
  const clean = String(url || '').split(/[?#]/)[0].replace(/\/+$/, '');
  return clean.split('/').filter(Boolean).pop() || '';
}

export function chapterKeyFromUrl(url) {
  return safeDecode(chapterPathFromUrl(url)).toLowerCase();
}

const chapterKeyFromRef = (ref) => {
  const text = safeDecode(String(ref || '').trim());
  if (!text) return '';
  const clean = text.split(/[?#]/)[0].replace(/\/+$/, '');
  if (clean.includes('/')) return chapterKeyFromUrl(clean);
  return clean.toLowerCase();
};

export function readingQueueId(slug, chapterRef) {
  const key = chapterKeyFromRef(chapterRef);
  if (!slug || !key) return '';
  return `${slug}::${key}`;
}

const numberFromValue = (value) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value == null || value === '') return null;
  const direct = Number(value);
  if (Number.isFinite(direct)) return direct;
  const match = String(value).match(/(\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const parsed = Number(match[1].replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizeChapterLabel = (value) => {
  const cleaned = cleanChapterLabel(String(value || ''));
  if (!cleaned) return '';
  const match = cleaned.match(/^Ch\.\s*(.+)$/i);
  return match ? `Chapter ${match[1]}` : cleaned;
};

export function chapterLabelFromChapter(chapter = {}) {
  const explicit = normalizeChapterLabel(chapter.chapterLabel || chapter.title || chapter.label);
  if (explicit) return explicit;
  const num = numberFromValue(
    chapter.chapterNum ?? chapter.chapterNumber ?? chapter.num
  );
  return num != null ? `Chapter ${num}` : 'Chapter';
}

const chapterNumFromChapter = (chapter = {}, chapterUrl = '') => {
  const direct = numberFromValue(
    chapter.chapterNum ?? chapter.chapterNumber ?? chapter.num
  );
  if (direct != null) return direct;
  const fromLabel = numberFromValue(chapter.chapterLabel || chapter.title || chapter.label);
  if (fromLabel != null) return fromLabel;
  return numberFromValue(chapterPathFromUrl(chapterUrl));
};

export function queueEntryFromChapter(manga, chapter) {
  if (!manga || !chapter) return null;
  const slug = normalizeRouteSlug(manga.canonical_slug || manga.slug || '').trim();
  const chapterUrl = String(chapter.url || chapter.chapterUrl || '').trim();
  if (!slug || !chapterUrl) return null;
  const chapterPath = String(chapter.chapterPath || chapterPathFromUrl(chapterUrl));
  const chapterKey = String(chapter.chapterKey || chapterKeyFromUrl(chapterUrl)).toLowerCase();
  if (!chapterKey) return null;
  return {
    id: readingQueueId(slug, chapterKey),
    slug,
    type: mangaTypeFor(manga),
    title: String(manga.title || slug),
    cover: String(manga.cover || ''),
    source: String(manga.selected_source || manga.source || chapter.source || '').trim().toLowerCase(),
    primarySource: String(manga.primary_source || manga.primarySource || '').trim().toLowerCase(),
    sourceSlug: String(manga.source_slug || '').trim(),
    sourceLabel: String(manga.sourceLabel || ''),
    chapterUrl,
    chapterPath,
    chapterKey,
    chapterLabel: chapterLabelFromChapter(chapter),
    chapterNum: chapterNumFromChapter(chapter, chapterUrl),
    addedAt: Number.isFinite(Number(chapter.addedAt)) ? Number(chapter.addedAt) : 0,
  };
}

const normalizeStoredItem = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const slug = normalizeRouteSlug(String(raw.slug || '').trim());
  const chapterUrl = String(raw.chapterUrl || raw.url || '').trim();
  if (!slug || !chapterUrl) return null;
  const chapterPath = String(raw.chapterPath || chapterPathFromUrl(chapterUrl));
  const chapterKey = String(raw.chapterKey || chapterKeyFromUrl(chapterUrl)).toLowerCase();
  if (!chapterKey) return null;
  const chapterNum = numberFromValue(raw.chapterNum);
  const chapterLabel = normalizeChapterLabel(raw.chapterLabel)
    || (chapterNum != null ? `Chapter ${chapterNum}` : 'Chapter');
  return {
    id: readingQueueId(slug, chapterKey),
    slug,
    type: mangaTypeFor({ slug, type: raw.type }),
    title: String(raw.title || slug),
    cover: String(raw.cover || ''),
    source: String(raw.source || '').trim().toLowerCase(),
    primarySource: String(raw.primarySource || raw.primary_source || '').trim().toLowerCase(),
    sourceSlug: String(raw.sourceSlug || raw.source_slug || '').trim(),
    sourceLabel: String(raw.sourceLabel || ''),
    chapterUrl,
    chapterPath,
    chapterKey,
    chapterLabel,
    chapterNum,
    addedAt: Number.isFinite(Number(raw.addedAt)) ? Number(raw.addedAt) : Date.now(),
    ...(raw.unavailable === true ? { unavailable: true } : {}),
  };
};

const readStored = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(READING_QUEUE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const list = [];
    raw.forEach((entry) => {
      const item = normalizeStoredItem(entry);
      if (!item || seen.has(item.id)) return;
      seen.add(item.id);
      list.push(item);
    });
    return list.slice(0, READING_QUEUE_MAX);
  } catch {
    return [];
  }
};

const listeners = new Set();
let items = readStored();
let snapshot = {
  items,
  count: items.length,
  full: items.length >= READING_QUEUE_MAX,
};

const persist = () => {
  try {
    localStorage.setItem(READING_QUEUE_KEY, JSON.stringify(items));
  } catch {
    // Storage can be unavailable; keep the queue in memory for this session.
  }
};

const emit = () => {
  snapshot = {
    items,
    count: items.length,
    full: items.length >= READING_QUEUE_MAX,
  };
  listeners.forEach((listener) => listener());
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(READING_QUEUE_EVENT));
  }
};

const subscribe = (listener) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

const getSnapshot = () => snapshot;

export const useReadingQueue = () => useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

// Toast state is kept separately so removing an item can offer an inline undo
// even after the collection panel has re-rendered.
let toast = null;
let toastSeq = 0;
let toastSnapshot = null;
const toastListeners = new Set();

const emitToast = () => {
  toastSnapshot = toast;
  toastListeners.forEach((listener) => listener());
};

const subscribeToast = (listener) => {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
};

const getToastSnapshot = () => toastSnapshot;

export const useReadingQueueToast = () => useSyncExternalStore(
  subscribeToast,
  getToastSnapshot,
  getToastSnapshot,
);

export function dismissReadingQueueToast(id) {
  if (id != null && toast && toast.id !== id) return;
  if (!toast) return;
  toast = null;
  emitToast();
}

const pushToast = (payload) => {
  const id = ++toastSeq;
  toast = { id, ...payload };
  emitToast();
  return id;
};

const showQueueFullToast = () => {
  pushToast({
    title: 'Antrean penuh',
    message: `${items.length}/${READING_QUEUE_MAX} chapter terisi. Hapus satu chapter dulu.`,
    tone: 'warning',
    viewQueue: true,
  });
};

const formatPositions = (positions) => {
  const unique = [...new Set(positions.filter((value) => Number.isFinite(value) && value > 0))]
    .sort((a, b) => a - b);
  if (!unique.length) return '';
  if (unique.length === 1) return `#${unique[0]}`;
  const contiguous = unique.every((value, index) => index === 0 || value === unique[index - 1] + 1);
  return contiguous ? `#${unique[0]}–${unique[unique.length - 1]}` : `#${unique[0]}`;
};

const formatChapterShort = (item) => {
  if (item?.chapterNum != null) return `Ch. ${item.chapterNum}`;
  const label = normalizeChapterLabel(item?.chapterLabel);
  return label || 'Chapter';
};

const chapterOrder = (a, b) => {
  const left = Number.isFinite(a.chapterNum) ? a.chapterNum : Number.POSITIVE_INFINITY;
  const right = Number.isFinite(b.chapterNum) ? b.chapterNum : Number.POSITIVE_INFINITY;
  if (left !== right) return left - right;
  return 0;
};

export function addToReadingQueue(entries, {
  silent = false,
  time = Date.now(),
  currentChapterId = null,
} = {}) {
  const seeds = Array.isArray(entries) ? entries : [entries];
  if (!seeds.length) {
    return { ok: false, reason: 'empty', added: [], skippedDuplicates: 0 };
  }

  const candidates = [];
  const duplicates = [];
  const seen = new Set();
  let skippedCurrent = false;
  let sawValid = false;
  seeds.forEach((seed) => {
    const item = normalizeStoredItem(seed);
    if (!item) return;
    sawValid = true;
    if (currentChapterId && item.id === currentChapterId) {
      skippedCurrent = true;
      return;
    }
    const existingIndex = items.findIndex((entry) => entry.id === item.id);
    if (existingIndex >= 0) {
      duplicates.push(items[existingIndex]);
      return;
    }
    if (seen.has(item.id)) return;
    seen.add(item.id);
    candidates.push({ ...item, addedAt: time });
  });

  if (candidates.length === 0) {
    if (!sawValid) {
      return { ok: false, reason: 'empty', added: [], skippedDuplicates: 0 };
    }
    if (skippedCurrent) {
      return {
        ok: false,
        reason: 'current',
        added: [],
        duplicates,
        skippedDuplicates: duplicates.length,
      };
    }
    if (duplicates.length > 0) {
      const positions = duplicates.map((item) => items.findIndex((entry) => entry.id === item.id) + 1);
      const positionLabel = formatPositions(positions);
      if (!silent) {
        const single = duplicates.length === 1;
        pushToast({
          title: single
            ? `${formatChapterShort(duplicates[0])} sudah di antrean`
            : `${duplicates.length} chapter sudah di antrean`,
          message: single
            ? `${positionLabel ? `Posisi ${positionLabel} · ` : ''}${duplicates[0].title}`
            : (positionLabel ? `Posisi ${positionLabel}` : ''),
          tone: 'neutral',
          viewQueue: true,
        });
      }
      return {
        ok: false,
        reason: 'duplicate',
        added: [],
        duplicates,
        skippedDuplicates: duplicates.length,
      };
    }
    return { ok: false, reason: 'empty', added: [], skippedDuplicates: 0 };
  }

  candidates.sort(chapterOrder);

  if (items.length + candidates.length > READING_QUEUE_MAX) {
    if (!silent) showQueueFullToast();
    return {
      ok: false,
      reason: 'full',
      added: [],
      skippedDuplicates: duplicates.length,
      remaining: Math.max(0, READING_QUEUE_MAX - items.length),
    };
  }

  const firstPosition = items.length + 1;
  items = [...items, ...candidates];
  const lastPosition = items.length;
  persist();
  emit();

  if (!silent) {
    const titleCount = new Set(candidates.map((item) => item.title)).size;
    const single = candidates.length === 1;
    const rangeLabel = single
      ? `#${firstPosition}`
      : formatPositions(candidates.map((_, index) => firstPosition + index));
    const detailTitle = titleCount === 1
      ? candidates[0].title
      : `${titleCount} judul`;
    pushToast({
      title: single
        ? `${formatChapterShort(candidates[0])} masuk antrean`
        : `${candidates.length} chapter masuk antrean`,
      message: `Posisi ${rangeLabel} · ${detailTitle}`,
      tone: 'ok',
      viewQueue: true,
    });
  }

  return {
    ok: true,
    reason: null,
    added: candidates,
    firstPosition,
    lastPosition,
    positions: candidates.map((_, index) => firstPosition + index),
    skippedDuplicates: duplicates.length,
    duplicates,
  };
}

export function findQueueItemIn(queueItems, slug, chapterRef) {
  const id = readingQueueId(slug, chapterRef);
  if (!id || !Array.isArray(queueItems)) return null;
  return queueItems.find((item) => item.id === id) || null;
}

export function queuePositionIn(queueItems, slug, chapterRef) {
  const id = readingQueueId(slug, chapterRef);
  if (!id || !Array.isArray(queueItems)) return 0;
  const index = queueItems.findIndex((item) => item.id === id);
  return index >= 0 ? index + 1 : 0;
}

export function findReadingQueueItem(slug, chapterRef) {
  return findQueueItemIn(items, slug, chapterRef);
}

export function readingQueuePosition(slug, chapterRef) {
  return queuePositionIn(items, slug, chapterRef);
}

export function removeReadingQueueItem(itemId, { silent = false } = {}) {
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return { ok: false };
  const removed = items[index];
  items = items.filter((item) => item.id !== itemId);
  persist();
  emit();
  if (!silent) {
    pushToast({
      title: `${formatChapterShort(removed)} dihapus dari antrean`,
      message: removed.title,
      tone: 'neutral',
      undo: { kind: 'item', item: removed, index },
    });
  }
  return { ok: true, removed, index };
}

export function removeReadingQueueChapter(slug, chapterRef, options = {}) {
  const item = findReadingQueueItem(slug, chapterRef);
  if (!item) return { ok: false };
  return removeReadingQueueItem(item.id, options);
}

export function restoreReadingQueueItem(item, index) {
  const entry = normalizeStoredItem(item);
  if (!entry) return false;
  if (items.some((current) => current.id === entry.id)) return false;
  if (items.length >= READING_QUEUE_MAX) return false;
  const at = Number.isFinite(index)
    ? Math.max(0, Math.min(Math.trunc(index), items.length))
    : items.length;
  items = [...items.slice(0, at), entry, ...items.slice(at)];
  persist();
  emit();
  return true;
}

export function restoreReadingQueueSnapshot(previousItems) {
  if (!Array.isArray(previousItems)) return false;
  if (items.length > 0) return false;
  const seen = new Set();
  const restored = [];
  previousItems.forEach((raw) => {
    const item = normalizeStoredItem(raw);
    if (!item || seen.has(item.id)) return;
    seen.add(item.id);
    restored.push(item);
  });
  items = restored.slice(0, READING_QUEUE_MAX);
  persist();
  emit();
  return true;
}

export function moveReadingQueueItem(itemId, offset) {
  const delta = Number(offset);
  if (!Number.isFinite(delta) || delta === 0) return false;
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return false;
  const target = Math.max(0, Math.min(items.length - 1, index + Math.trunc(delta)));
  if (target === index) return false;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  items = next;
  persist();
  emit();
  return true;
}

export function moveReadingQueueItemTo(itemId, targetIndex) {
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return false;
  const target = Math.max(0, Math.min(items.length - 1, Math.trunc(Number(targetIndex))));
  if (!Number.isFinite(target) || target === index) return false;
  const next = [...items];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  items = next;
  persist();
  emit();
  return true;
}

export function clearReadingQueue({ silent = false } = {}) {
  if (items.length === 0) return { ok: false };
  const removed = items;
  items = [];
  persist();
  emit();
  if (!silent) {
    pushToast({
      title: 'Antrean dikosongkan',
      message: `${removed.length} chapter dihapus.`,
      tone: 'neutral',
      undo: { kind: 'snapshot', items: removed },
    });
  }
  return { ok: true, removed };
}

export function setReadingQueueUnavailable(slug, chapterRef, unavailable) {
  const id = readingQueueId(slug, chapterRef);
  if (!id) return false;
  const index = items.findIndex((item) => item.id === id);
  if (index < 0) return false;
  const current = items[index];
  const nextUnavailable = unavailable === true;
  if ((current.unavailable === true) === nextUnavailable) return false;
  items = items.map((item) => {
    if (item.id !== id) return item;
    if (nextUnavailable) return { ...item, unavailable: true };
    const { unavailable: _removed, ...rest } = item;
    return rest;
  });
  persist();
  emit();
  return true;
}

export function reconcileReadingQueueForManga(slug, chapterUrls = []) {
  if (!slug || !Array.isArray(chapterUrls) || chapterUrls.length === 0) return false;
  const availableKeys = new Set(chapterUrls.map((url) => chapterKeyFromUrl(url)).filter(Boolean));
  if (availableKeys.size === 0) return false;
  let changed = false;
  items = items.map((item) => {
    if (item.slug !== slug) return item;
    const isAvailable = availableKeys.has(item.chapterKey);
    if (isAvailable) {
      if (item.unavailable !== true) return item;
      changed = true;
      const { unavailable: _removed, ...rest } = item;
      return rest;
    }
    if (item.unavailable === true) return item;
    changed = true;
    return { ...item, unavailable: true };
  });
  if (!changed) return false;
  persist();
  emit();
  return true;
}

const showUndoFailedToast = (reason) => {
  if (items.length >= READING_QUEUE_MAX) {
    showQueueFullToast();
    return;
  }
  pushToast({
    title: 'Tidak bisa mengembalikan',
    message: reason === 'not-empty'
      ? 'Antrean sudah berisi chapter lain. Kosongkan dulu untuk mencoba lagi.'
      : 'Chapter sudah ada kembali di antrean.',
    tone: 'neutral',
    viewQueue: true,
  });
};

export function applyReadingQueueToastUndo(toastItem) {
  const undo = toastItem?.undo;
  if (!undo) return false;
  if (undo.kind === 'item') {
    const restored = restoreReadingQueueItem(undo.item, undo.index);
    if (!restored) {
      showUndoFailedToast();
      return false;
    }
    dismissReadingQueueToast(toastItem.id);
    return true;
  }
  if (undo.kind === 'snapshot') {
    const restored = restoreReadingQueueSnapshot(undo.items);
    if (!restored) {
      showUndoFailedToast(items.length > 0 ? 'not-empty' : undefined);
      return false;
    }
    dismissReadingQueueToast(toastItem.id);
    return true;
  }
  return false;
}

export const isQueueItemAvailable = (item) => item?.unavailable !== true;

export function computeReadingQueueProgress(queueItems, slug, chapterRef) {
  const list = Array.isArray(queueItems) ? queueItems : items;
  const openId = readingQueueId(slug, chapterRef);
  const openIndex = openId ? list.findIndex((item) => item.id === openId) : -1;

  let target = null;
  let targetIndex = -1;
  if (openIndex >= 0) {
    for (let step = 1; step < list.length; step += 1) {
      const index = (openIndex + step) % list.length;
      if (list[index].unavailable !== true) {
        target = list[index];
        targetIndex = index;
        break;
      }
    }
  } else {
    targetIndex = list.findIndex((item) => item.unavailable !== true);
    target = targetIndex >= 0 ? list[targetIndex] : null;
  }

  let remaining = 0;
  let skipped = 0;
  list.forEach((item) => {
    if (openId && item.id === openId) return;
    if (item.unavailable === true) skipped += 1;
    else remaining += 1;
  });

  return {
    openId,
    openIndex,
    openPosition: openIndex >= 0 ? openIndex + 1 : 0,
    target,
    targetPosition: targetIndex >= 0 ? targetIndex + 1 : 0,
    remaining,
    skipped,
    total: list.length,
    showStrip: remaining + skipped > 0,
  };
}

export function queueItemReaderPath(item, { queueMode = true } = {}) {
  if (!item?.slug || !item?.chapterPath) return '/bookmark?tab=antrean';
  const params = new URLSearchParams();
  if (queueMode) params.set('antrean', '1');
  const sumber = sourceQueryValue(item.source, item.primarySource);
  if (sumber) params.set('sumber', sumber);
  const query = params.toString();
  return `/read/${encodeURIComponent(item.slug)}/${encodeURIComponent(item.chapterPath)}${query ? `?${query}` : ''}`;
}

// Keep multiple tabs/windows in sync when localStorage changes elsewhere.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key !== READING_QUEUE_KEY) return;
    items = readStored();
    snapshot = {
      items,
      count: items.length,
      full: items.length >= READING_QUEUE_MAX,
    };
    listeners.forEach((listener) => listener());
    window.dispatchEvent(new Event(READING_QUEUE_EVENT));
  });
}
