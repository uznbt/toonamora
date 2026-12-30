import { useEffect, useState } from 'react';
import { ensureSupabase, getSupabase } from './supabase';
import { chapterIdentityFromUrl, chapterNumberFromUrl } from './format';
import { isIncognito } from './incognito';
import { isDesktopShell, isNativeShell } from './mobileApp';

const READ_KEY = 'toonamora_read_chapters';
const BOOKMARKS_KEY = 'toonamora_bookmarks';
const SYNCED_PREFIX = 'toonamora_mal_synced_v2:';
const BATCH_SIZE = 5;
const AUTO_SYNC_DEBOUNCE_MS = 2500;
const AUTO_RETRY_COOLDOWN_MS = 15000;

export class MalApiError extends Error {
  constructor(message, code = 'error', status = 0) {
    super(message);
    this.name = 'MalApiError';
    this.code = code;
    this.status = status;
  }
}

export function isMalSupported() {
  if (!isNativeShell() && !isDesktopShell()) return true;
  if (typeof document === 'undefined') return false;
  return Boolean(
    document.querySelector('meta[name="toonamora-native-capabilities"][content~="mal"]'),
  );
}

export function malUsesSystemBrowser() {
  return isNativeShell() || isDesktopShell();
}

function initialState() {
  return {
    phase: 'idle',
    loaded: false,
    supported: isMalSupported(),
    configured: true,
    connected: false,
    needsReauth: false,
    malUsername: '',
    connectedAt: null,
    lastSyncAt: null,
    lastSyncError: null,
    lastResult: null,
    lastImportResult: null,
    items: [],
    itemsLoaded: false,
    error: '',
  };
}

let malState = initialState();
const listeners = new Set();

function updateMalState(patch) {
  malState = { ...malState, ...patch };
  for (const listener of listeners) {
    try {
      listener(malState);
    } catch {
      // Jangan biarkan satu listener merusak sinkronisasi state lainnya.
    }
  }
}

export function getMalState() {
  return malState;
}

export function subscribeMalState(listener) {
  listeners.add(listener);
  listener(malState);
  return () => listeners.delete(listener);
}

export function useMalState() {
  const [snapshot, setSnapshot] = useState(getMalState);
  useEffect(() => subscribeMalState(setSnapshot), []);
  return snapshot;
}

function malErrorMessage(code, fallback = '', status = 0) {
  switch (code) {
    case 'unauthorized':
      return 'Sesi ToonAmora sudah berakhir. Masuk lagi lalu coba ulang.';
    case 'not_configured':
      return 'Integrasi MyAnimeList belum dikonfigurasi di server.';
    case 'not_connected':
      return 'Akun MyAnimeList belum terhubung.';
    case 'reauth_required':
      return 'Koneksi MyAnimeList sudah tidak berlaku. Hubungkan ulang akunmu.';
    case 'catalog_required':
      return 'Katalog belum siap. Coba lagi setelah katalog selesai dimuat.';
    case 'busy':
      return 'Sinkronisasi MyAnimeList lain sedang berjalan. Coba lagi sebentar lagi.';
    case 'rate_limited':
      return 'Terlalu banyak permintaan. Coba lagi beberapa saat lagi.';
    case 'timeout':
      return 'Permintaan memakan waktu terlalu lama. Coba lagi.';
    case 'network':
      return 'Tidak dapat terhubung ke server. Periksa koneksi internetmu.';
    case 'invalid_request':
      return fallback || 'Data progres tidak valid.';
    case 'mal_unavailable':
      return 'MyAnimeList tidak dapat dihubungi. Coba lagi nanti.';
    case 'service_unavailable':
      return 'Layanan akun sedang tidak tersedia. Coba lagi nanti.';
    default:
      if (status === 401) return 'Sesi ToonAmora sudah berakhir. Masuk lagi lalu coba ulang.';
      return fallback || 'Terjadi kesalahan saat menghubungi MyAnimeList.';
  }
}

async function getAccessToken() {
  const client = getSupabase() || await ensureSupabase();
  if (!client) {
    throw new MalApiError('Login belum dikonfigurasi pada build ini.', 'unauthorized', 401);
  }
  let session = null;
  try {
    const { data, error } = await client.auth.getSession();
    if (error) throw error;
    session = data?.session || null;
  } catch {
    throw new MalApiError('Sesi ToonAmora tidak dapat dibaca. Masuk lagi.', 'unauthorized', 401);
  }
  const token = session?.access_token;
  if (!token) {
    throw new MalApiError('Sesi ToonAmora tidak ditemukan. Silakan masuk lagi.', 'unauthorized', 401);
  }
  return token;
}

async function requestMal(path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  const token = await getAccessToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  let payload = null;
  try {
    response = await fetch(path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const text = await response.text();
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }
  } catch (error) {
    if (error?.name === 'AbortError') {
      throw new MalApiError(malErrorMessage('timeout'), 'timeout', 0);
    }
    throw new MalApiError(malErrorMessage('network'), 'network', 0);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const code = typeof payload?.code === 'string' ? payload.code : `http_${response.status}`;
    const fallback = typeof payload?.error === 'string' ? payload.error : '';
    throw new MalApiError(malErrorMessage(code, fallback, response.status), code, response.status);
  }
  return payload && typeof payload === 'object' ? payload : {};
}

function readReadStore() {
  try {
    const parsed = JSON.parse(localStorage.getItem(READ_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/**
 * Snapshot progres baca dari localStorage: { slug: maxChapterNumber }.
 * Nomor chapter desimal dibulatkan ke bawah; chapter tanpa nomor dilewati.
 */
export function readProgressSnapshot() {
  const store = readReadStore();
  const progress = {};
  for (const [slug, chapters] of Object.entries(store)) {
    if (!slug || !Array.isArray(chapters)) continue;
    let maxRead = 0;
    for (const chapter of chapters) {
      if (typeof chapter !== 'string' || !chapter) continue;
      const number = chapterNumberFromUrl(chapter);
      if (number === null || !Number.isFinite(number)) continue;
      maxRead = Math.max(maxRead, Math.floor(number));
    }
    if (maxRead >= 1) progress[slug] = maxRead;
  }
  return progress;
}

function syncedKey(userId) {
  return `${SYNCED_PREFIX}${userId}`;
}

function readSyncedMap(userId) {
  try {
    const parsed = JSON.parse(localStorage.getItem(syncedKey(userId)) || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out = {};
    for (const [slug, value] of Object.entries(parsed)) {
      if (!slug) continue;
      let progress = 0;
      let bookmarked = false;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const number = Number(value.progress);
        if (Number.isFinite(number) && number >= 1) progress = Math.floor(number);
        bookmarked = Boolean(value.bookmarked);
      } else {
        const number = Number(value);
        if (Number.isFinite(number) && number >= 1) progress = Math.floor(number);
      }
      if (progress >= 1 || bookmarked) {
        out[slug] = { progress, bookmarked };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeSyncedMap(userId, map) {
  try {
    localStorage.setItem(syncedKey(userId), JSON.stringify(map));
  } catch {
    // localStorage penuh atau diblokir: sinkronisasi berikutnya akan mengulang.
  }
}

export function clearMalSyncMap(userId) {
  if (!userId) return;
  try {
    localStorage.removeItem(syncedKey(userId));
  } catch {
    // abaikan
  }
}

function readBookmarkSlugs() {
  try {
    const parsed = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
    const slugs = new Set();
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.slug === 'string' && item.slug) {
          slugs.add(item.slug);
        }
      }
    }
    return slugs;
  } catch {
    return new Set();
  }
}

function unsyncedItems(userId, forceAll) {
  const snapshot = readProgressSnapshot();
  const synced = readSyncedMap(userId);
  const bookmarks = readBookmarkSlugs();
  const slugs = new Set([...Object.keys(snapshot), ...bookmarks]);
  const items = [];
  for (const slug of slugs) {
    const maxRead = snapshot[slug] || 0;
    const bookmarked = bookmarks.has(slug);
    const previous = synced[slug] || { progress: 0, bookmarked: false };
    const progressChanged = maxRead > previous.progress;
    const bookmarkChanged = bookmarked && !previous.bookmarked;
    if (forceAll || progressChanged || bookmarkChanged) {
      items.push({ slug, max_read: maxRead, bookmarked });
    }
  }
  return items;
}

function applyImportedEntries(entries, userId) {
  if (!Array.isArray(entries) || entries.length === 0) return;
  const readStore = readReadStore();
  let readChanged = false;
  let bookmarksChanged = false;
  let bookmarks = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(BOOKMARKS_KEY) || '[]');
    if (Array.isArray(parsed)) bookmarks = parsed;
  } catch {
    bookmarks = [];
  }
  const synced = userId ? readSyncedMap(userId) : null;
  let syncedChanged = false;
  for (const entry of entries) {
    if (!entry || typeof entry.slug !== 'string' || !entry.slug) continue;
    const slug = entry.slug;
    const keys = Array.isArray(entry.chapter_keys)
      ? entry.chapter_keys.filter((key) => typeof key === 'string' && key.trim())
      : [];
    if (keys.length > 0) {
      const existing = Array.isArray(readStore[slug]) ? [...readStore[slug]] : [];
      const seen = new Set(existing.map((key) => chapterIdentityFromUrl(key) || String(key).toLowerCase()));
      for (const key of keys) {
        const identity = chapterIdentityFromUrl(key) || String(key).toLowerCase();
        if (!identity || seen.has(identity)) continue;
        seen.add(identity);
        existing.push(key);
        readChanged = true;
      }
      if (existing.length > 0) readStore[slug] = existing.slice(-3000);
    }
    const bookmark = entry.bookmark_data;
    if (
      bookmark
      && typeof bookmark === 'object'
      && typeof bookmark.slug === 'string'
      && bookmark.slug
      && !bookmarks.some((item) => item && item.slug === bookmark.slug)
    ) {
      bookmarks = [bookmark, ...bookmarks];
      bookmarksChanged = true;
    }
    if (synced) {
      const progressValue = Number(entry.target_progress ?? entry.imported_progress ?? 0);
      const progress = Number.isFinite(progressValue) && progressValue >= 1
        ? Math.floor(progressValue)
        : 0;
      const previous = synced[slug] || { progress: 0, bookmarked: false };
      const next = {
        progress: Math.max(previous.progress, progress),
        bookmarked: previous.bookmarked || Boolean(bookmark) || Boolean(entry.bookmarked),
      };
      if (next.progress !== previous.progress || next.bookmarked !== previous.bookmarked) {
        synced[slug] = next;
        syncedChanged = true;
      }
    }
  }
  try {
    if (readChanged) {
      localStorage.setItem(READ_KEY, JSON.stringify(readStore));
    }
  } catch {
    // penyimpanan penuh: abaikan
  }
  try {
    if (bookmarksChanged) {
      localStorage.setItem(BOOKMARKS_KEY, JSON.stringify(bookmarks));
    }
  } catch {
    // penyimpanan penuh: abaikan
  }
  if (userId && syncedChanged) {
    writeSyncedMap(userId, synced);
  }
  if (typeof window !== 'undefined') {
    if (readChanged) window.dispatchEvent(new Event('toonamora:read-chapters'));
    if (bookmarksChanged) window.dispatchEvent(new Event('toonamora:bookmarks'));
    if (readChanged || bookmarksChanged) window.dispatchEvent(new Event('toonamora:sync-applied'));
  }
}

function normalizeStatus(data) {
  const lastSyncAt = Number(data?.last_sync_at);
  const connectedAt = Number(data?.connected_at);
  return {
    configured: data?.configured !== false,
    connected: Boolean(data?.connected),
    needsReauth: Boolean(data?.needs_reauth),
    malUsername: typeof data?.mal_username === 'string' ? data.mal_username : '',
    connectedAt: Number.isFinite(connectedAt) && connectedAt > 0 ? connectedAt * 1000 : null,
    lastSyncAt: Number.isFinite(lastSyncAt) && lastSyncAt > 0 ? lastSyncAt * 1000 : null,
    lastSyncError: typeof data?.last_sync_error === 'string' && data.last_sync_error
      ? data.last_sync_error
      : null,
  };
}

export async function refreshMalStatus(userId, { silent = false } = {}) {
  if (!userId || !isMalSupported()) {
    updateMalState({ ...initialState(), loaded: true });
    return getMalState();
  }
  if (!silent) {
    updateMalState({
      phase: malState.phase === 'syncing' ? 'syncing' : 'checking',
      error: '',
    });
  }
  try {
    const data = await requestMal('/api/mal/status', { method: 'GET', timeoutMs: 15000 });
    const status = normalizeStatus(data);
    updateMalState({
      ...status,
      loaded: true,
      phase: malState.phase === 'syncing' ? 'syncing' : 'idle',
      error: '',
    });
  } catch (error) {
    updateMalState({
      loaded: true,
      phase: malState.phase === 'syncing' ? 'syncing' : 'error',
      connected: (error?.code === 'unauthorized' || error?.code === 'not_configured')
        ? false
        : malState.connected,
      configured: error?.code === 'not_configured' ? false : malState.configured,
      error: error?.message || 'Gagal memeriksa koneksi MyAnimeList.',
    });
  }
  return getMalState();
}

export async function startMalConnect(userId) {
  if (!isMalSupported()) {
    throw new MalApiError('Integrasi MyAnimeList belum tersedia di versi aplikasi ini.', 'unsupported');
  }
  if (!userId) {
    throw new MalApiError('Silakan masuk terlebih dahulu.', 'unauthorized');
  }
  updateMalState({ phase: 'checking', error: '' });
  try {
    const data = await requestMal('/api/mal/connect', { method: 'POST', timeoutMs: 15000 });
    const systemBrowser = malUsesSystemBrowser();
    const rawUrl = systemBrowser ? data.start_url : data.authorize_url;
    const rawString = typeof rawUrl === 'string' ? rawUrl : '';
    let parsed = null;
    try {
      parsed = new URL(rawString);
    } catch {
      parsed = null;
    }
    const valid = systemBrowser
      ? Boolean(parsed)
        && parsed.protocol === 'https:'
        && (parsed.hostname === 'toonamora.my.id' || parsed.hostname === 'www.toonamora.my.id')
        && parsed.pathname === '/oauth/mal/start'
      : Boolean(parsed)
        && parsed.protocol === 'https:'
        && parsed.hostname === 'myanimelist.net';
    if (!valid) {
      throw new MalApiError('Alamat koneksi MyAnimeList tidak valid.', 'invalid_request');
    }
    updateMalState({ phase: 'idle' });
    return parsed.href;
  } catch (error) {
    updateMalState({ phase: 'error', error: error?.message || 'Gagal memulai koneksi MyAnimeList.' });
    throw error;
  }
}

export async function disconnectMal(userId) {
  if (!isMalSupported()) {
    throw new MalApiError('Integrasi MyAnimeList belum tersedia di versi aplikasi ini.', 'unsupported');
  }
  updateMalState({ phase: 'checking', error: '' });
  try {
    await requestMal('/api/mal/disconnect', { method: 'POST', timeoutMs: 15000 });
    clearMalSyncMap(userId);
    updateMalState({
      ...initialState(),
      loaded: true,
      configured: true,
      phase: 'idle',
      error: '',
    });
  } catch (error) {
    updateMalState({ phase: 'error', error: error?.message || 'Gagal memutuskan MyAnimeList.' });
    throw error;
  }
}

let activeSync = null;

export async function refreshMalItems(userId) {
  if (!userId || !isMalSupported()) return [];
  try {
    const data = await requestMal('/api/mal/items', { method: 'GET', timeoutMs: 15000 });
    const items = Array.isArray(data.items) ? data.items : [];
    updateMalState({ items, itemsLoaded: true });
    return items;
  } catch {
    updateMalState({ itemsLoaded: true });
    return malState.items;
  }
}

export async function saveMalMapping(userId, slug, malId) {
  if (!userId || !isMalSupported()) {
    throw new MalApiError('Integrasi MyAnimeList belum tersedia di versi aplikasi ini.', 'unsupported');
  }
  const data = await requestMal('/api/mal/mapping', {
    method: 'POST',
    body: { slug, mal_id: malId },
    timeoutMs: 30000,
  });
  await refreshMalItems(userId);
  return data;
}

export async function fetchMalRating(userId, slug) {
  if (!userId || !slug || !isMalSupported()) return null;
  const data = await requestMal(`/api/mal/rating?slug=${encodeURIComponent(slug)}`, {
    method: 'GET',
    timeoutMs: 20000,
  });
  const score = Number(data?.score);
  const malId = Number(data?.mal_id);
  return {
    mapped: Boolean(data?.mapped),
    malId: Number.isFinite(malId) && malId > 0 ? malId : 0,
    score: Number.isFinite(score) ? Math.max(0, Math.min(10, Math.floor(score))) : 0,
    status: typeof data?.status === 'string' ? data.status : '',
  };
}

export async function setMalRating(userId, slug, score) {
  if (!userId || !isMalSupported()) {
    throw new MalApiError('Integrasi MyAnimeList belum tersedia di versi aplikasi ini.', 'unsupported');
  }
  const data = await requestMal('/api/mal/rating', {
    method: 'POST',
    body: { slug, score },
    timeoutMs: 30000,
  });
  const saved = Number(data?.score);
  const malId = Number(data?.mal_id);
  return {
    mapped: data?.mapped !== false,
    malId: Number.isFinite(malId) && malId > 0 ? malId : 0,
    score: Number.isFinite(saved) ? Math.max(0, Math.min(10, Math.floor(saved))) : 0,
    status: typeof data?.status === 'string' ? data.status : '',
  };
}

export async function syncMalNow(userId, { forceAll = false } = {}) {
  if (!userId || !isMalSupported()) return null;
  if (activeSync) return activeSync;

  const force = forceAll;

  const task = (async () => {
    const items = unsyncedItems(userId, forceAll);
    if (items.length === 0) {
      const result = {
        synced: 0,
        imported: 0,
        skipped: 0,
        failed: 0,
        total: 0,
        empty: true,
        at: Date.now(),
      };
      if (malState.connected && (forceAll || !malState.lastResult)) {
        updateMalState({ lastResult: result, error: '' });
      } else if (malState.connected) {
        updateMalState({ error: '' });
      }
      return result;
    }

    updateMalState({ phase: 'syncing', error: '' });
    let totalSynced = 0;
    let totalImported = 0;
    let totalSkipped = 0;
    let totalFailed = 0;
    let lastData = null;
    const importedEntries = [];

    try {
      for (let offset = 0; offset < items.length; offset += BATCH_SIZE) {
        const batch = items.slice(offset, offset + BATCH_SIZE);
        const data = await requestMal('/api/mal/sync', {
          method: 'POST',
          body: { items: batch, force },
          timeoutMs: 45000,
        });
        lastData = data;
        const results = Array.isArray(data.results) ? data.results : [];
        const bySlug = new Map();
        for (const result of results) {
          if (result && typeof result.slug === 'string') {
            bySlug.set(result.slug, result);
          }
        }
        const syncedMap = readSyncedMap(userId);
        for (const item of batch) {
          const result = bySlug.get(item.slug);
          if (!result || result.status === 'failed') continue;
          const previous = syncedMap[item.slug] || { progress: 0, bookmarked: false };
          let progress = Math.max(previous.progress, item.max_read || 0);
          if (result.status === 'imported') {
            const importedProgress = Number(result.imported_progress);
            if (Number.isFinite(importedProgress) && importedProgress >= 1) {
              progress = Math.max(progress, Math.floor(importedProgress));
            }
            importedEntries.push(result);
          }
          const bookmarked = previous.bookmarked || Boolean(item.bookmarked);
          if (progress >= 1 || bookmarked) {
            syncedMap[item.slug] = { progress, bookmarked };
          }
        }
        writeSyncedMap(userId, syncedMap);
        totalSynced += Number(data.synced) || 0;
        totalImported += Number(data.imported) || 0;
        totalSkipped += Number(data.skipped) || 0;
        totalFailed += Number(data.failed) || 0;
      }

      applyImportedEntries(importedEntries, userId);

      const result = {
        synced: totalSynced,
        imported: totalImported,
        skipped: totalSkipped,
        failed: totalFailed,
        total: items.length,
        empty: false,
        at: Date.now(),
      };
      const rawLastSync = Number(lastData?.last_sync_at);
      updateMalState({
        phase: 'idle',
        connected: true,
        needsReauth: false,
        lastSyncAt: Number.isFinite(rawLastSync) && rawLastSync > 0
          ? rawLastSync * 1000
          : Date.now(),
        lastSyncError: typeof lastData?.last_sync_error === 'string' && lastData.last_sync_error
          ? lastData.last_sync_error
          : null,
        lastResult: result,
        error: '',
      });
      await refreshMalItems(userId);
      return result;
    } catch (error) {
      if (error?.code === 'reauth_required') {
        clearMalSyncMap(userId);
        updateMalState({
          phase: 'error',
          connected: false,
          needsReauth: true,
          error: error.message,
        });
      } else if (error?.code === 'not_connected') {
        updateMalState({ phase: 'error', connected: false, error: error.message });
      } else {
        updateMalState({ phase: 'error', error: error.message });
      }
      throw error;
    }
  })();

  activeSync = task;
  try {
    return await task;
  } finally {
    activeSync = null;
  }
}

export async function importMalList(userId) {
  if (!userId || !isMalSupported()) {
    throw new MalApiError('Integrasi MyAnimeList belum tersedia di versi aplikasi ini.', 'unsupported');
  }
  if (activeSync) return activeSync;
  const task = (async () => {
    updateMalState({ phase: 'syncing', error: '' });
    let offset = 0;
    let importedCount = 0;
    let unmatchedCount = 0;
    let ambiguousCount = 0;
    const importedEntries = [];
    const unmatched = [];
    const ambiguous = [];
    let lastData = null;
    try {
      for (let page = 0; page < 50; page += 1) {
        const data = await requestMal('/api/mal/import', {
          method: 'POST',
          body: { offset, limit: 100 },
          timeoutMs: 60000,
        });
        lastData = data;
        importedCount += Number(data.imported_count) || 0;
        unmatchedCount += Number(data.unmatched_count) || 0;
        ambiguousCount += Number(data.ambiguous_count) || 0;
        if (Array.isArray(data.imported)) importedEntries.push(...data.imported);
        if (Array.isArray(data.unmatched)) unmatched.push(...data.unmatched);
        if (Array.isArray(data.ambiguous)) ambiguous.push(...data.ambiguous);
        const nextOffset = Number(data.next_offset);
        if (!data.has_more || !Number.isFinite(nextOffset) || nextOffset <= offset) break;
        offset = nextOffset;
      }
      applyImportedEntries(importedEntries, userId);
      const rawLastSync = Number(lastData?.last_sync_at);
      const result = {
        imported: importedCount,
        unmatched: unmatchedCount,
        ambiguous: ambiguousCount,
        total: importedCount + unmatchedCount + ambiguousCount,
        unmatchedItems: unmatched,
        ambiguousItems: ambiguous,
        at: Date.now(),
      };
      updateMalState({
        phase: 'idle',
        connected: true,
        needsReauth: false,
        lastSyncAt: Number.isFinite(rawLastSync) && rawLastSync > 0
          ? rawLastSync * 1000
          : Date.now(),
        lastSyncError: typeof lastData?.last_sync_error === 'string' && lastData.last_sync_error
          ? lastData.last_sync_error
          : null,
        lastImportResult: result,
        error: '',
      });
      await refreshMalItems(userId);
      return result;
    } catch (error) {
      if (error?.code === 'reauth_required') {
        updateMalState({
          phase: 'error',
          connected: false,
          needsReauth: true,
          error: error.message,
        });
      } else if (error?.code === 'not_connected') {
        updateMalState({ phase: 'error', connected: false, error: error.message });
      } else {
        updateMalState({ phase: 'error', error: error.message });
      }
      throw error;
    }
  })();
  activeSync = task;
  try {
    return await task;
  } finally {
    activeSync = null;
  }
}

let autoUserId = null;
let autoTimer = null;
let autoGeneration = 0;
let autoListeners = null;
let lastAutoAttemptAt = 0;

function scheduleAutoSync(delay = AUTO_SYNC_DEBOUNCE_MS) {
  if (isIncognito() || !autoUserId || !isMalSupported() || !malState.connected || malState.needsReauth) {
    return;
  }
  clearTimeout(autoTimer);
  autoTimer = setTimeout(async () => {
    const userId = autoUserId;
    if (isIncognito() || !userId || !malState.connected || malState.needsReauth) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (malState.phase === 'error' && Date.now() - lastAutoAttemptAt < AUTO_RETRY_COOLDOWN_MS) {
      return;
    }
    if (unsyncedItems(userId, false).length === 0) return;
    lastAutoAttemptAt = Date.now();
    try {
      await syncMalNow(userId, { forceAll: false });
    } catch {
      // Status error sudah ditampilkan lewat state MAL.
    }
  }, delay);
}

export function stopMalAutoSync() {
  autoGeneration += 1;
  clearTimeout(autoTimer);
  autoTimer = null;
  autoUserId = null;
  if (autoListeners) {
    const { onRead, onOnline, onVisibility, onFocus, onSyncApplied, onIncognito } = autoListeners;
    window.removeEventListener('toonamora:read-chapters', onRead);
    window.removeEventListener('toonamora:sync-applied', onSyncApplied);
    window.removeEventListener('toonamora:incognito', onIncognito);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('focus', onFocus);
    document.removeEventListener('visibilitychange', onVisibility);
    autoListeners = null;
  }
  if (isMalSupported()) {
    updateMalState({ ...initialState(), loaded: false });
  } else {
    updateMalState({ ...initialState(), supported: false, loaded: true });
  }
}

export function startMalAutoSync(userId) {
  stopMalAutoSync();
  if (!userId || !isMalSupported()) {
    return () => {};
  }
  const generation = autoGeneration;
  autoUserId = userId;

  // Baru kembali dari callback OAuth: paksa snapshot penuh pada sync pertama.
  try {
    const params = new URLSearchParams(window.location.search);
    const accountTab = window.location.pathname === '/akun'
      || (window.location.pathname === '/pengaturan' && params.get('section') === 'akun');
    if (accountTab && params.get('mal') === 'connected') {
      clearMalSyncMap(userId);
    }
  } catch {
    // abaikan
  }

  const onRead = () => scheduleAutoSync(AUTO_SYNC_DEBOUNCE_MS);
  const onSyncApplied = () => scheduleAutoSync(AUTO_SYNC_DEBOUNCE_MS);
  const onIncognito = () => {
    if (!isIncognito()) return;
    clearTimeout(autoTimer);
    autoTimer = null;
  };
  const onOnline = () => {
    refreshMalStatus(userId, { silent: true }).then(() => scheduleAutoSync(800));
  };
  let lastResumeAt = 0;
  const onResume = () => {
    const now = Date.now();
    if (now - lastResumeAt < 1500) return;
    lastResumeAt = now;
    if (malState.connected) {
      scheduleAutoSync(900);
      return;
    }
    if (!malState.loaded) return;
    refreshMalStatus(userId, { silent: true }).then((state) => {
      if (generation !== autoGeneration || autoUserId !== userId) return;
      if (state?.connected) {
        // OAuth selesai di browser sistem; kirim snapshot penuh sekali.
        clearMalSyncMap(userId);
        scheduleAutoSync(400);
      }
    });
  };
  const onVisibility = () => {
    if (document.visibilityState !== 'visible') return;
    onResume();
  };
  const onFocus = () => onResume();
  const useFocus = isNativeShell() || isDesktopShell();

  autoListeners = { onRead, onOnline, onVisibility, onFocus, onSyncApplied, onIncognito };
  window.addEventListener('toonamora:read-chapters', onRead);
  window.addEventListener('toonamora:sync-applied', onSyncApplied);
  window.addEventListener('toonamora:incognito', onIncognito);
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onVisibility);
  if (useFocus) {
    window.addEventListener('focus', onFocus);
  }

  refreshMalStatus(userId).then(() => {
    if (generation !== autoGeneration || autoUserId !== userId) return;
    if (malState.connected) {
      scheduleAutoSync(600);
    }
  });

  return () => {
    if (autoUserId === userId) {
      stopMalAutoSync();
    }
  };
}
