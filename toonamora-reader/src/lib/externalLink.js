export function externalHttpUrl(raw) {
  if (!raw) return null;
  try {
    const url = new URL(String(raw), window.location.href);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.origin === window.location.origin) return null;
    return url;
  } catch {
    return null;
  }
}

export function openExternally(url) {
  const bridge = window.ToonAmoraNative;
  if (bridge && typeof bridge.openExternal === 'function') {
    try {
      bridge.openExternal(url.href);
      return true;
    } catch {
      return false;
    }
  }
  const invoke = window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    Promise.resolve(invoke('open_external', { url: url.href })).catch(() => {});
    return true;
  }
  return false;
}

export async function openExternallyUrl(raw) {
  if (typeof window === 'undefined') return false;
  const url = externalHttpUrl(raw);
  if (!url) return false;
  const bridge = window.ToonAmoraNative;
  if (bridge && typeof bridge.openExternal === 'function') {
    try {
      bridge.openExternal(url.href);
      return true;
    } catch {
      return false;
    }
  }
  const invoke = window.__TAURI__?.core?.invoke || window.__TAURI_INTERNALS__?.invoke;
  if (typeof invoke === 'function') {
    try {
      await invoke('open_external', { url: url.href });
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
