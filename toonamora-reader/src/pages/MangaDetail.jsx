import { useState, useEffect, useRef, useContext } from 'react';
import { useParams, Link, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowDownUp, Bookmark, BookOpen, Check, CheckCircle2, ChevronRight, Download, ExternalLink, Eye, EyeOff, ListChecks, ListPlus, Loader2, Share2, Star } from 'lucide-react';
import { MangaCacheContext } from '../App';
import MangaCard from '../components/MangaCard';
import BackIcon from '../components/BackIcon';
import MangaDetailSkeleton from '../components/MangaDetailSkeleton';
import NotFound from './NotFound';
import {
  chapterIdentityFromUrl,
  chapterNumberFromUrl,
  cleanChapterLabel,
  mangaDetailPath,
  mangaDetailHref,
  mangaReaderPath,
  mangaTypeFor,
  mangaTypeLabel,
  normalizeRouteSlug,
  primarySourceFor,
  selectedSourceFor,
  sourceLabelFor,
  sourceQueryValue,
} from '../lib/format';
import { loadMangaDetail, readCachedMangaDetail } from '../lib/mangaDetail';
import { readChapterSet, markChapterRead } from '../lib/readChapters';
import { addToDownloadQueue, useDownloadQueue } from '../lib/downloadQueue';
import {
  addToReadingQueue,
  queueEntryFromChapter,
  useReadingQueue,
} from '../lib/readingQueue';
import { useSmartBack } from '../lib/navigation';
import { useAuth } from '../lib/authContext';
import { fetchMalRating, setMalRating, useMalState } from '../lib/mal';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import { mangaShareUrl, shareLink } from '../lib/shareLink';
import { coverUrl, proxyImageSrcSet, proxyImageVariant } from '../lib/covers';
import { blockedContextFromError, blockedGenresFromError, createCatalogFilter, createGenreMatcher, normalizeGenreKey, revealGenres } from '../lib/genreFilters';
import {
  buildCatalogFilterSignature,
  fetchRecommendationCandidates,
  RECOMMENDATION_SIMILAR_CANDIDATES_PER_GENRE,
} from '../lib/recommendations';
import {
  SITE_URL,
  DEFAULT_ROBOTS,
  applySeo,
  truncateText,
  mangaPageTitle,
  absoluteUrl,
  pageGraph,
} from '../lib/seo';
import {
  catalogErrorText,
  isAbortError,
  isCatalogRequiredError,
  readCatalogJson,
} from '../lib/catalogApi';
import './MangaDetail.css';

const MAX_DESCRIPTION_LENGTH = 160;
const DETAIL_COVER_WIDTHS = [240, 320, 400, 480, 560, 640, 800];
const DETAIL_COVER_SIZES = '(min-width: 1120px) 270px, (min-width: 768px) 235px, 100vw';
const DETAIL_PREVIEW_WIDTHS = [400, 480, 640, 800, 960, 1200];
const DETAIL_PREVIEW_SIZES = '(min-width: 720px) 720px, 100vw';

const MAL_RATING_MOODS = [
  { label: 'Buruk', colors: ['#ff7b6e', '#ff9589'] },
  { label: 'Kurang', colors: ['#ff9d45', '#ffb266'] },
  { label: 'Biasa', colors: ['#f4c84f', '#f8d66d'] },
  { label: 'Bagus', colors: ['#a3e05a', '#b9ec74'] },
  { label: 'Mantap', colors: ['#5ddf8f', '#7ee9a6'] },
];

const MAL_RATING_FACES = Array.from({ length: 10 }, (_, index) => {
  const moodIndex = Math.floor(index / 2);
  const mood = MAL_RATING_MOODS[moodIndex];
  return {
    score: index + 1,
    mood: moodIndex,
    label: mood.label,
    color: mood.colors[index % 2],
  };
});

function MalRatingFaceGlyph({ mood }) {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      <circle className="detail-rating-face-disc" cx="24" cy="24" r="21" />
      <g className="detail-rating-face-features" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
        {mood === 0 ? (
          <>
            <path d="M12.6 15.4l7.2 2.6" />
            <path d="M35.4 15.4l-7.2 2.6" />
            <circle cx="17.4" cy="23" r="2" fill="currentColor" stroke="none" />
            <circle cx="30.6" cy="23" r="2" fill="currentColor" stroke="none" />
            <path d="M16.8 34.4c3.2-5 11.2-5 14.4 0" />
          </>
        ) : null}
        {mood === 1 ? (
          <>
            <path d="M12.6 18.6l6.8-2.7" />
            <path d="M35.4 18.6l-6.8-2.7" />
            <circle cx="17.4" cy="22.6" r="2.1" fill="currentColor" stroke="none" />
            <circle cx="30.6" cy="22.6" r="2.1" fill="currentColor" stroke="none" />
            <path d="M17.4 34.2c3-4 9.6-4 13.2 0" />
          </>
        ) : null}
        {mood === 2 ? (
          <>
            <circle cx="17.4" cy="21.4" r="2.2" fill="currentColor" stroke="none" />
            <circle cx="30.6" cy="21.4" r="2.2" fill="currentColor" stroke="none" />
            <path d="M17.4 32.8l13.2-1.4" />
          </>
        ) : null}
        {mood === 3 ? (
          <>
            <circle cx="17.4" cy="21" r="2.2" fill="currentColor" stroke="none" />
            <circle cx="30.6" cy="21" r="2.2" fill="currentColor" stroke="none" />
            <path d="M15.6 28.6c3 6.4 13.8 6.4 16.8 0" strokeWidth="2.9" />
          </>
        ) : null}
        {mood === 4 ? (
          <>
            <circle cx="17.4" cy="20.6" r="2.3" fill="currentColor" stroke="none" />
            <circle cx="30.6" cy="20.6" r="2.3" fill="currentColor" stroke="none" />
            <path d="M15.2 28.4h17.6c0 6.5-4 10.2-8.8 10.2s-8.8-3.7-8.8-10.2z" fill="currentColor" stroke="none" />
          </>
        ) : null}
      </g>
    </svg>
  );
}

function rawUrlDecode(value) {
  const encoder = new TextEncoder();
  const bytes = [];
  for (let i = 0; i < value.length; i += 1) {
    const char = value[i];
    if (char === '%' && /^[0-9a-fA-F]{2}$/.test(value.slice(i + 1, i + 3))) {
      bytes.push(parseInt(value.slice(i + 1, i + 3), 16));
      i += 2;
      continue;
    }
    const code = value.codePointAt(i);
    if (code > 0xffff) i += 1;
    bytes.push(...encoder.encode(String.fromCodePoint(code)));
  }
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes));
}

function decodeShareText(raw) {
  let clean = String(raw || '');
  if (clean) {
    if (typeof DOMParser !== 'undefined') {
      const parsed = new DOMParser().parseFromString(clean, 'text/html');
      clean = parsed.body?.textContent || '';
    } else {
      clean = clean.replace(/<[^>]*>/g, '');
    }
  }
  clean = clean.replace(/\s+/g, ' ').trim();
  if (clean === '') return '';
  if (clean.includes('%')) {
    const decoded = rawUrlDecode(clean);
    if (decoded) clean = decoded.replace(/\s+/g, ' ').trim();
  }
  return clean;
}

function compareCodePoints(a, b) {
  const left = Array.from(a);
  const right = Array.from(b);
  const len = Math.min(left.length, right.length);
  for (let i = 0; i < len; i += 1) {
    const diff = left[i].codePointAt(0) - right[i].codePointAt(0);
    if (diff !== 0) return diff < 0 ? -1 : 1;
  }
  return left.length - right.length;
}

function alternateTitlesFor(manga, title) {
  const titleKey = String(title || '').trim().replace(/\s+/g, ' ').toLowerCase();
  const seen = new Set();
  const list = [];
  const add = (raw) => {
    const value = String(raw || '').trim().replace(/\s+/g, ' ');
    if (!value) return;
    const key = value.toLowerCase();
    if (key === titleKey || seen.has(key)) return;
    seen.add(key);
    list.push(value);
  };
  if (Array.isArray(manga?.sources)) {
    manga.sources.forEach((source) => add(source?.title));
  }
  const altRaw = manga?.alt_title
    || manga?.metadata?.['Judul Alternatif:']
    || manga?.metadata?.['Judul alternatif:']
    || '';
  if (altRaw) {
    String(altRaw).split(/[,;|\n]|\s\/\s/).forEach(add);
  }
  return list.sort((a, b) => (
    Array.from(a).length - Array.from(b).length
    || compareCodePoints(a, b)
  ));
}

const chapterTitle = (chapter) => {
  const label = cleanChapterLabel(chapter?.label || '');
  if (!label) return 'Chapter';
  const match = label.match(/^Ch\.\s*(.+)$/i);
  return match ? `Chapter ${match[1]}` : label;
};

const chapterNumberValue = (chapter) => {
  if (chapter?.num !== undefined && chapter?.num !== null && chapter?.num !== '') {
    const number = Number(chapter.num);
    if (Number.isFinite(number)) return number;
  }
  return chapterNumberFromUrl(chapter?.url);
};

// Two manga can both have a `chapter-1`, so a bare chapter number is not a
// safe identity for the offline checkmark. Compare the whole chapter URL
// (minus query/hash and trailing slash) instead.
const chapterUrlKey = (url) => {
  const clean = String(url || '').split(/[?#]/)[0].replace(/\/+$/, '');
  return clean.toLowerCase();
};

function ChapterLink({ manga, slug, chapter, className, children, onSelect, selected, chapterUrlAttr }) {
  if (!chapter) return null;
  if (manga?.readerExternal) {
    return (
      <a href={chapter.url} target="_blank" rel="noopener noreferrer" className={className}>
        {children}
      </a>
    );
  }
  const selectable = typeof onSelect === 'function';
  const detailSlug = normalizeRouteSlug(manga?.canonical_slug || manga?.slug || slug || '');
  const detailPath = mangaDetailHref(manga, { includeSource: true });
  const detailType = manga?.canonical_type || mangaTypeFor(manga);
  return (
    <Link
      to={mangaReaderPath(manga, chapter.url)}
      state={{
        fromDetail: detailSlug,
        fromDetailIdx: window.history.state?.idx,
        fromDetailPath: detailPath,
        fromDetailType: detailType,
      }}
      className={`${className}${selectable ? ` is-selectable${selected ? ' is-selected' : ''}` : ''}`}
      aria-pressed={selectable ? selected : undefined}
      role={selectable ? 'button' : undefined}
      data-chapter-url={chapterUrlAttr}
      draggable={false}
      onDragStart={(event) => event.preventDefault()}
      onClick={(event) => {
        if (!selectable) return;
        event.preventDefault();
        event.stopPropagation();
        onSelect(chapter);
      }}
      onKeyDown={(event) => {
        if (!selectable || (event.key !== ' ' && event.key !== 'Spacebar')) return;
        event.preventDefault();
        onSelect(chapter);
      }}
    >
      {children}
      {selectable && (
        <span className="chapter-check" aria-hidden="true">
          {selected && <Check />}
        </span>
      )}
    </Link>
  );
}

export default function MangaDetail() {
  const { slug: routeSlugParam } = useParams();
  const slug = normalizeRouteSlug(routeSlugParam || '');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedSource = (searchParams.get('sumber') || '').trim().toLowerCase();
  const goBack = useSmartBack('/');
  const { setDetailCache } = useContext(MangaCacheContext);
  const offlineDownloads = supportsOfflineDownloads();

  const initialDetail = readCachedMangaDetail(slug, requestedSource);
  const [manga, setManga] = useState(initialDetail);
  const [mangaLoadedKey, setMangaLoadedKey] = useState(initialDetail ? `${slug}::${requestedSource}` : '');
  const [loading, setLoading] = useState(!initialDetail);
  const [error, setError] = useState(null);
  const [chapterFilter, setChapterFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('desc');
  const [isBookmarked, setIsBookmarked] = useState(false);
  const [activeTab, setActiveTab] = useState('chapter');
  const [blockedGenres, setBlockedGenres] = useState(null);
  const [blockedInfo, setBlockedInfo] = useState(null);
  const [historyItem, setHistoryItem] = useState(null);
  const [readChapters, setReadChapters] = useState(() => readChapterSet(
    normalizeRouteSlug(initialDetail?.canonical_slug || slug),
  ));
  const [savedChapterKeys, setSavedChapterKeys] = useState(() => new Set());
  const downloadQueue = useDownloadQueue();
  const readingQueue = useReadingQueue();
  const [selectMode, setSelectMode] = useState(false);
  const [selectedChapters, setSelectedChapters] = useState(() => new Set());
  const [queueNote, setQueueNote] = useState('');
  const [shareNote, setShareNote] = useState('');
  const { user } = useAuth();
  const mal = useMalState();
  const [malRating, setMalRating] = useState(0);
  const [malRatingHover, setMalRatingHover] = useState(0);
  const [malRatingBusy, setMalRatingBusy] = useState(false);
  const [malRatingNote, setMalRatingNote] = useState({ text: '', isError: false });
  const pickerRequested = searchParams.get('pilih') === 'antrean';
  const lastPickerKeyRef = useRef('');
  const selectModeRef = useRef(selectMode);
  const visibleChapterUrlsRef = useRef([]);
  const selectedChaptersRef = useRef(new Set());
  const fetchedSelectionRef = useRef('');

  const [previewData, setPreviewData] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState(null);

  const [similarData, setSimilarData] = useState(null);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [similarError, setSimilarError] = useState(null);
  const [catalogFilterSignature, setCatalogFilterSignature] = useState(
    () => buildCatalogFilterSignature(),
  );
  const [isDesktop, setIsDesktop] = useState(window.innerWidth >= 768);

  const routeKey = `${slug}::${requestedSource}`;
  const activeCanonicalSlug = manga ? normalizeRouteSlug(manga.canonical_slug || manga.slug || '') : '';
  const canonicalSlug = activeCanonicalSlug || slug;
  const canonicalType = manga ? (manga.canonical_type || mangaTypeFor(manga)) : 'manga';
  const selectedSource = manga ? selectedSourceFor(manga) : '';
  const primarySource = manga ? primarySourceFor(manga) : '';
  const sourceSlug = manga ? normalizeRouteSlug(manga.source_slug || '') : '';
  // Tanpa `sumber`, URL mengarah ke sumber primary. Jangan anggap data sumber
  // lain sudah cocok, agar sinkronisasi URL tidak mengembalikan pilihan lama.
  const effectiveRequestedSource = requestedSource || primarySource || 'komiku';
  const routeMatchesManga = Boolean(manga) && (
    slug === activeCanonicalSlug
    || (sourceSlug && slug === sourceSlug)
  ) && effectiveRequestedSource === selectedSource;
  const detailReady = Boolean(manga && (mangaLoadedKey === routeKey || routeMatchesManga));

  useEffect(() => {
    const handleResize = () => setIsDesktop(window.innerWidth >= 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const refreshFilterSignature = () => {
      const next = buildCatalogFilterSignature();
      setCatalogFilterSignature((prev) => (prev === next ? prev : next));
    };
    window.addEventListener('toonamora:genres-changed', refreshFilterSignature);
    window.addEventListener('toonamora:settings', refreshFilterSignature);
    window.addEventListener('storage', refreshFilterSignature);
    return () => {
      window.removeEventListener('toonamora:genres-changed', refreshFilterSignature);
      window.removeEventListener('toonamora:settings', refreshFilterSignature);
      window.removeEventListener('storage', refreshFilterSignature);
    };
  }, []);

  useEffect(() => {
    setSimilarData(null);
    setSimilarError(null);
  }, [catalogFilterSignature]);

  useEffect(() => {
    selectModeRef.current = selectMode;
  }, [selectMode]);

  useEffect(() => {
    selectedChaptersRef.current = selectedChapters;
  }, [selectedChapters]);

  useEffect(() => {
    const DRAG_THRESHOLD_PX = 8;
    const CIRCLE_DRAG_PX = 12;
    const LONG_PRESS_MS = 450;

    let longPressTimer = 0;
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
      if (!url) return;
      setSelectedChapters((prev) => {
        const next = new Set(prev);
        if (next.has(url)) next.delete(url);
        else next.add(url);
        return next;
      });
    };

    const applyRange = (baseSelection, fromUrl, toUrl, intent) => {
      const urls = visibleChapterUrlsRef.current;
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

    const linkAt = (x, y) => {
      if (!document.elementFromPoint) return null;
      const el = document.elementFromPoint(x, y);
      return el?.closest?.('.chapter-grid .chapter-link[data-chapter-url]') || null;
    };

    const applyAt = (x, y) => {
      if (!gesture || gesture.mode !== 'drag') return;
      const link = linkAt(x, y);
      if (!link) return;
      const url = link.getAttribute('data-chapter-url');
      if (!url || url === gesture.lastUrl) return;
      gesture.lastUrl = url;
      applyRange(gesture.baseSelection, gesture.startUrl, url, gesture.intent);
    };

    const edgeSpeed = (y) => {
      const edge = Math.min(110, window.innerHeight * 0.2);
      if (y < edge) return -Math.max(1, Math.round(((edge - y) / edge) * 14));
      const bottom = window.innerHeight - edge;
      if (y > bottom) return Math.max(1, Math.round(((y - bottom) / edge) * 14));
      return 0;
    };

    const scrollTick = () => {
      scrollFrame = 0;
      if (!gesture || gesture.mode !== 'drag') return;
      const speed = edgeSpeed(pointer.y);
      if (!speed) return;
      window.scrollBy(0, speed);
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
      const enteringSelect = !gesture.inSelect;
      gesture.mode = 'drag';
      gesture.intent = gesture.startSelected ? 'deselect' : 'select';
      gesture.lastUrl = '';
      suppressClick = true;
      if (enteringSelect) {
        gesture.inSelect = true;
        selectModeRef.current = true;
        setSelectMode(true);
        setQueueNote('');
      }
      try {
        navigator.vibrate?.(8);
      } catch {}
      applyRange(gesture.baseSelection, gesture.startUrl, gesture.startUrl, gesture.intent);
      applyAt(pointer.x, pointer.y);
      updateAutoScroll();
    };

    const cancelGesture = () => {
      clearLongPress();
      stopScroll();
      gesture = null;
    };

    const completePendingTap = () => {
      if (!gesture || gesture.mode !== 'pending' || gesture.pointerType === 'mouse' || !gesture.inSelect) {
        return false;
      }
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
      const link = event.target?.closest?.('.chapter-grid .chapter-link[data-chapter-url]');
      if (!link) return;
      lastPointerType = event.pointerType || 'mouse';
      cancelGesture();
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      const inSelect = selectModeRef.current;
      const pointerType = event.pointerType || 'mouse';
      const startUrl = link.getAttribute('data-chapter-url');
      const startSelected = link.classList.contains('is-selected');
      const isCircle = Boolean(event.target?.closest?.('.chapter-check'));
      gesture = {
        pointerId: event.pointerId,
        pointerType,
        startX: event.clientX,
        startY: event.clientY,
        startUrl,
        startSelected,
        baseSelection: new Set(selectedChaptersRef.current),
        inSelect,
        mode: 'pending',
        intent: 'select',
        lastUrl: '',
      };
      if (pointerType === 'mouse') {
        if (!inSelect) gesture.mode = 'cancelled';
        return;
      }
      if (inSelect && isCircle) {
        suppressClick = true;
        clearSuppressSoon();
        toggleUrl(startUrl);
        gesture.mode = 'circle';
        gesture.intent = startSelected ? 'deselect' : 'select';
        return;
      }
      const pointerId = event.pointerId;
      longPressTimer = window.setTimeout(() => {
        longPressTimer = 0;
        if (!gesture || gesture.pointerId !== pointerId || gesture.mode !== 'pending') return;
        startDrag();
      }, LONG_PRESS_MS);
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
      if (gesture.mode !== 'pending' || dist < DRAG_THRESHOLD_PX) return;
      if (gesture.pointerType === 'mouse') startDrag();
      else cancelGesture();
    };

    const onPointerUp = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      if (completePendingTap()) return;
      if (gesture.mode === 'drag' && suppressClick) clearSuppressSoon();
      cancelGesture();
    };

    const onPointerCancel = (event) => {
      if (!gesture || event.pointerId !== gesture.pointerId) return;
      // Touches stay tracked by touchmove/touchend below; some WebViews emit
      // pointercancel as soon as a drag begins even when scrolling is blocked.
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
      if (gesture.mode === 'pending' && dist >= DRAG_THRESHOLD_PX) cancelGesture();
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

    const onScroll = () => {
      if (gesture && gesture.mode === 'pending') cancelGesture();
    };

    const onContextMenu = (event) => {
      if (lastPointerType !== 'touch' && lastPointerType !== 'pen') return;
      if (event.target?.closest?.('.chapter-grid .chapter-link')) event.preventDefault();
    };

    const onClickCapture = (event) => {
      if (!suppressClick) return;
      if (!event.target?.closest?.('.chapter-grid .chapter-link')) return;
      event.preventDefault();
      event.stopPropagation();
      suppressClick = false;
      if (suppressTimer) {
        window.clearTimeout(suppressTimer);
        suppressTimer = 0;
      }
    };

    const onDragStart = (event) => {
      if (event.target?.closest?.('.chapter-grid .chapter-link')) event.preventDefault();
    };

    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    document.addEventListener('touchmove', onTouchMove, { passive: false, capture: true });
    document.addEventListener('touchend', onTouchEnd, true);
    document.addEventListener('touchcancel', onTouchEnd, true);
    document.addEventListener('scroll', onScroll, true);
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
      document.removeEventListener('scroll', onScroll, true);
      document.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('click', onClickCapture, true);
      document.removeEventListener('dragstart', onDragStart);
    };
  }, []);

  const [showFullInfo, setShowFullInfo] = useState(false);
  const [hasClippedSynopsis, setHasClippedSynopsis] = useState(false);
  const infoSectionRef = useRef(null);
  const synopsisRef = useRef(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    setShowFullInfo(false);
    setChapterFilter('all');
    setSelectMode(false);
    setSelectedChapters(new Set());
    setQueueNote('');
    lastPickerKeyRef.current = '';
  }, [canonicalSlug, selectedSource]);

  useEffect(() => {
    if (!pickerRequested) {
      lastPickerKeyRef.current = '';
      return;
    }
    if (!manga || !detailReady || manga.readerExternal || !(manga.chapters?.length > 0)) return;
    const pickerKey = `${canonicalSlug}::${selectedSource}::antrean`;
    if (lastPickerKeyRef.current === pickerKey) return;
    lastPickerKeyRef.current = pickerKey;
    setSelectMode(true);
    setSelectedChapters(new Set());
    setQueueNote('');
  }, [pickerRequested, manga, detailReady, canonicalSlug, selectedSource]);

  useEffect(() => {
    if (!offlineDownloads) {
      setSavedChapterKeys(new Set());
      return undefined;
    }
    let cancelled = false;
    fetch('/api/downloads')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        setSavedChapterKeys(new Set(
          (data.downloads || []).map((item) => chapterUrlKey(item.chapter_url)),
        ));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [offlineDownloads]);

  useEffect(() => {
    if (showFullInfo) return;

    const el = synopsisRef.current;
    if (!el) {
      setHasClippedSynopsis(false);
      return;
    }

    let cancelled = false;
    const measure = () => {
      if (!cancelled) setHasClippedSynopsis(el.scrollHeight > el.clientHeight + 1);
    };

    measure();
    window.addEventListener('resize', measure);
    document.fonts?.ready?.then(measure).catch(() => {});

    return () => {
      cancelled = true;
      window.removeEventListener('resize', measure);
    };
  }, [manga?.desc, blockedInfo?.desc, showFullInfo, isDesktop, canonicalSlug]);

  useEffect(() => {
    const key = `${slug}::${requestedSource}`;
    setBlockedGenres(null);
    setBlockedInfo(null);
    setPreviewData(null);
    setPreviewError(null);
    setSimilarData(null);
    setSimilarError(null);
    setActiveTab('chapter');

    const cached = readCachedMangaDetail(slug, requestedSource);
    if (cached) {
      const cachedGenres = Array.isArray(cached.genres) ? cached.genres : [];
      const cachedMatcher = createGenreMatcher();
      const cachedBlocked = [...new Set(
        cachedGenres
          .filter((genre) => cachedMatcher.isGenreHidden(genre, genre))
          .map((genre) => String(genre).trim())
          .filter(Boolean),
      )];
      if (cachedBlocked.length > 0) {
        setBlockedGenres(cachedBlocked);
        setBlockedInfo({
          title: cached.title || '',
          cover: cached.cover || '',
          type: cached.canonical_type || cached.type || '',
          desc: cached.desc || '',
          genres: cachedGenres,
          metadata: cached.metadata && typeof cached.metadata === 'object' ? cached.metadata : {},
          source: cached.source || '',
          sourceLabel: cached.sourceLabel || '',
          sources: Array.isArray(cached.sources) ? cached.sources : [],
        });
      } else {
        setBlockedGenres(null);
        setBlockedInfo(null);
      }
      setManga(cached);
      setMangaLoadedKey(key);
      setLoading(false);
      setError(null);
    } else {
      setManga(null);
      setMangaLoadedKey('');
      setLoading(true);
      setError(null);
    }

    if (cached && fetchedSelectionRef.current === key) {
      return undefined;
    }

    let cancelled = false;
    const addBlocked = (value) => {
      if (!value) return;
      try {
        const blockedSlugs = JSON.parse(localStorage.getItem('local_blocked_slugs') || '[]');
        if (!Array.isArray(blockedSlugs)) return;
        if (!blockedSlugs.includes(value)) {
          blockedSlugs.push(value);
          localStorage.setItem('local_blocked_slugs', JSON.stringify(blockedSlugs));
        }
      } catch (e) {}
    };
    const healBlocked = (value) => {
      if (!value) return;
      try {
        const blockedSlugs = JSON.parse(localStorage.getItem('local_blocked_slugs') || '[]');
        if (Array.isArray(blockedSlugs) && blockedSlugs.includes(value)) {
          localStorage.setItem(
            'local_blocked_slugs',
            JSON.stringify(blockedSlugs.filter((entry) => entry !== value)),
          );
        }
      } catch (e) {}
    };

    const fetchManga = async () => {
      try {
        const data = await loadMangaDetail(slug, { source: requestedSource, refresh: true });
        if (cancelled) return;
        const loadedCanonical = normalizeRouteSlug(data.canonical_slug || data.slug || slug);
        const loadedKey = `${loadedCanonical}::${sourceQueryValue(selectedSourceFor(data), primarySourceFor(data))}`;
        fetchedSelectionRef.current = loadedKey;
        setManga(data);
        setMangaLoadedKey(`${slug}::${requestedSource}`);
        setBlockedGenres(null);
        setBlockedInfo(null);
        setError(null);
        setDetailCache(prev => ({
          ...prev,
          [loadedCanonical]: data,
          ...(loadedCanonical !== slug ? { [slug]: data } : {}),
        }));
        // Heal entries that older builds added on network failures.
        healBlocked(loadedCanonical);
        healBlocked(slug);

        if (data.genres && data.genres.length > 0) {
          const genreMatcher = createGenreMatcher();
          const blocked = [...new Set(
            data.genres
              .filter((genre) => genreMatcher.isGenreHidden(genre, genre))
              .map((genre) => String(genre).trim())
              .filter(Boolean),
          )];
          if (blocked.length > 0) {
            setBlockedGenres(blocked);
            setBlockedInfo({
              title: data.title || '',
              cover: data.cover || '',
              type: data.canonical_type || data.type || '',
              desc: data.desc || '',
              genres: Array.isArray(data.genres) ? data.genres : [],
              metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata : {},
              source: data.source || '',
              sourceLabel: data.sourceLabel || '',
              sources: Array.isArray(data.sources) ? data.sources : [],
            });
            addBlocked(loadedCanonical);
            addBlocked(slug);
            setLoading(false);
            return;
          }
        }

        if (data.genres && data.genres.length > 0) {
          const visits = JSON.parse(localStorage.getItem('toonamora_visits') || '[]');
          const existing = visits.findIndex(v => v.slug === loadedCanonical);
          const visitItem = {
            slug: loadedCanonical,
            title: data.title,
            genres: data.genres,
            type: data.canonical_type || mangaTypeFor(data),
            source: selectedSourceFor(data),
            primarySource: primarySourceFor(data),
            timestamp: Date.now(),
            visitCount: existing >= 0 ? (visits[existing].visitCount || 1) + 1 : 1,
          };
          if (existing >= 0) visits.splice(existing, 1);
          visits.unshift(visitItem);
          localStorage.setItem('toonamora_visits', JSON.stringify(visits.slice(0, 50)));
          window.dispatchEvent(new Event('toonamora:visits'));
        }
      } catch (err) {
        if (cancelled) return;
        // A timeout or an offline server error is not a content block.
        // Only a real 403 may hide this title from the home feed.
        if (err?.status === 403) addBlocked(slug);
        const blocked = blockedGenresFromError(err);
        if (blocked.length > 0 || (err?.status === 403 && err?.code === 'genre_blocked')) {
          setBlockedGenres(blocked.length > 0 ? blocked : ['Sensitif']);
          setBlockedInfo(blockedContextFromError(err));
          setError(null);
          return;
        }
        if (!isCatalogRequiredError(err)) {
          setError(catalogErrorText(err, err?.message || 'Detail judul gagal dimuat.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchManga();
    return () => { cancelled = true; };
  }, [slug, requestedSource, setDetailCache]);

  // Samakan URL ke slug kanonik + prefix tipe + sumber non-primary.
  useEffect(() => {
    if (!manga || !detailReady || error || blockedGenres) return;
    const targetPath = mangaDetailPath(canonicalSlug, canonicalType);
    const nextParams = new URLSearchParams(searchParams);
    const sumber = sourceQueryValue(selectedSource, primarySource);
    if (sumber) nextParams.set('sumber', sumber);
    else nextParams.delete('sumber');
    const query = nextParams.toString();
    const target = `${targetPath}${query ? `?${query}` : ''}`;
    if (target === `${location.pathname}${location.search}`) return;
    navigate(target, { replace: true, state: location.state });
  }, [
    manga,
    detailReady,
    error,
    blockedGenres,
    canonicalSlug,
    canonicalType,
    selectedSource,
    primarySource,
    searchParams,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);

  useEffect(() => {
    if (manga) {
      const savedBookmarks = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
      setIsBookmarked(Array.isArray(savedBookmarks) && savedBookmarks.some(
        (entry) => normalizeRouteSlug(entry?.slug || '') === canonicalSlug,
      ));
    }
  }, [manga, canonicalSlug]);

  useEffect(() => {
    try {
      const history = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
      const item = Array.isArray(history)
        ? history.find((entry) => normalizeRouteSlug(entry?.slug || '') === canonicalSlug) || null
        : null;
      setHistoryItem(item);
      if (item?.chapterUrl) {
        markChapterRead(canonicalSlug, item.chapterUrl);
      }
    } catch {
      setHistoryItem(null);
    }
    setReadChapters(readChapterSet(canonicalSlug));
  }, [canonicalSlug]);

  useEffect(() => {
    setMalRating(0);
    setMalRatingHover(0);
    setMalRatingNote({ text: '', isError: false });
    if (!user?.id || !mal.loaded || !mal.connected || !canonicalSlug) return undefined;
    let cancelled = false;
    fetchMalRating(user.id, canonicalSlug)
      .then((data) => {
        if (cancelled || !data) return;
        setMalRating(Number(data.score) || 0);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user?.id, mal.loaded, mal.connected, mal.lastSyncAt, canonicalSlug]);

  // Sinkronisasi bisa mengubah bookmark/riwayat/chapter terbaca saat halaman
  // detail sedang terbuka. Segarkan penanda tanpa perlu reload.
  useEffect(() => {
    const refreshBookmark = () => {
      try {
        const saved = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
        setIsBookmarked(Array.isArray(saved) && saved.some(
          (entry) => normalizeRouteSlug(entry?.slug || '') === canonicalSlug,
        ));
      } catch {
        /* biarkan nilai sebelumnya */
      }
    };
    const refreshHistory = () => {
      try {
        const history = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
        setHistoryItem(Array.isArray(history)
          ? history.find((entry) => normalizeRouteSlug(entry?.slug || '') === canonicalSlug) || null
          : null);
      } catch {
        /* biarkan nilai sebelumnya */
      }
    };
    const refreshRead = () => setReadChapters(readChapterSet(canonicalSlug));

    window.addEventListener('toonamora:bookmarks', refreshBookmark);
    window.addEventListener('toonamora:history', refreshHistory);
    window.addEventListener('toonamora:read-chapters', refreshRead);
    return () => {
      window.removeEventListener('toonamora:bookmarks', refreshBookmark);
      window.removeEventListener('toonamora:history', refreshHistory);
      window.removeEventListener('toonamora:read-chapters', refreshRead);
    };
  }, [canonicalSlug]);

  const toggleBookmark = () => {
    if (!manga) return;
    const savedBookmarks = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
    const existingIdx = savedBookmarks.findIndex(
      (entry) => normalizeRouteSlug(entry?.slug || '') === canonicalSlug,
    );

    if (existingIdx >= 0) {
      savedBookmarks.splice(existingIdx, 1);
      setIsBookmarked(false);
    } else {
      savedBookmarks.unshift({
        slug: canonicalSlug,
        title: manga.title || canonicalSlug,
        cover: manga.cover || '',
        type: canonicalType,
        source: selectedSource,
        primarySource,
        sourceSlug: manga.source_slug || '',
        sourceLabel: manga.sourceLabel || sourceLabelFor(selectedSource),
        genres: [...new Set([
          ...(Array.isArray(manga.genres) ? manga.genres : []),
          ...(Array.isArray(manga.db_genres) ? manga.db_genres : []),
        ].map((genre) => String(genre || '').trim()).filter(Boolean))].slice(0, 30),
        timestamp: Date.now(),
      });
      setIsBookmarked(true);
    }
    localStorage.setItem('toonamora_bookmarks', JSON.stringify(savedBookmarks));
    window.dispatchEvent(new Event('toonamora:bookmarks'));
  };

  const handleMalRating = async (value) => {
    if (!user?.id || malRatingBusy || !mal.connected) return;
    const nextScore = value === malRating && value > 0 ? 0 : value;
    setMalRatingBusy(true);
    setMalRatingNote({ text: '', isError: false });
    try {
      const result = await setMalRating(user.id, canonicalSlug, nextScore);
      const savedScore = Number.isFinite(Number(result?.score)) ? Number(result.score) : nextScore;
      setMalRating(savedScore);
      setMalRatingHover(0);
      setMalRatingNote({ text: '', isError: false });
    } catch (err) {
      setMalRatingNote({
        text: err?.message || 'Rating gagal disimpan ke MyAnimeList.',
        isError: true,
      });
    } finally {
      setMalRatingBusy(false);
    }
  };

  const handleShare = async () => {
    const shareTitle = String(manga?.title || blockedInfo?.title || canonicalSlug || '').trim();
    if (!shareTitle) return;
    const shareType = manga ? canonicalType : mangaTypeFor({
      type: blockedInfo?.type || '',
      metadata: blockedInfo?.metadata || {},
      slug: canonicalSlug,
    });
    const shareSource = manga
      ? selectedSource
      : String(blockedInfo?.source || '').trim().toLowerCase();
    const sharePrimary = manga ? primarySource : shareSource;
    const result = await shareLink({
      title: shareTitle,
      text: `${shareTitle} di ToonAmora`,
      url: mangaShareUrl(canonicalSlug, {
        type: shareType,
        source: shareSource,
        primary: sharePrimary,
      }),
    });
    if (result === 'copied') {
      setShareNote('Link disalin. Tempel di WhatsApp atau aplikasi lain.');
    } else if (result === 'failed') {
      setShareNote('Link gagal disalin. Coba lagi.');
    } else {
      return;
    }
    window.setTimeout(() => setShareNote(''), 4000);
  };

  useEffect(() => {
    if (blockedGenres?.length) return undefined;
    if (!(activeTab === 'preview' && !manga?.readerExternal && manga?.chapters?.length > 0 && !previewData && !previewError)) {
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    const fetchPreview = async () => {
      setPreviewLoading(true);
      try {
        const firstChapter = manga.chapters[manga.chapters.length - 1];
        const res = await fetch(
          `/api/chapter?url=${encodeURIComponent(firstChapter.url)}`,
          { signal: controller.signal },
        );
        const data = await readCatalogJson(res);
        if (cancelled) return;
        if (data.error) throw new Error(data.error);
        setPreviewData(data);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        if (!isCatalogRequiredError(err)) {
          setPreviewError(catalogErrorText(err, 'Preview gagal dimuat.'));
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    };
    fetchPreview();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeTab, manga, blockedGenres, previewData, previewError]);

  useEffect(() => {
    if (blockedGenres?.length) return undefined;
    if (!(activeTab === 'similar' || isDesktop) || similarData || similarError) return undefined;

    const catalogFilter = createCatalogFilter();
    const rawGenres = [...new Set(
      [...(manga?.genres || []), ...(manga?.db_genres || [])]
        .map(g => String(g).trim())
        .filter(Boolean),
    )];
    if (rawGenres.length === 0) return undefined;

    const sourceGenres = [];
    const seenGenres = new Set();
    for (const genre of rawGenres) {
      const key = normalizeGenreKey(genre);
      if (!key || seenGenres.has(key) || catalogFilter.isGenreHidden(genre, genre)) continue;
      seenGenres.add(key);
      sourceGenres.push(genre);
      if (sourceGenres.length >= 4) break;
    }
    if (sourceGenres.length === 0) return undefined;

    const excludedSlugs = new Set([normalizeRouteSlug(canonicalSlug)]);
    const addExcludedList = (key) => {
      try {
        const list = JSON.parse(localStorage.getItem(key) || '[]');
        if (!Array.isArray(list)) return;
        list.forEach((entry) => {
          const slug = normalizeRouteSlug(entry?.slug || '');
          if (slug) excludedSlugs.add(slug);
        });
      } catch {
        /* localStorage tidak tersedia: tetap kecualikan judul aktif. */
      }
    };
    addExcludedList('toonamora_history');
    addExcludedList('toonamora_bookmarks');
    try {
      const readStore = JSON.parse(localStorage.getItem('toonamora_read_chapters') || '{}');
      if (readStore && typeof readStore === 'object' && !Array.isArray(readStore)) {
        Object.keys(readStore).forEach((slug) => {
          const clean = normalizeRouteSlug(slug);
          if (clean) excludedSlugs.add(clean);
        });
      }
    } catch {
      /* abaikan penyimpanan chapter yang rusak */
    }

    const wantedGenres = new Set(sourceGenres.map(normalizeGenreKey));
    const controller = new AbortController();
    let cancelled = false;
    const fetchSimilar = async () => {
      setSimilarLoading(true);
      setSimilarError(null);
      try {
        // Ambil beberapa genre teratas dengan kandidat lebih dalam dari 24
        // judul terbaru per genre, lalu buang judul yang sudah dibaca/disimpan.
        const groups = await fetchRecommendationCandidates(sourceGenres, {
          limit: RECOMMENDATION_SIMILAR_CANDIDATES_PER_GENRE,
          signal: controller.signal,
        });
        if (cancelled) return;

        const candidates = new Map();
        groups.forEach(({ genre, results }) => {
          results.forEach(item => {
            if (!item?.slug) return;
            const slug = normalizeRouteSlug(item.slug);
            if (!slug || excludedSlugs.has(slug) || !catalogFilter.isAllowed(item)) return;

            const existing = candidates.get(item.slug) || { manga: item, hits: 0, shared: 0 };
            existing.hits += 1;

            const itemGenres = Array.isArray(item.db_genres) && item.db_genres.length > 0
              ? item.db_genres.map(normalizeGenreKey)
              : [normalizeGenreKey(genre)];
            const shared = itemGenres.filter(g => wantedGenres.has(g)).length;
            existing.shared = Math.max(existing.shared, shared);

            candidates.set(item.slug, existing);
          });
        });

        const ranked = [...candidates.values()]
          .sort((a, b) => {
            if (b.shared !== a.shared) return b.shared - a.shared;
            if (b.hits !== a.hits) return b.hits - a.hits;
            const aType = mangaTypeFor(a.manga) === canonicalType ? 1 : 0;
            const bType = mangaTypeFor(b.manga) === canonicalType ? 1 : 0;
            return bType - aType;
          })
          .slice(0, 12)
          .map(item => item.manga);

        setSimilarData(ranked);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        if (!isCatalogRequiredError(err)) {
          setSimilarError(catalogErrorText(err, 'Gagal memuat rekomendasi.'));
        }
      } finally {
        if (!cancelled) setSimilarLoading(false);
      }
    };
    fetchSimilar();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeTab, isDesktop, manga, blockedGenres, similarData, similarError, canonicalSlug, canonicalType, catalogFilterSignature]);

  useEffect(() => {
    if (!manga || !detailReady || error) return;
    const title = String(manga.title || canonicalSlug).trim() || canonicalSlug;
    const typeLabel = mangaTypeLabel(manga);
    const canonicalPath = mangaDetailPath(canonicalSlug, canonicalType);
    const canonical = `${SITE_URL}${canonicalPath}`;
    const alternates = alternateTitlesFor(manga, title);
    const synopsis = decodeShareText(manga.desc || '');
    let description = truncateText(synopsis, MAX_DESCRIPTION_LENGTH);
    if (!description) {
      description = truncateText(
        `Baca ${title} bahasa Indonesia gratis di ToonAmora.`,
        MAX_DESCRIPTION_LENGTH,
      );
    }
    if (alternates.length > 0) {
      const altList = alternates.slice(0, 3).join(', ');
      const suffix = ` Judul alternatif: ${altList}.`;
      const firstAlt = alternates[0].toLowerCase();
      if (
        !description.toLowerCase().includes(firstAlt)
        && Array.from(description + suffix).length <= MAX_DESCRIPTION_LENGTH
      ) {
        description += suffix;
      }
    }
    const pageTitle = mangaPageTitle(title, typeLabel, alternates);

    const sourceQuery = sourceQueryValue(selectedSource, primarySource);
    const shareImage = `${SITE_URL}/api/share_image?slug=${encodeURIComponent(canonicalSlug)}&v=2${sourceQuery ? `&sumber=${encodeURIComponent(sourceQuery)}` : ''}`;
    const comic = {
      '@type': 'ComicStory',
      '@id': `${canonical}#comic`,
      name: title,
      url: canonical,
      description,
      inLanguage: 'id-ID',
      isPartOf: { '@id': `${SITE_URL}/#website` },
    };
    if (alternates.length > 0) {
      comic.alternateName = alternates.length === 1 ? alternates[0] : alternates;
    }
    if (Array.isArray(manga.genres) && manga.genres.length > 0) {
      comic.genre = manga.genres.map(String);
    }
    const image = absoluteUrl(manga.cover);
    if (image) comic.image = image;
    applySeo({
      title: pageTitle,
      description,
      canonicalPath,
      robots: DEFAULT_ROBOTS,
      type: 'article',
      image: shareImage,
      imageAlt: `Sampul ${title}`,
      imageType: 'image/jpeg',
      imageWidth: 1200,
      imageHeight: 630,
      jsonLd: pageGraph('WebPage', pageTitle, description, canonical, [
        ['Beranda', `${SITE_URL}/`],
        ['Pustaka', `${SITE_URL}/pustaka`],
        [title, canonical],
      ], [comic]),
    });
  }, [manga, detailReady, canonicalSlug, canonicalType, error, selectedSource, primarySource]);

  if (loading) {
    return <MangaDetailSkeleton />;
  }

  if (blockedGenres?.length) {
    const blockedTitle = String(blockedInfo?.title || manga?.title || '').trim();
    const blockedCover = coverUrl(blockedInfo?.cover || manga?.cover || '');
    const blockedCoverSrcSet = proxyImageSrcSet(blockedCover, DETAIL_COVER_WIDTHS);
    const blockedTypeRaw = String(blockedInfo?.type || manga?.canonical_type || manga?.type || '').trim();
    const blockedMetaSource = blockedInfo?.metadata && Object.keys(blockedInfo.metadata).length > 0
      ? blockedInfo.metadata
      : (manga?.metadata || {});
    const blockedTypeLabel = (blockedTypeRaw || manga?.typeLabel)
      ? mangaTypeLabel({ type: blockedTypeRaw, metadata: blockedMetaSource, typeLabel: manga?.typeLabel })
      : 'Judul';
    const blockedDesc = String(blockedInfo?.desc ?? manga?.desc ?? '').trim();
    const infoGenres = Array.isArray(blockedInfo?.genres) ? blockedInfo.genres : [];
    const mangaGenres = Array.isArray(manga?.genres) ? manga.genres : [];
    const displayedGenres = [...new Set(
      (infoGenres.length > 0 ? infoGenres : (mangaGenres.length > 0 ? mangaGenres : blockedGenres))
        .map((genre) => String(genre || '').trim())
        .filter(Boolean),
    )];
    const hiddenGenreKeys = new Set(blockedGenres.map((genre) => normalizeGenreKey(genre)));
    const blockedSourceKey = String(blockedInfo?.source || manga?.source || '').trim().toLowerCase();
    const blockedSourceName = String(blockedInfo?.sourceLabel || manga?.sourceLabel || '').trim()
      || (blockedSourceKey ? sourceLabelFor(blockedSourceKey) : '');
    const blockedSourceOptions = (Array.isArray(blockedInfo?.sources) && blockedInfo.sources.length > 0
      ? blockedInfo.sources
      : (Array.isArray(manga?.sources) ? manga.sources : []))
      .filter((option) => option && String(option.source || '').trim() !== '');
    const blockedSourcePicker = blockedSourceOptions.length > 1 ? blockedSourceOptions : [];
    const blockedPrimarySource = blockedSourcePicker.find((option) => option.canonical)?.source
      || blockedSourceKey
      || 'komiku';
    const blockedReaderMode = (blockedInfo?.readerExternal ?? manga?.readerExternal)
      ? 'Katalog sumber luar'
      : 'Reader in-app';
    const blockedMetaEntries = Object.entries(blockedMetaSource)
      .filter(([key, value]) => !key.startsWith('_') && typeof value === 'string' && value.trim() !== '');
    let blockedSplitIndex = blockedMetaEntries.findIndex(
      ([key]) => key.replace(/:+$/, '').toLowerCase() === 'cara baca',
    );
    if (blockedSplitIndex === -1) blockedSplitIndex = 3;
    const blockedVisibleEntries = blockedMetaEntries.slice(0, blockedSplitIndex + 1);
    const blockedHiddenEntries = blockedMetaEntries.slice(blockedSplitIndex + 1);
    const handleRevealBlocked = () => {
      revealGenres(blockedGenres);
      window.dispatchEvent(new Event('toonamora:settings'));
      window.location.reload();
    };
    const renderBlockedMetaEntry = ([key, value], isHiddenEntry = false) => {
      const cleanKey = key.replace(/:+$/, '');
      let displayValue = value;
      if (cleanKey.toLowerCase() === 'pembaca' && value.includes(',')) {
        displayValue = value.split(',').reverse().map((part, i) => (
          <span key={i} className="detail-meta-line">{part.trim()}</span>
        ));
      } else if (cleanKey.toLowerCase() === 'genre' && displayedGenres.length > 0) {
        displayValue = displayedGenres.join(', ');
      }
      return (
        <div
          key={key}
          className={`detail-meta-item ${isHiddenEntry && !showFullInfo ? 'is-collapsed' : ''}`}
        >
          <span className="detail-meta-key">{cleanKey}</span>
          <span className="detail-meta-value">{displayValue}</span>
        </div>
      );
    };

    return (
      <main className="detail-main blocked-genre-page">
        <div className="detail-topbar">
          <button type="button" onClick={goBack} className="detail-back" aria-label="Kembali" title="Kembali">
            <BackIcon />
          </button>
          <div className="detail-topbar-end">
            <p className="detail-breadcrumb">
              Katalog <span aria-hidden="true">/</span> {blockedTypeLabel}
            </p>
            <button
              type="button"
              onClick={handleShare}
              className="detail-share"
              title={`Bagikan ${blockedTypeLabel.toLowerCase()}`}
              aria-label={`Bagikan ${blockedTypeLabel.toLowerCase()}`}
            >
              <Share2 aria-hidden="true" />
            </button>
          </div>
        </div>

        <section className="detail-hero">
          <aside className="detail-aside">
            <div className={`detail-cover blocked-cover${blockedCover ? '' : ' is-empty'}`}>
              {blockedCover ? (
                <img
                  src={proxyImageVariant(blockedCover, 560)}
                  srcSet={blockedCoverSrcSet}
                  sizes={blockedCoverSrcSet ? DETAIL_COVER_SIZES : undefined}
                  alt=""
                  width="400"
                  height="500"
                  loading="lazy"
                  decoding="async"
                />
              ) : null}
              <span className="blocked-cover-mark" aria-hidden="true">
                <EyeOff />
              </span>
            </div>

            <div className="detail-actions">
              <button
                type="button"
                onClick={handleRevealBlocked}
                className="btn-primary blocked-reveal"
              >
                <Eye aria-hidden="true" />
                <span className="detail-action-label">Tampilkan genre</span>
              </button>
            </div>
          </aside>

          <div className="detail-content">
            {blockedSourcePicker.length > 0 ? (
              <div className="detail-source-line detail-source-picker-wrap">
                <span className="detail-source-picker-label">Sumber</span>
                <div className="detail-source-picker" role="group" aria-label="Pilih sumber judul">
                  {blockedSourcePicker.map((option) => {
                    const optionSource = String(option.source || '').trim().toLowerCase();
                    const isActive = optionSource === blockedSourceKey;
                    const query = sourceQueryValue(optionSource, blockedPrimarySource);
                    const href = `${mangaDetailPath(canonicalSlug, blockedTypeRaw || 'manga')}${query ? `?sumber=${encodeURIComponent(query)}` : ''}`;
                    const label = option.label || sourceLabelFor(optionSource) || optionSource;
                    const count = Number(option.chapter_count) || 0;
                    return (
                      <Link
                        key={optionSource}
                        to={href}
                        replace
                        aria-current={isActive ? 'true' : undefined}
                        className={`detail-source-chip is-${optionSource}${isActive ? ' is-active' : ''}`}
                        title={count > 0 ? `${label} · ${count} chapter` : label}
                      >
                        {label}
                      </Link>
                    );
                  })}
                </div>
                <span className="detail-source-mode">{blockedReaderMode}</span>
              </div>
            ) : blockedSourceName ? (
              <div className="detail-source-line">
                <span className={`detail-source${blockedSourceKey ? ` is-${blockedSourceKey}` : ''}`}>
                  {blockedSourceName}
                </span>
                <span>{blockedReaderMode}</span>
              </div>
            ) : null}

            {blockedTitle && <p className="detail-title blocked-work-title">{blockedTitle}</p>}

            {displayedGenres.length > 0 && (
              <div className="detail-genres" role="group" aria-label="Genre">
                {displayedGenres.map((genre) => {
                  if (hiddenGenreKeys.has(normalizeGenreKey(genre))) {
                    return (
                      <span key={genre} className="detail-genre is-blocked">
                        <EyeOff aria-hidden="true" />
                        <span>{genre}</span>
                      </span>
                    );
                  }
                  return (
                    <span key={genre} className="detail-genre">
                      {genre}
                    </span>
                  );
                })}
              </div>
            )}

            <div className={`detail-synopsis ${showFullInfo ? 'is-expanded' : ''}`}>
              <h2>Sinopsis</h2>
              <p ref={synopsisRef}>{blockedDesc || 'Belum ada sinopsis untuk judul ini.'}</p>
            </div>

            {blockedMetaEntries.length > 0 && (
              <div className="detail-meta">
                {blockedVisibleEntries.map((entry) => renderBlockedMetaEntry(entry))}
                {blockedHiddenEntries.map((entry) => renderBlockedMetaEntry(entry, true))}
              </div>
            )}

            {(blockedHiddenEntries.length > 0 || hasClippedSynopsis || showFullInfo) && (
              <div ref={infoSectionRef} className="detail-more-wrap">
                <button
                  type="button"
                  className="detail-more"
                  aria-expanded={showFullInfo}
                  onClick={() => {
                    if (showFullInfo) {
                      setShowFullInfo(false);
                      window.setTimeout(() => {
                        infoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      }, 50);
                    } else {
                      setShowFullInfo(true);
                    }
                  }}
                >
                  {showFullInfo ? 'Ringkas info' : 'Info lengkap'}
                </button>
              </div>
            )}
          </div>
        </section>

        <h1 id="blocked-gate-title" className="sr-only">Genre terblokir</h1>
      </main>
    );
  }

  if (error || !manga) {
    return <NotFound message="Ini bukanlah komik yang Anda cari. Konten ini mungkin telah dihapus, tautannya salah, atau ditarik oleh sistem." />;
  }

  const chapters = manga.chapters || [];
  const firstChapter = chapters[chapters.length - 1];
  const latestChapter = chapters[0];

  const downloadedChapterKeys = new Set(offlineDownloads ? savedChapterKeys : []);
  if (offlineDownloads) {
    downloadQueue.items.forEach((item) => {
      if (item.status === 'done') downloadedChapterKeys.add(chapterUrlKey(item.url));
    });
  }
  const downloadedCount = chapters.filter(
    (chapter) => downloadedChapterKeys.has(chapterUrlKey(chapter.url)),
  ).length;

  const clearPickerParam = () => {
    if (!pickerRequested) return;
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('pilih');
    setSearchParams(nextParams, { replace: true });
  };

  const toggleSelectMode = () => {
    if (selectMode) clearPickerParam();
    setSelectMode((prev) => !prev);
    setSelectedChapters(new Set());
    setQueueNote('');
  };

  const toggleChapterSelection = (chapter) => {
    setSelectedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(chapter.url)) next.delete(chapter.url);
      else next.add(chapter.url);
      return next;
    });
  };

  const queueSelectedForReading = () => {
    const chosen = chapters.filter((chapter) => selectedChapters.has(chapter.url));
    if (!chosen.length) return;
    const entries = chosen
      .map((chapter) => queueEntryFromChapter(
        { ...manga, slug: canonicalSlug },
        { ...chapter, chapterLabel: chapterTitle(chapter) },
      ))
      .filter(Boolean);
    if (!entries.length) {
      setQueueNote('Chapter yang dipilih belum bisa ditambahkan ke antrean.');
      return;
    }
    const result = addToReadingQueue(entries);
    if (result.ok) {
      const skipped = result.skippedDuplicates || 0;
      setQueueNote(
        `${result.added.length} chapter masuk antrean baca${skipped ? `, ${skipped} sudah ada` : ''}.`,
      );
      setSelectMode(false);
      setSelectedChapters(new Set());
      clearPickerParam();
    } else if (result.reason === 'full') {
      setQueueNote(`Antrean penuh (${readingQueue.count}/30). Hapus chapter dulu sebelum menambah.`);
    } else if (result.reason === 'duplicate') {
      setQueueNote('Chapter yang dipilih sudah ada di antrean baca.');
    } else {
      setQueueNote('Pilih minimal satu chapter untuk antrean.');
    }
  };

  const queueSelectedChapters = () => {
    if (!offlineDownloads) return;
    const chosen = chapters.filter((chapter) => selectedChapters.has(chapter.url));
    if (!chosen.length) return;
    const added = addToDownloadQueue(chosen.map((chapter) => ({
      url: chapter.url,
      mangaSlug: canonicalSlug,
      mangaTitle: manga.title || canonicalSlug,
      chapterTitle: chapterTitle(chapter),
      cover: manga.cover || '',
    })));
    if (added) {
      const skipped = chosen.length - added;
      setQueueNote(
        `${added} chapter masuk antrean unduhan${skipped ? `, ${skipped} sudah tersimpan` : ''}. Buka halaman Unduhan untuk memantau.`,
      );
      setSelectMode(false);
      setSelectedChapters(new Set());
    } else {
      setQueueNote('Chapter yang dipilih sudah ada di antrean atau sudah tersimpan.');
    }
  };

  // Turn the last history entry into a concrete next chapter. A finished
  // chapter moves the button to the next one instead of leaving it at "Mulai".
  const orderedChapters = [...chapters].sort((a, b) => {
    const left = Number(a.num);
    const right = Number(b.num);
    if (Number.isFinite(left) && Number.isFinite(right) && left !== right) return left - right;
    return 0;
  });
  const readProgress = Math.max(0, Math.min(100, Number(historyItem?.progress) || 0));
  const historyIdentity = historyItem?.chapterUrl
    ? chapterIdentityFromUrl(historyItem.chapterUrl)
    : '';
  const historyNumber = historyItem?.chapterUrl
    ? chapterNumberFromUrl(historyItem.chapterUrl)
    : null;
  let readIndex = historyIdentity
    ? orderedChapters.findIndex(ch => chapterIdentityFromUrl(ch.url) === historyIdentity)
    : -1;
  if (readIndex === -1 && historyNumber !== null) {
    readIndex = orderedChapters.findIndex((ch) => chapterNumberValue(ch) === historyNumber);
  }
  const continueChapter = readIndex === -1
    ? null
    : readProgress >= 100
      ? (orderedChapters[readIndex + 1] || null)
      : orderedChapters[readIndex];
  const finishedAll = readIndex !== -1 && readProgress >= 100 && !continueChapter;
  const primaryChapter = finishedAll ? firstChapter : (continueChapter || firstChapter);
  const primaryLabel = readIndex === -1
    ? `Mulai dari ${cleanChapterLabel(firstChapter?.label) || 'awal'}`
    : finishedAll
      ? 'Selesai — baca ulang'
      : `Lanjutkan ${cleanChapterLabel(continueChapter?.label) || 'chapter terakhir'}`;

  const typeLabel = mangaTypeLabel(manga);
  const typeLabelLower = typeLabel.toLowerCase();
  const sourceName = manga.sourceLabel || sourceLabelFor(selectedSource) || 'Komiku';
  const sourceOptions = Array.isArray(manga.sources)
    ? manga.sources.filter((option) => option && option.source)
    : [];
  const sourcePickerItems = sourceOptions.length > 1 ? sourceOptions : [];
  const metadataEntries = Object.entries(manga.metadata || {}).filter(([key]) => !key.startsWith('_'));
  let splitIndex = metadataEntries.findIndex(([key]) => key.replace(/:+$/, '').toLowerCase() === 'cara baca');
  if (splitIndex === -1) splitIndex = 3;
  const visibleEntries = metadataEntries.slice(0, splitIndex + 1);
  const hiddenEntries = metadataEntries.slice(splitIndex + 1);

  const renderMetaEntry = ([key, value], isHiddenEntry = false) => {
    const cleanKey = key.replace(/:+$/, '');
    let displayValue = value;
    if (cleanKey.toLowerCase() === 'pembaca' && typeof value === 'string' && value.includes(',')) {
      displayValue = value.split(',').reverse().map((part, i) => (
        <span key={i} className="detail-meta-line">{part.trim()}</span>
      ));
    } else if (cleanKey.toLowerCase() === 'genre' && manga.genres?.length > 0) {
      displayValue = manga.genres.join(', ');
    }

    return (
      <div
        key={key}
        className={`detail-meta-item ${isHiddenEntry && !showFullInfo ? 'is-collapsed' : ''}`}
      >
        <span className="detail-meta-key">{cleanKey}</span>
        <span className="detail-meta-value">{displayValue}</span>
      </div>
    );
  };

  const cover = coverUrl(manga.cover);
  const coverSrcSet = proxyImageSrcSet(cover, DETAIL_COVER_WIDTHS);

  return (
    <main className="detail-main">
      <div className="detail-topbar">
        <button type="button" onClick={goBack} className="detail-back" aria-label="Kembali" title="Kembali">
          <BackIcon />
        </button>
        <div className="detail-topbar-end">
          <p className="detail-breadcrumb">
            Katalog <span aria-hidden="true">/</span> {typeLabel}
          </p>
          <button
            type="button"
            onClick={handleShare}
            className="detail-share"
            title={`Bagikan ${typeLabelLower}`}
            aria-label={`Bagikan ${typeLabelLower}`}
          >
            <Share2 aria-hidden="true" />
          </button>
        </div>
      </div>

      <section className="detail-hero">
        <aside className="detail-aside">
          <div className="detail-cover">
            {cover ? (
              <img
                src={proxyImageVariant(cover, 560)}
                srcSet={coverSrcSet}
                sizes={coverSrcSet ? DETAIL_COVER_SIZES : undefined}
                alt={manga.title}
                width="400"
                height="500"
                loading="lazy"
                decoding="async"
              />
            ) : (
              <span className="detail-cover-empty">Tanpa sampul</span>
            )}
          </div>

          <div className="detail-actions">
            {manga.readerExternal && manga.externalUrl ? (
              <a
                href={firstChapter?.url || manga.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
              >
                <ExternalLink aria-hidden="true" />
                <span className="detail-action-label">Baca di {sourceName}</span>
              </a>
            ) : primaryChapter ? (
              <ChapterLink manga={manga} slug={canonicalSlug} chapter={primaryChapter} className="btn-primary">
                <BookOpen aria-hidden="true" />
                <span className="detail-action-label">{primaryLabel}</span>
              </ChapterLink>
            ) : null}

            <button
              type="button"
              onClick={toggleBookmark}
              aria-pressed={isBookmarked}
              className={`btn-secondary ${isBookmarked ? 'is-active' : ''}`}
            >
              <Bookmark className={isBookmarked ? 'fill-current' : ''} aria-hidden="true" />
              <span className="detail-action-label">{isBookmarked ? 'Tersimpan' : 'Simpan'}</span>
            </button>
          </div>

          {user?.id && mal.loaded && mal.supported ? (
            <div className={`detail-rating${malRatingBusy ? ' is-busy' : ''}`} aria-label="Rating MyAnimeList">
              {mal.connected ? (
                <div
                  className="detail-rating-faces"
                  role="group"
                  aria-label="Pilih rating 1 sampai 10"
                  aria-busy={malRatingBusy}
                >
                  {MAL_RATING_FACES.map((face) => {
                    const previewScore = malRatingHover || malRating;
                    const active = previewScore === face.score;
                    const selected = malRating === face.score;
                    return (
                      <button
                        key={face.score}
                        type="button"
                        className={`detail-rating-face${active ? ' is-active' : ''}`}
                        style={{ '--face-color': face.color }}
                        aria-label={`Beri rating ${face.score} dari 10 (${face.label})${selected ? '. Klik lagi untuk menghapus rating' : ''}`}
                        aria-pressed={selected}
                        title={`${face.score}/10 · ${face.label}${selected ? ' · klik untuk hapus' : ''}`}
                        disabled={malRatingBusy}
                        onMouseEnter={() => setMalRatingHover(face.score)}
                        onMouseLeave={() => setMalRatingHover(0)}
                        onFocus={() => setMalRatingHover(face.score)}
                        onBlur={() => setMalRatingHover(0)}
                        onClick={() => handleMalRating(face.score)}
                      >
                        <span className="detail-rating-face-avatar">
                          <MalRatingFaceGlyph mood={face.mood} />
                        </span>
                        <span className="detail-rating-face-label">{face.score}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <Link to="/akun" className="detail-rating-connect">Hubungkan akun</Link>
              )}
              {malRatingNote.isError && malRatingNote.text ? (
                <p className="detail-rating-note is-error" role="alert">{malRatingNote.text}</p>
              ) : null}
            </div>
          ) : null}
        </aside>

        <div className="detail-content">
          {sourcePickerItems.length > 0 ? (
            <div className="detail-source-line detail-source-picker-wrap">
              <span className="detail-source-picker-label">Sumber</span>
              <div className="detail-source-picker" role="group" aria-label="Pilih sumber judul">
                {sourcePickerItems.map((option) => {
                  const optionSource = String(option.source || '').toLowerCase();
                  const isActive = optionSource === selectedSource;
                  const query = sourceQueryValue(optionSource, primarySource);
                  const href = `${mangaDetailPath(canonicalSlug, canonicalType)}${query ? `?sumber=${encodeURIComponent(query)}` : ''}`;
                  const label = option.label || sourceLabelFor(optionSource) || optionSource;
                  const count = Number(option.chapter_count) || 0;
                  return (
                    <Link
                      key={optionSource}
                      to={href}
                      replace
                      aria-current={isActive ? 'true' : undefined}
                      className={`detail-source-chip is-${optionSource}${isActive ? ' is-active' : ''}`}
                      title={count > 0 ? `${label} · ${count} chapter` : label}
                    >
                      {label}
                    </Link>
                  );
                })}
              </div>
              <span className="detail-source-mode">
                {manga.readerExternal ? 'Katalog sumber luar' : 'Reader in-app'}
              </span>
            </div>
          ) : sourceName && (
            <div className="detail-source-line">
              <span className={`detail-source is-${(selectedSource || manga.source || '').toLowerCase()}`}>{sourceName}</span>
              <span>{manga.readerExternal ? 'Katalog sumber luar' : 'Reader in-app'}</span>
            </div>
          )}

          <h1 className="detail-title">{manga.title}</h1>

          {manga.genres?.length > 0 && (
            <div className="detail-genres" role="group" aria-label="Genre">
              {manga.genres.map(genre => {
                const genreSlug = normalizeGenreKey(genre);
                if (!genreSlug) {
                  return <span key={genre} className="detail-genre">{genre}</span>;
                }
                return (
                  <Link
                    key={genre}
                    to={`/pustaka?genre=${encodeURIComponent(genreSlug)}`}
                    className="detail-genre"
                    title={`Lihat genre ${genre} di Pustaka`}
                  >
                    {genre}
                  </Link>
                );
              })}
            </div>
          )}

          <div className={`detail-synopsis ${showFullInfo ? 'is-expanded' : ''}`}>
            <h2>Sinopsis</h2>
            <p ref={synopsisRef}>{manga.desc || 'Belum ada sinopsis untuk judul ini.'}</p>
          </div>

          {metadataEntries.length > 0 && (
            <div className="detail-meta">
              {visibleEntries.map(entry => renderMetaEntry(entry))}
              {hiddenEntries.map(entry => renderMetaEntry(entry, true))}
            </div>
          )}

          {(hiddenEntries.length > 0 || hasClippedSynopsis || showFullInfo) && (
            <div ref={infoSectionRef} className="detail-more-wrap">
              <button
                type="button"
                className="detail-more"
                aria-expanded={showFullInfo}
                onClick={() => {
                  if (showFullInfo) {
                    setShowFullInfo(false);
                    window.setTimeout(() => {
                      infoSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                    }, 50);
                  } else {
                    setShowFullInfo(true);
                  }
                }}
              >
                {showFullInfo ? 'Ringkas info' : 'Info lengkap'}
              </button>
            </div>
          )}
        </div>
      </section>

      {!isDesktop && (
        <div className="detail-tabs" role="group" aria-label="Bagian detail komik">
          {[
            ['preview', 'Preview'],
            ['chapter', 'Chapter'],
            ['similar', 'Mirip'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={activeTab === key}
              onClick={() => setActiveTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}

      {!isDesktop && activeTab === 'preview' && (
        <section className="detail-section" aria-labelledby="preview-heading">
          <div className="detail-section-head">
            <div>
              <p className="kicker">Cicipi halaman</p>
              <h2 id="preview-heading">Preview chapter awal</h2>
            </div>
            {firstChapter && (
              <ChapterLink manga={manga} slug={canonicalSlug} chapter={firstChapter} className="section-link">
                Baca chapter
              </ChapterLink>
            )}
          </div>

          {manga.readerExternal ? (
            <div className="detail-panel-note">
              <p>Preview tidak tersedia di sini. Baca chapter lengkap langsung di {sourceName}.</p>
              <a
                href={firstChapter?.url || manga.externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-primary"
              >
                <ExternalLink aria-hidden="true" />
                Buka reader sumber
              </a>
            </div>
          ) : previewLoading ? (
            <div className="detail-panel-note">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <p>Memuat halaman chapter...</p>
            </div>
          ) : previewError ? (
            <div className="detail-panel-note is-error">
              <p>Gagal memuat preview: {previewError}</p>
            </div>
          ) : previewData?.pages ? (
            <div className="detail-preview">
              {previewData.pages.slice(0, 15).map((imageUrl, i) => {
                const meta = previewData.page_meta?.[i];
                const width = Number(meta?.width) > 0 ? Number(meta.width) : 720;
                const height = Number(meta?.height) > 0 ? Number(meta.height) : 1080;
                const previewSrcSet = proxyImageSrcSet(imageUrl, DETAIL_PREVIEW_WIDTHS);
                return (
                  <img
                    key={i}
                    src={proxyImageVariant(imageUrl, 720)}
                    srcSet={previewSrcSet}
                    sizes={previewSrcSet ? DETAIL_PREVIEW_SIZES : undefined}
                    alt={`Halaman preview ${i + 1}`}
                    width={width}
                    height={height}
                    loading="lazy"
                    decoding="async"
                  />
                );
              })}
              {previewData.pages.length > 15 && (
                <div className="detail-preview-foot">
                  <p>{previewData.pages.length - 15} halaman lagi.</p>
                  <ChapterLink manga={manga} slug={canonicalSlug} chapter={firstChapter} className="btn-primary">
                    Lanjut baca chapter ini
                  </ChapterLink>
                </div>
              )}
            </div>
          ) : null}
        </section>
      )}

      {!isDesktop && activeTab === 'similar' && (
        <section className="detail-section" aria-labelledby="similar-mobile-heading">
          <div className="detail-section-head">
            <div>
              <p className="kicker">Lanjut jelajah</p>
              <h2 id="similar-mobile-heading">Mungkin Anda suka</h2>
            </div>
          </div>
          {similarLoading ? (
            <div className="detail-panel-note">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <p>Mencari {typeLabelLower} serupa...</p>
            </div>
          ) : similarError ? (
            <div className="detail-panel-note is-error"><p>Gagal memuat rekomendasi.</p></div>
          ) : similarData?.length > 0 ? (
            <div className="manga-grid is-catalog">
              {similarData.slice(0, 12).map(item => (
                <MangaCard key={item.slug} manga={item} showDescription={false} />
              ))}
            </div>
          ) : (
            <div className="detail-panel-note"><p>Belum ada rekomendasi serupa.</p></div>
          )}
        </section>
      )}

      <section
        className={`detail-section detail-chapter-panel ${!isDesktop && activeTab !== 'chapter' ? 'is-hidden-mobile' : ''}`}
        aria-labelledby="chapter-heading"
      >
        <div className="detail-section-head">
          <div>
            <h2
              id="chapter-heading"
              aria-label={selectMode ? `${selectedChapters.size} dari ${chapters.length} chapter dipilih` : undefined}
            >
              {selectMode ? `${selectedChapters.size}/${chapters.length}` : `${chapters.length} chapter`}
            </h2>
            {downloadedCount > 0 && (
              <p className="chapter-saved-note">
                <CheckCircle2 aria-hidden="true" />
                {downloadedCount} chapter tersimpan offline
              </p>
            )}
          </div>
          <div className="chapter-toolbar">
            {firstChapter && latestChapter && firstChapter !== latestChapter && (
              <div className="chapter-jump">
                <ChapterLink manga={manga} slug={canonicalSlug} chapter={firstChapter} className="chapter-jump-link">
                  Awal
                </ChapterLink>
                <span aria-hidden="true">/</span>
                <ChapterLink manga={manga} slug={canonicalSlug} chapter={latestChapter} className="chapter-jump-link">
                  Terbaru
                </ChapterLink>
              </div>
            )}
            <button
              type="button"
              onClick={() => setSortOrder(prev => (prev === 'desc' ? 'asc' : 'desc'))}
              className="chapter-sort"
              aria-label={sortOrder === 'desc' ? 'Urutkan chapter, saat ini Terbaru' : 'Urutkan chapter, saat ini Terlama'}
            >
              <ArrowDownUp aria-hidden="true" />
              {sortOrder === 'desc' ? 'Terbaru' : 'Terlama'}
            </button>
            {!manga.readerExternal && chapters.length > 0 && (
              <button
                type="button"
                onClick={toggleSelectMode}
                className="chapter-sort"
                aria-pressed={selectMode}
              >
                <ListChecks aria-hidden="true" />
                {selectMode ? 'Batal' : 'Pilih'}
              </button>
            )}
          </div>
        </div>

        {chapters.length > 0 ? (() => {
          const maxChapter = Math.max(...chapters.map(c => c.num || 0), 0);

          let chunkSize = 100;
          if (maxChapter <= 50) chunkSize = 10;
          else if (maxChapter <= 200) chunkSize = 20;
          else if (maxChapter <= 500) chunkSize = 50;

          const chunkCount = Math.ceil(maxChapter / chunkSize);

          const filteredChapters = chapters.filter(ch => {
            if (chapterFilter === 'all') return true;
            const min = parseInt(chapterFilter.split('-')[0]);
            const max = parseInt(chapterFilter.split('-')[1]);
            const num = ch.num || 0;
            return num >= min && num <= max;
          });

          const sortedChapters = sortOrder === 'desc' ? filteredChapters : [...filteredChapters].reverse();
          visibleChapterUrlsRef.current = sortedChapters.map((chapter) => chapter.url);

          return (
            <>
              {selectMode && (
                <div className="chapter-selectbar" role="region" aria-label="Pilihan chapter">
                  <div className="chapter-selectbar-info">
                    <button
                      type="button"
                      className="chapter-selectbar-link"
                      onClick={() => setSelectedChapters(new Set(sortedChapters.map(ch => ch.url)))}
                    >
                      Pilih semua
                    </button>
                    {selectedChapters.size > 0 && (
                      <button
                        type="button"
                        className="chapter-selectbar-link"
                        onClick={() => setSelectedChapters(new Set())}
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                  <div className="chapter-selectbar-actions">
                    {offlineDownloads && (
                      <button
                        type="button"
                        className="btn-secondary chapter-selectbar-action"
                        onClick={queueSelectedChapters}
                        disabled={selectedChapters.size === 0}
                      >
                        <Download aria-hidden="true" />
                        Unduh
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-primary chapter-selectbar-action"
                      onClick={queueSelectedForReading}
                      disabled={selectedChapters.size === 0}
                    >
                      <ListPlus aria-hidden="true" />
                      Antre
                    </button>
                  </div>
                </div>
              )}

              {queueNote && (
                <p className="chapter-queue-note" role="status">{queueNote}</p>
              )}

              {chunkCount > 1 && (
                <div className="chapter-filter" role="group" aria-label="Rentang chapter">
                  <button
                    type="button"
                    aria-pressed={chapterFilter === 'all'}
                    onClick={() => setChapterFilter('all')}
                    className="chip"
                  >
                    Semua
                  </button>
                  {[...Array(Math.min(3, chunkCount))].map((_, i) => {
                    const min = i * chunkSize + 1;
                    const max = (i + 1) * chunkSize;
                    const range = `${min}-${max}`;
                    return (
                      <button
                        key={range}
                        type="button"
                        aria-pressed={chapterFilter === range}
                        onClick={() => setChapterFilter(range)}
                        className="chip"
                      >
                        {min}–{max}
                      </button>
                    );
                  })}
                  {chunkCount > 3 && (
                    <select
                      value={chapterFilter.includes('-') && parseInt(chapterFilter.split('-')[0]) > (3 * chunkSize) ? chapterFilter : 'lainnya'}
                      onChange={(event) => {
                        if (event.target.value !== 'lainnya') setChapterFilter(event.target.value);
                      }}
                      className="chapter-select"
                      aria-label="Rentang chapter lainnya"
                    >
                      <option value="lainnya" disabled>Lainnya</option>
                      {[...Array(chunkCount - 3)].map((_, i) => {
                        const min = (i + 3) * chunkSize + 1;
                        const max = (i + 4) * chunkSize;
                        const range = `${min}-${max}`;
                        return <option key={range} value={range}>{min}–{max}</option>;
                      })}
                    </select>
                  )}
                </div>
              )}

              <div className="chapter-grid">
                {sortedChapters.map(ch => {
                  const isRead = readChapters.has(chapterIdentityFromUrl(ch.url));
                  return (
                    <ChapterLink
                      key={ch.url}
                      manga={manga}
                      slug={canonicalSlug}
                      chapter={ch}
                      className={`chapter-link${isRead ? ' is-read' : ''}`}
                      onSelect={selectMode ? toggleChapterSelection : undefined}
                      selected={selectedChapters.has(ch.url)}
                      chapterUrlAttr={!manga.readerExternal ? ch.url : undefined}
                    >
                      <span className="chapter-label">{chapterTitle(ch)}</span>
                      {ch.date ? (
                        <span className="chapter-date">{ch.date}</span>
                      ) : (
                        <span className="chapter-read">Baca</span>
                      )}
                      {downloadedChapterKeys.has(chapterUrlKey(ch.url)) && (
                        <span
                          className="chapter-saved"
                          role="img"
                          aria-label="Tersimpan offline"
                          title="Tersimpan offline"
                        >
                          <CheckCircle2 aria-hidden="true" />
                        </span>
                      )}
                      <ChevronRight className="chapter-arrow" aria-hidden="true" />
                    </ChapterLink>
                  );
                })}
              </div>
            </>
          );
        })() : (
          <div className="detail-panel-note"><p>Belum ada chapter yang tersedia.</p></div>
        )}
      </section>

      {isDesktop && (
        <section className="detail-section" aria-labelledby="similar-heading">
          <div className="detail-section-head">
            <div>
              <p className="kicker">Lanjut jelajah</p>
              <h2 id="similar-heading">Mungkin Anda suka</h2>
            </div>
            <Link to="/pustaka" className="section-link">Buka pustaka</Link>
          </div>
          {similarLoading ? (
            <div className="detail-panel-note">
              <Loader2 className="h-6 w-6 animate-spin" aria-hidden="true" />
              <p>Mencari rekomendasi untuk Anda...</p>
            </div>
          ) : similarError ? (
            <div className="detail-panel-note is-error"><p>Gagal memuat rekomendasi.</p></div>
          ) : similarData?.length > 0 ? (
            <div className="manga-rail">
              {similarData.slice(0, 12).map(item => (
                <MangaCard key={item.slug} manga={item} showDescription={false} />
              ))}
            </div>
          ) : (
            <div className="detail-panel-note"><p>Belum ada rekomendasi untuk {typeLabelLower} ini.</p></div>
          )}
        </section>
      )}

      {shareNote && (
        <p className="reader-toast" role="status">{shareNote}</p>
      )}
    </main>
  );
}
