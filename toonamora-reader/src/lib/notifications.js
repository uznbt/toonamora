import { useEffect, useState } from 'react';

const NOTIFICATIONS_KEY = 'toonamora_notifications_v1';
const NOTIFICATIONS_EVENT = 'toonamora:notifications';
const MAX_NOTIFICATIONS = 150;

export const NOTIFICATION_CATEGORIES = ['komik', 'komunitas', 'akun'];

export const NOTIFICATION_TABS = [
  { key: 'all', label: 'Semua' },
  { key: 'komik', label: 'Komik' },
  { key: 'komunitas', label: 'Komunitas' },
  { key: 'akun', label: 'Akun' },
];

export const NOTIFICATION_TYPE_LABELS = {
  chapter: 'Chapter baru',
  newSeries: 'Judul baru',
  release: 'Rilis aplikasi',
  reminder: 'Pengingat',
  info: 'Info',
};

function normalizeNotification(input) {
  if (!input || typeof input !== 'object') return null;
  const title = String(input.title || '').trim();
  if (!title) return null;

  const category = NOTIFICATION_CATEGORIES.includes(input.category)
    ? input.category
    : 'akun';
  const createdAt = Number(input.createdAt) || Date.now();
  const type = String(input.type || 'info').trim().slice(0, 40) || 'info';
  const id = String(
    input.id || `${type}:${createdAt}:${Math.random().toString(36).slice(2, 8)}`,
  ).slice(0, 200);
  const url = typeof input.url === 'string' && input.url.startsWith('/')
    ? input.url.slice(0, 300)
    : '';
  const read = Boolean(input.read);

  return {
    id,
    category,
    type,
    title: title.slice(0, 160),
    body: String(input.body || '').trim().slice(0, 300),
    url,
    createdAt,
    read,
    readAt: read ? Number(input.readAt) || createdAt : null,
  };
}

export function readNotifications() {
  try {
    const parsed = JSON.parse(localStorage.getItem(NOTIFICATIONS_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    const seen = new Set();
    const items = [];
    for (const raw of parsed) {
      const item = normalizeNotification(raw);
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    return items
      .sort((left, right) => right.createdAt - left.createdAt)
      .slice(0, MAX_NOTIFICATIONS);
  } catch {
    return [];
  }
}

function writeNotifications(items) {
  try {
    localStorage.setItem(NOTIFICATIONS_KEY, JSON.stringify(items));
  } catch {
    /* localStorage can be unavailable; the in-memory event still fires */
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(NOTIFICATIONS_EVENT));
  }
}

export function addNotification(input) {
  return addNotifications([input])[0] || null;
}

export function addNotifications(inputs) {
  const list = Array.isArray(inputs) ? inputs : [inputs];
  const existing = readNotifications();
  const seen = new Set(existing.map((item) => item.id));
  const fresh = [];
  for (const input of list) {
    const item = normalizeNotification(input);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    fresh.push(item);
  }
  if (!fresh.length) return [];
  writeNotifications([...fresh, ...existing].slice(0, MAX_NOTIFICATIONS));
  return fresh;
}

export function markNotificationRead(id) {
  const items = readNotifications();
  let changed = false;
  const next = items.map((item) => {
    if (item.id !== id || item.read) return item;
    changed = true;
    return { ...item, read: true, readAt: Date.now() };
  });
  if (changed) writeNotifications(next);
}

export function markAllNotificationsRead() {
  const items = readNotifications();
  const now = Date.now();
  let changed = false;
  const next = items.map((item) => {
    if (item.read) return item;
    changed = true;
    return { ...item, read: true, readAt: now };
  });
  if (changed) writeNotifications(next);
}

export function removeNotification(id) {
  const items = readNotifications();
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return;
  writeNotifications(next);
}

export function clearNotifications() {
  if (!readNotifications().length) return;
  writeNotifications([]);
}

export function unreadNotificationCount(items = readNotifications()) {
  return items.reduce((count, item) => count + (item.read ? 0 : 1), 0);
}

function subscribeNotifications(handler) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event) => {
    if (event.key === NOTIFICATIONS_KEY) handler();
  };
  window.addEventListener(NOTIFICATIONS_EVENT, handler);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(NOTIFICATIONS_EVENT, handler);
    window.removeEventListener('storage', onStorage);
  };
}

export function useNotifications() {
  const [items, setItems] = useState(() => readNotifications());
  useEffect(() => {
    const refresh = () => setItems(readNotifications());
    refresh();
    return subscribeNotifications(refresh);
  }, []);
  return items;
}

export function useUnreadNotificationCount() {
  const items = useNotifications();
  return unreadNotificationCount(items);
}
