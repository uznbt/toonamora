import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import GenreCard from './GenreCard';
import { fetchGenres } from '../lib/catalogApi';

const GENRE_COVERS_KEY = 'komiku_genre_covers_v1';

function readGenreCovers() {
  try {
    const parsed = JSON.parse(localStorage.getItem(GENRE_COVERS_KEY) || 'null');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const covers = {};
    for (const [slug, cover] of Object.entries(parsed)) {
      if (typeof slug === 'string' && typeof cover === 'string' && cover) {
        covers[slug.toLowerCase()] = cover;
      }
    }
    return covers;
  } catch {
    return {};
  }
}

const formatCompactCount = (value) => {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count >= 1000000) return `${(count / 1000000).toFixed(1).replace('.0', '').replace('.', ',')}jt`;
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace('.0', '').replace('.', ',')}rb`;
  return count.toLocaleString('id-ID');
};

// Indeks genre yang sama dipakai Beranda dan halaman Cari supaya kartu,
// urutan, dan lembar "Semua genre" tidak berbeda antarhalaman.
export default function GenreIndexSection({ items = [], id }) {
  const location = useLocation();
  const [genreCovers, setGenreCovers] = useState(readGenreCovers);
  const [genreModalOpen, setGenreModalOpen] = useState(false);
  const genreTriggerRef = useRef(null);
  const genreCloseRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    fetchGenres()
      .then((data) => {
        if (cancelled || !Array.isArray(data?.genres)) return;
        const covers = {};
        for (const item of data.genres) {
          if (item?.slug && item?.cover) {
            covers[String(item.slug).toLowerCase()] = item.cover;
          }
        }
        setGenreCovers(covers);
        try {
          if (Object.keys(covers).length > 0) {
            localStorage.setItem(GENRE_COVERS_KEY, JSON.stringify(covers));
          }
        } catch {
          /* localStorage penuh atau diblokir: cover genre tetap tampil untuk sesi ini. */
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    setGenreModalOpen(false);
  }, [location.pathname, location.search]);

  const closeGenreModal = useCallback(() => {
    setGenreModalOpen(false);
    window.requestAnimationFrame(() => genreTriggerRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!genreModalOpen) return undefined;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeGenreModal();
    };
    document.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => genreCloseRef.current?.focus(), 50);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
    };
  }, [genreModalOpen, closeGenreModal]);

  const handleGenreModalKeyDown = (event) => {
    if (event.key !== 'Tab') return;
    const focusable = event.currentTarget.querySelectorAll('a[href], button:not([disabled])');
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!event.currentTarget.contains(document.activeElement)) {
      event.preventDefault();
      first.focus();
      return;
    }
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  const genreCoverFor = (item) => {
    const slugTail = String(item?.slug || '').split('/').filter(Boolean).pop() || '';
    const cover = slugTail ? genreCovers[slugTail.toLowerCase()] : '';
    return cover || item?.cover || '';
  };

  const visibleGenres = items.slice(0, 12);
  const dropdownGenres = items.slice(12);

  if (visibleGenres.length === 0) return null;

  return (
    <div id={id} className="genre-index-section">
      <div className="section-head">
        <div>
          <p className="kicker">Katalog A-Z</p>
          <h2>Genre</h2>
        </div>
        {dropdownGenres.length > 0 && (
          <button
            ref={genreTriggerRef}
            type="button"
            onClick={() => setGenreModalOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={genreModalOpen}
            aria-controls="genre-modal"
            className="section-link"
          >
            Semua genre
          </button>
        )}
      </div>

      <div className="genre-index">
        {visibleGenres.map((genItem, idx) => (
          <GenreCard
            key={`genre-${idx}`}
            to={`/pustaka?genre=${encodeURIComponent(genItem.slug)}`}
            title={genItem.count ? `${genItem.count.toLocaleString('id-ID')} komik di Komiku` : undefined}
            ariaLabel={`Baca genre ${genItem.name}${genItem.count ? `, ${genItem.count.toLocaleString('id-ID')} komik di Komiku` : ''}`}
            name={genItem.name}
            cover={genreCoverFor(genItem)}
            index={idx + 1}
            count={genItem.count ? formatCompactCount(genItem.count) : ''}
            loading="eager"
          />
        ))}
      </div>

      {genreModalOpen && dropdownGenres.length > 0 && createPortal(
        <div
          className="native-sheet-overlay fixed inset-x-0 top-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[1000] flex items-end justify-center bg-black/60 p-0 pb-2 sm:inset-0 sm:items-center sm:p-6"
          onClick={closeGenreModal}
        >
          <div
            id="genre-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="genre-modal-title"
            aria-describedby="genre-modal-desc"
            className="relative flex max-h-full w-full flex-col overflow-hidden border border-slate-700 bg-slate-900 sm:max-h-[85vh] sm:max-w-xl"
            onClick={(event) => event.stopPropagation()}
            onKeyDown={handleGenreModalKeyDown}
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-700 px-5 py-4">
              <div>
                <p className="kicker">Indeks lengkap</p>
                <h3 id="genre-modal-title" className="mt-1 text-lg font-extrabold text-slate-100">Genre lainnya</h3>
                <p id="genre-modal-desc" className="mt-1 text-xs text-slate-400">Pilih kategori lain. Angka menunjukkan total judul di Komiku.</p>
              </div>
              <button
                ref={genreCloseRef}
                type="button"
                onClick={closeGenreModal}
                aria-label="Tutup daftar genre"
                className="icon-btn"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              <div className="genre-index">
                {dropdownGenres.map((gen, idx) => (
                  <GenreCard
                    key={`genre-modal-${idx}`}
                    to={`/pustaka?genre=${encodeURIComponent(gen.slug)}`}
                    onClick={closeGenreModal}
                    title={gen.count ? `${gen.count.toLocaleString('id-ID')} komik di Komiku` : undefined}
                    name={gen.name}
                    index={idx + 1}
                    count={gen.count ? formatCompactCount(gen.count) : ''}
                    variant="tile"
                  />
                ))}
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
