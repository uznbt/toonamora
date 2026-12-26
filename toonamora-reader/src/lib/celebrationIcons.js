import schedule from '../shared/celebration-schedule.json';

/**
 * Shared celebration calendar. The same JSON is packaged as an Android asset
 * and parsed by Kotlin, so JS, Kotlin, and the desktop bridge always agree on
 * which icon belongs to a given local date.
 *
 * When windows overlap, the highest-priority celebration wins; a later start
 * date only breaks ties between windows with the same priority.
 */

const DAY_MS = 86_400_000;
const ANNUAL = schedule.annual || [];
const DATED = schedule.dated || [];
const THEME_IDS = new Set((schedule.themes || []).map((item) => item.id));
const THEME_PRIORITY = new Map((schedule.themes || []).map((item) => [item.id, item.priority || 0]));
const DEFAULT_THEME = THEME_IDS.has(schedule.defaultTheme) ? schedule.defaultTheme : 'default';

if (!THEME_IDS.has(DEFAULT_THEME)) THEME_IDS.add(DEFAULT_THEME);

function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

function parseMonthDay(raw) {
  const match = /^(\d{2})-(\d{2})$/.exec(String(raw || ''));
  if (!match) return null;
  const month = Number(match[1]);
  const day = Number(match[2]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return [month, day];
}

function parseIsoDay(raw) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(raw || ''));
  if (!match) return null;
  return daysFromCivil(Number(match[1]), Number(match[2]), Number(match[3]));
}

function themeOrNull(raw) {
  return THEME_IDS.has(raw) ? raw : null;
}

const datedWindows = DATED.map((window) => {
  const theme = themeOrNull(window.theme);
  const start = parseIsoDay(window.start);
  const end = parseIsoDay(window.end);
  if (!theme || start == null || end == null || end < start) return null;
  return { theme, start, end, priority: THEME_PRIORITY.get(theme) || 0 };
}).filter(Boolean);

const annualWindows = ANNUAL.map((window) => {
  const theme = themeOrNull(window.theme);
  const start = parseMonthDay(window.start);
  const end = parseMonthDay(window.end);
  if (!theme || !start || !end) return null;
  return {
    theme,
    startMonth: start[0],
    startDay: start[1],
    endMonth: end[0],
    endDay: end[1],
    wraps: start[0] * 100 + start[1] > end[0] * 100 + end[1],
    priority: THEME_PRIORITY.get(theme) || 0,
  };
}).filter(Boolean);

function considerCandidate(best, theme, start, day, end, priority) {
  if (day < start || day > end) return best;
  if (priority > best.priority || (priority === best.priority && start > best.start)) {
    return { theme, start, priority };
  }
  return best;
}

function resolveThemeDay(year, month, day) {
  const target = daysFromCivil(year, month, day);
  let best = { theme: DEFAULT_THEME, start: -Infinity, priority: -1 };

  for (const window of datedWindows) {
    best = considerCandidate(
      best,
      window.theme,
      window.start,
      target,
      window.end,
      window.priority,
    );
  }

  for (const window of annualWindows) {
    if (!window.wraps) {
      const start = daysFromCivil(year, window.startMonth, window.startDay);
      const end = daysFromCivil(year, window.endMonth, window.endDay);
      best = considerCandidate(best, window.theme, start, target, end, window.priority);
    } else {
      const startPrev = daysFromCivil(year - 1, window.startMonth, window.startDay);
      const endPrev = daysFromCivil(year, window.endMonth, window.endDay);
      best = considerCandidate(best, window.theme, startPrev, target, endPrev, window.priority);
      const startNext = daysFromCivil(year, window.startMonth, window.startDay);
      const endNext = daysFromCivil(year + 1, window.endMonth, window.endDay);
      best = considerCandidate(best, window.theme, startNext, target, endNext, window.priority);
    }
  }

  return best.theme;
}

export function celebrationThemeForDate(date = new Date()) {
  return resolveThemeDay(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Local midnight of the next day whose icon differs from today's, or null. */
export function nextCelebrationTransition(date = new Date()) {
  const current = celebrationThemeForDate(date);
  const probe = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
  for (let offset = 1; offset <= 800; offset += 1) {
    probe.setDate(probe.getDate() + 1);
    const year = probe.getFullYear();
    const month = probe.getMonth() + 1;
    const day = probe.getDate();
    if (resolveThemeDay(year, month, day) !== current) {
      return new Date(year, month - 1, day, 0, 0, 0, 0);
    }
  }
  return null;
}

export function celebrationThemeName(themeId) {
  const match = (schedule.themes || []).find((item) => item.id === themeId);
  return match?.name || themeId;
}

export function isCelebrationTheme(themeId) {
  return THEME_IDS.has(themeId);
}

export function celebrationIconUrl(themeId, size = 512) {
  const id = THEME_IDS.has(themeId) ? themeId : DEFAULT_THEME;
  return size === 192
    ? `/celebrations/${id}-192.png?v=4`
    : `/celebrations/${id}-512.webp`;
}

export function applyCelebrationFavicon(themeId) {
  if (typeof document === 'undefined') return;
  const href = celebrationIconUrl(themeId, 192);
  const icon = document.getElementById('celebration-favicon')
    || document.querySelector('link[rel="icon"][type="image/png"]');
  const touchIcon = document.getElementById('celebration-touch-icon')
    || document.querySelector('link[rel="apple-touch-icon"]');
  for (const link of [icon, touchIcon]) {
    if (link && link.getAttribute('href') !== href) link.setAttribute('href', href);
  }
}

function desktopInvoke() {
  if (typeof window === 'undefined' || window.ToonAmoraNative) return null;
  const globalInvoke = window.__TAURI__?.core?.invoke;
  if (typeof globalInvoke === 'function') return globalInvoke;
  const internalInvoke = window.__TAURI_INTERNALS__?.invoke;
  return typeof internalInvoke === 'function' ? internalInvoke : null;
}

let pendingDesktopTheme = null;
let activeDesktopInvoke = null;
let lastDesktopTheme = null;

function flushDesktopTheme(invoke) {
  if (activeDesktopInvoke !== null || !pendingDesktopTheme) return;
  const theme = pendingDesktopTheme;
  pendingDesktopTheme = null;
  activeDesktopInvoke = theme;
  Promise.resolve()
    .then(() => invoke('set_celebration_icon', { theme }))
    .then(() => {
      lastDesktopTheme = theme;
    })
    .catch(() => {
      /* Desktop tanpa izin atau build lama tetap memakai ikon jendela saja. */
    })
    .finally(() => {
      if (activeDesktopInvoke === theme) activeDesktopInvoke = null;
      if (pendingDesktopTheme && pendingDesktopTheme !== lastDesktopTheme) {
        flushDesktopTheme(invoke);
      } else if (pendingDesktopTheme === lastDesktopTheme) {
        pendingDesktopTheme = null;
      }
    });
}

function notifyDesktop(themeId) {
  const invoke = desktopInvoke();
  if (!invoke || themeId === lastDesktopTheme) return;
  pendingDesktopTheme = themeId;
  flushDesktopTheme(invoke);
}

function notifyNative(themeId) {
  if (typeof window === 'undefined') return;
  const bridge = window.ToonAmoraNative;
  if (bridge && typeof bridge.syncCelebrationIcon === 'function') {
    try {
      bridge.syncCelebrationIcon();
    } catch {
      /* WebView tanpa bridge tetap berjalan. */
    }
  }
  notifyDesktop(themeId);
}

let activeTheme = celebrationThemeForDate();
let watcherStarted = false;
let timer = null;
const listeners = new Set();

function scheduleNextRefresh() {
  if (!watcherStarted || typeof window === 'undefined') return;
  if (timer) clearTimeout(timer);
  const next = nextCelebrationTransition(new Date());
  if (!next) return;
  const delay = Math.max(1000, Math.min(next.getTime() - Date.now() + 2000, 2_147_483_647));
  timer = setTimeout(() => {
    refreshCelebrationTheme();
  }, delay);
}

function onVisibilityChange() {
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
  refreshCelebrationTheme();
}

export function refreshCelebrationTheme(date = new Date()) {
  const next = celebrationThemeForDate(date);
  if (next !== activeTheme) {
    activeTheme = next;
    for (const listener of listeners) {
      try {
        listener();
      } catch {
        /* Satu listener gagal tidak boleh menghentikan sinkronisasi ikon. */
      }
    }
  }
  applyCelebrationFavicon(activeTheme);
  notifyNative(activeTheme);
  scheduleNextRefresh();
  return activeTheme;
}

export function startCelebrationThemeSync() {
  if (typeof window === 'undefined') return activeTheme;
  if (!watcherStarted) {
    watcherStarted = true;
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onVisibilityChange);
  }
  return refreshCelebrationTheme();
}

export function subscribeCelebrationTheme(listener) {
  listeners.add(listener);
  if (!watcherStarted && typeof window !== 'undefined') startCelebrationThemeSync();
  return () => {
    listeners.delete(listener);
  };
}

export function getCelebrationThemeSnapshot() {
  return activeTheme;
}
