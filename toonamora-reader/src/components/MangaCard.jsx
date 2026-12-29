import { Link } from 'react-router-dom';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  cleanChapterLabel,
  cleanDescToGenreAndView,
  isColored,
  mangaDetailPathFor,
} from '../lib/format';
import { coverUrl, proxyImageSrcSet, proxyImageVariant } from '../lib/covers';
import OriginFlag from './OriginFlag';
import MangaActionSheet from './MangaActionSheet';

const CARD_COVER_WIDTHS = [160, 240, 320, 400, 480];
const CARD_COVER_SIZES = '(min-width: 1024px) 180px, (min-width: 768px) 19vw, (min-width: 640px) 23vw, (min-width: 480px) 30vw, 46vw';
const RANKING_COVER_WIDTHS = [120, 160, 240, 320, 400];
const RANKING_COVER_SIZES = '(min-width: 900px) 180px, (min-width: 640px) 168px, 23vw';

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
  variant = 'default',
  rank,
  rankGenre = '',
  rankType = '',
  rankViews = '',
  rankMeter = 0,
}) {
  const cover = coverUrl(manga?.cover);
  const cardCoverSrcSet = proxyImageSrcSet(cover, CARD_COVER_WIDTHS);
  const cardCoverSrc = proxyImageVariant(cover, 320);
  const rankingCoverSrcSet = proxyImageSrcSet(cover, RANKING_COVER_WIDTHS);
  const rankingCoverSrc = proxyImageVariant(cover, 240);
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

  const target = to || mangaDetailPathFor(manga);
  const desc = description !== undefined ? description : cleanDescToGenreAndView(manga.desc);
  const chapter = cleanChapterLabel(manga.chapter || manga.latestChapterName);
  const hasFoot = showChapter && (chapter || progress !== null);
  const isRanking = variant === 'ranking';
  const rankNumber = rank ?? 1;
  const linkClassName = `manga-tile group${isRanking ? ' ranking-card' : ''} ${className}`.trim();

  const content = isRanking ? (
    <>
      <span className={`ranking-rank${rankNumber <= 3 ? ' is-top' : ''}`} aria-hidden="true">
        {rankNumber}
      </span>
      <div className="ranking-cover flex-shrink-0 relative overflow-hidden bg-slate-900">
        {cover && (
          <img
            src={rankingCoverSrc}
            srcSet={rankingCoverSrcSet}
            sizes={rankingCoverSrcSet ? RANKING_COVER_SIZES : undefined}
            alt={manga.title}
            width="120"
            height="160"
            className="h-full w-full object-cover"
            loading="lazy"
            decoding="async"
            onError={(event) => { event.currentTarget.style.display = 'none'; }}
          />
        )}
        <span className="manga-tile-badges ranking-badge">
          <CoverBadges manga={manga} />
        </span>
      </div>
      <div className="ranking-body flex min-w-0 flex-1 flex-col justify-center">
        <h3 className="ranking-title line-clamp-2 leading-snug">{manga.title}</h3>
        <div className="ranking-foot">
          <span className="ranking-chapter">{chapter || 'Tanpa chapter'}</span>
          <span className="ranking-inline-meta">
            {rankGenre && <span className="ranking-inline-genre">{rankGenre}</span>}
            {rankViews && (
              <span className="ranking-inline-views">
                {rankGenre ? ' · ' : ''}{rankViews} views
              </span>
            )}
          </span>
        </div>
      </div>
      <div className="ranking-meta">
        <div className="ranking-meta-top">
          {rankGenre && <span className="ranking-meta-genre">{rankGenre}</span>}
          {rankType && <span className="ranking-meta-type">{rankType}</span>}
        </div>
        {rankViews ? (
          <div className="ranking-meta-views">
            <span className="ranking-meta-number">{rankViews}</span>
            <span className="ranking-meta-unit">views</span>
          </div>
        ) : (
          <div className="ranking-meta-views ranking-meta-views--muted">
            Peringkat {manga.rank || rankNumber}
          </div>
        )}
        {rankMeter > 0 && (
          <div className="ranking-meter" aria-hidden="true">
            <span style={{ width: `${rankMeter}%` }} />
          </div>
        )}
      </div>
    </>
  ) : (
    <>
      <span className="manga-tile-cover">
        {cover && (
          <img
            src={cardCoverSrc}
            srcSet={cardCoverSrcSet}
            sizes={cardCoverSrcSet ? CARD_COVER_SIZES : undefined}
            alt={manga.title || ''}
            width="240"
            height="320"
            loading="lazy"
            decoding="async"
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
          />
        )}
        <span className="manga-tile-badges">
          <CoverBadges manga={manga} />
        </span>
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
    </>
  );

  return (
    <>
      <Link
        to={target}
        className={linkClassName}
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
      >
        {content}
      </Link>
      {sheetOpen && <MangaActionSheet manga={manga} onClose={closeSheet} />}
    </>
  );
}

export default memo(MangaCard);
