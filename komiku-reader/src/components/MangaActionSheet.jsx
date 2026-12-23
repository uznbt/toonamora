import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Download,
  ListChecks,
  ListPlus,
  Loader2,
  X,
} from 'lucide-react';
import {
  READING_QUEUE_MAX,
  addToReadingQueue,
  chapterLabelFromChapter,
  queueEntryFromChapter,
} from '../lib/readingQueue';
import { addToDownloadQueue } from '../lib/downloadQueue';
import { loadMangaDetail } from '../lib/mangaDetail';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import { sourceFor } from '../lib/format';
import { coverUrl } from '../lib/covers';

const readBookmarked = (slug) => {
  try {
    const saved = JSON.parse(localStorage.getItem('komiku_bookmarks') || '[]');
    return Array.isArray(saved) && saved.some((entry) => entry.slug === slug);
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

const prefersReducedMotion = () => (
  typeof window !== 'undefined'
  && typeof window.matchMedia === 'function'
  && window.matchMedia('(prefers-reduced-motion: reduce)').matches
);

export default function MangaActionSheet({ manga, onClose }) {
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const dragRef = useRef(null);
  const closeTimerRef = useRef(null);
  const snapTimerRef = useRef(null);
  const closingRef = useRef(false);
  const slug = manga?.slug || '';
  const cover = coverUrl(manga?.cover);
  const offlineDownloads = supportsOfflineDownloads();
  const [coverFailed, setCoverFailed] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => readBookmarked(slug));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragY, setDragY] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [detailData, setDetailData] = useState(null);
  const [chapters, setChapters] = useState([]);
  const [chaptersLoading, setChaptersLoading] = useState(false);
  const [chaptersError, setChaptersError] = useState('');
  const [selectedChapters, setSelectedChapters] = useState(() => new Set());
  const pickerRequestRef = useRef(0);
  const pickerListRef = useRef(null);
  const visiblePickerUrlsRef = useRef([]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => () => {
    pickerRequestRef.current += 1;
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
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

  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current = null;
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    setDragging(false);
    setDragY(null);
    if (prefersReducedMotion()) {
      onClose?.();
      return;
    }
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => onClose?.(), 200);
  }, [onClose]);

  useEffect(() => {
    const refresh = () => setBookmarked(readBookmarked(slug));
    window.addEventListener('toonamora:bookmarks', refresh);
    return () => window.removeEventListener('toonamora:bookmarks', refresh);
  }, [slug]);

  useEffect(() => {
    if (!pickerOpen) return undefined;
    const DRAG_THRESHOLD_PX = 5;

    let scrollFrame = 0;
    let suppressClick = false;
    let suppressTimer = 0;
    let lastPointerType = '';
    let gesture = null;
    const pointer = { x: 0, y: 0 };

    const stopScroll = () => {
      if (scrollFrame) window.cancelAnimationFrame(scrollFrame);
      scrollFrame = 0;
    };

    const clearSuppressSoon = () => {
      if (suppressTimer) window.clearTimeout(suppressTimer);
      suppressTimer = window.setTimeout(() => {
        suppressClick = false;
        suppressTimer = 0;
      }, 320);
    };

    const applyRange = (fromUrl, toUrl, intent) => {
      const urls = visiblePickerUrlsRef.current;
      const toIndex = urls.indexOf(toUrl);
      if (toIndex === -1) return;
      const fromIndex = urls.indexOf(fromUrl);
      const start = Math.min(fromIndex === -1 ? toIndex : fromIndex, toIndex);
      const end = Math.max(fromIndex === -1 ? toIndex : fromIndex, toIndex);
      setSelectedChapters((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (let i = start; i <= end; i += 1) {
          const url = urls[i];
          const has = next.has(url);
          if (intent === 'select') {
            if (!has) {
              next.add(url);
              changed = true;
            }
          } else if (has) {
            next.delete(url);
            changed = true;
          }
        }
        return changed ? next : prev;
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
      const fromUrl = gesture.lastUrl || gesture.startUrl;
      gesture.lastUrl = url;
      applyRange(fromUrl, url, gesture.intent);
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
      stopScroll();
      gesture = null;
    };

    const onPointerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (event.pointerType !== 'mouse' && event.isPrimary === false) return;
      const row = event.target?.closest?.('.manga-picker-list .manga-picker-row[data-chapter-url]');
      if (!row || row.disabled) return;
      lastPointerType = event.pointerType || 'mouse';
      cancelGesture();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      gesture = {
        pointerId: event.pointerId,
        pointerType: event.pointerType || 'mouse',
        startX: event.clientX,
        startY: event.clientY,
        startUrl: row.getAttribute('data-chapter-url'),
        startSelected: row.classList.contains('is-selected'),
        mode: 'pending',
        intent: 'select',
        lastUrl: '',
      };
    };

    const onPointerMove = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      if (gesture.mode === 'pending') {
        const dist = Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        if (gesture.pointerType === 'mouse') event.preventDefault();
        startDrag();
        return;
      }
      if (gesture.mode === 'drag') {
        if (gesture.pointerType === 'mouse') event.preventDefault();
        applyAt(event.clientX, event.clientY);
        updateAutoScroll();
      }
    };

    const onPointerUp = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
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
      if (gesture.mode === 'drag') {
        if (event.cancelable) event.preventDefault();
        const touch = event.touches?.[0];
        if (touch) {
          pointer.x = touch.clientX;
          pointer.y = touch.clientY;
          applyAt(touch.clientX, touch.clientY);
          updateAutoScroll();
        }
        return;
      }
      if (gesture.mode === 'pending') {
        const touch = event.touches?.[0];
        if (!touch) return;
        const dist = Math.hypot(touch.clientX - gesture.startX, touch.clientY - gesture.startY);
        if (dist < DRAG_THRESHOLD_PX) return;
        if (event.cancelable) event.preventDefault();
        pointer.x = touch.clientX;
        pointer.y = touch.clientY;
        startDrag();
      }
    };

    const onTouchEnd = (event) => {
      if (!gesture || gesture.pointerType === 'mouse') return;
      if (event.touches && event.touches.length > 0) return;
      if (gesture.mode === 'drag' && suppressClick) clearSuppressSoon();
      cancelGesture();
    };

    const onContextMenu = (event) => {
      if (lastPointerType !== 'touch' && lastPointerType !== 'pen') return;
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
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('dragstart', onDragStart);
    };
  }, [pickerOpen]);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll(
        'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!dialogRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      if (previousFocus && typeof previousFocus.focus === 'function') {
        window.requestAnimationFrame(() => previousFocus.focus());
      }
    };
  }, [onClose, requestClose]);

  if (!manga) return null;

  const handlePointerDown = (event) => {
    if (closingRef.current) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 768px)').matches) return;
    if (event.target.closest('button, a, input, select, textarea')) return;
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
    dragRef.current = {
      pointerId: event.pointerId,
      captureEl: event.currentTarget,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp || performance.now(),
      velocity: 0,
      offset: 0,
      started: false,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };

  const handlePointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const offset = Math.max(0, event.clientY - drag.startY);
    if (!drag.started) {
      if (offset < 4) return;
      drag.started = true;
      setDragging(true);
    }
    const now = event.timeStamp || performance.now();
    const elapsed = Math.max(1, now - drag.lastTime);
    drag.velocity = (event.clientY - drag.lastY) / elapsed;
    drag.lastY = event.clientY;
    drag.lastTime = now;
    drag.offset = offset;
    setDragY(offset);
  };

  const finishDrag = (event, cancelled) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    if (drag.captureEl?.hasPointerCapture?.(event.pointerId)) {
      drag.captureEl.releasePointerCapture(event.pointerId);
    }
    if (!drag.started) return;
    const shouldClose = !cancelled && (drag.offset > 96 || (drag.velocity > 0.55 && drag.offset > 24));
    setDragging(false);
    setDragY(null);
    if (shouldClose) {
      if (prefersReducedMotion()) {
        closingRef.current = true;
        onClose?.();
        return;
      }
      closingRef.current = true;
      setClosing(true);
      closeTimerRef.current = window.setTimeout(() => onClose?.(), 200);
      return;
    }
    setDragY(0);
    snapTimerRef.current = window.setTimeout(() => {
      setDragY((current) => (current === 0 ? null : current));
    }, 280);
  };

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
      const entry = queueEntryFromChapter(
        {
          ...manga,
          ...detail,
          slug,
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
      requestClose();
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
      const parsed = JSON.parse(localStorage.getItem('komiku_bookmarks') || '[]');
      saved = Array.isArray(parsed) ? parsed : [];
    } catch {
      saved = [];
    }
    const existingIndex = saved.findIndex((entry) => entry.slug === slug);
    let nextBookmarked;
    if (existingIndex >= 0) {
      saved.splice(existingIndex, 1);
      nextBookmarked = false;
    } else {
      saved.unshift({
        slug,
        title: manga.title || slug,
        cover: manga.cover || '',
        type: manga.type || 'manga',
        source: manga.source || sourceFor(manga),
        sourceLabel: manga.sourceLabel || '',
        timestamp: Date.now(),
      });
      nextBookmarked = true;
    }
    try {
      localStorage.setItem('komiku_bookmarks', JSON.stringify(saved));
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

  const pickerInfo = () => ({
    ...manga,
    ...(detailData || {}),
    slug,
    title: detailData?.title || manga.title,
    cover: detailData?.cover || manga.cover,
  });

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
      requestClose();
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
    const added = addToDownloadQueue(chosen.map((chapter) => ({
      url: chapter.url,
      mangaSlug: slug,
      mangaTitle: info.title || slug,
      chapterTitle: chapterLabelFromChapter(chapter),
      cover: info.cover || '',
    })));
    if (added > 0) {
      requestClose();
      return;
    }
    setError('Chapter yang dipilih sudah ada di antrean atau sudah tersimpan.');
    setBusy('');
  };

  const sheet = (
    <div className={`manga-sheet-layer${open ? ' is-open' : ''}${closing ? ' is-closing' : ''}`}>
      <button
        type="button"
        className="manga-sheet-overlay"
        aria-label="Tutup pilihan"
        tabIndex={-1}
        onClick={requestClose}
      />
      <section
        ref={dialogRef}
        className={`manga-action-sheet${dragging ? ' is-dragging' : ''}${pickerOpen ? ' is-picking' : ''}`}
        style={dragY !== null ? { transform: `translateY(${dragY}px)` } : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby="manga-action-title"
      >
        <div
          className="manga-sheet-top"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(event) => finishDrag(event, false)}
          onPointerCancel={(event) => finishDrag(event, true)}
        >
          <div className="manga-sheet-handle" aria-hidden="true">
            <span />
          </div>
          <header className="manga-action-sheet-head">
            <div className="manga-action-sheet-id">
              <span className="manga-action-sheet-cover" aria-hidden="true">
                {cover && !coverFailed ? (
                  <img
                    src={cover}
                    alt=""
                    decoding="async"
                    draggable="false"
                    onError={() => setCoverFailed(true)}
                  />
                ) : (
                  <span className="manga-action-sheet-cover-fallback" />
                )}
              </span>
              <h2 id="manga-action-title">{manga.title || slug}</h2>
            </div>
            <button
              ref={closeRef}
              type="button"
              onClick={requestClose}
              className="icon-btn"
              aria-label="Tutup pilihan judul"
            >
              <X aria-hidden="true" />
            </button>
          </header>
        </div>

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
                      onClick={() => togglePickerChapter(chapter.url)}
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
      </section>
    </div>
  );

  return createPortal(sheet, document.body);
}
