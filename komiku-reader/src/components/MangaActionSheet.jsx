import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { Bookmark, BookmarkCheck, ListChecks, ListPlus, Loader2, X } from 'lucide-react';
import { addToReadingQueue, queueEntryFromChapter } from '../lib/readingQueue';
import { loadMangaDetail } from '../lib/mangaDetail';
import { sourceFor } from '../lib/format';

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

export default function MangaActionSheet({ manga, onClose }) {
  const navigate = useNavigate();
  const dialogRef = useRef(null);
  const closeRef = useRef(null);
  const slug = manga?.slug || '';
  const [bookmarked, setBookmarked] = useState(() => readBookmarked(slug));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setBookmarked(readBookmarked(slug));
    setError('');
    setBusy('');
  }, [slug]);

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
        onClose?.();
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
  }, [onClose]);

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
      onClose?.();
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
    <div className="manga-sheet-layer">
      <button
        type="button"
        className="manga-sheet-overlay"
        aria-label="Tutup pilihan"
        tabIndex={-1}
        onClick={onClose}
      />
      <section
        ref={dialogRef}
        className="manga-action-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="manga-action-title"
      >
        <header className="manga-action-sheet-head">
          <div className="min-w-0">
            <p className="manga-action-sheet-kicker">Pilihan cepat</p>
            <h2 id="manga-action-title">{manga.title || slug}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="icon-btn"
            aria-label="Tutup pilihan judul"
          >
            <X aria-hidden="true" />
          </button>
        </header>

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
