/* global firebase, importScripts */
// Firebase Cloud Messaging service worker for the public ToonAmora website.
// Keep the config in sync with src/lib/webPush.js. Data-only messages arrive
// through onBackgroundMessage and are rendered here so the click target and
// icon stay under our control.

importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: 'AIzaSyBZ688Bmr1oO2JplTqjuQi_hWMAQSPgWPM',
  authDomain: 'toonamora.firebaseapp.com',
  projectId: 'toonamora',
  storageBucket: 'toonamora.firebasestorage.app',
  messagingSenderId: '272430729937',
  appId: '1:272430729937:web:4afe306b60b2ccf17fd3f0',
});

const ICON = '/toonamora-mark-192.png?v=4';

firebase.messaging().onBackgroundMessage((payload) => {
  // Notification payloads are displayed automatically by the compat SDK.
  if (payload?.notification) return;
  const data = payload?.data || {};
  const title = data.title || 'ToonAmora';
  const body = data.body || '';
  if (!data.title && !body) return;
  const url = data.url || '/';
  const tag = data.tag || `toonamora-${data.kind || 'notif'}`;
  self.registration.showNotification(title, {
    body,
    icon: ICON,
    badge: ICON,
    tag,
    data: { url, kind: data.kind || '' },
  });
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let target;
  try {
    target = new URL(data.url || '/', self.location.origin);
  } catch {
    target = new URL('/', self.location.origin);
  }
  if (target.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    });
    for (const client of windows) {
      try {
        await client.focus();
      } catch {
        /* focus can be rejected when the window is minimized */
      }
      try {
        if (typeof client.navigate === 'function') {
          await client.navigate(target.href);
          return;
        }
      } catch {
        /* fall back to opening a new window */
      }
    }
    await self.clients.openWindow(target.href);
  })());
});
