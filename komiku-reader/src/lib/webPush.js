import { isDesktopShell, isNativeShell } from './mobileApp';
import { readNotifyPrefs } from './notifyPrefs';
import { desiredNotificationTopics } from './notificationTopics';

// Public Firebase web app configuration for project `toonamora`. These values
// are designed to ship in client code; access is governed by Firebase rules.
const FIREBASE_WEB_CONFIG = {
  apiKey: 'AIzaSyBZ688Bmr1oO2JplTqjuQi_hWMAQSPgWPM',
  authDomain: 'toonamora.firebaseapp.com',
  projectId: 'toonamora',
  storageBucket: 'toonamora.firebasestorage.app',
  messagingSenderId: '272430729937',
  appId: '1:272430729937:web:4afe306b60b2ccf17fd3f0',
};

const FIREBASE_APP_NAME = 'toonamora-web-push';
const SERVICE_WORKER_URL = '/firebase-messaging-sw.js';
const FID_KEY = 'toonamora_web_push_fid_v1';
const ENABLED_KEY = 'toonamora_web_push_enabled_v1';
const NOTIFICATION_ICON = '/toonamora-mark-192.png';

const rawVapidKey = import.meta.env.VITE_FIREBASE_VAPID_KEY;
const vapidKey = typeof rawVapidKey === 'string' ? rawVapidKey.trim() : '';

let firebaseSetupPromise = null;
let firebaseContext = null;
let registerCalled = false;
let registering = false;
let pendingFidWaiter = null;
let currentFid = readStoredFid();
let syncQueue = Promise.resolve();
let uploadQueue = Promise.resolve();

function notificationPermission() {
  try {
    return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  } catch {
    return 'unsupported';
  }
}

function readStoredFid() {
  try {
    return String(localStorage.getItem(FID_KEY) || '').trim();
  } catch {
    return '';
  }
}

function writeStoredFid(fid) {
  try {
    if (fid) localStorage.setItem(FID_KEY, fid);
    else localStorage.removeItem(FID_KEY);
  } catch {
    /* storage can be unavailable */
  }
}

function readEnabledPref() {
  try {
    const value = localStorage.getItem(ENABLED_KEY);
    if (value === 'true') return true;
    if (value === 'false') return false;
  } catch {
    /* storage can be unavailable */
  }
  return null;
}

function writeEnabledPref(enabled) {
  try {
    localStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    /* storage can be unavailable */
  }
}

function emitStatus() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('toonamora:webpush'));
  }
}

export function isWebPushSupported() {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isNativeShell() || isDesktopShell()) return false;
  return 'serviceWorker' in navigator
    && 'PushManager' in window
    && typeof Notification !== 'undefined'
    && window.isSecureContext !== false;
}

export function isWebPushConfigured() {
  return Boolean(vapidKey) && !/YOUR_|example|placeholder/i.test(vapidKey);
}

export function getWebPushStatus() {
  const supported = isWebPushSupported();
  const configured = isWebPushConfigured();
  const permission = notificationPermission();
  const enabled = readEnabledPref();
  const allowed = enabled !== false;
  const fid = currentFid || readStoredFid();
  const active = supported && configured && permission === 'granted' && allowed && Boolean(fid);
  const wanted = supported && configured && permission === 'granted' && allowed;
  return {
    supported,
    configured,
    permission,
    enabled,
    hasFid: Boolean(fid),
    active,
    wanted,
  };
}

async function postPushApi(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(data?.error || `Server push gagal (${response.status})`);
  }
  return data;
}

async function uploadTopics(fid, prefs = readNotifyPrefs()) {
  if (!fid) return { topics: [] };
  if (readEnabledPref() === false || notificationPermission() !== 'granted') {
    await postPushApi('/api/push/unregister', { fid });
    return { topics: [] };
  }
  const topics = desiredNotificationTopics(prefs);
  await postPushApi('/api/push/register', { fid, topics });
  return { topics };
}

function enqueueUpload(fid, prefs = readNotifyPrefs()) {
  const run = uploadQueue.then(
    () => uploadTopics(fid, prefs),
    () => uploadTopics(fid, prefs),
  );
  uploadQueue = run.catch(() => {});
  return run;
}

function waitForRegistrationFid(timeoutMs = 20000) {
  let timer = 0;
  let resolveWaiter = () => {};
  let rejectWaiter = () => {};
  const promise = new Promise((resolve, reject) => {
    resolveWaiter = resolve;
    rejectWaiter = reject;
    timer = setTimeout(() => {
      if (pendingFidWaiter === waiter) pendingFidWaiter = null;
      reject(new Error('Firebase tidak mengembalikan ID instalasi.'));
    }, timeoutMs);
  });
  const waiter = {
    promise,
    resolve(fid) {
      window.clearTimeout(timer);
      if (pendingFidWaiter === waiter) pendingFidWaiter = null;
      resolveWaiter(fid);
    },
    cancel() {
      window.clearTimeout(timer);
      if (pendingFidWaiter === waiter) pendingFidWaiter = null;
      resolveWaiter('');
    },
  };
  pendingFidWaiter = waiter;
  return waiter;
}

function withTimeout(promise, ms, message) {
  let timer = 0;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function showForegroundNotification(payload) {
  if (notificationPermission() !== 'granted') return;
  const data = payload?.data || {};
  const notification = payload?.notification || {};
  const title = data.title || notification.title || 'ToonAmora';
  const body = data.body || notification.body || '';
  const url = data.url || '/';
  const tag = data.tag || `toonamora-${data.kind || 'notif'}`;
  try {
    const registration = await navigator.serviceWorker.ready;
    await registration.showNotification(title, {
      body,
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
      tag,
      data: { url },
    });
  } catch (error) {
    console.warn('Gagal menampilkan notifikasi web:', error);
  }
}

function applyRegisteredFid(fid) {
  const previous = currentFid || readStoredFid();
  currentFid = fid;
  writeStoredFid(fid);
  if (previous && previous !== fid) {
    void postPushApi('/api/push/unregister', { fid: previous }).catch((error) => {
      console.warn('Gagal menghapus ID web push lama:', error);
    });
  }
}

function handleRegistered(fid) {
  const clean = typeof fid === 'string' ? fid.trim() : '';
  if (!clean) return;
  pendingFidWaiter?.resolve(clean);
  if (readEnabledPref() === false) {
    void postPushApi('/api/push/unregister', { fid: clean }).catch(() => {});
    return;
  }
  applyRegisteredFid(clean);
  emitStatus();
  if (registering) return;
  void enqueueUpload(clean).catch((error) => {
    console.warn('Gagal mengirim topik web push:', error);
  });
}

function handleUnregistered(fid) {
  const clean = typeof fid === 'string' ? fid.trim() : '';
  const stored = currentFid || readStoredFid();
  if (!clean || clean === stored) {
    currentFid = '';
    writeStoredFid('');
  }
  registerCalled = false;
  emitStatus();
  if (clean) {
    void postPushApi('/api/push/unregister', { fid: clean }).catch((error) => {
      console.warn('Gagal menghapus langganan web push:', error);
    });
  }
  if (readEnabledPref() !== false && notificationPermission() === 'granted') {
    void syncWebPush().catch((error) => {
      console.warn('Gagal mendaftarkan ulang web push:', error);
    });
  }
}

async function setupFirebase() {
  if (firebaseContext) return firebaseContext;
  if (!firebaseSetupPromise) {
    firebaseSetupPromise = (async () => {
      const [appModule, messagingModule] = await Promise.all([
        import('firebase/app'),
        import('firebase/messaging'),
      ]);
      if (!(await messagingModule.isSupported())) {
        throw new Error('Browser tidak mendukung Firebase Messaging');
      }
      const app = appModule.getApps().find((item) => item.name === FIREBASE_APP_NAME)
        || appModule.initializeApp(FIREBASE_WEB_CONFIG, FIREBASE_APP_NAME);
      const registration = await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
        scope: '/',
      });
      await withTimeout(
        navigator.serviceWorker.ready,
        20000,
        'Service worker notifikasi belum aktif.',
      );
      const messaging = messagingModule.getMessaging(app);
      messagingModule.onRegistered(messaging, handleRegistered);
      messagingModule.onUnregistered(messaging, handleUnregistered);
      messagingModule.onMessage(messaging, (payload) => {
        void showForegroundNotification(payload);
      });
      firebaseContext = { app, messaging, messagingModule, registration };
      return firebaseContext;
    })().catch((error) => {
      firebaseSetupPromise = null;
      throw error;
    });
  }
  return firebaseSetupPromise;
}

async function runSync(prefs = readNotifyPrefs()) {
  if (!isWebPushSupported()) return { ok: false, reason: 'unsupported' };
  if (!isWebPushConfigured()) return { ok: false, reason: 'unconfigured' };
  const permission = notificationPermission();
  if (permission !== 'granted') {
    const stored = currentFid || readStoredFid();
    if (stored) {
      currentFid = '';
      writeStoredFid('');
      registerCalled = false;
      emitStatus();
      try {
        await postPushApi('/api/push/unregister', { fid: stored });
      } catch (error) {
        console.warn('Gagal menghapus web push setelah izin dicabut:', error);
      }
    }
    return { ok: false, reason: permission === 'denied' ? 'denied' : 'permission' };
  }
  if (readEnabledPref() === false) {
    return { ok: false, reason: 'disabled' };
  }
  if (readEnabledPref() === null) writeEnabledPref(true);

  const context = await setupFirebase();
  if (!registerCalled) {
    registering = true;
    const waiter = waitForRegistrationFid();
    try {
      await context.messagingModule.register(context.messaging, {
        vapidKey,
        serviceWorkerRegistration: context.registration,
      });
      registerCalled = true;
      const fid = await waiter.promise;
      if (fid) currentFid = fid;
    } catch (error) {
      registerCalled = false;
      waiter.cancel();
      throw error;
    } finally {
      registering = false;
    }
  }
  if (!currentFid) currentFid = readStoredFid();
  if (!currentFid) {
    throw new Error('Firebase tidak mengembalikan ID instalasi.');
  }
  const result = await enqueueUpload(currentFid, prefs);
  emitStatus();
  return { ok: true, ...result };
}

/** Register or refresh the browser subscription and topic list. */
export function syncWebPush(prefs = readNotifyPrefs()) {
  const run = syncQueue.then(
    () => runSync(prefs),
    () => runSync(prefs),
  );
  syncQueue = run.catch(() => {});
  return run;
}

/**
 * Must be called directly from a user gesture: the permission prompt has to
 * happen before any other await so the browser keeps the activation.
 */
export async function enableWebPush(prefs = readNotifyPrefs()) {
  if (!isWebPushSupported()) return { ok: false, reason: 'unsupported' };
  if (!isWebPushConfigured()) return { ok: false, reason: 'unconfigured' };
  let permission = notificationPermission();
  if (permission === 'default') {
    try {
      permission = await Notification.requestPermission();
    } catch {
      permission = 'denied';
    }
  }
  if (permission !== 'granted') {
    emitStatus();
    return { ok: false, reason: permission === 'denied' ? 'denied' : 'permission' };
  }
  writeEnabledPref(true);
  emitStatus();
  try {
    const result = await syncWebPush(prefs);
    const status = getWebPushStatus();
    if (!status.active) {
      return { ok: false, reason: result?.reason || 'incomplete' };
    }
    return { ok: true, status };
  } catch (error) {
    return {
      ok: false,
      reason: 'error',
      message: error?.message || 'Gagal mengaktifkan notifikasi latar belakang.',
    };
  }
}

/** Turn background push off and remove the server-side subscription. */
export async function disableWebPush() {
  writeEnabledPref(false);
  const fid = currentFid || readStoredFid();
  currentFid = '';
  writeStoredFid('');
  registerCalled = false;
  emitStatus();
  if (fid) {
    try {
      await postPushApi('/api/push/unregister', { fid });
    } catch (error) {
      console.warn('Gagal menghapus langganan web push:', error);
    }
  }
  if (firebaseContext) {
    try {
      await firebaseContext.messagingModule.unregister(firebaseContext.messaging);
    } catch (error) {
      console.warn('Gagal membatalkan registrasi web push:', error);
    }
  }
  emitStatus();
  return { ok: true };
}

/** Show a test notification through the service worker path. */
export async function showWebPushTest() {
  if (!isWebPushSupported() || notificationPermission() !== 'granted') return false;
  try {
    const registration = await withTimeout(
      navigator.serviceWorker.ready,
      10000,
      'Service worker notifikasi belum aktif.',
    );
    await registration.showNotification('Notifikasi ToonAmora aktif', {
      body: 'Kabar chapter dan rilis baru akan muncul seperti ini.',
      icon: NOTIFICATION_ICON,
      badge: NOTIFICATION_ICON,
      tag: 'toonamora-test',
      data: { url: '/?mobile_view=settings' },
    });
    return true;
  } catch (error) {
    console.warn('Gagal menampilkan tes notifikasi web:', error);
    return false;
  }
}
