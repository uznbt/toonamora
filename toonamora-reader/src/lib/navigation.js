import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  mangaDetailPath,
  normalizeRouteSlug,
  sourceQueryString,
} from './format';

/**
 * Kembali ke halaman sebelumnya hanya jika sebelumnya memang ada navigasi
 * internal aplikasi. Kalau halaman dibuka langsung dari link eksternal atau
 * tab baru, jangan sampai tombol kembali membawa keluar dari situs.
 */
export function useSmartBack(fallback = '/') {
  const navigate = useNavigate();

  return useCallback(() => {
    const idx = window.history.state?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
      return;
    }
    navigate(fallback, { replace: true });
  }, [navigate, fallback]);
}

/**
 * Tombol kembali di reader.
 *
 * Kalau reader dibuka dari halaman detail, kembali ke entri detail itu
 * (bukan menumpuk detail baru di atas reader, yang bikin tombol kembali
 * terjebak bolak-balik reader <-> detail). Kalau dibuka dari tempat lain,
 * ganti entri reader dengan halaman detail kanonik yang sesuai tipe dan
 * sumber terpilih agar tombol kembali berikutnya tetap menuju halaman asal.
 */
export function useReaderBack(slug, {
  type = 'manga',
  source = '',
  primary = '',
  fromDetailPath = '',
} = {}) {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state || {};
  const cleanSlug = normalizeRouteSlug(slug || '');
  const stateSlug = normalizeRouteSlug(state.fromDetail || '');
  const fromDetailIdx = state.fromDetailIdx;
  const isFromDetail = Boolean(cleanSlug && stateSlug === cleanSlug);
  const query = sourceQueryString(source, primary);
  const detailPath = fromDetailPath
    || (cleanSlug ? `${mangaDetailPath(cleanSlug, type)}${query ? `?${query}` : ''}` : '/');
  const stateDetailPath = typeof state.fromDetailPath === 'string' && state.fromDetailPath.startsWith('/')
    ? state.fromDetailPath
    : '';

  return useCallback(() => {
    const idx = window.history.state?.idx;

    if (isFromDetail && typeof idx === 'number' && typeof fromDetailIdx === 'number' && idx > fromDetailIdx) {
      navigate(-(idx - fromDetailIdx));
      return;
    }

    navigate(stateDetailPath || detailPath, { replace: true });
  }, [navigate, isFromDetail, fromDetailIdx, stateDetailPath, detailPath]);
}
