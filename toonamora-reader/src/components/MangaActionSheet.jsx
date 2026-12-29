import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Download,
  ListChecks,
  ListPlus,
  Loader2,
} from 'lucide-react';
import Sheet from './Sheet';
import {
  READING_QUEUE_MAX,
  addToReadingQueue,
  chapterLabelFromChapter,
  queueEntryFromChapter,
} from '../lib/readingQueue';
import { addToDownloadQueue } from '../lib/downloadQueue';
import { loadMangaDetail } from '../lib/mangaDetail';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import { mangaTypeFor, normalizeRouteSlug } from '../lib/format';
import { coverUrl } from '../lib/covers';

const readBookmarked = (slug) => {
  try {
    const saved = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
    const cleanSlug = normalizeRouteSlug(slug);
    return Array.isArray(saved) && saved.some(
      (entry) => normalizeRouteSlug(entry?.slug || '') === cleanSlug,
    );
  } catch {
    return false;
  }
};

const latestChapterOf = (chapters) => {
  const list = (Array.isArray(chapters) ? chapters : []).filter((chapter) => chapter?.url);
  if (!list.length) return null;
  return [...list].sort((left, right) => {
    const leftNum = Number(left.num);
    const rightNum = Number(right.num);
    if (!Number.isFinite(leftNum) && !Number.isFinite(rightNum)) return 0;
    if (!Number.isFinite(leftNum)) return 1;
    if (!Number.isFinite(rightNum)) return -1;
    return rightNum - leftNum;
  })[0];
};

export default function MangaActionSheet({ manga, onClose }) {
  const sheetRef = useRef(null);
  const slug = normalizeRouteSlug(manga?.canonical_slug || manga?.slug || '');
  const cover = coverUrl(manga?.cover);
  const offlineDownloads = supportsOfflineDownloads();
  const [coverFailed, setCoverFailed] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => readBookmarked(slug));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chaptersError, setChaptersError] = useState('');
  const [selectedChapters, setSelectedChapters] = useState(() => new Set());
  const pickerRequestRef = useRef(0);
  const pickerListRef = useRef(null);
  const visiblePickerUrlsRef = useRef([]);
  const lastPointerTypeRef = useRef('mouse');

  useEffect(() => () => {
    pickerRequestRef.current += 1;
  }, []);

  useEffect(() => {
    visiblePickerUrlsRef.current = chapters.map((chapter) => chapter.url);
  }, [chapters]);

  useEffect(() => {
    pickerRequestRef.current += 1;
    setBookmarked(readBookmarked(slug));
    setError('');
    setBusy('');
    setCoverFailed(false);
    setPickerOpen(false);
    setDetailData(null);
    setChapters([]);
    setChaptersLoading(false);
    setChaptersError('');
    setSelectedChapters(new Set());
  }, [slug]);

  const closeSheet = useCallback(() => {
    sheetRef.current?.close();
  }, []);

  useEffect(() => {
    const refresh = () => setBookmarked(readBookmarked(slug));
    window.addEventListener('toonamora:bookmarks', refresh);
    return () => window.removeEventListener('toonamora:bookmarks', refresh);
  }, [slug]);

  useEffect(() => {
    if (!pickerOpen) return undefined;
    const DRAG_THRESHOLD_PX = 8;
    const CIRCLE_DRAG_PX = 12;
    const LONG_PRESS_MS = 450;

    let scrollFrame = 0;
    let suppressClick = false;
    let suppressTimer = 0;
    let longPressTimer = 0;
    let gesture = null;
    const pointer = { x: 0, y: 0 };

    const stopScroll = () => {
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      scrollFrame = 0;
    };

    const clearLongPress = () => {
      if (!longPressTimer) return;
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    };

    const clearSuppressSoon = () => {
      if (suppressTimer) window.clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressClick = false;
        suppressTimer = 0;
      }, 320);
    };

    const toggleUrl = (url) => {
      setSelectedChapters((prev) => {
        const next = new Set(prev);
        if (next.has(url)) next.delete(url);
        else next.add(url);
        return next;
      });
    };

    const readSelectedUrls = () => new Set(
      Array.from(
        document.querySelectorAll(
          '.manga-picker-list .manga-picker-row.is-selected[data-chapter-url]',
        ),
      )
        .map((row) => row.getAttribute('data-chapter-url'))
        .filter(Boolean),
    );

    const applyRange = (baseSelection, fromUrl, toUrl, intent) => {
      const urls = visiblePickerUrlsRef.current;
      const toIndex = urls.indexOf(toUrl);
      if (toIndex === -1) return;
      const fromIndex = urls.indexOf(fromUrl);
      const start = Math.min(fromIndex === -1 ? toIndex : fromIndex, toIndex);
      const end = Math.max(fromIndex === -1 ? toIndex : fromIndex, toIndex);
      setSelectedChapters((prev) => {
        const next = new Set(baseSelection);
        for (let i = start; i <= end; i += 1) {
          const url = urls[i];
          if (intent === 'select') next.add(url);
          else next.delete(url);
        }
        if (next.size === prev.size && [...next].every((url) => prev.has(url))) {
          return prev;
        }
        return next;
      });
    };

    const rowAt = (x, y) => {
      if (!document.elementFromPoint) return null;
      const el = document.elementFromPoint(x, y);
      return el?.closest?.('.manga-picker-list .manga-picker-row[data-chapter-url]') || null;
    };

    const applyAt = (x, y) => {
      if (!gesture || gesture.mode !== 'drag') return;
      const row = rowAt(x, y);
      if (!row) return;
      const url = row.getAttribute('data-chapter-url');
      if (!url || url === gesture.lastUrl) return;
      gesture.lastUrl = url;
      applyRange(gesture.baseSelection, gesture.startUrl, url, gesture.intent);
    };

    const edgeSpeed = (y) => {
      const list = pickerListRef.current;
      if (!list) return 0;
      const rect = list.getBoundingClientRect();
      const edge = Math.min(64, rect.height * 0.24);
      if (y < rect.top + edge) {
        const depth = Math.min(1, Math.max(0, (rect.top + edge - y) / edge));
        return -Math.max(1, Math.round(depth * 14));
      }
      const bottom = rect.bottom - edge;
      if (y > bottom) {
        const depth = Math.min(1, Math.max(0, (y - bottom) / edge));
        return Math.max(1, Math.round(depth * 14));
      }
      return 0;
    };

    const scrollTick = () => {
      scrollFrame = 0;
      if (!gesture || gesture.mode !== 'drag') return;
      const list = pickerListRef.current;
      if (!list) return;
      const speed = edgeSpeed(pointer.y);
      if (!speed) return;
      list.scrollTop += speed;
      applyAt(pointer.x, pointer.y);
      scrollFrame = window.requestAnimationFrame(scrollTick);
    };

    const updateAutoScroll = () => {
      if (!gesture || gesture.mode !== 'drag') {
        stopScroll();
        return;
      }
      if (edgeSpeed(pointer.y)) {
        if (!scrollFrame) scrollFrame = window.requestAnimationFrame(scrollTick);
      } else {
        stopScroll();
      }
    };

    const startDrag = () => {
      if (!gesture) return;
      clearLongPress();
      gesture.mode = 'drag';
      gesture.intent = gesture.startSelected ? 'deselect' : 'select';
      gesture.lastUrl = '';
      suppressClick = true;
      try {
        navigator.vibrate?.(8);
      } catch {}
      applyAt(pointer.x, pointer.y);
      updateAutoScroll();
    };

    const cancelGesture = () => {
      clearLongPress();
      stopScroll();
      gesture = null;
    };

    const completePendingTap = () => {
      if (!gesture || gesture.mode !== 'pending' || gesture.pointerType === 'mouse') return false;
      const url = gesture.startUrl;
      cancelGesture();
      suppressClick = true;
      clearSuppressSoon();
      toggleUrl(url);
      return true;
    };

    const onPointerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.pointerType !== 'mouse' && event.isPrimary === false) return;
      const row = event.target?.closest?.('.manga-picker-list .manga-picker-row[data-chapter-url]');
      if (!row || row.disabled) return;
      lastPointerTypeRef.current = event.pointerType || 'mouse';
      cancelGesture();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      const pointerType = event.pointerType || 'mouse';
      const startUrl = row.getAttribute('data-chapter-url');
      const startSelected = row.classList.contains('is-selected');
      const baseSelection = readSelectedUrls();
      const isCircle = Boolean(event.target?.closest?.('.manga-picker-check'));
      if (pointerType !== 'mouse' && isCircle) {
        suppressClick = true;
        clearSuppressSoon();
        toggleUrl(startUrl);
        gesture = {
          pointerId: event.pointerId,
          pointerType,
          startX: event.clientX,
          startY: event.clientY,
          startUrl,
          startSelected,
          baseSelection,
          mode: 'circle',
          intent: startSelected ? 'deselect' : 'select',
          lastUrl: '',
        };
        return;
      }
      gesture = {
        pointerId: event.pointerId,
        pointerType,
        startX: event.clientX,
        startY: event.clientY,
        startUrl,
        startSelected,
        baseSelection,
        mode: 'pending',
        intent: 'select',
        lastUrl: '',
      };
      if (pointerType !== 'mouse') {
        const pointerId = event.pointerId;
        longPressTimer = window.setTimeout(() => {
          longPressTimer = 0;
          if (!gesture || gesture.pointerId !== pointerId || gesture.mode !== 'pending') return;
          startDrag();
        }, LONG_PRESS_MS);
      }
    };

    const onPointerMove = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (gesture.mode === 'drag') {
        if (gesture.pointerType === 'mouse') event.preventDefault();
        applyAt(event.clientX, event.clientY);
        updateAutoScroll();
        return;
      }
      const dist = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
      if (gesture.mode === 'circle') {
        if (dist >= CIRCLE_DRAG_PX) startDrag();
        return;
      }
      if (dist < DRAG_THRESHOLD_PX) return;
      if (gesture.pointerType === 'mouse') startDrag();
      else cancelGesture();
    };

    const onPointerUp = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (completePendingTap()) return;
      clearLongPress();
      if (gesture.mode === 'drag' && suppressClick) clearSuppressSoon();
      cancelGesture();
    };

    const onPointerCancel = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (gesture.pointerType !== 'mouse' && gesture.mode === 'drag') return;
      cancelGesture();
    };

    const onTouchMove = (event) => {
      if (!gesture || gesture.pointerType === 'mouse') return;
      const touch = event.touches?.[0];
      if (!touch) return;
      pointer.x = touch.clientX;
      pointer.y = touch.clientY;
      if (gesture.mode === 'circle' || gesture.mode === 'drag') {
        if (event.cancelable) event.preventDefault();
      }
      if (gesture.mode === 'drag') {
        applyAt(touch.clientX, touch.clientY);
        updateAutoScroll();
        return;
      }
      const dist = Math.hypot(touch.clientX - gesture.startX, touch.clientY - gesture.startY);
      if (gesture.mode === 'circle') {
        if (dist >= CIRCLE_DRAG_PX) startDrag();
        return;
      }
      if (dist >= DRAG_THRESHOLD_PX) cancelGesture();
    };

    const onTouchEnd = (event) => {
      if (!gesture || gesture.pointerType === 'mouse') return;
      if (event.touches && event.touches.length > 0) return;
      if (event.type === 'touchcancel') {
        cancelGesture();
        return;
      }
      if (completePendingTap()) return;
      if (gesture.mode === 'drag') clearSuppressSoon();
      cancelGesture();
    };

    const onListScroll = (event) => {
      if (!pickerListRef.current || event.target !== pickerListRef.current) return;
      if (gesture && gesture.mode === 'pending') cancelGesture();
    };

    const onContextMenu = (event) => {
      if (lastPointerTypeRef.current !== 'touch' && lastPointerTypeRef.current !== 'pen') return;
      if (event.target?.closest?.('.manga-picker-row')) event.preventDefault();
    };

    const onClickCapture = (event) => {
      if (!suppressClick) return;
      if (!event.target?.closest?.('.manga-picker-row')) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
      if (suppressTimer) {
        window.clearTimeout(suppressTimer);
        suppressTimer = 0;
      }
    };

    const onDragStart = (event) => {
      if (event.target?.closest?.('.manga-picker-row')) event.preventDefault();
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    document.addEventListener('touchend', onTouchEnd, true);
    document.addEventListener('touchcancel', onTouchEnd, true);
    document.addEventListener('scroll', onListScroll, true);
    document.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('click', onClickCapture, true);
    document.addEventListener('dragstart', onDragStart);

    return () => {
      cancelGesture();
      if (suppressTimer) window.clearTimeout(suppressTimer);
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('touchmove', onTouchMove, true);
      document.removeEventListener('touchend', onTouchEnd, true);
      document.removeEventListener('touchcancel', onTouchEnd, true);
      document.removeEventListener('scroll', onListScroll, true);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('dragstart', onDragStart);
    };
  }, [pickerOpen]);

  if (!manga) return null;

  const addLatestChapter = async () => {
    if (busy) return;
    setBusy('latest');
    setError('');
    try {
      const detail = await loadMangaDetail(slug);
      const latest = latestChapterOf(detail?.chapters);
      if (!latest) {
        setError('Belum ada chapter yang bisa ditambahkan.');
        return;
      }
      const resolvedSlug = normalizeRouteSlug(detail?.canonical_slug || detail?.slug || slug);
      const entry = queueEntryFromChapter(
        {
          ...manga,
          ...detail,
          slug: resolvedSlug,
          title: detail?.title || manga.title,
          cover: detail?.cover || manga.cover,
        },
        latest,
      );
      if (!entry) {
        setError('Chapter ini belum bisa ditambahkan.');
        return;
      }
      addToReadingQueue(entry);
      closeSheet();
    } catch {
      setError('Gagal memuat chapter terbaru. Coba lagi.');
    } finally {
      setBusy('');
    }
  };

  const toggleBookmark = () => {
    setError('');
    let saved = [];
    try {
      const parsed = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
      saved = Array.isArray(parsed) ? parsed : [];
    } catch {
      saved = [];
    }
    const info = detailData || manga;
    const bookSlug = normalizeRouteSlug(info.canonical_slug || info.slug || slug);
    const existingIndex = saved.findIndex((entry) => (
      normalizeRouteSlug(entry?.slug || '') === bookSlug
      || normalizeRouteSlug(entry?.slug || '') === slug
    ));
    let nextBookmarked;
    if (existingIndex >= 0) {
      saved.splice(existingIndex, 1);
      nextBookmarked = false;
    } else {
      const rawSource = String(info.selected_source || info.source || '').toLowerCase();
      const url = String(info.url || '').toLowerCase();
      let source = ['komiku', 'wurmz', 'cgbum'].includes(rawSource) ? rawSource : '';
      if (!source && bookSlug.startsWith('wurmz~')) source = 'wurmz';
      else if (!source && bookSlug.startsWith('cgbum~')) source = 'cgbum';
      else if (!source && url.includes('wurmz.net')) source = 'wurmz';
      else if (!source && url.includes('cgbum.com')) source = 'cgbum';
      saved.unshift({
        slug: bookSlug,
        title: info.title || manga.title || bookSlug,
        cover: info.cover || manga.cover || '',
        type: mangaTypeFor(info),
        source,
        primarySource: info.primary_source || info.primarySource || '',
        sourceSlug: info.source_slug || '',
        sourceLabel: info.sourceLabel || manga.sourceLabel || '',
        genres: [...new Set([
          ...(Array.isArray(info.genres) ? info.genres : []),
          ...(Array.isArray(info.db_genres) ? info.db_genres : []),
          ...(Array.isArray(manga.genres) ? manga.genres : []),
          ...(Array.isArray(manga.db_genres) ? manga.db_genres : []),
        ].map((genre) => String(genre || '').trim()).filter(Boolean))].slice(0, 30),
        timestamp: Date.now(),
      });
      nextBookmarked = true;
    }
    try {
      localStorage.setItem('toonamora_bookmarks', JSON.stringify(saved));
    } catch {
      setError('Bookmark gagal disimpan di perangkat ini.');
      return;
    }
    setBookmarked(nextBookmarked);
    window.dispatchEvent(new Event('toonamora:bookmarks'));
  };

  const loadPickerChapters = async () => {
    const requestId = ++pickerRequestRef.current;
    setChaptersLoading(true);
    setChaptersError('');
    try {
      const detail = await loadMangaDetail(slug);
      if (requestId !== pickerRequestRef.current) return;
      const list = (Array.isArray(detail?.chapters) ? detail.chapters : []).filter(
        (chapter) => chapter?.url,
      );
      setDetailData(detail || null);
      setChapters(list);
      if (!list.length) setChaptersError('Belum ada chapter yang bisa dipilih.');
    } catch {
      if (requestId !== pickerRequestRef.current) return;
      setChaptersError('Gagal memuat daftar chapter. Coba lagi.');
    } finally {
      if (requestId === pickerRequestRef.current) setChaptersLoading(false);
    }
  };

  const openChapterPicker = () => {
    setError('');
    setPickerOpen(true);
    setSelectedChapters(new Set());
    if (chapters.length === 0) loadPickerChapters();
  };

  const closePicker = () => {
    if (busy) return;
    setPickerOpen(false);
    setError('');
    setSelectedChapters(new Set());
  };

  const togglePickerChapter = (url) => {
    setSelectedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(url)) next.delete(url);
      else next.add(url);
      return next;
    });
  };

  const pickerInfo = () => {
    const detail = detailData || {};
    return {
      ...manga,
      ...detail,
      slug: normalizeRouteSlug(detail.canonical_slug || detail.slug || slug),
      title: detail.title || manga.title,
      cover: detail.cover || manga.cover,
    };
  };

  const queueSelectedChapters = () => {
    if (busy) return;
    const chosen = chapters.filter((chapter) => selectedChapters.has(chapter.url));
    if (!chosen.length) {
      setError('Pilih minimal satu chapter untuk antrean.');
      return;
    }
    const entries = chosen
      .map((chapter) => queueEntryFromChapter(pickerInfo(), chapter))
      .filter(Boolean);
    if (!entries.length) {
      setError('Chapter yang dipilih belum bisa ditambahkan.');
      return;
    }
    setBusy('pick');
    setError('');
    const result = addToReadingQueue(entries);
    if (result.ok) {
      closeSheet();
      return;
    }
    if (result.reason === 'full') {
      setError(`Antrean penuh (${READING_QUEUE_MAX} chapter). Hapus chapter dulu sebelum menambah.`);
    } else if (result.reason === 'duplicate') {
      setError('Chapter yang dipilih sudah ada di antrean baca.');
    } else {
      setError('Pilih minimal satu chapter untuk antrean.');
    }
    setBusy('');
  };

  const downloadSelectedChapters = () => {
    if (busy || !offlineDownloads) return;
    const chosen = chapters.filter((chapter) => selectedChapters.has(chapter.url));
    if (!chosen.length) {
      setError('Pilih minimal satu chapter untuk diunduh.');
      return;
    }
    const info = pickerInfo();
    setBusy('download');
    setError('');
    const mangaSlug = normalizeRouteSlug(info.canonical_slug || info.slug || slug);
    const added = addToDownloadQueue(chosen.map((chapter) => ({
      url: chapter.url,
      mangaSlug,
      mangaTitle: info.title || mangaSlug,
      chapterTitle: chapterLabelFromChapter(chapter),
      cover: info.cover || '',
    })));
    if (added > 0) {
      closeSheet();
      return;
    }
    setError('Chapter yang dipilih sudah ada di antrean atau sudah tersimpan.');
    setBusy('');
  };

  return (
    <Sheet
      ref={sheetRef}
      titleId="manga-action-title"
      title={manga.title || slug}
      leading={(
        <span className="manga-action-sheet-cover" aria-hidden="true">
          {cover && !coverFailed ? (
            <img
              src={cover}
              alt=""
              width="48"
              height="64"
              decoding="async"
              draggable="false"
              onError={() => setCoverFailed(true)}
            />
          ) : (
            <span className="manga-action-sheet-cover-fallback" />
          )}
        </span>
      )}
      closeLabel="Tutup pilihan judul"
      overlayLabel="Tutup pilihan"
      className={pickerOpen ? 'is-picking' : ''}
      onClose={onClose}
    >
      {pickerOpen ? (
          <div className="manga-chapter-picker">
            <div className="manga-picker-bar">
              <span className="manga-picker-count">{selectedChapters.size} dipilih</span>
              {chapters.length > 0 && (
                <div className="manga-picker-links">
                  <button
                    type="button"
                    className="manga-picker-link"
                    onClick={() => setSelectedChapters(new Set(chapters.map((chapter) => chapter.url)))}
                    disabled={Boolean(busy)}
                  >
                    Pilih semua
                  </button>
                  {selectedChapters.size > 0 && (
                    <button
                      type="button"
                      className="manga-picker-link"
                      onClick={() => setSelectedChapters(new Set())}
                      disabled={Boolean(busy)}
                    >
                      Kosongkan
                    </button>
                  )}
                </div>
              )}
            </div>

            {chaptersLoading ? (
              <div className="manga-picker-state">
                <Loader2 className="animate-spin" aria-hidden="true" />
                <p>Memuat chapter...</p>
              </div>
            ) : chaptersError && chapters.length === 0 ? (
              <div className="manga-picker-state">
                <p>{chaptersError}</p>
                <button type="button" className="manga-picker-link" onClick={loadPickerChapters}>
                  Coba lagi
                </button>
              </div>
            ) : chapters.length === 0 ? (
              <div className="manga-picker-state">
                <p>Belum ada chapter yang bisa dipilih.</p>
              </div>
            ) : (
              <div className="manga-picker-list" ref={pickerListRef}>
                {chapters.map((chapter) => {
                  const selected = selectedChapters.has(chapter.url);
                  return (
                    <button
                      key={chapter.url}
                      type="button"
                      className={`manga-picker-row${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      data-chapter-url={chapter.url}
                      draggable={false}
                      onClick={(event) => {
                        if (event.detail !== 0 && lastPointerTypeRef.current !== 'mouse') return;
                        togglePickerChapter(chapter.url);
                      }}
                      disabled={Boolean(busy)}
                    >
                      <span className="manga-picker-row-label">
                        {chapterLabelFromChapter(chapter)}
                      </span>
                      <span className="manga-picker-check" aria-hidden="true">
                        {selected && <Check />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {error && <p className="manga-action-sheet-error" role="alert">{error}</p>}

            <div className="manga-picker-foot">
              <button
                type="button"
                className="btn-secondary manga-picker-cancel"
                onClick={closePicker}
                disabled={Boolean(busy)}
              >
                Batal
              </button>
              {offlineDownloads && (
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={downloadSelectedChapters}
                  disabled={selectedChapters.size === 0 || Boolean(busy) || chaptersLoading}
                >
                  {busy === 'download' ? (
                    <Loader2 className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Download aria-hidden="true" />
                  )}
                  {selectedChapters.size > 0 ? `Unduh (${selectedChapters.size})` : 'Unduh'}
                </button>
              )}
              <button
                type="button"
                className="btn-primary"
                onClick={queueSelectedChapters}
                disabled={selectedChapters.size === 0 || Boolean(busy) || chaptersLoading}
              >
                {busy === 'pick' ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <ListPlus aria-hidden="true" />
                )}
                {selectedChapters.size > 0 ? `Antre (${selectedChapters.size})` : 'Antre'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="manga-action-sheet-list">
              <button
                type="button"
                className="manga-action-row"
                onClick={addLatestChapter}
                disabled={Boolean(busy)}
              >
                {busy === 'latest' ? (
                  <Loader2 className="animate-spin" aria-hidden="true" />
                ) : (
                  <ListPlus aria-hidden="true" />
                )}
                <span>
                  <span className="manga-action-row-label">Tambah chapter terbaru ke Antrean</span>
                  <span className="manga-action-row-meta">Chapter terbaru masuk di urutan belakang antrean.</span>
                </span>
              </button>

              <button
                type="button"
                className="manga-action-row"
                onClick={openChapterPicker}
                disabled={Boolean(busy)}
              >
                <ListChecks aria-hidden="true" />
                <span>
                  <span className="manga-action-row-label">Pilih Chapter</span>
                  <span className="manga-action-row-meta">
                    {offlineDownloads
                      ? 'Pilih chapter langsung di sini lalu antrekan atau unduh.'
                      : 'Pilih chapter langsung di sini lalu masukkan ke antrean.'}
                  </span>
                </span>
              </button>

              <button
                type="button"
                className="manga-action-row"
                onClick={toggleBookmark}
                aria-pressed={bookmarked}
              >
                {bookmarked ? <BookmarkCheck aria-hidden="true" /> : <Bookmark aria-hidden="true" />}
                <span>
                  <span className="manga-action-row-label">
                    {bookmarked ? 'Hapus dari Bookmark' : 'Simpan ke Bookmark'}
                  </span>
                  <span className="manga-action-row-meta">
                    {bookmarked ? 'Judul ini ada di rak Bookmark.' : 'Simpan judul ini ke rak Bookmark.'}
                  </span>
                </span>
              </button>
            </div>

            {error && <p className="manga-action-sheet-error" role="alert">{error}</p>}
          </>
      )}
    </Sheet>
  );
}
