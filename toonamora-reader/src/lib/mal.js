import { useEffect, useState } from 'react';
import { ensureSupabase, getSupabase } from './supabase';
import { chapterNumberFromUrl } from './format';
import { isDesktopShell, isNativeShell } from './mobileApp';

const READ_KEY = 'toonamora_read_chapters';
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
      const number = Number(value);
      if (slug && Number.isFinite(number) && number >= 1) out[slug] = Math.floor(number);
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

function unsyncedItems(userId, forceAll) {
  const snapshot = readProgressSnapshot();
  const synced = readSyncedMap(userId);
  const items = [];
  for (const [slug, maxRead] of Object.entries(snapshot)) {
    const previous = synced[slug] || 0;
    if (forceAll || maxRead > previous) {
      items.push({ slug, max_read: maxRead });
    }
  }
  return items;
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

export async function syncMalNow(userId, { forceAll = false } = {}) {
  if (!userId || !isMalSupported()) return null;
  if (activeSync) return activeSync;

  const task = (async () => {
    const items = unsyncedItems(userId, forceAll);
    if (items.length === 0) {
      const result = {
        synced: 0,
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
    let totalSkipped = 0;
    let totalFailed = 0;
    let lastData = null;

    try {
      for (let offset = 0; offset < items.length; offset += BATCH_SIZE) {
        const batch = items.slice(offset, offset + BATCH_SIZE);
        const data = await requestMal('/api/mal/sync', {
          method: 'POST',
          body: { items: batch },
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
          if (result && result.status !== 'failed') {
            syncedMap[item.slug] = Math.max(syncedMap[item.slug] || 0, item.max_read);
          }
        }
        writeSyncedMap(userId, syncedMap);
        totalSynced += Number(data.synced) || 0;
        totalSkipped += Number(data.skipped) || 0;
        totalFailed += Number(data.failed) || 0;
      }

      const result = {
        synced: totalSynced,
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

let autoUserId = null;
let autoTimer = null;
let autoGeneration = 0;
let autoListeners = null;
let lastAutoAttemptAt = 0;

function scheduleAutoSync(delay = AUTO_SYNC_DEBOUNCE_MS) {
  if (!autoUserId || !isMalSupported() || !malState.connected || malState.needsReauth) {
    return;
  }
  clearTimeout(autoTimer);
  autoTimer = setTimeout(async () => {
    const userId = autoUserId;
    if (!userId || !malState.connected || malState.needsReauth) return;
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
    const { onRead, onOnline, onVisibility, onFocus, onSyncApplied } = autoListeners;
    window.removeEventListener('toonamora:read-chapters', onRead);
    window.removeEventListener('toonamora:sync-applied', onSyncApplied);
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

  autoListeners = { onRead, onOnline, onVisibility, onFocus, onSyncApplied };
  window.addEventListener('toonamora:read-chapters', onRead);
  window.addEventListener('toonamora:sync-applied', onSyncApplied);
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
