import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bookmark, BookmarkCheck, ListChecks, ListPlus, Loader2, X } from 'lucide-react';
import { addToReadingQueue, queueEntryFromChapter } from '../lib/readingQueue';
import { loadMangaDetail } from '../lib/mangaDetail';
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
  const navigate = useNavigate();
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const dragRef = useRef(null);
  const closeTimerRef = useRef(null);
  const snapTimerRef = useRef(null);
  const closingRef = useRef(false);
  const slug = manga?.slug || '';
  const cover = coverUrl(manga?.cover);
  const [coverFailed, setCoverFailed] = useState(false);
  const [bookmarked, setBookmarked] = useState(() => readBookmarked(slug));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [dragY, setDragY] = useState(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setOpen(true));
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => () => {
    if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    if (snapTimerRef.current) window.clearTimeout(snapTimerRef.current);
  }, []);

  useEffect(() => {
    setBookmarked(readBookmarked(slug));
    setError('');
    setBusy('');
    setCoverFailed(false);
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

  const openChapterPicker = () => {
    onClose?.();
    navigate(`/manga/${encodeURIComponent(slug)}?pilih=antrean`);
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
        className={`manga-action-sheet${dragging ? ' is-dragging' : ''}`}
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
              <span className="manga-action-row-label">Pilih Chapter Untuk Antrean</span>
              <span className="manga-action-row-meta">Buka daftar chapter lalu pilih beberapa sekaligus.</span>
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
      </section>
    </div>
  );

  return createPortal(sheet, document.body);
}
