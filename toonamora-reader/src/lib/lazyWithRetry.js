import { lazy } from 'react';

const RELOAD_KEY = 'toonamora_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15000;

function isChunkLoadError(error) {
  const message = String(error?.message || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk|ChunkLoadError/i.test(message);
}

// Setelah deploy, tab lama masih memegang nama chunk lama yang sudah 404.
// Muat ulang sekali supaya tab mengambil index.html dan chunk terbaru.
export function lazyWithRetry(loader, name = 'page') {
  return lazy(async () => {
    try {
      return await loader();
    } catch (error) {
      if (!isChunkLoadError(error)) throw error;
      let canReload = true;
      try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
        if (Date.now() - last < RELOAD_COOLDOWN_MS) canReload = false;
        else sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
      } catch {
        /* sessionStorage bisa diblokir; tetap coba muat ulang sekali. */
      }
      if (!canReload) {
        error.chunkName = name;
        throw error;
      }
      window.location.reload();
      return new Promise(() => {});
    }
  });
}
