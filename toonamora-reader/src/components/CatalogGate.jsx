import { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import BrandMark from './BrandMark';

const PHASE_LABELS = {
  pending: 'Menyiapkan katalog',
  checking: 'Memeriksa katalog',
  fetching_manifest: 'Menghubungi server katalog',
  downloading: 'Mengunduh katalog',
  verifying: 'Memeriksa keutuhan data',
  installing: 'Memasang katalog',
  ready: 'Katalog siap',
  error: 'Unduhan katalog gagal',
};

export default function CatalogGate({ children }) {
  const [status, setStatus] = useState(null);
  const [connectionError, setConnectionError] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [pollKey, setPollKey] = useState(0);
  const readyNotified = useRef(false);
  const nativeReadyCalled = useRef(false);

  const ready = status?.ready === true;
  const checking = status === null && connectionError === null;

  useEffect(() => {
    try {
      if (localStorage.getItem('toonamora-theme') === 'light') {
        document.documentElement.classList.add('light');
      }
    } catch {
      /* localStorage can be unavailable; keep the default theme. */
    }
  }, []);

  // Tahan splash native sampai pengecekan katalog pertama selesai. Kalau
  // katalog sudah terpasang, aplikasi langsung tampil tanpa sempat
  // mem-flash layar "Katalog pertama".
  useEffect(() => {
    if (checking || nativeReadyCalled.current) return;
    const bridge = window.ToonAmoraNative;
    if (!bridge || typeof bridge.ready !== 'function') return;
    nativeReadyCalled.current = true;
    try {
      bridge.ready();
    } catch {
      /* WebView tanpa bridge tetap berjalan. */
    }
  }, [checking]);

  useEffect(() => {
    if (!ready) {
      readyNotified.current = false;
      return;
    }
    if (readyNotified.current) return;
    readyNotified.current = true;
    window.dispatchEvent(new Event('toonamora:catalog-ready'));
  }, [ready]);

  // Endpoint katalog membalas 503 catalog_required saat katalog belum siap.
  // Langsung tampilkan gate dan mulai cek status lagi supaya pengguna tidak
  // melihat pesan error dari tiap halaman.
  useEffect(() => {
    const onCatalogRequired = () => {
      setStatus((current) => {
        if (current === null) return { ready: false, phase: 'pending' };
        if (current.ready === true) return { ...current, ready: false, phase: 'pending' };
        return current;
      });
      setPollKey((value) => value + 1);
    };
    window.addEventListener('toonamora:catalog-required', onCatalogRequired);
    return () => window.removeEventListener('toonamora:catalog-required', onCatalogRequired);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    const tick = async () => {
      try {
        const response = await fetch('/api/catalog/status', { cache: 'no-store' });
        if (!response.ok) throw new Error(`status ${response.status}`);
        const data = await response.json();
        if (cancelled) return;
        setStatus(data);
        setConnectionError(null);
        if (data.ready || data.phase === 'error') return;
        timer = setTimeout(tick, data.phase === 'downloading' ? 500 : 900);
      } catch {
        if (cancelled) return;
        setConnectionError('Tidak dapat menghubungi server ToonAmora di perangkat ini.');
        timer = setTimeout(tick, 2000);
      }
    };

    tick();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [pollKey]);

  async function handleRetry() {
    if (retrying) return;
    setRetrying(true);
    try {
      const response = await fetch('/api/catalog/download', { method: 'POST' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || `Server membalas ${response.status}`);
      }
      setStatus(data);
      setConnectionError(null);
    } catch (error) {
      setConnectionError(error?.message || 'Tidak dapat menghubungi server ToonAmora di perangkat ini.');
    } finally {
      setRetrying(false);
      setPollKey((value) => value + 1);
    }
  }

  // Selama pengecekan pertama belum selesai, render aplikasi optimistis.
  if (ready || checking) return children;

  const phase = connectionError && !status ? 'checking' : status?.phase || 'pending';
  const isError = Boolean(connectionError) || phase === 'error';

  if (!isError) {
    const label = PHASE_LABELS[phase] || PHASE_LABELS.pending;
    return (
      <main className="catalog-page" aria-busy="true">
        <div className="catalog-splash">
          <BrandMark className="catalog-logo" />
        </div>
        <span className="sr-only" role="status" aria-live="polite">{label}</span>
      </main>
    );
  }

  const errorMessage = connectionError
    || status?.error
    || 'Unduhan katalog belum berhasil. Periksa koneksi internet lalu coba lagi.';

  return (
    <main className="catalog-page">
      <div className="catalog-splash">
        <BrandMark className="catalog-logo" />
        <p className="catalog-error" role="alert">{errorMessage}</p>
        <button
          type="button"
          className="catalog-retry"
          onClick={handleRetry}
          disabled={retrying}
        >
          <RefreshCw className={retrying ? 'is-spinning' : ''} aria-hidden="true" />
          {retrying ? 'Memulai ulang...' : 'Coba unduh lagi'}
        </button>
      </div>
    </main>
  );
}
