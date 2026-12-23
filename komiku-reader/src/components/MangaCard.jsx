import { Link } from 'react-router-dom';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanChapterLabel,
  cleanDescToGenreAndView,
  isColored,
} from '../lib/format';
import { coverUrl } from '../lib/covers';
import OriginFlag from './OriginFlag';
import MangaActionSheet from './MangaActionSheet';

export function CoverBadges({ manga }) {
  const type = (manga?.type || '').toLowerCase();
  const colored = isColored(manga);
  return (
    <span className="manga-tile-badge-left">
      <span
        className={`tile-color ${colored ? 'is-colored' : 'is-monochrome'}`}
        role="img"
        title={colored ? 'Berwarna' : 'Hitam putih'}
        aria-label={colored ? 'Berwarna' : 'Hitam putih'}
      >
        <span className="tile-color-fill" aria-hidden="true" />
      </span>
      <OriginFlag type={type} />
    </span>
  );
}

function MangaCard({
  manga,
  to,
  className = '',
  showDescription = true,
  showChapter = true,
  description,
  progress = null,
  onClick,
}) {
  const cover = coverUrl(manga?.cover);
  const [coverState, setCoverState] = useState(cover ? 'loading' : 'none');
  const [sheetOpen, setSheetOpen] = useState(false);
  const pressTimerRef = useRef(null);
  const pressOriginRef = useRef(null);
  const suppressClickUntilRef = useRef(0);
  const closeSheet = useCallback(() => setSheetOpen(false), []);

  useEffect(() => () => {
    if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
  }, []);

  if (!manga) return null;

  const cancelLongPress = () => {
    if (pressTimerRef.current) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const openActionSheet = () => {
    cancelLongPress();
    suppressClickUntilRef.current = Date.now() + 700;
    setSheetOpen(true);
  };

  const handleTouchStart = (event) => {
    if (event.touches.length !== 1) return;
    const touch = event.touches[0];
    pressOriginRef.current = { x: touch.clientX, y: touch.clientY };
    if (pressTimerRef.current) window.clearTimeout(pressTimerRef.current);
    pressTimerRef.current = window.setTimeout(openActionSheet, 500);
  };

  const handleTouchMove = (event) => {
    if (!pressOriginRef.current || !event.touches.length) return;
    const touch = event.touches[0];
    const moved = Math.hypot(
      touch.clientX - pressOriginRef.current.x,
      touch.clientY - pressOriginRef.current.y,
    );
    if (moved > 10) cancelLongPress();
  };

  const handleKeyDown = (event) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      openActionSheet();
    }
  };

  const handleClick = (event) => {
    if (sheetOpen || Date.now() < suppressClickUntilRef.current) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onClick?.(event);
  };

  // Slugs may contain '/' or already percent-encoded UTF-8, so the path
  // segment must be encoded exactly like the sitemap and deep links do.
  const target = to || `/manga/${encodeURIComponent(manga.slug)}`;
  const desc = description !== undefined ? description : cleanDescToGenreAndView(manga.desc);
  const chapter = cleanChapterLabel(manga.chapter || manga.latestChapterName);
  const hasFoot = showChapter && (chapter || progress !== null);

  return (
    <>
    <Link
      to={target}
      className={`manga-tile group ${className}`.trim()}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
        openActionSheet();
      }}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={cancelLongPress}
      onTouchCancel={cancelLongPress}
      aria-haspopup="dialog"
      aria-label={manga.title ? `Buka ${manga.title}` : undefined}
    >
      <span className="manga-tile-cover">
        {cover && (
          <img
            src={cover}
            alt={manga.title || ''}
            loading="lazy"
            decoding="async"
            onLoad={() => setCoverState('loaded')}
            onError={(event) => {
              event.currentTarget.style.display = 'none';
              setCoverState('error');
            }}
          />
        )}
        {coverState !== 'loading' && (
          <span className="manga-tile-badges">
            <CoverBadges manga={manga} />
          </span>
        )}
      </span>

      <span className="manga-tile-body">
        <span className="manga-tile-title line-clamp-2">{manga.title}</span>
        {showDescription && desc && <span className="manga-tile-desc line-clamp-1">{desc}</span>}
        {hasFoot && (
          <span className="manga-tile-foot">
            {progress !== null ? (
              <>
                <span className="manga-tile-progress" aria-hidden="true">
                  <span style={{ width: `${Math.max(0, Math.min(100, progress || 0))}%` }} />
                </span>
                <span className="manga-tile-foot-text">
                  {chapter ? `${chapter} · ` : ''}
                  {progress === 100 ? 'Selesai dibaca' : `Lanjut ${Math.round(progress || 0)}%`}
                </span>
              </>
            ) : (
              <span className="manga-tile-foot-text line-clamp-1">{chapter}</span>
            )}
          </span>
        )}
      </span>
    </Link>
    {sheetOpen && <MangaActionSheet manga={manga} onClose={closeSheet} />}
    </>
  );
}

export default memo(MangaCard);
