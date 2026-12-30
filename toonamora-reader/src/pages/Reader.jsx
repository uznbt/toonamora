import { Fragment, useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo, memo } from 'react';
import { useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2, Maximize, Minimize, ChevronLeft, ChevronRight, Check, CheckCircle2, Clock, Download, ExternalLink, Eye, EyeOff, Keyboard, List, ListChecks, ListPlus, ListX, Lock, LockOpen, MoreVertical, Pause, Play, RotateCw, Share2, SlidersHorizontal, Sun, SunDim, TriangleAlert, X } from 'lucide-react';
import {
  cleanChapterLabel,
  chapterIdentityFromUrl,
  chapterSegmentFromUrl,
  normalizeRouteSlug,
  mangaDetailPath,
  mangaTypeFor,
  primarySourceFor,
  selectedSourceFor,
  sourceFor,
  sourceLabelFor,
  sourceSlugFromInfo,
  sourceQueryString,
  sourceQueryValue,
} from '../lib/format';
import { loadMangaDetail, readCachedMangaDetail } from '../lib/mangaDetail';
import { markChapterRead } from '../lib/readChapters';
import { isIncognito, toggleIncognito, useIncognito } from '../lib/incognito';
import {
  addToReadingQueue,
  computeReadingQueueProgress,
  queueEntryFromChapter,
  queueItemReaderPath,
  readingQueueId,
  reconcileReadingQueueForManga,
  removeReadingQueueItem,
  setReadingQueueUnavailable,
  useReadingQueue,
} from '../lib/readingQueue';
import {
  addToDownloadQueue,
  retryDownload,
  useDownloadQueue,
  itemElapsedMs,
  itemPercent,
  formatDuration,
} from '../lib/downloadQueue';
import { readReaderPosition, saveReaderPosition, readPageSizes, savePageSizes, clearReaderPosition } from '../lib/readerScroll';
import {
  catalogErrorText,
  isAbortError,
  isCatalogRequiredError,
  readCatalogJson,
} from '../lib/catalogApi';
import {
  READER_BACKGROUNDS,
  READER_BRIGHTNESS_DEFAULT,
  READER_BRIGHTNESS_MAX,
  READER_BRIGHTNESS_MIN,
  READER_BRIGHTNESS_STEP,
  READER_COLOR_FILTERS,
  READER_ORIENTATIONS,
  applyNativeKeepScreenOn,
  applyReaderOrientation,
  hasNativeKeepScreenOn,
  hasNativeOrientationLock,
  normalizeReaderBackground,
  normalizeReaderBrightness,
  normalizeReaderColorFilter,
  readReaderBackground,
  readReaderBrightness,
  readReaderColorFilter,
  readReaderKeepAwake,
  readReaderOrientation,
  supportsReaderKeepAwake,
  writeReaderBackground,
  writeReaderBrightness,
  writeReaderColorFilter,
  writeReaderKeepAwake,
  writeReaderOrientation,
} from '../lib/readerControls';
import { useReaderBack } from '../lib/navigation';
import { proxyImageSrcSet, proxyImageVariant } from '../lib/covers';
import { supportsOfflineDownloads } from '../lib/mobileApp';
import { chapterShareUrl, shareLink } from '../lib/shareLink';
import ReaderLoadingSkeleton from '../components/ReaderLoadingSkeleton';
import BackIcon from '../components/BackIcon';
import { blockedContextFromError, blockedGenresFromError } from '../lib/genreFilters';
import Sheet from '../components/Sheet';
import './Reader.css';

const AUTO_SCROLL_SPEEDS = [30, 45, 60, 90, 120];
const AUTO_SCROLL_LABELS = ['0.5x', '0.75x', '1x', '1.5x', '2x'];
const AUTO_SCROLL_RESUME_DELAY_MS = 2500;
const READER_ZOOM_STEP = 0.25;
const ORIENTATION_LABELS = {
  auto: 'Otomatis',
  portrait: 'Potret',
  landscape: 'Lanskap',
};

function ReaderDisplayControls({
  brightness,
  background,
  colorFilter,
  onBrightnessChange,
  onBackgroundChange,
  onColorFilterChange,
}) {
  const backgroundItem = READER_BACKGROUNDS.find((item) => item.id === background) || READER_BACKGROUNDS[0];
  const filterItem = READER_COLOR_FILTERS.find((item) => item.id === colorFilter) || READER_COLOR_FILTERS[0];
  const brightnessPct = ((brightness - READER_BRIGHTNESS_MIN) / (READER_BRIGHTNESS_MAX - READER_BRIGHTNESS_MIN)) * 100;

  return (
    <div className="reader-display-controls">
      <div className="reader-display-field">
        <div className="reader-display-label">
          <span>Kecerahan</span>
          <span>{brightness}%</span>
        </div>
        <div className="reader-display-slider">
          <SunDim aria-hidden="true" />
          <input
            type="range"
            className="reader-range"
            min={READER_BRIGHTNESS_MIN}
            max={READER_BRIGHTNESS_MAX}
            step={READER_BRIGHTNESS_STEP}
            value={brightness}
            style={{ '--reader-range-pct': `${brightnessPct}%` }}
            onChange={(event) => onBrightnessChange(Number(event.target.value))}
            aria-label="Kecerahan halaman"
            aria-valuetext={`${brightness} persen`}
          />
          <Sun aria-hidden="true" />
        </div>
      </div>

      <div className="reader-display-field">
        <div className="reader-display-label">
          <span>Latar halaman</span>
          <span>{backgroundItem.label}</span>
        </div>
        <div className="reader-display-options reader-display-bg-grid" role="group" aria-label="Latar halaman">
          {READER_BACKGROUNDS.map((item) => {
            const selected = item.id === backgroundItem.id;
            return (
              <button
                key={item.id}
                type="button"
                className="reader-bg-option"
                aria-pressed={selected}
                onClick={() => onBackgroundChange(item.id)}
              >
                <span
                  className="reader-bg-swatch"
                  style={{ '--swatch': item.color, '--swatch-ink': item.ink }}
                  aria-hidden="true"
                >
                  {selected && <Check />}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="reader-display-field">
        <div className="reader-display-label">
          <span>Filter warna</span>
          <span>{filterItem.label}</span>
        </div>
        <div className="reader-display-options reader-display-filter-grid" role="group" aria-label="Filter warna">
          {READER_COLOR_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="reader-filter-option"
              aria-pressed={item.id === filterItem.id}
              onClick={() => onColorFilterChange(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

// Panel batas chapter baru muncul setelah pembaca menarik melewati dasar
// halaman. Jarak tarik menentukan tinggi panel; ambangnya membuka chapter
// berikutnya, sedangkan tarikan yang kurang kembali ke nol.
const GATE_PULL_MAX = 180;
const GATE_PULL_THRESHOLD = 120;
const GATE_PULL_HOLD_MS = 220;
const READER_IMAGE_WIDTHS = [400, 480, 640, 800, 960, 1200, 1600];
const READER_IMAGE_SIZES = '(min-width: 820px) 820px, 100vw';
// Tinggi cadangan sebelum ukuran asli halaman diketahui; rasio asli tetap
// menggantikannya setelah gambar termuat.
const READER_PAGE_DEFAULT_ASPECT = '1184 / 2122';

const historyUrl = (url) => {
  let short = String(url || '');
  if (short.includes('komiku.org/')) short = short.split('komiku.org/')[1];
  return short.replace(/\/$/, '');
};

const chapterMenuTitle = (chapter) => {
  const label = cleanChapterLabel(chapter?.title || chapter?.label || '');
  if (!label) return chapter?.num != null ? `Chapter ${chapter.num}` : 'Chapter';
  const match = label.match(/^Ch\.\s*(.+)$/i);
  return match ? `Chapter ${match[1]}` : label;
};

const pdfFilename = (title, disposition) => {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition || '');
  if (match?.[1]) {
    try {
      return decodeURIComponent(match[1].trim());
    } catch {
      return match[1].trim();
    }
  }
  const safe = String(title || 'chapter')
    .replace(/[^a-zA-Z0-9_\- ]/g, '')
    .trim()
    .replace(/\s+/g, '_');
  return `${safe || 'chapter'}.pdf`;
};

// Satu observer dipakai bersama oleh semua halaman supaya daftar chapter yang
// panjang tidak membuat ratusan observer. Halaman di sekitar viewport dimuat
// lebih awal, termasuk halaman yang didatangi lewat pemulihan posisi.
const preloadTargets = new Map();
let preloadObserver = null;

const getPreloadObserver = () => {
  if (preloadObserver || typeof IntersectionObserver === 'undefined') return preloadObserver;
  preloadObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        const callback = preloadTargets.get(entry.target);
        preloadTargets.delete(entry.target);
        preloadObserver?.unobserve(entry.target);
        callback?.();
      });
    },
    { rootMargin: '1400px 0px 1400px 0px' },
  );
  return preloadObserver;
};

function usePreloadWhenNear(ref, eager) {
  const [near, setNear] = useState(eager);

  useEffect(() => {
    if (eager) {
      setNear(true);
      return undefined;
    }
    if (near) return undefined;
    const node = ref.current;
    const observer = getPreloadObserver();
    if (!node || !observer) {
      setNear(true);
      return undefined;
    }
    const handleNear = () => setNear(true);
    preloadTargets.set(node, handleNear);
    observer.observe(node);
    return () => {
      preloadTargets.delete(node);
      observer.unobserve(node);
    };
  }, [eager, near, ref]);

  return near;
}

const withRetryParam = (raw, attempt) => {
  if (!attempt) return raw;
  try {
    const url = new URL(raw, window.location.href);
    if (url.origin === window.location.origin) {
      url.searchParams.set('_retry', String(attempt));
      return url.toString();
    }
  } catch {
    // Keep the original URL when it cannot be parsed.
  }
  return raw;
};

function ReaderTile({ src, alt, width, height, eager = false, onError, onLoad }) {
  const tileRef = useRef(null);
  const [loaded, setLoaded] = useState(false);
  const near = usePreloadWhenNear(tileRef, eager);
  const srcSet = proxyImageSrcSet(src, READER_IMAGE_WIDTHS);

  return (
    <span
      ref={tileRef}
      className={`reader-page-tile${loaded ? ' is-loaded' : ''}`}
      style={width && height ? { aspectRatio: `${width} / ${height}` } : undefined}
    >
      {near && !loaded && (
        <span className="reader-page-loader" aria-hidden="true">
          <Loader2 className="animate-spin" />
        </span>
      )}
      {near && (
        <img
          src={proxyImageVariant(src, 800)}
          srcSet={srcSet}
          sizes={srcSet ? READER_IMAGE_SIZES : undefined}
          alt={alt}
          width={width || undefined}
          height={height || undefined}
          draggable={false}
          loading="eager"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => {
            setLoaded(true);
            onLoad?.();
          }}
          onError={onError}
        />
      )}
    </span>
  );
}

// Kegagalan cepat (mis. koneksi putus) dicoba ulang sendiri sekali sebelum
// tombol muat ulang muncul. Kegagalan setelah menunggu lama dibiarkan langsung
// menampilkan tombol agar pengguna tidak menunggu dua kali lipat.
const PAGE_AUTO_RETRY_DELAY_MS = 1500;
const PAGE_AUTO_RETRY_MAX_MS = 15000;

// Broken pages keep the reader in place and offer the same single-button
// retry Webtoon uses instead of replacing the panel with an error label.
function ReaderPageBase({ src, index, size, tiles, eager = false, onSize, onLoaded }) {
  const pageRef = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const near = usePreloadWhenNear(pageRef, eager);
  const autoRetries = useRef(0);
  const loadedTilesRef = useRef(0);
  const retryTimer = useRef(null);
  const loadStartedAt = useRef(0);
  const tileList = Array.isArray(tiles) && tiles.length > 0 ? tiles : null;
  const retrySrc = withRetryParam(src, attempt);
  const retrySrcSet = proxyImageSrcSet(retrySrc, READER_IMAGE_WIDTHS);
  const alt = `Halaman ${index + 1}`;

  useLayoutEffect(() => {
    if (near && !failed && !waiting) loadStartedAt.current = Date.now();
  }, [near, failed, waiting, attempt]);

  useEffect(() => () => clearTimeout(retryTimer.current), []);

  const reload = () => {
    setFailed(false);
    setWaiting(false);
    setLoaded(false);
    loadedTilesRef.current = 0;
    setAttempt((value) => value + 1);
  };

  const retry = (event) => {
    event.stopPropagation();
    autoRetries.current = 0;
    if (retryTimer.current) {
      clearTimeout(retryTimer.current);
      retryTimer.current = null;
    }
    reload();
  };

  const handleError = () => {
    // Potongan offline dibaca dari disk, jadi gagalnya bukan soal jaringan.
    const elapsed = Date.now() - loadStartedAt.current;
    const delay = tileList ? undefined : PAGE_AUTO_RETRY_DELAY_MS;
    if (
      delay === undefined
      || autoRetries.current > 0
      || elapsed > PAGE_AUTO_RETRY_MAX_MS
    ) {
      setFailed(true);
      return;
    }
    autoRetries.current += 1;
    setWaiting(true);
    retryTimer.current = setTimeout(() => {
      retryTimer.current = null;
      reload();
    }, delay);
  };

  return (
    <div
      ref={pageRef}
      className={`reader-page${failed ? ' is-failed' : ''}${loaded ? ' is-loaded' : ''}`}
      style={{ aspectRatio: size ? `${size[0]} / ${size[1]}` : READER_PAGE_DEFAULT_ASPECT }}
    >
      {waiting && (
        <span className="reader-page-loader" aria-hidden="true">
          <Loader2 className="animate-spin" />
        </span>
      )}
      {near && !failed && !waiting && (tileList ? (
        <div key={attempt} className="reader-page-tiles">
          {tileList.map((tile, tileIndex) => (
            <ReaderTile
              key={`${tileIndex}-${attempt}`}
              src={withRetryParam(tile.url, attempt)}
              alt={tileIndex === 0 ? alt : ''}
              width={tile.width || size?.[0]}
              height={tile.height || size?.[1]}
              eager={eager && tileIndex === 0}
              onError={handleError}
              onLoad={() => {
                loadedTilesRef.current += 1;
                if (loadedTilesRef.current >= tileList.length) {
                  setLoaded(true);
                  onLoaded?.();
                }
              }}
            />
          ))}
        </div>
      ) : (
        <>
          {!loaded && (
            <span className="reader-page-loader" aria-hidden="true">
              <Loader2 className="animate-spin" />
            </span>
          )}
          <img
            key={attempt}
            src={proxyImageVariant(retrySrc, 800)}
            srcSet={retrySrcSet}
            sizes={retrySrcSet ? READER_IMAGE_SIZES : undefined}
            alt={alt}
            width={size?.[0] || undefined}
            height={size?.[1] || undefined}
            draggable={false}
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={(event) => {
              const img = event.currentTarget;
              setLoaded(true);
              onSize?.(img.naturalWidth, img.naturalHeight);
              onLoaded?.();
            }}
            onError={handleError}
          />
        </>
      ))}
      {failed && (
        <button
          type="button"
          className="reader-page-retry"
          onClick={retry}
          aria-label={`Muat ulang halaman ${index + 1}`}
          title="Muat ulang halaman"
        >
          <RotateCw aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

// Callback diabaikan: chapter dan indeksnya sudah tetap lewat key.
const ReaderPage = memo(ReaderPageBase, (a, b) => a.src === b.src && a.index === b.index
  && a.size === b.size && a.tiles === b.tiles && a.eager === b.eager);

const safeDecode = (value) => {
  try {
    return decodeURIComponent(String(value || ''));
  } catch {
    return String(value || '');
  }
};

const resolveReaderChapterUrl = (manga, chapterRef, routeSlug = '') => {
  if (!manga) return '';
  const decoded = safeDecode(chapterRef);
  const wanted = chapterSegmentFromUrl(decoded).toLowerCase();
  if (wanted && Array.isArray(manga.chapters)) {
    const match = manga.chapters.find((chapter) => {
      const url = String(chapter?.url || '');
      return chapterSegmentFromUrl(url).toLowerCase() === wanted
        || chapterSegmentFromUrl(safeDecode(url)).toLowerCase() === wanted;
    });
    if (match?.url) return String(match.url).trim();
  }
  if (/^https?:\/\//i.test(decoded.trim())) return decoded.trim();
  const source = selectedSourceFor(manga) || sourceFor(manga);
  const segment = wanted || chapterSegmentFromUrl(decoded) || decoded.trim();
  if (source === 'wurmz') {
    const sourceSlug = sourceSlugFromInfo(manga, routeSlug, 'wurmz');
    if (sourceSlug) {
      return `https://wurmz.net/detail/${sourceSlug}/chapter/${encodeURIComponent(segment)}`;
    }
  }
  if (source === 'cgbum') {
    const sourceSlug = sourceSlugFromInfo(manga, routeSlug, 'cgbum');
    if (sourceSlug) {
      return `https://cgbum.com/baca/${sourceSlug}/chapter/${encodeURIComponent(segment)}`;
    }
  }
  const komikuPath = decoded.trim().replace(/^\/+|\/+$/g, '') || segment;
  return `https://komiku.org/${komikuPath}/`;
};

const trimSlash = (url) => url.replace(/\/$/, '');

// URL aktif cukup dinormalisasi sekali, bukan diulang untuk tiap chapter.
const findChapterIndex = (chapters, url) => {
  if (!url) return -1;
  const raw = trimSlash(url);
  const decoded = trimSlash(safeDecode(url));
  return chapters.findIndex((chapter) => {
    const candidate = trimSlash(chapter.url);
    return candidate === raw || candidate === decoded;
  });
};

const buildReaderPath = (slugValue, chapterRef, {
  source = '',
  primary = '',
  antrean = false,
} = {}) => {
  const cleanSlug = normalizeRouteSlug(slugValue || '');
  if (!cleanSlug) return '/';
  const segment = chapterSegmentFromUrl(safeDecode(chapterRef));
  const params = new URLSearchParams();
  if (antrean) params.set('antrean', '1');
  const sumber = sourceQueryValue(source, primary);
  if (sumber) params.set('sumber', sumber);
  const query = params.toString();
  return `/read/${encodeURIComponent(cleanSlug)}/${encodeURIComponent(segment)}${query ? `?${query}` : ''}`;
};

export default function Reader() {
  const { slug: routeSlugParam, chapterUrl } = useParams();
  const routeSlug = normalizeRouteSlug(routeSlugParam || '');
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const queueMode = searchParams.get('antrean') === '1';
  const requestedSource = (searchParams.get('sumber') || '').trim().toLowerCase();
  const offlineDownloads = supportsOfflineDownloads();
  const readingQueue = useReadingQueue();
  const [isOnline, setIsOnline] = useState(() => (
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  ));

  const [mangaChapters, setMangaChapters] = useState([]);
  const [loadedChapters, setLoadedChapters] = useState([]); // Array of { url, title, pages }
  const [activeChapter, setActiveChapter] = useState(null); // { url, title }
  const [loading, setLoading] = useState(true);
  const [loadingNext, setLoadingNext] = useState(false);
  const [nextLoadError, setNextLoadError] = useState('');
  const [gatePercent, setGatePercent] = useState(0);
  const [gateOpen, setGateOpen] = useState(false);
  const [error, setError] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [savedDownloads, setSavedDownloads] = useState({});
  const downloadQueue = useDownloadQueue();
  const [downloadNote, setDownloadNote] = useState(null);
  const noteTimerRef = useRef(null);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const [showChapterPicker, setShowChapterPicker] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [isAutoScrolling, setIsAutoScrolling] = useState(false);
  const [autoScrollHeld, setAutoScrollHeld] = useState(false);
  const [autoScrollSpeedIndex, setAutoScrollSpeedIndex] = useState(() => {
    const saved = parseInt(localStorage.getItem('toonamora_autoscroll_speed') || '2', 10);
    return Number.isInteger(saved) && saved >= 0 && saved < AUTO_SCROLL_SPEEDS.length ? saved : 2;
  });
  const [readerKeepAwake, setReaderKeepAwake] = useState(() => readReaderKeepAwake());
  const [readerOrientation, setReaderOrientation] = useState(() => readReaderOrientation());
  const [readerBrightness, setReaderBrightness] = useState(() => readReaderBrightness());
  const [readerBackground, setReaderBackground] = useState(() => readReaderBackground());
  const [readerColorFilter, setReaderColorFilter] = useState(() => readReaderColorFilter());
  const [showDisplayPanel, setShowDisplayPanel] = useState(false);
  const [keepAwakeSupported] = useState(() => supportsReaderKeepAwake());
  const [orientationLockSupported] = useState(() => hasNativeOrientationLock());
  const incognito = useIncognito();
  const gateRef = useRef(null);
  const gatePullRef = useRef(0);
  const gateSpringRafRef = useRef(0);
  const gateReleaseTimerRef = useRef(null);
  const gateCommittingRef = useRef(false);
  const gateCommitUrlRef = useRef('');
  const isAutoScrollingRef = useRef(false);
  const autoScrollResumeTimerRef = useRef(null);
  const autoScrollHeldRef = useRef(false);
  const wakeLockRef = useRef(null);
  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const displayPanelRef = useRef(null);
  const displayButtonRef = useRef(null);
  const chapterPickerListRef = useRef(null);
  const chapterPickerSheetRef = useRef(null);
  const pinchRef = useRef(null);
  const zoomRef = useRef(1);
  const readerBackHandlerRef = useRef(null);
  const restoreRef = useRef(null);
  const restoredRef = useRef(false);
  const restoreAnchorRef = useRef(null);
  const restoreAnchorFrameRef = useRef(0);
  const restoreCleanupRef = useRef(null);
  const loadedChapterUrlRef = useRef('');
  const positionReadyRef = useRef(false);
  const lastPositionSaveRef = useRef(0);
  const latestPositionRef = useRef(null);
  const bottomClearedRef = useRef('');
  const pageSizesRef = useRef(new Map());
  const dirtySizesRef = useRef(new Set());
  const sizeSaveTimerRef = useRef(null);
  const desktopProgressRef = useRef(null);
  const mobileProgressRef = useRef(null);
  const readProgressRef = useRef(0);
  const nextLoadControllerRef = useRef(null);

  const initialDetail = readCachedMangaDetail(routeSlug, requestedSource);
  const [mangaInfo, setMangaInfo] = useState(initialDetail);
  const [detailLoading, setDetailLoading] = useState(!initialDetail);
  const [detailError, setDetailError] = useState(null);
  const [savedChapterItems, setSavedChapterItems] = useState([]);

  const canonicalSlug = mangaInfo
    ? normalizeRouteSlug(mangaInfo.canonical_slug || mangaInfo.slug || routeSlug)
    : routeSlug;
  const canonicalType = mangaInfo ? (mangaInfo.canonical_type || mangaTypeFor(mangaInfo)) : 'manga';
  const selectedSource = mangaInfo
    ? selectedSourceFor(mangaInfo)
    : (requestedSource || '');
  const primarySource = mangaInfo ? primarySourceFor(mangaInfo) : '';
  const effectiveRequestedSource = requestedSource || primarySource || 'komiku';
  const sourceMatchesRoute = !mangaInfo || effectiveRequestedSource === selectedSource;
  const slug = canonicalSlug;
  const goBackToDetail = useReaderBack(slug, {
    type: canonicalType,
    source: selectedSource,
    primary: primarySource,
    fromDetailPath: location.state?.fromDetailPath || '',
  });
  const redirectBlockedContextRef = useRef(null);
  redirectBlockedContextRef.current = {
    hasMangaInfo: Boolean(mangaInfo),
    canonicalType,
    selectedSource,
    primarySource,
    requestedSource,
    slug,
    navigate,
  };
  const redirectBlockedToDetail = useCallback((err) => {
    const current = redirectBlockedContextRef.current;
    if (!current) return;
    const context = blockedContextFromError(err);
    const detailType = current.hasMangaInfo
      ? current.canonicalType
      : mangaTypeFor({
        type: context?.type || '',
        metadata: context?.metadata || {},
        slug: current.slug,
      });
    const detailSource = current.hasMangaInfo
      ? current.selectedSource
      : String(context?.source || current.requestedSource || '').trim().toLowerCase();
    const detailPrimary = current.hasMangaInfo
      ? current.primarySource
      : String((context?.sources || []).find((item) => item?.canonical)?.source || '').trim().toLowerCase();
    const query = sourceQueryString(detailSource, detailPrimary);
    current.navigate(
      `${mangaDetailPath(current.slug, detailType)}${query ? `?${query}` : ''}`,
      { replace: true },
    );
  }, []);
  const resolvedChapterUrl = mangaInfo
    ? resolveReaderChapterUrl(mangaInfo, chapterUrl, routeSlug)
    : '';

  useEffect(() => {
    const syncOnline = () => setIsOnline(navigator.onLine !== false);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  useEffect(() => {
    if (!offlineDownloads) return undefined;
    let cancelled = false;
    fetch('/api/downloads')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const saved = {};
        (data.downloads || []).forEach((item) => {
          if (item.chapter_url) saved[item.chapter_url] = true;
        });
        setSavedDownloads(saved);
        setSavedChapterItems(data.downloads || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [offlineDownloads]);

  useEffect(() => () => {
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
  }, []);

  const flashDownloadNote = useCallback((message, tone = 'ok', holdMs = 4000) => {
    if (noteTimerRef.current) window.clearTimeout(noteTimerRef.current);
    setDownloadNote({ message, tone });
    if (holdMs > 0) {
      noteTimerRef.current = window.setTimeout(() => setDownloadNote(null), holdMs);
    }
  }, []);

  const handleToggleIncognito = useCallback(() => {
    const next = toggleIncognito();
    flashDownloadNote(
      next
        ? 'Mode incognito aktif. Riwayat dan progres baca tidak dicatat.'
        : 'Mode incognito dimatikan. Riwayat dan progres baca kembali dicatat.',
      'ok',
      3400,
    );
  }, [flashDownloadNote]);

  // Progress bar diperbarui lewat DOM langsung supaya scroll tidak memicu
  // render ulang seluruh daftar halaman chapter.
  const paintReadProgress = useCallback((value) => {
    const next = Math.round(Math.min(100, Math.max(0, Number(value) || 0)));
    if (next === readProgressRef.current) return;
    readProgressRef.current = next;
    if (desktopProgressRef.current) desktopProgressRef.current.style.width = `${next}%`;
    if (mobileProgressRef.current) mobileProgressRef.current.style.width = `${next}%`;
  }, []);

  // Tombol "Selesai membaca" harus mencatat chapter tuntas walaupun gulungan
  // terakhir belum sempat memicu pembaruan progres (mis. gambar masih dimuat).
  const completeActiveChapter = useCallback(() => {
    if (!activeChapter || !slug) return;
    paintReadProgress(100);
    if (isIncognito()) return;
    markChapterRead(slug, activeChapter.url);
    try {
      const history = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
      if (!Array.isArray(history)) return;
      const idx = history.findIndex((item) => item?.slug === slug);
      const shortUrl = historyUrl(activeChapter.url);
      const now = Date.now();
      if (idx === -1) {
        history.unshift({
          slug,
          title: mangaInfo?.title || slug,
          cover: mangaInfo?.cover || '',
          chapter: activeChapter.title || '',
          chapterUrl: shortUrl,
          timestamp: now,
          progress: 100,
          genres: mangaInfo?.genres || [],
          type: canonicalType,
          source: selectedSource || sourceFor({ source: mangaInfo?.source, slug }),
          primarySource,
          sourceSlug: mangaInfo?.source_slug || '',
          sourceLabel: mangaInfo?.sourceLabel || sourceLabelFor(selectedSource),
        });
      } else {
        history[idx] = {
          ...history[idx],
          chapter: activeChapter.title || history[idx].chapter,
          chapterUrl: shortUrl,
          progress: 100,
          timestamp: now,
        };
      }
      localStorage.setItem('toonamora_history', JSON.stringify(history.slice(0, 30)));
      window.dispatchEvent(new Event('toonamora:history'));
    } catch {
      // localStorage penuh atau diblokir: navigasi tetap berjalan.
    }
  }, [
    activeChapter,
    slug,
    paintReadProgress,
    mangaInfo,
    canonicalType,
    selectedSource,
    primarySource,
  ]);

  const stopRestoreAnchor = useCallback(() => {
    const anchor = restoreAnchorRef.current;
    if (!anchor) return;
    anchor.active = false;
    restoreAnchorRef.current = null;
    if (restoreAnchorFrameRef.current) {
      window.cancelAnimationFrame(restoreAnchorFrameRef.current);
      restoreAnchorFrameRef.current = 0;
    }
    restoreCleanupRef.current?.();
    restoreCleanupRef.current = null;
  }, []);

  // Saat posisi dipulihkan sebelum semua ukuran halaman diketahui, gambar yang
  // selesai dimuat bisa mengubah tinggi halaman di atas target. Pertahankan
  // halaman target tetap di posisi yang sama sampai tata letak stabil atau
  // pengguna mulai menggulir sendiri.
  const scheduleRestoreReapply = useCallback(() => {
    if (!restoreAnchorRef.current?.active || restoreAnchorFrameRef.current) return;
    restoreAnchorFrameRef.current = window.requestAnimationFrame(() => {
      restoreAnchorFrameRef.current = 0;
      const anchor = restoreAnchorRef.current;
      if (!anchor?.active) return;
      const container = stageRef.current?.querySelector('.chapter-container');
      const page = container?.querySelectorAll('.reader-page')[anchor.page];
      if (!page) return;
      const rect = page.getBoundingClientRect();
      const nextTop = Math.max(0, rect.top + window.scrollY + rect.height * anchor.ratio);
      if (Math.abs(window.scrollY - nextTop) > 0.5) window.scrollTo(0, nextTop);
    });
  }, []);

  // Catat ukuran asli tiap halaman agar kunjungan berikutnya bisa menyiapkan
  // tinggi yang sama sebelum gambar dimuat.
  const recordPageSize = useCallback((chapterUrl, index, width, height) => {
    if (!width || !height) return;

    const sizes = pageSizesRef.current.get(chapterUrl) || [];
    sizes[index] = [width, height];
    pageSizesRef.current.set(chapterUrl, sizes);
    dirtySizesRef.current.add(chapterUrl);

    if (sizeSaveTimerRef.current) window.clearTimeout(sizeSaveTimerRef.current);
    sizeSaveTimerRef.current = window.setTimeout(() => {
      dirtySizesRef.current.forEach((url) => {
        const saved = pageSizesRef.current.get(url);
        if (saved) savePageSizes(slug, url, saved);
      });
      dirtySizesRef.current.clear();
    }, 600);
  }, [slug]);

  // Di-memo karena Reader render ulang tiap frame saat gate ditarik dan tiap
  // progres unduhan, sedangkan daftar chapter bisa lebih dari seribu.
  const currentChapterIndex = useMemo(
    () => findChapterIndex(mangaChapters, activeChapter?.url),
    [mangaChapters, activeChapter?.url],
  );
  const prevChapter = currentChapterIndex > 0 ? mangaChapters[currentChapterIndex - 1] : null;
  const nextChapter = currentChapterIndex >= 0 && currentChapterIndex < mangaChapters.length - 1 ? mangaChapters[currentChapterIndex + 1] : null;

  // The gate at the bottom belongs to the last chapter already rendered. It
  // uses last-loaded state, not the chapter currently under the viewport, so
  // the title and progress never lag behind while scrolling through the gate.
  const lastLoadedChapter = loadedChapters[loadedChapters.length - 1] || null;
  const lastLoadedIndex = useMemo(
    () => findChapterIndex(mangaChapters, lastLoadedChapter?.url),
    [mangaChapters, lastLoadedChapter?.url],
  );
  const gatePrevChapter = lastLoadedIndex > 0 ? mangaChapters[lastLoadedIndex - 1] : null;
  const gateNextChapter = lastLoadedIndex >= 0 && lastLoadedIndex < mangaChapters.length - 1
    ? mangaChapters[lastLoadedIndex + 1]
    : null;
  const gateChapterTitle = lastLoadedChapter?.title || 'Chapter';
  const gateFollowingLabel = gateNextChapter
    ? gateNextChapter.title || gateNextChapter.label || `Chapter ${gateNextChapter.num ?? ''}`.trim()
    : '';
  // Kilau di dalam meter bergerak makin cepat saat tarikan mendekati penuh.
  const gateGlintDuration = (2.2 - (gatePercent / 100) * 1.5).toFixed(2);
  const gateGlintOpacity = (0.45 + (gatePercent / 100) * 0.35).toFixed(2);
  const orientationLabel = ORIENTATION_LABELS[readerOrientation] || ORIENTATION_LABELS.auto;
  const nextOrientation = READER_ORIENTATIONS[
    (READER_ORIENTATIONS.indexOf(readerOrientation) + 1) % READER_ORIENTATIONS.length
  ];
  const nextOrientationLabel = ORIENTATION_LABELS[nextOrientation];
  const autoScrollLabel = isAutoScrolling
    ? (autoScrollHeld ? 'Scroll otomatis dijeda sementara' : 'Jeda scroll otomatis')
    : 'Mulai scroll otomatis';

  // Keep the next few chapters ready offline when the reader advances. The
  // queue dedupes by URL, so repeated renders never enqueue the same chapter.
  useEffect(() => {
    if (!offlineDownloads) return;
    const autoCount = parseInt(localStorage.getItem('toonamora_auto_download_next') || '0', 10);
    if (!autoCount || autoCount < 1 || !navigator.onLine) return;
    if (!mangaInfo || currentChapterIndex < 0) return;

    const upcoming = mangaChapters
      .slice(currentChapterIndex + 1, currentChapterIndex + 1 + autoCount)
      .filter((chapter) => !savedDownloads[chapter.url]);
    if (!upcoming.length) return;

    addToDownloadQueue(upcoming.map((chapter) => ({
      url: chapter.url,
      mangaSlug: slug,
      mangaTitle: mangaInfo.title || slug,
      chapterTitle: chapter.title || `Chapter ${chapter.num ?? ''}`.trim(),
      cover: mangaInfo.cover || '',
    })));
  }, [mangaInfo, mangaChapters, currentChapterIndex, savedDownloads, slug, offlineDownloads]);

  const handleNavigateChapter = useCallback((chapter) => {
    if (!chapter) return;
    setIsAutoScrolling(false);
    const nextPath = buildReaderPath(slug, chapter.url, {
      source: selectedSource,
      primary: primarySource,
      antrean: queueMode,
    });
    // Replace instead of push: pindah chapter bukan halaman baru. Kalau
    // di-push, tombol kembali HP akan berjalan mundur lewat chapter lama.
    navigate(nextPath, { replace: true, state: location.state });
  }, [slug, selectedSource, primarySource, navigate, location.state, queueMode]);

  const toggleAutoScroll = useCallback(() => {
    setIsAutoScrolling(prev => !prev);
  }, []);

  // Auto-scroll mode stays on while the reader touches, wheels, or drags the
  // page. Those gestures only hold it; the timer resumes scrolling by itself.
  const pauseAutoScroll = useCallback(() => {
    if (!isAutoScrollingRef.current) return;
    window.clearTimeout(autoScrollResumeTimerRef.current);
    autoScrollResumeTimerRef.current = null;
    if (!autoScrollHeldRef.current) {
      autoScrollHeldRef.current = true;
      setAutoScrollHeld(true);
    }
  }, []);

  const resumeAutoScrollAfter = useCallback((delay = AUTO_SCROLL_RESUME_DELAY_MS) => {
    if (!isAutoScrollingRef.current) return;
    window.clearTimeout(autoScrollResumeTimerRef.current);
    autoScrollResumeTimerRef.current = window.setTimeout(() => {
      autoScrollResumeTimerRef.current = null;
      if (!isAutoScrollingRef.current) return;
      autoScrollHeldRef.current = false;
      setAutoScrollHeld(false);
    }, delay);
  }, []);

  const holdAutoScroll = useCallback(() => {
    pauseAutoScroll();
    resumeAutoScrollAfter();
  }, [pauseAutoScroll, resumeAutoScrollAfter]);

  // Preferensi bisa datang dari sinkronisasi saat reader sedang terbuka.
  // Ambil ulang kecepatan autoscroll tanpa memuat ulang halaman.
  useEffect(() => {
    const refreshSettings = () => {
      const saved = parseInt(localStorage.getItem('toonamora_autoscroll_speed') || '2', 10);
      if (Number.isInteger(saved) && saved >= 0 && saved < AUTO_SCROLL_SPEEDS.length) {
        setAutoScrollSpeedIndex(saved);
      }
      setReaderKeepAwake(readReaderKeepAwake());
      setReaderOrientation(readReaderOrientation());
      setReaderBrightness(readReaderBrightness());
      setReaderBackground(readReaderBackground());
      setReaderColorFilter(readReaderColorFilter());
    };
    window.addEventListener('toonamora:settings', refreshSettings);
    return () => window.removeEventListener('toonamora:settings', refreshSettings);
  }, []);

  const selectAutoScrollSpeed = useCallback((index) => {
    setAutoScrollSpeedIndex(index);
    localStorage.setItem('toonamora_autoscroll_speed', String(index));
    window.dispatchEvent(new Event('toonamora:settings'));
  }, []);

  const cycleAutoScrollSpeed = useCallback(() => {
    const next = (autoScrollSpeedIndex + 1) % AUTO_SCROLL_SPEEDS.length;
    setAutoScrollSpeedIndex(next);
    localStorage.setItem('toonamora_autoscroll_speed', String(next));
    window.dispatchEvent(new Event('toonamora:settings'));
  }, [autoScrollSpeedIndex]);

  const toggleReaderKeepAwake = useCallback(() => {
    const next = !readerKeepAwake;
    setReaderKeepAwake(next);
    writeReaderKeepAwake(next);
    window.dispatchEvent(new Event('toonamora:settings'));
  }, [readerKeepAwake]);

  const selectReaderOrientation = useCallback((mode) => {
    const next = READER_ORIENTATIONS.includes(mode) ? mode : 'auto';
    setReaderOrientation(next);
    writeReaderOrientation(next);
    window.dispatchEvent(new Event('toonamora:settings'));
  }, []);

  const cycleReaderOrientation = useCallback(() => {
    const index = READER_ORIENTATIONS.indexOf(readerOrientation);
    const next = READER_ORIENTATIONS[(index + 1) % READER_ORIENTATIONS.length];
    selectReaderOrientation(next);
  }, [readerOrientation, selectReaderOrientation]);

  const selectReaderBrightness = useCallback((value) => {
    const next = normalizeReaderBrightness(value);
    setReaderBrightness(next);
    writeReaderBrightness(next);
    window.dispatchEvent(new Event('toonamora:settings'));
  }, []);

  const selectReaderBackground = useCallback((value) => {
    const next = normalizeReaderBackground(value);
    setReaderBackground(next);
    writeReaderBackground(next);
    window.dispatchEvent(new Event('toonamora:settings'));
  }, []);

  const selectReaderColorFilter = useCallback((value) => {
    const next = normalizeReaderColorFilter(value);
    setReaderColorFilter(next);
    writeReaderColorFilter(next);
    window.dispatchEvent(new Event('toonamora:settings'));
  }, []);

  useEffect(() => {
    if (!showDisplayPanel) return undefined;
    const handlePointerDown = (event) => {
      if (displayPanelRef.current?.contains(event.target)) return;
      if (displayButtonRef.current?.contains(event.target)) return;
      setShowDisplayPanel(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showDisplayPanel]);

  const toggleFullscreen = useCallback(() => {
    // Android WebView does not implement the Fullscreen API. The native shell
    // exposes an immersive-mode bridge instead.
    const nativeBridge = window.ToonAmoraNative;
    if (nativeBridge && typeof nativeBridge.setImmersive === 'function') {
      const next = !isFullscreen;
      nativeBridge.setImmersive(next);
      setIsFullscreen(next);
      setShowNav(!next);
      return;
    }

    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().then(() => {
        setIsFullscreen(true);
        setShowNav(false);
      }).catch(err => {
        console.error(`Error attempting to enable fullscreen: ${err.message}`);
      });
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => {
          setIsFullscreen(false);
          setShowNav(true);
        });
      }
    }
  }, [isFullscreen]);

  // Keep the latest back behaviour available to the native bridge without
  // re-registering it on every render.
  readerBackHandlerRef.current = () => {
    if (showShortcuts) {
      setShowShortcuts(false);
      return;
    }
    if (showChapterPicker) {
      if (chapterPickerSheetRef.current) chapterPickerSheetRef.current.close();
      else setShowChapterPicker(false);
      return;
    }
    if (showMobileMenu) {
      setShowMobileMenu(false);
      return;
    }
    if (isFullscreen) {
      toggleFullscreen();
      return;
    }
    goBackToDetail();
  };

  useEffect(() => {
    const bridge = window.ToonAmoraNative;
    window.__toonamoraReaderBack = () => {
      readerBackHandlerRef.current?.();
      return true;
    };
    if (bridge && typeof bridge.setReaderBack === 'function') {
      try { bridge.setReaderBack(true); } catch (e) {}
    }
    return () => {
      delete window.__toonamoraReaderBack;
      if (bridge && typeof bridge.setReaderBack === 'function') {
        try { bridge.setReaderBack(false); } catch (e) {}
      }
    };
  }, []);

  // Reader-only pinch zoom. The stage is scaled with CSS `zoom` and widened to
  // match, so the fixed reader bars stay the same size and the zoomed panels
  // can be panned sideways instead of being clipped at the viewport edge.
  const applyReaderZoom = useCallback((nextZoom, anchorX, anchorY) => {
    const stage = stageRef.current;
    if (!stage) return;

    const clamped = Math.min(3, Math.max(1, nextZoom));
    const previous = zoomRef.current;
    if (Math.abs(clamped - previous) < 0.005) return;

    const rect = stage.getBoundingClientRect();
    const stageLeft = rect.left + window.scrollX;
    const stageTop = rect.top + window.scrollY;
    const anchorRatioX = rect.width > 0
      ? (window.scrollX + anchorX - stageLeft) / rect.width
      : 0.5;
    const anchorRatioY = rect.height > 0
      ? (window.scrollY + anchorY - stageTop) / rect.height
      : 0.5;

    zoomRef.current = clamped;
    stage.style.zoom = clamped === 1 ? '' : String(clamped);
    stage.style.width = clamped === 1 ? '' : `${clamped * 100}%`;
    stage.classList.toggle('is-zoomed', clamped > 1.005);
    document.documentElement.classList.toggle('reader-zoomed', clamped > 1.005);

    const nextRect = stage.getBoundingClientRect();
    const left = clamped > 1.005
      ? nextRect.left + window.scrollX + anchorRatioX * nextRect.width - anchorX
      : 0;
    const top = nextRect.top + window.scrollY + anchorRatioY * nextRect.height - anchorY;
    window.scrollTo(Math.max(0, left), Math.max(0, top));
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return undefined;

    const onTouchStart = (event) => {
      if (event.touches.length !== 2) return;
      const [a, b] = event.touches;
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (distance < 12) return;
      pinchRef.current = { distance, zoom: zoomRef.current };
      setShowNav(false);
      event.preventDefault();
    };

    const onTouchMove = (event) => {
      const pinch = pinchRef.current;
      if (!pinch || event.touches.length !== 2) return;
      const [a, b] = event.touches;
      const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (distance < 1) return;
      const anchorX = (a.clientX + b.clientX) / 2;
      const anchorY = (a.clientY + b.clientY) / 2;
      applyReaderZoom(pinch.zoom * (distance / pinch.distance), anchorX, anchorY);
      event.preventDefault();
    };

    const onTouchEnd = (event) => {
      if (event.touches.length >= 2) return;
      pinchRef.current = null;
      if (zoomRef.current < 1.02) {
        applyReaderZoom(1, window.innerWidth / 2, window.innerHeight / 2);
      }
    };

    // Ctrl+wheel (termasuk pinch touchpad di browser/WebView) sengaja
    // ditangani reader supaya zoom tidak mengubah ukuran bar tetap dan
    // tetap berlabuh di posisi kursor.
    const onWheelZoom = (event) => {
      if (!event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const delta = event.deltaMode === 1
        ? event.deltaY * 16
        : event.deltaMode === 2
          ? event.deltaY * window.innerHeight
          : event.deltaY;
      if (!delta) return;
      applyReaderZoom(
        zoomRef.current * Math.exp(-delta * 0.0015),
        event.clientX,
        event.clientY,
      );
    };

    // Di PC yang sudah di-zoom, geser halaman dengan drag mouse. Tanpa ini
    // wheel hanya bisa ke atas/bawah dan konten yang melebar ke samping
    // praktis tidak bisa dijangkau tanpa scrollbar di dasar chapter.
    let pan = null;
    const canPan = (event) => (
      event.pointerType !== 'touch'
      && event.button === 0
      && zoomRef.current > 1.005
    );
    const isInteractive = (target) => (
      target instanceof Element && Boolean(target.closest('button, a, input, textarea, select'))
    );

    const onPointerDown = (event) => {
      if (!canPan(event) || isInteractive(event.target)) return;
      pan = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        scrollX: window.scrollX,
        scrollY: window.scrollY,
      };
      stage.classList.add('is-panning');
      try {
        stage.setPointerCapture(event.pointerId);
      } catch (error) {
        // Pointer capture can be unavailable on older WebViews; window
        // listeners below keep the drag working.
      }
      event.preventDefault();
    };

    const onPointerMove = (event) => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      const dx = event.clientX - pan.x;
      const dy = event.clientY - pan.y;
      window.scrollTo(
        Math.max(0, pan.scrollX - dx),
        Math.max(0, pan.scrollY - dy),
      );
    };

    const endPan = (event) => {
      if (!pan || event.pointerId !== pan.pointerId) return;
      if (stage.hasPointerCapture?.(event.pointerId)) {
        try {
          stage.releasePointerCapture(event.pointerId);
        } catch (error) {
          // Already released.
        }
      }
      pan = null;
      stage.classList.remove('is-panning');
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: false });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: true });
    stage.addEventListener('touchcancel', onTouchEnd, { passive: true });
    stage.addEventListener('wheel', onWheelZoom, { passive: false });
    stage.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', endPan);
    window.addEventListener('pointercancel', endPan);
    return () => {
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
      stage.removeEventListener('touchcancel', onTouchEnd);
      stage.removeEventListener('wheel', onWheelZoom);
      stage.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', endPan);
      window.removeEventListener('pointercancel', endPan);
      stage.classList.remove('is-panning');
    };
  }, [applyReaderZoom, loading, loadedChapters.length]);

  useEffect(() => () => {
    const nativeBridge = window.ToonAmoraNative;
    if (nativeBridge && typeof nativeBridge.setImmersive === 'function') {
      nativeBridge.setImmersive(false);
    }
    window.clearTimeout(autoScrollResumeTimerRef.current);
    autoScrollResumeTimerRef.current = null;
    pinchRef.current = null;
    zoomRef.current = 1;
    document.documentElement.classList.remove('reader-zoomed');
    if (stageRef.current) {
      stageRef.current.style.zoom = '';
      stageRef.current.style.width = '';
      stageRef.current.classList.remove('is-zoomed', 'is-panning');
    }
    window.scrollTo(0, window.scrollY);
  }, []);

  // Keep the reading surface awake: the Android bridge uses the native window
  // flag, while desktop browsers use the Screen Wake Lock API.
  useEffect(() => {
    if (hasNativeKeepScreenOn()) {
      applyNativeKeepScreenOn(readerKeepAwake);
      return () => {
        applyNativeKeepScreenOn(false);
      };
    }

    const stale = wakeLockRef.current;
    wakeLockRef.current = null;
    if (!readerKeepAwake || typeof navigator === 'undefined' || !navigator.wakeLock) {
      if (stale) stale.release().catch(() => {});
      return undefined;
    }
    if (stale) stale.release().catch(() => {});

    let cancelled = false;
    const requestWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible' || wakeLockRef.current) return;
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (cancelled) {
          lock.release().catch(() => {});
          return;
        }
        wakeLockRef.current = lock;
        lock.addEventListener?.('release', () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null;
        });
      } catch {
        // Browser bisa menolak saat mode hemat daya; coba lagi ketika tab terlihat.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') requestWakeLock();
    };

    requestWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      const current = wakeLockRef.current;
      wakeLockRef.current = null;
      if (current) current.release().catch(() => {});
    };
  }, [readerKeepAwake]);

  // Android orientation lock follows the reader setting and releases when the
  // reader closes so the rest of the app keeps rotating normally.
  useEffect(() => {
    if (!orientationLockSupported) return;
    applyReaderOrientation(readerOrientation);
  }, [orientationLockSupported, readerOrientation]);

  useEffect(() => {
    if (!orientationLockSupported) return undefined;
    return () => {
      applyReaderOrientation('auto');
    };
  }, [orientationLockSupported]);

  // Auto-hide nav on scroll. Phones start with a clean reading surface; tap
  // the page to bring the controls back.
  const [showNav, setShowNav] = useState(
    () => !window.matchMedia('(max-width: 767px)').matches
  );
  const lastScrollYRef = useRef(0);
  const [navHovered, setNavHovered] = useState(false);

  useEffect(() => {
    if (!showNav) setShowDisplayPanel(false);
  }, [showNav]);

  // Phones get a clean reading surface: controls show on entry or tap, then
  // slide away instead of parking over the top of the panels. On desktop both
  // bars follow the same rule: they hide on scroll down and come back on
  // scroll up or when the pointer reaches the screen edge.
  useEffect(() => {
    if (!showNav || showMobileMenu || showChapterPicker || loading) return undefined;
    if (!window.matchMedia('(max-width: 767px)').matches) return undefined;
    const timer = window.setTimeout(() => setShowNav(false), 2400);
    return () => window.clearTimeout(timer);
  }, [showNav, showMobileMenu, showChapterPicker, loading, chapterUrl]);

  useEffect(() => {
    if (!showChapterPicker) return;
    const list = chapterPickerListRef.current;
    const current = list?.querySelector('[aria-current="true"]');
    if (!list || !current) return;
    list.scrollTop = Math.max(0, current.offsetTop - list.clientHeight / 2 + current.offsetHeight / 2);
  }, [showChapterPicker]);

  // Hide the frameless caption buttons together with the reader bars so the
  // page can use the full screen while reading.
  useEffect(() => {
    document.documentElement.classList.toggle('reader-chrome-hidden', !showNav);
    return () => document.documentElement.classList.remove('reader-chrome-hidden');
  }, [showNav]);

  // Native immersive mode adds the display-cutout inset to the page. Mirror
  // the state in CSS so the mobile bars only reserve that space when the
  // WebView really reaches the screen edges.
  useEffect(() => {
    document.documentElement.classList.toggle('reader-immersive', isFullscreen);
    return () => document.documentElement.classList.remove('reader-immersive');
  }, [isFullscreen]);

  useEffect(() => {
    const handleScroll = () => {
      const currentScrollY = window.scrollY;
      const delta = currentScrollY - lastScrollYRef.current;
      // Ignore the tiny scroll shifts caused by lazy images settling.
      if (delta > 8) {
        setShowNav(false); // scroll down
      } else if (delta < -8) {
        setShowNav(true); // scroll up
      }
      lastScrollYRef.current = currentScrollY;
    };

    const handleMouseMove = (e) => {
      const nearTop = e.clientY < 80;
      const nearBottom = e.clientY > window.innerHeight - 110;
      if (nearTop || nearBottom) {
        setNavHovered(true);
        setShowNav(true);
      } else if (e.clientY > 100) {
        if (navHovered) {
          setNavHovered(false);
          // Only auto-hide if we are scrolled down
          if (window.scrollY > 100) {
            setShowNav(false);
          }
        }
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('mousemove', handleMouseMove, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('mousemove', handleMouseMove);
    };
  }, [navHovered]);

  // Auto-scroll while reading. A temporary hold or an open reader dialog
  // freezes the loop without leaving auto-scroll mode.
  useEffect(() => {
    if (!isAutoScrolling || autoScrollHeld || showMobileMenu || showChapterPicker || showShortcuts) return undefined;

    let frameId = null;
    let lastTime = null;
    let accumulator = 0;
    const speed = AUTO_SCROLL_SPEEDS[autoScrollSpeedIndex] || 60;

    const step = (time) => {
      if (lastTime === null) lastTime = time;
      const delta = Math.min(time - lastTime, 100);
      lastTime = time;
      accumulator += (speed * delta) / 1000;

      const pixels = Math.floor(accumulator);
      if (pixels > 0) {
        accumulator -= pixels;
        window.scrollBy(0, pixels);
      }

      // Auto-scroll berhenti tepat di dasar halaman supaya batas chapter
      // terbuka penuh dan bisa ditarik. Chapter berikutnya tetap baru
      // terbuka kalau pembaca sendiri menarik dan melepasnya.
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      if (atBottom) {
        // Snap ke dasar supaya gate langsung terbaca "tarik layar" dan
        // tarikan pertama tidak cuma menghabiskan sisa beberapa piksel.
        window.scrollTo(0, document.documentElement.scrollHeight);
        // Lepas kunci tarikan segera, tanpa menunggu effect sinkronisasi.
        isAutoScrollingRef.current = false;
        setIsAutoScrolling(false);
        setShowNav(true);
        return;
      }

      frameId = window.requestAnimationFrame(step);
    };

    frameId = window.requestAnimationFrame(step);
    return () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, [isAutoScrolling, autoScrollHeld, showMobileMenu, showChapterPicker, showShortcuts, autoScrollSpeedIndex]);

  // Manual reading gestures temporarily hold auto-scroll. Touch and pointer
  // holds last until release; wheel keeps resetting a short resume timer.
  useEffect(() => {
    if (!isAutoScrolling) return undefined;

    let touching = false;
    let pointerHeld = false;

    const onTouchStart = (event) => {
      if (!event.touches.length) return;
      touching = true;
      pauseAutoScroll();
    };
    const onTouchMove = () => {
      if (touching) pauseAutoScroll();
    };
    const onTouchEnd = (event) => {
      if (event.touches.length > 0 || !touching) return;
      touching = false;
      if (!pointerHeld) resumeAutoScrollAfter();
    };
    const onWheel = (event) => {
      if (event.deltaY !== 0 || event.deltaX !== 0) holdAutoScroll();
    };
    const onPointerDown = (event) => {
      if (event.pointerType === 'touch') return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      pointerHeld = true;
      pauseAutoScroll();
    };
    const onPointerEnd = (event) => {
      if (event.pointerType === 'touch' || !pointerHeld) return;
      pointerHeld = false;
      if (!touching) resumeAutoScrollAfter();
    };
    const onWindowBlur = () => {
      touching = false;
      pointerHeld = false;
      resumeAutoScrollAfter();
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    window.addEventListener('pointerup', onPointerEnd, { passive: true });
    window.addEventListener('pointercancel', onPointerEnd, { passive: true });
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [isAutoScrolling, holdAutoScroll, pauseAutoScroll, resumeAutoScrollAfter]);

  useEffect(() => {
    setIsAutoScrolling(false);
    paintReadProgress(0);
    // Gate yang sedang memuat chapter berikutnya menutup dirinya lewat effect
    // 4b setelah DOM chapter baru siap; jangan hapus status commit di sini.
    if (!gateCommittingRef.current) {
      gatePullRef.current = 0;
      gateCommitUrlRef.current = '';
      setGatePercent(0);
      setGateOpen(false);
    }
    zoomRef.current = 1;
    document.documentElement.classList.remove('reader-zoomed');
    if (stageRef.current) {
      stageRef.current.style.zoom = '';
      stageRef.current.style.width = '';
      stageRef.current.classList.remove('is-zoomed', 'is-panning');
    }
  }, [chapterUrl, paintReadProgress]);

  useEffect(() => {
    const handleFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', handleFullscreenChange);
  }, []);

  // Keyboard Shortcuts for Reader
  useEffect(() => {
    const handleKeyDown = (e) => {
      const active = document.activeElement;
      const activeTag = active?.tagName;

      if (e.key === 'Escape') {
        if (showShortcuts) {
          e.preventDefault();
          setShowShortcuts(false);
          return;
        }
        if (showChapterPicker) return;
        if (showMobileMenu) {
          e.preventDefault();
          setShowMobileMenu(false);
          return;
        }
        if (showDisplayPanel) {
          e.preventDefault();
          setShowDisplayPanel(false);
          return;
        }
        if (isFullscreen) {
          e.preventDefault();
          toggleFullscreen();
        }
        return;
      }

      // Jangan trigger jika user sedang mengetik di input/textarea.
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag) || active?.isContentEditable) return;

      if (showShortcuts) {
        if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
          e.preventDefault();
          setShowShortcuts(false);
        }
        return;
      }

      if (showMobileMenu || showChapterPicker || showDisplayPanel) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
        toggleAutoScroll();
        return;
      }

      if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
        e.preventDefault();
        holdAutoScroll();
        setShowShortcuts(true);
        return;
      }

      if (e.key === '+' || e.key === '=' || e.code === 'NumpadAdd') {
        e.preventDefault();
        holdAutoScroll();
        applyReaderZoom(zoomRef.current + READER_ZOOM_STEP, window.innerWidth / 2, window.innerHeight / 2);
        return;
      }

      if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
        e.preventDefault();
        holdAutoScroll();
        applyReaderZoom(zoomRef.current - READER_ZOOM_STEP, window.innerWidth / 2, window.innerHeight / 2);
        return;
      }

      if (e.key === '0' || e.code === 'Numpad0') {
        e.preventDefault();
        holdAutoScroll();
        applyReaderZoom(1, window.innerWidth / 2, window.innerHeight / 2);
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key)) {
        holdAutoScroll();
        return;
      }

      switch (e.key) {
        case 'ArrowLeft':
        case 'a':
        case 'A':
          if (prevChapter) {
            handleNavigateChapter(prevChapter);
          }
          break;
        case 'ArrowRight':
        case 'd':
        case 'D':
          if (nextChapter) {
            handleNavigateChapter(nextChapter);
          }
          break;
        case 'f':
        case 'F':
          toggleFullscreen();
          break;
        case 'i':
        case 'I':
          handleToggleIncognito();
          break;
        default:
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    prevChapter,
    nextChapter,
    handleNavigateChapter,
    toggleFullscreen,
    handleToggleIncognito,
    toggleAutoScroll,
    holdAutoScroll,
    applyReaderZoom,
    showShortcuts,
    showMobileMenu,
    showChapterPicker,
    showDisplayPanel,
    isFullscreen,
  ]);

  // 1. Fetch detail judul (kanonik + sumber terpilih) untuk daftar chapter.
  useEffect(() => {
    let cancelled = false;
    setMangaChapters([]);
    const applyDetail = (data) => {
      setMangaInfo(data);
      if (Array.isArray(data?.chapters) && data.chapters.length > 0) {
        const sorted = [...data.chapters].sort((a, b) => Number(a.num) - Number(b.num));
        setMangaChapters(sorted);
      } else {
        setMangaChapters([]);
      }
    };
    const cached = readCachedMangaDetail(routeSlug, requestedSource);
    if (cached) {
      applyDetail(cached);
      setDetailLoading(false);
      setDetailError(null);
    } else {
      setMangaInfo(null);
      setDetailLoading(true);
      setDetailError(null);
    }
    loadMangaDetail(routeSlug, { source: requestedSource })
      .then((data) => {
        if (cancelled) return;
        applyDetail(data);
        setDetailLoading(false);
        setDetailError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setDetailLoading(false);
        const blocked = blockedGenresFromError(err);
        if (blocked.length > 0 || (err?.status === 403 && err?.code === 'genre_blocked')) {
          setDetailError(null);
          redirectBlockedToDetail(err);
          return;
        }
        if (!cached) {
          setMangaInfo(null);
          setMangaChapters([]);
          setDetailError(catalogErrorText(err, err?.message || 'Gagal memuat detail judul.'));
        }
      });
    return () => { cancelled = true; };
  }, [routeSlug, requestedSource, redirectBlockedToDetail]);

  useEffect(() => {
    if (!mangaChapters.length) return;
    if (!Array.isArray(mangaInfo?.chapters) || mangaInfo.chapters.length === 0) return;
    reconcileReadingQueueForManga(slug, mangaChapters.map((chapter) => chapter.url));
  }, [mangaChapters, mangaInfo, slug]);

  // Older builds could return a detail payload without chapters while the
  // source is unreachable. The saved downloads still know the chapter order,
  // so keep the next downloaded chapter reachable instead of showing the end.
  useEffect(() => {
    if (mangaChapters.length > 0 || !offlineDownloads) return;
    const chapterNum = (item) => {
      for (const value of [item.chapter_title, item.chapter_url]) {
        const match = String(value || '').match(
          /(?:chapter|ch\.?)[\s/_-]*([0-9]+(?:\.[0-9]+)?)/i,
        );
        if (match) return Number(match[1]);
      }
      return Number.POSITIVE_INFINITY;
    };
    const downloaded = savedChapterItems
      .filter((item) => item.manga_slug === slug && item.chapter_url)
      .map((item) => ({
        url: item.chapter_url,
        label: item.chapter_title || '',
        title: item.chapter_title || '',
        num: chapterNum(item),
      }))
      .sort((left, right) => left.num - right.num);
    if (downloaded.length > 0) setMangaChapters(downloaded);
  }, [mangaChapters.length, savedChapterItems, slug, offlineDownloads]);

  // Save the chapter the reader is actually on, not the last chapter that
  // happened to be prefetched at the bottom. Progress is kept when the same
  // chapter is reopened and reset when the visible chapter changes.
  useEffect(() => {
    if (!mangaInfo || !activeChapter) return;
    if (isIncognito()) return;
    const history = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
    const idx = history.findIndex(item => item.slug === slug);
    const previous = idx !== -1 ? history[idx] : null;
    const shortUrl = historyUrl(activeChapter.url);
    const sameChapter = previous
      && chapterIdentityFromUrl(previous.chapterUrl) === chapterIdentityFromUrl(shortUrl);

    const newItem = {
      slug: slug,
      title: mangaInfo.title || slug,
      cover: mangaInfo.cover,
      chapter: activeChapter.title,
      chapterUrl: shortUrl,
      timestamp: Date.now(),
      progress: sameChapter ? (previous.progress || 0) : 0,
      genres: mangaInfo.genres || [],
      type: canonicalType,
      source: selectedSource || sourceFor({ source: mangaInfo.source, slug }),
      primarySource,
      sourceSlug: mangaInfo.source_slug || '',
      sourceLabel: mangaInfo.sourceLabel || sourceLabelFor(selectedSource),
    };

    const filtered = history.filter(item => item.slug !== slug);
    filtered.unshift(newItem);

    localStorage.setItem('toonamora_history', JSON.stringify(filtered.slice(0, 30)));
    window.dispatchEvent(new Event('toonamora:history'));
  }, [mangaInfo, activeChapter, slug, canonicalType, selectedSource, primarySource, incognito]);

  // Chapter dianggap sudah dibuka begitu muncul di reader, bukan hanya saat
  // progress mencapai 100%. Penanda ini yang membuat daftar chapter redup.
  useEffect(() => {
    if (incognito) return;
    if (activeChapter?.url) markChapterRead(slug, activeChapter.url);
  }, [activeChapter, slug, incognito]);

  // Track reading progress
  useEffect(() => {
    if (!activeChapter || !slug) return;

    const handleScroll = () => {
      const container = document.querySelector(`[data-chapter-url="${activeChapter.url}"]`);
      if (container) {
        const rect = container.getBoundingClientRect();
        const windowHeight = window.innerHeight;
        const atBottom = rect.bottom <= windowHeight;
        let progress = 0;

        if (rect.top > windowHeight) {
          progress = 0;
        } else if (atBottom) {
          progress = 100;
        } else {
          const scrolled = windowHeight - rect.top;
          const totalDistance = rect.height;
          progress = Math.min(100, Math.max(0, (scrolled / totalDistance) * 100));
        }

        const newProgress = Math.round(progress);
        paintReadProgress(newProgress);
        if (isIncognito()) {
          latestPositionRef.current = null;
          return;
        }

        const history = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
        const idx = history.findIndex(item => item.slug === slug);

        // Kalau chapter sudah tembus sampai bawah, posisi terakhirnya tidak
        // perlu diingat lagi. Saat dibuka ulang, pembaca mulai dari atas.
        if (atBottom) {
          if (positionReadyRef.current && bottomClearedRef.current !== activeChapter.url) {
            bottomClearedRef.current = activeChapter.url;
            clearReaderPosition(slug, activeChapter.url);
            if (latestPositionRef.current?.url === activeChapter.url) {
              latestPositionRef.current = null;
            }
          }
        } else if (bottomClearedRef.current === activeChapter.url) {
          bottomClearedRef.current = '';
        }

        if (idx !== -1) {
          const currentProgress = history[idx].progress || 0;
          // Only update if changed by at least 1% to reduce localStorage writes
          if (Math.abs(currentProgress - newProgress) >= 1 || newProgress === 100) {
            const shortUrl = historyUrl(activeChapter.url);
            history[idx].chapter = activeChapter.title;
            history[idx].chapterUrl = shortUrl;
            history[idx].progress = newProgress;
            history[idx].timestamp = Date.now();
            localStorage.setItem('toonamora_history', JSON.stringify(history));
            window.dispatchEvent(new Event('toonamora:history'));
          }
        }

        // Simpan halaman yang sedang terlihat, bukan persentase chapter, agar
        // posisi tetap akurat meski tinggi gambar berbeda-beda.
        const now = Date.now();
        if (!atBottom && positionReadyRef.current && rect.bottom > 0 && rect.top < windowHeight && now - lastPositionSaveRef.current >= 250) {
          const pages = container.querySelectorAll('.reader-page');
          if (pages.length > 0) {
            let pageIndex = pages.length - 1;
            let pageRatio = 1;
            for (let i = 0; i < pages.length; i += 1) {
              const pageRect = pages[i].getBoundingClientRect();
              if (pageRect.bottom > 0) {
                pageIndex = i;
                pageRatio = pageRect.height > 0
                  ? Math.min(1, Math.max(0, -pageRect.top / pageRect.height))
                  : 0;
                break;
              }
            }
            const position = { url: activeChapter.url, page: pageIndex, ratio: pageRatio };
            latestPositionRef.current = position;
            saveReaderPosition(slug, position.url, position.page, position.ratio);
            lastPositionSaveRef.current = now;
          }
        }
      }
    };

    let ticking = false;
    const onScroll = () => {
      if (!ticking) {
        window.requestAnimationFrame(() => {
          handleScroll();
          ticking = false;
        });
        ticking = true;
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    // Initial check
    handleScroll();

    return () => window.removeEventListener('scroll', onScroll);
  }, [activeChapter, slug, paintReadProgress]);

  // Kembalikan posisi baca sebelum frame pertama dilukis. Ukuran halaman dari
  // server/cache sudah menyiapkan tinggi gambar sebelum bitmapnya selesai
  // dimuat, jadi WebView langsung merasterisasi area yang benar.
  useLayoutEffect(() => {
    if (loading || error || restoredRef.current) return undefined;
    restoredRef.current = true;
    const target = restoreRef.current;

    const apply = () => {
      if (!target) {
        positionReadyRef.current = true;
        window.scrollTo(0, 0);
        return;
      }
      const container = stageRef.current?.querySelector('.chapter-container');
      const page = container?.querySelectorAll('.reader-page')[target.page];
      if (!page) {
        positionReadyRef.current = true;
        window.scrollTo(0, 0);
        return;
      }
      const rect = page.getBoundingClientRect();
      positionReadyRef.current = true;
      lastPositionSaveRef.current = 0;
      window.scrollTo(0, Math.max(0, rect.top + window.scrollY + rect.height * target.ratio));
      if (loadedChapters[0]) {
        saveReaderPosition(slug, loadedChapters[0].url, target.page, target.ratio);
      }
    };

    apply();
    const chapter = loadedChapters[0];
    if (!chapter) return undefined;
    const hasAllSizes = Boolean(
      chapter.sizes?.length
      && chapter.sizes.length === chapter.pages?.length
      && chapter.sizes.every(Boolean)
    );
    if (!target) return undefined;
    let frame = 0;
    if (!hasAllSizes) frame = window.requestAnimationFrame(apply);

    restoreAnchorRef.current = {
      page: target.page,
      ratio: target.ratio,
      active: true,
    };
    const stop = () => stopRestoreAnchor();
    const timer = window.setTimeout(stop, 8000);
    const events = ['wheel', 'touchstart', 'pointerdown', 'keydown'];
    events.forEach((name) => window.addEventListener(name, stop, { passive: true }));
    restoreCleanupRef.current = () => {
      window.clearTimeout(timer);
      events.forEach((name) => window.removeEventListener(name, stop));
    };

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      stop();
    };
  }, [loading, error, loadedChapters, slug, stopRestoreAnchor]);

  // Simpan posisi terakhir saat chapter berganti atau pembaca ditutup, supaya
  // gulungan yang terjadi sesaat sebelum keluar tidak hilang.
  useEffect(() => {
    if (!activeChapter) return undefined;
    return () => {
      const latest = latestPositionRef.current;
      if (latest && latest.url === activeChapter.url) {
        saveReaderPosition(slug, latest.url, latest.page, latest.ratio);
      }
    };
  }, [slug, activeChapter]);

  useEffect(() => () => {
    if (sizeSaveTimerRef.current) window.clearTimeout(sizeSaveTimerRef.current);
    dirtySizesRef.current.forEach((url) => {
      const sizes = pageSizesRef.current.get(url);
      if (sizes) savePageSizes(slug, url, sizes);
    });
    dirtySizesRef.current.clear();
  }, [slug]);

  useEffect(() => () => {
    const controller = nextLoadControllerRef.current;
    nextLoadControllerRef.current = null;
    controller?.abort();
  }, []);

  // Helper to fetch a single chapter's data
  const fetchChapterData = async (url, signal) => {
    const res = await fetch(
      `/api/chapter?url=${encodeURIComponent(decodeURIComponent(url))}`,
      { signal },
    );
    const data = await readCatalogJson(res);
    if (data.error) throw new Error(data.error);
    const merged = { url, ...data };
    const pageMeta = Array.isArray(data.page_meta) ? data.page_meta : [];
    const cachedSizes = readPageSizes(slug, merged.url);
    const sizes = Array.isArray(data.pages)
      ? data.pages.map((_, index) => {
        const meta = pageMeta[index];
        if (meta && meta.width > 0 && meta.height > 0) {
          return [meta.width, meta.height];
        }
        return cachedSizes?.[index] || null;
      })
      : (cachedSizes || []);
    const tiles = Array.isArray(data.pages)
      ? data.pages.map((_, index) => {
        const meta = pageMeta[index];
        return meta && Array.isArray(meta.tiles) && meta.tiles.length > 0
          ? meta.tiles
          : null;
      })
      : [];
    if (sizes.some(Boolean)) pageSizesRef.current.set(merged.url, sizes);
    return { ...merged, sizes, tiles };
  };

  // 2. Initial load of the requested chapter (setelah detail & sumber siap)
  useEffect(() => {
    if (detailLoading) return undefined;
    if (!mangaInfo) {
      if (detailError) {
        setError(detailError);
        setLoading(false);
      }
      return undefined;
    }
    // Chapter yang sudah dimuat lewat gate sudah tampil di DOM; perubahan URL
    // rutenya tidak perlu memicu fetch ulang.
    if (
      resolvedChapterUrl
      && trimSlash(loadedChapterUrlRef.current) === trimSlash(resolvedChapterUrl)
    ) {
      setLoading(false);
      setError(null);
      return undefined;
    }
    let cancelled = false;
    const controller = new AbortController();
    const loadInitial = async () => {
      restoredRef.current = false;
      restoreRef.current = null;
      positionReadyRef.current = false;
      setLoading(true);
      setError(null);
      const fullUrl = resolvedChapterUrl;
      if (!fullUrl) {
        setLoading(false);
        setError('Chapter tidak ditemukan pada judul ini.');
        return;
      }
      try {
        const data = await fetchChapterData(fullUrl, controller.signal);
        if (cancelled) return;
        loadedChapterUrlRef.current = data.url;
        restoreRef.current = readReaderPosition(slug, data.url);
        setLoadedChapters([data]);
        setActiveChapter(data);
        setReadingQueueUnavailable(slug, data.url, false);
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        const blocked = blockedGenresFromError(err);
        if (blocked.length > 0 || (err?.status === 403 && err?.code === 'genre_blocked')) {
          setError(null);
          redirectBlockedToDetail(err);
          return;
        }
        setReadingQueueUnavailable(slug, fullUrl, true);
        setError(catalogErrorText(err, err.message || 'Gagal memuat chapter.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    loadInitial();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    chapterUrl,
    slug,
    detailLoading,
    detailError,
    mangaInfo,
    resolvedChapterUrl,
    redirectBlockedToDetail,
  ]);

  // Samakan URL reader ke slug kanonik, sumber non-primary, dan mode antrean.
  useEffect(() => {
    if (!mangaInfo || detailLoading || !sourceMatchesRoute) return;
    if (!resolvedChapterUrl) return;
    const target = buildReaderPath(slug, resolvedChapterUrl, {
      source: selectedSource,
      primary: primarySource,
      antrean: queueMode,
    });
    const current = `${location.pathname}${location.search}`;
    if (target === current) return;
    navigate(target, { replace: true, state: location.state });
  }, [
    mangaInfo,
    detailLoading,
    sourceMatchesRoute,
    resolvedChapterUrl,
    slug,
    selectedSource,
    primarySource,
    queueMode,
    location.pathname,
    location.search,
    location.state,
    navigate,
  ]);

  // 3. Load the next chapter
  const loadNextChapter = useCallback(async () => {
    if (!mangaChapters.length || !loadedChapters.length || loadingNext) return false;

    // Find the current last loaded chapter in the mangaChapters list
    const lastLoadedUrl = loadedChapters[loadedChapters.length - 1].url;
    const currentIndex = findChapterIndex(mangaChapters, lastLoadedUrl);

    if (currentIndex >= 0 && currentIndex < mangaChapters.length - 1) {
      const nextChapterUrl = mangaChapters[currentIndex + 1].url;
      const controller = new AbortController();
      nextLoadControllerRef.current?.abort();
      nextLoadControllerRef.current = controller;
      setLoadingNext(true);
      try {
        const data = await fetchChapterData(nextChapterUrl, controller.signal);
        if (controller.signal.aborted) return false;
        loadedChapterUrlRef.current = data.url;
        setNextLoadError('');
        paintReadProgress(0);
        stopRestoreAnchor();
        restoredRef.current = false;
        restoreRef.current = null;
        positionReadyRef.current = false;
        // Hanya chapter aktif yang dipertahankan di DOM. Chapter sebelumnya
        // sudah selesai dibaca dan tinggi halamannya bisa puluhan ribu piksel,
        // jadi menyimpannya membuat DOM dan gambar terus membengkak.
        setLoadedChapters([data]);
        setActiveChapter(data);
        // Sinkronkan rute lewat router agar tombol chapter sebelumnya/berikutnya
        // dan URL selalu menunjuk chapter yang benar-benar tampil.
        navigate(
          buildReaderPath(slug, data.url, {
            source: selectedSource,
            primary: primarySource,
            antrean: queueMode,
          }),
          { replace: true, state: location.state },
        );
        return true;
      } catch (err) {
        if (isAbortError(err)) return false;
        const blocked = blockedGenresFromError(err);
        if (blocked.length > 0 || (err?.status === 403 && err?.code === 'genre_blocked')) {
          setNextLoadError('');
          redirectBlockedToDetail(err);
          return false;
        }
        if (!isCatalogRequiredError(err)) {
          console.error("Gagal memuat chapter selanjutnya:", err);
        }
        setNextLoadError(
          isCatalogRequiredError(err)
            ? catalogErrorText(err, 'Gagal memuat chapter berikutnya. Tarik layar ke atas lagi untuk mencoba.')
            : 'Gagal memuat chapter berikutnya. Tarik layar ke atas lagi untuk mencoba.'
        );
        return false;
      } finally {
        if (nextLoadControllerRef.current === controller) {
          nextLoadControllerRef.current = null;
          setLoadingNext(false);
        }
      }
    }
    return false;
  }, [
    mangaChapters,
    loadedChapters,
    loadingNext,
    paintReadProgress,
    stopRestoreAnchor,
    redirectBlockedToDetail,
    slug,
    selectedSource,
    primarySource,
    queueMode,
    navigate,
    location.state,
  ]);

  useEffect(() => {
    isAutoScrollingRef.current = isAutoScrolling;
    if (!isAutoScrolling) {
      window.clearTimeout(autoScrollResumeTimerRef.current);
      autoScrollResumeTimerRef.current = null;
      if (autoScrollHeldRef.current) {
        autoScrollHeldRef.current = false;
        setAutoScrollHeld(false);
      }
    }
  }, [isAutoScrolling]);

  // Browser tidak boleh mengambil alih tarikan di dasar chapter sebagai
  // pull-to-refresh atau overscroll bounce.
  useEffect(() => {
    document.documentElement.classList.toggle('reader-pullable', !!gateNextChapter);
    return () => document.documentElement.classList.remove('reader-pullable');
  }, [gateNextChapter]);

  // Gate adalah panel tetap di bawah layar. Begitu tarikan dimulai panel
  // langsung terbuka penuh supaya meter selalu terlihat mulai dari 0%, bukan
  // baru muncul setelah tarikan setengah jalan. Meter mengikuti tarikan dan
  // kembali ke nol saat dilepas.
  const applyGatePull = useCallback((value) => {
    const pull = Math.min(GATE_PULL_MAX, Math.max(0, value));
    gatePullRef.current = pull;
    const open = pull > 0.5;
    setGateOpen((current) => (current === open ? current : open));
    setGatePercent(Math.min(100, Math.round((pull / GATE_PULL_THRESHOLD) * 100)));
  }, []);

  // Lepas sebelum ambang: kembali ke posisi semula, bukan cuma berhenti di
  // tengah tarikan.
  const springGatePull = useCallback((duration = 280) => {
    window.cancelAnimationFrame(gateSpringRafRef.current);
    const from = gatePullRef.current;
    if (from <= 0.5) {
      applyGatePull(0);
      return;
    }
    const startedAt = performance.now();
    const step = (now) => {
      const progress = Math.min(1, (now - startedAt) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      applyGatePull(from * (1 - eased));
      if (progress < 1) {
        gateSpringRafRef.current = window.requestAnimationFrame(step);
      } else {
        gateSpringRafRef.current = 0;
      }
    };
    gateSpringRafRef.current = window.requestAnimationFrame(step);
  }, [applyGatePull]);

  // Chapter baru sudah masuk DOM: sembunyikan panel lalu lompat ke awal
  // chapter yang baru, bukan berhenti di batas chapter lama.
  const settleGatePull = useCallback((chapterUrl) => {
    window.cancelAnimationFrame(gateSpringRafRef.current);
    gateSpringRafRef.current = 0;
    gatePullRef.current = 0;
    setGatePercent(0);
    setGateOpen(false);
    window.requestAnimationFrame(() => {
      const node = chapterUrl
        ? Array.from(document.querySelectorAll('[data-chapter-url]')).find(
          (element) => element.getAttribute('data-chapter-url') === chapterUrl
        )
        : null;
      if (!node) return;
      const top = node.getBoundingClientRect().top + window.scrollY;
      window.scrollTo(0, Math.max(0, top));
    });
  }, []);

  useEffect(() => () => {
    window.clearTimeout(gateReleaseTimerRef.current);
    window.cancelAnimationFrame(gateSpringRafRef.current);
  }, []);

  const commitGate = useCallback(() => {
    if (gateCommittingRef.current) return;
    window.cancelAnimationFrame(gateSpringRafRef.current);
    gateSpringRafRef.current = 0;
    gateCommittingRef.current = true;
    gateCommitUrlRef.current = loadedChapters[loadedChapters.length - 1]?.url || '';
    setGatePercent(100);
    setNextLoadError('');
    loadNextChapter().then((loaded) => {
      if (!loaded) {
        gateCommittingRef.current = false;
        springGatePull();
      }
    });
  }, [loadedChapters, loadNextChapter, springGatePull]);

  // 4. Chapter gate. Gate meluncur sebagai panel dari bawah saat pembaca
  // menarik ekstra di dasar dokumen; halaman berhenti di halaman terakhir.
  useEffect(() => {
    if (!gateNextChapter) {
      gatePullRef.current = 0;
      setGatePercent(0);
      setGateOpen(false);
      return undefined;
    }

    const stage = stageRef.current;
    let updateFrame = 0;
    let touchStartY = null;
    let touchPulling = false;

    const atPageBottom = () => (
      window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
    );

    const update = () => {
      updateFrame = 0;
      const node = gateRef.current;
      if (!node) return;

      if (!gateCommittingRef.current) {
        setGatePercent(Math.min(
          100,
          Math.round((gatePullRef.current / GATE_PULL_THRESHOLD) * 100)
        ));
      }
    };

    const scheduleUpdate = () => {
      if (!updateFrame) updateFrame = window.requestAnimationFrame(update);
    };

    const release = () => {
      if (gateCommittingRef.current) return;
      if (gatePullRef.current >= GATE_PULL_THRESHOLD) {
        commitGate();
      } else {
        springGatePull();
      }
    };

    const armRelease = () => {
      window.clearTimeout(gateReleaseTimerRef.current);
      gateReleaseTimerRef.current = window.setTimeout(() => {
        gateReleaseTimerRef.current = null;
        release();
      }, GATE_PULL_HOLD_MS);
    };

    const onWheel = (event) => {
      if (event.ctrlKey) return;
      if (isAutoScrollingRef.current || gateCommittingRef.current) return;
      const delta = event.deltaMode === 1 ? event.deltaY * 16 : event.deltaY;
      if (!delta) return;

      if (!atPageBottom()) {
        if (gatePullRef.current > 0.5) springGatePull(160);
        return;
      }

      if (delta > 0) {
        // Gulungan habis, jadi wheel berikutnya dipakai sebagai tarikan.
        event.preventDefault();
        window.cancelAnimationFrame(gateSpringRafRef.current);
        gateSpringRafRef.current = 0;
        setNextLoadError((current) => (current ? '' : current));
        const pull = gatePullRef.current;
        const stepSize = Math.min(42, Math.abs(delta) * 0.35);
        applyGatePull(Math.min(GATE_PULL_MAX, pull + stepSize));
        armRelease();
      } else if (gatePullRef.current > 0.5) {
        event.preventDefault();
        applyGatePull(gatePullRef.current - Math.min(42, Math.abs(delta) * 0.35));
        armRelease();
      }
    };

    const onTouchStart = (event) => {
      if (event.touches.length !== 1) return;
      touchPulling = false;
      // Saat halaman diperbesar, satu jari dipakai untuk menggeser panel.
      touchStartY = (
        zoomRef.current <= 1.005
        && !isAutoScrollingRef.current
        && !gateCommittingRef.current
        && atPageBottom()
      ) ? event.touches[0].clientY : null;
    };

    const onTouchMove = (event) => {
      if (touchStartY === null || event.touches.length !== 1) return;
      if (zoomRef.current > 1.005 || gateCommittingRef.current || !atPageBottom()) {
        touchStartY = null;
        touchPulling = false;
        return;
      }

      const dy = touchStartY - event.touches[0].clientY;
      if (dy <= 0) {
        if (touchPulling) {
          event.preventDefault();
          touchPulling = false;
          applyGatePull(0);
          armRelease();
        }
        return;
      }

      event.preventDefault();
      window.cancelAnimationFrame(gateSpringRafRef.current);
      gateSpringRafRef.current = 0;
      setNextLoadError((current) => (current ? '' : current));
      touchPulling = true;
      applyGatePull(Math.min(GATE_PULL_MAX, dy * 1.2));
    };

    const onTouchEnd = () => {
      if (touchStartY === null) return;
      touchStartY = null;
      if (!touchPulling) return;
      touchPulling = false;
      release();
    };

    const onScroll = () => {
      if (gateCommittingRef.current) return;
      // Scrollbar atau tombol keyboard yang membawa pembaca naik juga
      // membatalkan tarikan, bukan meninggalkan halaman dalam posisi ketarik.
      if (!atPageBottom() && gatePullRef.current > 0.5) {
        springGatePull(160);
      }
      scheduleUpdate();
    };

    const onResize = () => {
      scheduleUpdate();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('wheel', onWheel, { passive: false });
    if (stage) {
      stage.addEventListener('touchstart', onTouchStart, { passive: true });
      stage.addEventListener('touchmove', onTouchMove, { passive: false });
      stage.addEventListener('touchend', onTouchEnd, { passive: true });
      stage.addEventListener('touchcancel', onTouchEnd, { passive: true });
    }
    update();

    return () => {
      if (updateFrame) window.cancelAnimationFrame(updateFrame);
      window.clearTimeout(gateReleaseTimerRef.current);
      gateReleaseTimerRef.current = null;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('wheel', onWheel);
      if (stage) {
        stage.removeEventListener('touchstart', onTouchStart);
        stage.removeEventListener('touchmove', onTouchMove);
        stage.removeEventListener('touchend', onTouchEnd);
        stage.removeEventListener('touchcancel', onTouchEnd);
      }
      if (!gateCommittingRef.current && !gateSpringRafRef.current) {
        gatePullRef.current = 0;
      }
    };
  }, [gateNextChapter, loadNextChapter, commitGate, applyGatePull, springGatePull]);

  // 4b. Chapter baru sudah masuk DOM: tutup gate lalu pindah ke awalnya.
  useEffect(() => {
    if (!gateCommittingRef.current) return;
    if (nextLoadError) {
      gateCommittingRef.current = false;
      gateCommitUrlRef.current = '';
      springGatePull();
      return;
    }
    const newestChapter = loadedChapters[loadedChapters.length - 1];
    if (newestChapter?.url && newestChapter.url !== gateCommitUrlRef.current) {
      gateCommittingRef.current = false;
      gateCommitUrlRef.current = '';
      settleGatePull(newestChapter.url);
    }
  }, [loadedChapters, nextLoadError, settleGatePull, springGatePull]);

  if (loading) {
    return (
      <ReaderLoadingSkeleton
        slug={slug}
        source={selectedSource || requestedSource}
        type={canonicalType}
        primary={primarySource}
      />
    );
  }

  if (error || !loadedChapters.length) {
    const cgbumCandidate = mangaInfo && selectedSource === 'cgbum'
      ? resolveReaderChapterUrl(mangaInfo, chapterUrl, routeSlug)
      : '';
    const cgbumFallbackUrl = /^https?:\/\/(?:www\.)?cgbum\.com\//i.test(cgbumCandidate)
      ? cgbumCandidate
      : null;
    return (
      <div className="reader-state is-error">
        <p className="kicker">Gagal memuat</p>
        <h1>Chapter ini tidak bisa dibuka.</h1>
        <p>{error || 'Halaman kosong atau diblokir oleh sumber.'}</p>
        <div className="reader-state-actions">
          <button type="button" onClick={goBackToDetail} className="btn-primary">
            <BackIcon />
            Kembali ke detail
          </button>
          {cgbumFallbackUrl && (
            <a href={cgbumFallbackUrl} target="_blank" rel="noopener noreferrer" className="btn-secondary">
              <ExternalLink aria-hidden="true" />
              Buka di CGBUM
            </a>
          )}
        </div>
      </div>
    );
  }

  const activeQueueId = readingQueueId(slug, activeChapter?.url);
  const activeQueueIndex = activeQueueId
    ? readingQueue.items.findIndex((item) => item.id === activeQueueId)
    : -1;
  const activeQueueItem = activeQueueIndex >= 0 ? readingQueue.items[activeQueueIndex] : null;
  const activeInQueue = Boolean(activeQueueItem);
  const activeQueuePosition = activeQueueIndex >= 0 ? activeQueueIndex + 1 : 0;
  const queueProgress = computeReadingQueueProgress(readingQueue.items, slug, activeChapter?.url);
  const queueFinished = activeInQueue
    && queueProgress.target == null
    && queueProgress.remaining === 0
    && queueProgress.skipped === 0;
  const showQueueStrip = queueMode
    && readingQueue.items.length > 0
    && (queueProgress.showStrip || queueFinished);
  const queueTargetNumber = queueProgress.target
    ? (queueProgress.target.chapterNum != null
      ? queueProgress.target.chapterNum
      : String(queueProgress.target.chapterLabel || '').replace(/^Chapter\s*/i, '') || '?')
    : '';
  const queueEyebrow = queueFinished
    ? 'ANTREAN SELESAI'
    : `ANTREAN · ${queueProgress.remaining} LAGI${queueProgress.skipped > 0 ? ` · ${queueProgress.skipped} DILEWATI` : ''}${!isOnline ? ' · KAMU OFFLINE' : ''}`;

  const queueItem = offlineDownloads && activeChapter
    ? downloadQueue.items.find((item) => item.url === activeChapter.url)
    : null;
  const chapterSaved = Boolean(offlineDownloads && activeChapter && (
    savedDownloads[activeChapter.url] || queueItem?.status === 'done'
  ));
  const chapterQueued = queueItem?.status === 'queued';
  const chapterDownloading = queueItem?.status === 'active';
  const chapterFailed = queueItem?.status === 'error';
  const chapterPercent = itemPercent(queueItem);
  const chapterElapsed = formatDuration(itemElapsedMs(queueItem));
  const downloadBusy = offlineDownloads ? chapterDownloading : isGeneratingPdf;
  const downloadFailed = offlineDownloads && chapterFailed;
  const downloadTitle = !offlineDownloads
    ? isGeneratingPdf ? 'Menyiapkan PDF chapter...' : 'Unduh chapter (PDF)'
    : chapterDownloading
      ? `Menyimpan chapter ${chapterPercent}%`
      : chapterQueued
        ? downloadQueue.paused ? 'Di antrean (dijeda)' : 'Di antrean unduhan'
        : chapterFailed
          ? 'Gagal disimpan, tekan untuk coba lagi'
          : chapterSaved
            ? 'Tersimpan offline'
            : 'Simpan chapter offline';
  const downloadAria = !offlineDownloads
    ? isGeneratingPdf ? 'Menyiapkan PDF chapter' : 'Unduh chapter sebagai PDF'
    : chapterDownloading
      ? `Menyimpan chapter ${chapterPercent} persen`
      : chapterQueued
        ? 'Chapter ada di antrean unduhan'
        : chapterFailed
          ? 'Chapter gagal disimpan, tekan untuk coba lagi'
          : chapterSaved
            ? 'Chapter tersimpan offline'
            : 'Simpan chapter offline';
  const downloadRowLabel = !offlineDownloads
    ? isGeneratingPdf ? 'Menyiapkan PDF...' : 'Unduh chapter (PDF)'
    : chapterDownloading
      ? `Menyimpan chapter... ${chapterPercent}%`
      : chapterQueued
        ? downloadQueue.paused ? 'Di antrean (dijeda)' : 'Di antrean unduhan'
        : chapterFailed
          ? 'Gagal disimpan'
          : chapterSaved
            ? 'Tersimpan offline'
            : 'Simpan chapter';
  const downloadRowMeta = !offlineDownloads
    ? isGeneratingPdf
      ? 'Chapter sedang diubah menjadi PDF. Tunggu sebentar.'
      : 'Chapter akan diunduh sebagai berkas PDF.'
    : chapterDownloading
      ? queueItem?.pagesTotal
        ? `${queueItem.pagesDone}/${queueItem.pagesTotal} halaman · ${chapterElapsed} berjalan. Jangan tutup aplikasi.`
        : `Menyiapkan halaman · ${chapterElapsed} berjalan. Jangan tutup aplikasi.`
      : chapterQueued
        ? 'Menunggu giliran di depan antrean. Unduhan lain tetap berjalan satu per satu.'
        : chapterFailed
          ? 'Tekan untuk mencoba ulang chapter ini.'
          : chapterSaved
            ? 'Chapter ini bisa dibaca tanpa koneksi.'
            : 'Masuk antrean prioritas dan disimpan satu per satu.';

  const handleDownload = async ({ closeSheetOnSuccess = false } = {}) => {
    if (!activeChapter) return false;
    if (closeSheetOnSuccess) setShowMobileMenu(false);

    if (!offlineDownloads) {
      if (isGeneratingPdf) return false;
      setIsGeneratingPdf(true);
      flashDownloadNote('Menyiapkan PDF chapter...', 'progress', 0);
      try {
        const response = await fetch(
          `/api/download_chapter?url=${encodeURIComponent(activeChapter.url)}`,
        );
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || `Server membalas ${response.status}.`);
        }
        const blob = await response.blob();
        const filename = pdfFilename(
          activeChapter.title,
          response.headers.get('content-disposition'),
        );
        const objectUrl = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = objectUrl;
        link.download = filename;
        link.style.display = 'none';
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => window.URL.revokeObjectURL(objectUrl), 1000);
        flashDownloadNote(`PDF ${filename} siap diunduh.`, 'ok', 6000);
        return true;
      } catch (err) {
        flashDownloadNote(err.message || 'Gagal membuat PDF chapter.', 'error', 7000);
        return false;
      } finally {
        setIsGeneratingPdf(false);
      }
    }

    if (chapterDownloading) {
      flashDownloadNote(`Chapter ini sedang disimpan (${chapterPercent}%).`, 'progress', 5000);
      return false;
    }
    if (chapterQueued) {
      flashDownloadNote(
        downloadQueue.paused
          ? 'Chapter ini sudah di antrean, tetapi antrean sedang dijeda.'
          : 'Chapter ini sudah ada di antrean unduhan.',
        'ok',
        5000
      );
      return false;
    }
    if (chapterFailed) {
      retryDownload(queueItem.id);
      flashDownloadNote('Mencoba ulang penyimpanan chapter ini...', 'ok', 5000);
      return true;
    }
    if (chapterSaved) {
      flashDownloadNote('Chapter ini sudah tersimpan offline.', 'ok', 5000);
      return false;
    }

    const added = addToDownloadQueue([{
      url: activeChapter.url,
      mangaSlug: slug,
      mangaTitle: mangaInfo?.title || slug,
      chapterTitle: activeChapter.title || 'Chapter',
      cover: mangaInfo?.cover || '',
    }], { front: true });

    if (!added) {
      flashDownloadNote('Chapter ini sudah ada di antrean atau sudah tersimpan.', 'ok', 5000);
      return false;
    }
    flashDownloadNote(
      downloadQueue.paused
        ? 'Chapter masuk antrean prioritas. Antrean sedang dijeda; lanjutkan dari halaman Unduhan.'
        : 'Chapter masuk antrean prioritas dan akan segera disimpan.',
      'ok',
      6000
    );
    return true;
  };

  const toggleActiveQueue = ({ closeSheet = false } = {}) => {
    if (!activeChapter) return;
    if (closeSheet) setShowMobileMenu(false);
    if (activeQueueItem) {
      removeReadingQueueItem(activeQueueItem.id);
      return;
    }
    const entry = queueEntryFromChapter(
      {
        ...(mangaInfo || {}),
        slug,
      },
      { url: activeChapter.url, chapterLabel: activeChapter.title || 'Chapter' },
    );
    if (!entry) {
      flashDownloadNote('Chapter ini belum bisa ditambahkan ke antrean.', 'error', 5000);
      return;
    }
    addToReadingQueue(entry);
  };

  const openQueueCollection = () => {
    setShowMobileMenu(false);
    navigate('/bookmark?tab=antrean');
  };

  const closeQueue = () => {
    setIsAutoScrolling(false);
    navigate('/bookmark?tab=antrean', { replace: true });
  };

  const continueQueue = () => {
    const target = queueProgress.target;
    if (!target || !isOnline) return;
    setIsAutoScrolling(false);
    setShowMobileMenu(false);
    navigate(queueItemReaderPath(target), { replace: true });
  };

  const isReadingOffline = offlineDownloads && activeChapter?.source === 'offline';

  const currentTitle = activeChapter?.title || loadedChapters[0]?.title || 'Chapter';

  const handleShareChapter = async () => {
    const result = await shareLink({
      title: currentTitle,
      text: `${mangaInfo?.title || 'ToonAmora'} — ${currentTitle}`,
      url: chapterShareUrl(slug, activeChapter?.url || chapterUrl, {
        source: selectedSource,
        primary: primarySource,
      }),
    });
    if (result === 'copied') {
      flashDownloadNote('Link chapter disalin.', 'ok', 4000);
    } else if (result === 'failed') {
      flashDownloadNote('Link chapter gagal disalin.', 'error', 5000);
    }
  };
  const chapterPosition = currentChapterIndex >= 0 ? `${currentChapterIndex + 1} / ${mangaChapters.length}` : '';
  const stopVideoFallback = () => {
    if (videoRef.current) {
      videoRef.current.play().catch(() => {});
    }
  };
  const readerBackgroundItem = READER_BACKGROUNDS.find((item) => item.id === readerBackground) || READER_BACKGROUNDS[0];
  const readerFilterItem = READER_COLOR_FILTERS.find((item) => item.id === readerColorFilter) || READER_COLOR_FILTERS[0];
  const readerHasImageEffect = readerBrightness !== READER_BRIGHTNESS_DEFAULT
    || readerFilterItem.id !== READER_COLOR_FILTERS[0].id;
  const readerImageFilter = [
    `brightness(${readerBrightness / 100})`,
    readerFilterItem.css,
  ].filter(Boolean).join(' ');

  return (
    <main
      className="reader-main"
      data-reader-effect={readerHasImageEffect ? 'true' : undefined}
      style={{
        backgroundColor: readerBackgroundItem.color,
        '--reader-bg': readerBackgroundItem.color,
        '--reader-filter': readerImageFilter,
      }}
    >
      <video
        ref={videoRef}
        playsInline
        autoPlay
        muted
        loop
        style={{ width: '1px', height: '1px', opacity: 0.01, position: 'absolute', pointerEvents: 'none' }}
      >
        <source src="data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAARhxEAAASmQoOBAUKFgQKbgwEAAAAAAAAB2BSBwXgBAAAAAAAASZkHAE8oAQAAAAAAADmBwXgBAAAAAAAASZkGAE8oAQAAAAAAADmBwXgBAAAAAAAASZkFAEkqAQAAAAAAADmBwXgBAAAAAAAASZkEAE8qAQAAAAAAADmBwXgBAAAAAAAASZkEAE8qAQAAAAAAADuBwXgBAAAAAAAASZkEAE8qAQAAAAAAADqBwXgBAAAAAAAASZkD" type="video/webm" />
      </video>

      <header
        className={`reader-topbar ${showNav ? '' : 'is-hidden'}`}
        data-tauri-drag-region
      >
        <div className="reader-topbar-inner" data-tauri-drag-region>
          <button
            type="button"
            onClick={goBackToDetail}
            className="reader-back"
            aria-label="Kembali ke daftar chapter"
            title="Kembali ke daftar chapter"
          >
            <BackIcon />
          </button>

          <div className="reader-meta" data-tauri-drag-region>
            <p className="reader-eyebrow">
              {mangaInfo?.title || 'Reader'}
              {isReadingOffline && <span className="reader-offline-tag"> · Offline</span>}
              {incognito && <span className="reader-incognito-tag"> · Incognito</span>}
            </p>
            <h1>{currentTitle}</h1>
          </div>

          <div className="reader-tools">
            <div className="reader-autoscroll">
              <button
                type="button"
                onClick={cycleAutoScrollSpeed}
                className="reader-speed"
                title={`Kecepatan gulir: ${AUTO_SCROLL_LABELS[autoScrollSpeedIndex]}`}
                aria-label={`Kecepatan gulir ${AUTO_SCROLL_LABELS[autoScrollSpeedIndex]}`}
              >
                {AUTO_SCROLL_LABELS[autoScrollSpeedIndex]}
              </button>
            </div>

            <button
              type="button"
              ref={displayButtonRef}
              onClick={() => setShowDisplayPanel((open) => !open)}
              className="reader-icon-btn"
              aria-expanded={showDisplayPanel}
              aria-controls="reader-display-panel"
              aria-label="Tampilan halaman"
              title="Tampilan halaman"
            >
              <SlidersHorizontal aria-hidden="true" />
            </button>

            {keepAwakeSupported && (
              <button
                type="button"
                onClick={toggleReaderKeepAwake}
                className="reader-icon-btn"
                aria-pressed={readerKeepAwake}
                title={readerKeepAwake ? 'Layar tetap menyala: aktif' : 'Layar tetap menyala: mati'}
                aria-label={readerKeepAwake ? 'Matikan layar tetap menyala' : 'Aktifkan layar tetap menyala'}
              >
                {readerKeepAwake ? <Sun aria-hidden="true" /> : <SunDim aria-hidden="true" />}
              </button>
            )}

            {orientationLockSupported && (
              <button
                type="button"
                onClick={cycleReaderOrientation}
                className="reader-icon-btn"
                aria-pressed={readerOrientation !== 'auto'}
                title={`Orientasi: ${orientationLabel}. Klik untuk ${nextOrientationLabel}`}
                aria-label={`Kunci orientasi ${orientationLabel}. Ganti ke ${nextOrientationLabel}`}
              >
                {readerOrientation === 'auto' ? <LockOpen aria-hidden="true" /> : <Lock aria-hidden="true" />}
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="reader-icon-btn"
              title={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
              aria-label={isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}
            >
              {isFullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={handleShareChapter}
              className="reader-icon-btn"
              title="Bagikan chapter"
              aria-label="Bagikan chapter"
            >
              <Share2 aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => toggleActiveQueue()}
              className={`reader-icon-btn ${activeInQueue ? 'is-active' : ''}`}
              aria-pressed={activeInQueue}
              title={activeInQueue ? 'Hapus chapter dari antrean baca' : 'Tambah chapter ke antrean baca'}
              aria-label={activeInQueue ? 'Hapus chapter dari antrean baca' : 'Tambah chapter ke antrean baca'}
            >
              {activeInQueue ? <ListX aria-hidden="true" /> : <ListPlus aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => handleDownload()}
              className={`reader-icon-btn ${downloadFailed ? 'is-error' : ''}`}
              title={downloadTitle}
              aria-label={downloadAria}
            >
              {downloadBusy ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : !offlineDownloads ? (
                <Download aria-hidden="true" />
              ) : chapterQueued ? (
                <Clock aria-hidden="true" />
              ) : chapterFailed ? (
                <TriangleAlert aria-hidden="true" />
              ) : chapterSaved ? (
                <CheckCircle2 aria-hidden="true" />
              ) : (
                <Download aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleToggleIncognito}
              className={`reader-icon-btn ${incognito ? 'is-incognito' : ''}`}
              aria-pressed={incognito}
              title={incognito ? 'Mode incognito aktif — klik untuk mematikan' : 'Aktifkan mode incognito'}
              aria-label={incognito ? 'Matikan mode incognito' : 'Aktifkan mode incognito'}
            >
              {incognito ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => setShowShortcuts(true)}
              className="reader-icon-btn"
              title="Pintasan keyboard (?)"
              aria-label="Buka bantuan pintasan keyboard"
            >
              <Keyboard aria-hidden="true" />
            </button>
          </div>

          {showDisplayPanel && (
            <section
              id="reader-display-panel"
              ref={displayPanelRef}
              className="reader-display-panel"
              role="dialog"
              aria-label="Tampilan halaman"
            >
              <div className="reader-display-panel-head">
                <div>
                  <p className="kicker">Reader</p>
                  <h2>Tampilan halaman</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDisplayPanel(false)}
                  className="icon-btn"
                  aria-label="Tutup pengaturan tampilan"
                >
                  <X aria-hidden="true" />
                </button>
              </div>
              <ReaderDisplayControls
                brightness={readerBrightness}
                background={readerBackground}
                colorFilter={readerColorFilter}
                onBrightnessChange={selectReaderBrightness}
                onBackgroundChange={selectReaderBackground}
                onColorFilterChange={selectReaderColorFilter}
              />
            </section>
          )}
        </div>
        <div className="reader-progress" aria-hidden="true">
          <span ref={desktopProgressRef} />
        </div>
      </header>

      <header className={`reader-mobile-top ${showNav ? '' : 'is-hidden'}`}>
        <button
          type="button"
          onClick={goBackToDetail}
          className="reader-mobile-back"
          aria-label="Kembali ke detail komik"
          title="Kembali ke detail komik"
        >
          <BackIcon />
        </button>
        <div className="reader-mobile-meta">
          <p>
            {mangaInfo?.title || 'Reader'}
            {incognito && <span className="reader-incognito-tag"> · Incognito</span>}
          </p>
          <h1>{currentTitle}</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowMobileMenu(true)}
          aria-label="Buka pilihan chapter"
          aria-expanded={showMobileMenu}
          aria-controls="reader-mobile-menu"
          className="reader-mobile-icon"
        >
          <MoreVertical aria-hidden="true" />
        </button>
      </header>

      <div className="reader-progress reader-mobile-progress" aria-hidden="true">
        <span ref={mobileProgressRef} />
      </div>

      <nav
        className={`reader-bottom-nav ${showNav ? '' : 'is-hidden'}`}
        aria-label="Navigasi chapter"
      >
        <div className="reader-bottom-nav-inner">
          <button
            type="button"
            onClick={() => handleNavigateChapter(prevChapter)}
            disabled={!prevChapter}
            className="reader-bottom-step"
            aria-label="Chapter sebelumnya"
            title="Chapter sebelumnya"
          >
            <ChevronLeft aria-hidden="true" strokeWidth={3.4} />
          </button>
          <button
            type="button"
            onClick={() => setShowChapterPicker(true)}
            className="reader-bottom-action reader-bottom-chapter"
            aria-label="Buka daftar chapter"
            title="Daftar chapter"
          >
            <List aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShowChapterPicker(true)}
            className="reader-bottom-position reader-bottom-position-menu"
            aria-label="Buka daftar chapter"
            title="Daftar chapter"
          >
            {chapterPosition || AUTO_SCROLL_LABELS[autoScrollSpeedIndex]}
          </button>
          <span className="reader-bottom-position reader-bottom-position-static">
            {chapterPosition || '—'}
          </span>
          <button
            type="button"
            onClick={toggleAutoScroll}
            className="reader-bottom-action reader-bottom-scroll"
            aria-pressed={isAutoScrolling}
            aria-label={autoScrollLabel}
            title={autoScrollLabel}
          >
            {isAutoScrolling ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => handleNavigateChapter(nextChapter)}
            disabled={!nextChapter}
            className="reader-bottom-step"
            aria-label="Chapter berikutnya"
            title="Chapter berikutnya"
          >
            <ChevronRight aria-hidden="true" strokeWidth={3.4} />
          </button>
        </div>
      </nav>

      <div
        className={`reader-sheet-overlay ${showMobileMenu ? 'is-open' : ''}`}
        onClick={() => setShowMobileMenu(false)}
        aria-hidden="true"
      />

      {showChapterPicker && (
        <Sheet
          ref={chapterPickerSheetRef}
          titleId="reader-chapter-picker-title"
          kicker="Daftar chapter"
          title={mangaInfo?.title || 'Chapter'}
          closeLabel="Tutup daftar chapter"
          overlayLabel="Tutup daftar chapter"
          className="is-picking reader-chapter-sheet"
          onClose={() => setShowChapterPicker(false)}
        >
          <div className="reader-picker-body">
            {mangaChapters.length === 0 ? (
              <p className="reader-picker-empty">Daftar chapter belum tersedia.</p>
            ) : (
              <div className="reader-picker-list" ref={chapterPickerListRef}>
                {mangaChapters
                  .map((chapter, idx) => ({ chapter, idx }))
                  .reverse()
                  .map(({ chapter, idx }) => {
                    const isCurrent = idx === currentChapterIndex;
                    return (
                      <button
                        key={chapter.url}
                        type="button"
                        className="reader-picker-row"
                        aria-current={isCurrent ? 'true' : undefined}
                        onClick={() => {
                          chapterPickerSheetRef.current?.close();
                          if (!isCurrent) handleNavigateChapter(chapter);
                        }}
                      >
                        <span className="reader-picker-row-title">
                          {chapterMenuTitle(chapter)}
                        </span>
                        {isCurrent && (
                          <span className="reader-picker-row-now">Sedang dibaca</span>
                        )}
                      </button>
                    );
                  })}
              </div>
            )}
          </div>
        </Sheet>
      )}

      <div
        id="reader-mobile-menu"
        className={`mobile-reader-sheet reader-sheet ${showMobileMenu ? 'is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-hidden={!showMobileMenu}
        aria-labelledby="reader-menu-title"
      >
        <div className="mobile-reader-sheet-head">
          <div className="min-w-0">
            <p className="kicker">Reader</p>
            <h3 id="reader-menu-title" className="mt-1">Pilihan</h3>
            <p className="mobile-reader-sheet-sub">
              {currentTitle}
              {isReadingOffline && <span className="reader-offline-tag"> · Offline</span>}
            </p>
          </div>
          <button type="button" onClick={() => setShowMobileMenu(false)} aria-label="Tutup pilihan chapter" className="icon-btn">
            <X aria-hidden="true" />
          </button>
        </div>

        <div className="mobile-reader-sheet-body">
          <button
            type="button"
            onClick={() => { toggleFullscreen(); setShowMobileMenu(false); }}
            className="mobile-reader-row"
          >
            {isFullscreen ? <Minimize aria-hidden="true" /> : <Maximize aria-hidden="true" />}
            <span>
              <span className="mobile-reader-row-label">{isFullscreen ? 'Keluar layar penuh' : 'Layar penuh'}</span>
              <span className="mobile-reader-row-meta">Penuhi layar bacaan.</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => { setShowMobileMenu(false); setShowShortcuts(true); }}
            className="mobile-reader-row"
          >
            <Keyboard aria-hidden="true" />
            <span>
              <span className="mobile-reader-row-label">Pintasan &amp; bantuan</span>
              <span className="mobile-reader-row-meta">Daftar tombol pintas dan cara kerja scroll otomatis.</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => { handleShareChapter(); setShowMobileMenu(false); }}
            className="mobile-reader-row"
          >
            <Share2 aria-hidden="true" />
            <span>
              <span className="mobile-reader-row-label">Bagikan chapter</span>
              <span className="mobile-reader-row-meta">Kirim link chapter ini ke WhatsApp atau aplikasi lain.</span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleIncognito}
            className="mobile-reader-row mobile-reader-toggle-row"
            aria-pressed={incognito}
          >
            {incognito ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
            <span className="mobile-reader-row-copy">
              <span className="mobile-reader-row-label">Mode incognito</span>
              <span className="mobile-reader-row-meta">
                {incognito
                  ? 'Riwayat, progres, posisi baca, dan sinkronisasi MAL tidak dicatat.'
                  : 'Baca tanpa mencatat riwayat dan progres.'}
              </span>
            </span>
            <span className="mobile-reader-toggle-state" aria-hidden="true">
              {incognito ? 'Aktif' : 'Mati'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleActiveQueue({ closeSheet: true })}
            className="mobile-reader-row"
            aria-pressed={activeInQueue}
          >
            {activeInQueue ? <ListX aria-hidden="true" /> : <ListPlus aria-hidden="true" />}
            <span>
              <span className="mobile-reader-row-label">
                {activeInQueue ? 'Hapus dari Antrean' : 'Tambah ke Antrean'}
              </span>
              <span className="mobile-reader-row-meta">
                {activeInQueue
                  ? `Chapter ini ada di antrean posisi #${activeQueuePosition}.`
                  : 'Simpan chapter ini ke antrean baca lintas judul.'}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleDownload({ closeSheetOnSuccess: true })}
            className="mobile-reader-row"
          >
            {downloadBusy ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : !offlineDownloads ? (
              <Download aria-hidden="true" />
            ) : chapterQueued ? (
              <Clock aria-hidden="true" />
            ) : chapterFailed ? (
              <TriangleAlert aria-hidden="true" />
            ) : chapterSaved ? (
              <CheckCircle2 aria-hidden="true" />
            ) : (
              <Download aria-hidden="true" />
            )}
            <span>
              <span className="mobile-reader-row-label">{downloadRowLabel}</span>
              <span className="mobile-reader-row-meta">{downloadRowMeta}</span>
              {offlineDownloads && chapterDownloading && (
                <span
                  className="downloads-progress reader-download-progress"
                  role="progressbar"
                  aria-valuemin="0"
                  aria-valuemax="100"
                  aria-valuenow={chapterPercent}
                >
                  <span style={{ width: `${chapterPercent}%` }} />
                </span>
              )}
            </span>
          </button>

          <div className="mobile-reader-auto">
            <div className="mobile-reader-auto-head">
              <div className="min-w-0">
                <p>Scroll otomatis</p>
                <small>
                  {isAutoScrolling && autoScrollHeld
                    ? 'Dijeda sebentar, scroll akan lanjut sendiri.'
                    : 'Ikuti bacaan tanpa perlu geser layar. Sentuh atau gulir untuk jeda sebentar.'}
                </small>
              </div>
              <button
                type="button"
                onClick={() => { toggleAutoScroll(); setShowMobileMenu(false); }}
                aria-pressed={isAutoScrolling}
                className="mobile-reader-auto-btn"
              >
                {isAutoScrolling ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                {isAutoScrolling ? 'Jeda' : 'Mulai'}
              </button>
            </div>

            <div className="mobile-reader-speed">
              <div className="mobile-reader-speed-head">
                <span>Kecepatan</span>
                <span>{AUTO_SCROLL_LABELS[autoScrollSpeedIndex]}</span>
              </div>
              <div className="mobile-reader-speed-grid" role="group" aria-label="Kecepatan scroll otomatis">
                {AUTO_SCROLL_LABELS.map((label, index) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => selectAutoScrollSpeed(index)}
                    aria-pressed={autoScrollSpeedIndex === index}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="mobile-reader-comfort">
            <div className="mobile-reader-comfort-head">
              <div className="min-w-0">
                <p>Kenyamanan layar</p>
                <small>Atur kecerahan, latar, filter warna, dan layar bacaan.</small>
              </div>
            </div>

            <ReaderDisplayControls
              brightness={readerBrightness}
              background={readerBackground}
              colorFilter={readerColorFilter}
              onBrightnessChange={selectReaderBrightness}
              onBackgroundChange={selectReaderBackground}
              onColorFilterChange={selectReaderColorFilter}
            />

            {(keepAwakeSupported || orientationLockSupported) && (
              <div className="mobile-reader-comfort-device">
                {keepAwakeSupported && (
                  <button
                    type="button"
                    onClick={toggleReaderKeepAwake}
                    className="mobile-reader-row mobile-reader-toggle-row"
                    aria-pressed={readerKeepAwake}
                  >
                    {readerKeepAwake ? <Sun aria-hidden="true" /> : <SunDim aria-hidden="true" />}
                    <span className="mobile-reader-row-copy">
                      <span className="mobile-reader-row-label">Layar tetap menyala</span>
                      <span className="mobile-reader-row-meta">
                        {readerKeepAwake
                          ? 'Layar tidak meredup saat membaca.'
                          : 'Layar mengikuti pengaturan perangkat.'}
                      </span>
                    </span>
                    <span className="mobile-reader-toggle-state" aria-hidden="true">
                      {readerKeepAwake ? 'Aktif' : 'Mati'}
                    </span>
                  </button>
                )}

                {orientationLockSupported && (
                  <div className="mobile-reader-orientation">
                    <div className="mobile-reader-speed-head">
                      <span>Kunci orientasi</span>
                      <span>{orientationLabel}</span>
                    </div>
                    <div
                      className="mobile-reader-speed-grid mobile-reader-orientation-grid"
                      role="group"
                      aria-label="Kunci orientasi"
                    >
                      {READER_ORIENTATIONS.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => selectReaderOrientation(mode)}
                          aria-pressed={readerOrientation === mode}
                        >
                          {ORIENTATION_LABELS[mode]}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {showShortcuts && (
        <div
          className="reader-help-overlay"
          role="presentation"
          onClick={() => setShowShortcuts(false)}
        >
          <section
            className="reader-help-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="reader-shortcuts-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="reader-help-head">
              <div>
                <p className="kicker">Bantuan</p>
                <h2 id="reader-shortcuts-title">Pintasan reader</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcuts(false)}
                aria-label="Tutup bantuan pintasan"
                className="icon-btn"
                autoFocus
              >
                <X aria-hidden="true" />
              </button>
            </header>

            <dl className="reader-help-list">
              <div className="reader-help-row">
                <dt><kbd>Spasi</kbd></dt>
                <dd>Mulai atau jeda scroll otomatis</dd>
              </div>
              <div className="reader-help-row">
                <dt>
                  <kbd>←</kbd><kbd>→</kbd>
                  <span className="reader-help-slash">/</span>
                  <kbd>A</kbd><kbd>D</kbd>
                </dt>
                <dd>Chapter sebelumnya / berikutnya</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>+</kbd><kbd>-</kbd></dt>
                <dd>Perbesar / perkecil halaman</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>0</kbd></dt>
                <dd>Kembalikan zoom ke 100%</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>F</kbd></dt>
                <dd>Masuk atau keluar layar penuh</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>I</kbd></dt>
                <dd>Nyalakan atau matikan mode incognito</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>?</kbd></dt>
                <dd>Buka atau tutup bantuan ini</dd>
              </div>
              <div className="reader-help-row">
                <dt><kbd>Esc</kbd></dt>
                <dd>Tutup bantuan atau keluar layar penuh</dd>
              </div>
            </dl>

            <p className="reader-help-note">
              Saat scroll otomatis aktif, menyentuh atau menggulir layar hanya menjeda sebentar
              lalu scroll lanjut sendiri. Cubit layar untuk zoom dan ketuk layar untuk menampilkan
              kontrol.
            </p>
          </section>
        </div>
      )}

      <div
        ref={stageRef}
        className="reader-stage"
        onClick={() => {
          stopVideoFallback();
          if (isAutoScrolling) {
            holdAutoScroll();
            setShowNav(true);
            return;
          }
          if (window.innerWidth < 768) setShowNav(prev => !prev);
        }}
      >
        {loadedChapters.map((chapter, cIdx) => {
          return (
            <Fragment key={chapter.url}>
              <section className="reader-chapter chapter-container" data-chapter-url={chapter.url}>
                {cIdx > 0 && (
                  <div className="reader-chapter-sep">
                    <span aria-hidden="true" />
                    <div>
                      <p className="kicker">
                        Chapter baru
                        {chapter.source === 'offline' && <span className="reader-offline-tag"> · Offline</span>}
                      </p>
                      <h2>{chapter.title}</h2>
                    </div>
                    <span aria-hidden="true" />
                  </div>
                )}

                <div className="reader-pages">
                  {chapter.pages.map((imgUrl, i) => {
                    const pageTiles = chapter.tiles?.[i];
                    return (
                      <ReaderPage
                        key={`${chapter.url}-${i}`}
                        src={imgUrl}
                        index={i}
                        size={chapter.sizes?.[i]}
                        tiles={pageTiles}
                        eager={i === 0 || i === restoreRef.current?.page}
                        onSize={(width, height) => recordPageSize(chapter.url, i, width, height)}
                        onLoaded={scheduleRestoreReapply}
                      />
                    );
                  })}
                </div>
              </section>
            </Fragment>
          );
        })}
      </div>

      {gateNextChapter && (
        <section
          ref={gateRef}
          className={`reader-gate${gateOpen ? ' is-open' : ''}`}
          aria-label={`Batas ${gateChapterTitle}`}
          onClick={(event) => event.stopPropagation()}
        >
          <div className="reader-gate-inner">
            <div
              className="reader-gate-meter"
              role="progressbar"
              aria-label={`Progres membuka ${gateFollowingLabel || 'chapter berikutnya'}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={gatePercent}
            >
              <span
                style={{
                  width: `${gatePercent}%`,
                  '--gate-glint-duration': `${gateGlintDuration}s`,
                  '--gate-glint-opacity': gateGlintOpacity,
                }}
              />
            </div>
          </div>
        </section>
      )}

      {!gateNextChapter && (
        <div className="reader-footer">
          <div className="reader-end">
            <p className="kicker">Akhir chapter</p>
            <h2>{gateChapterTitle}</h2>
            <p className="reader-end-copy">
              Kamu sudah di chapter terakhir yang tersedia.
            </p>
            <div className="reader-end-actions">
              {gatePrevChapter && (
                <button
                  type="button"
                  onClick={() => handleNavigateChapter(gatePrevChapter)}
                  className="btn-secondary"
                >
                  <ChevronLeft aria-hidden="true" />
                  Sebelumnya
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  completeActiveChapter();
                  goBackToDetail();
                }}
                className="btn-primary"
              >
                Selesai membaca
                <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}

      {showQueueStrip && (
        <aside
          className={`reader-queue-strip${showNav ? ' is-nav-visible' : ''}`}
          aria-label="Antrean baca"
        >
          <div className="reader-queue-strip-copy">
            <p className="reader-queue-strip-eyebrow">{queueEyebrow}</p>
            <p className="reader-queue-strip-line">
              {queueFinished
                ? 'Semua chapter di antrean sudah dibuka.'
                : queueProgress.target
                  ? `Berikutnya: ${queueProgress.target.title} · Ch. ${queueTargetNumber}`
                  : 'Tidak ada chapter yang bisa dibuka'}
            </p>
          </div>
          <div className="reader-queue-strip-actions">
            {!queueFinished && (
              <button
                type="button"
                className="reader-queue-strip-chip"
                onClick={openQueueCollection}
                aria-label={`Lihat antrean, ${queueProgress.remaining} lagi`}
                title="Lihat antrean"
              >
                <ListChecks aria-hidden="true" />
                <span>Antrean</span>
              </button>
            )}
            {queueFinished ? (
              <button
                type="button"
                className="reader-queue-strip-continue"
                onClick={closeQueue}
              >
                Tutup
              </button>
            ) : (
              <button
                type="button"
                className="reader-queue-strip-continue"
                onClick={continueQueue}
                disabled={!queueProgress.target || !isOnline}
              >
                Lanjut antrean
                <ArrowRight aria-hidden="true" />
              </button>
            )}
          </div>
        </aside>
      )}

      {downloadNote && (
        <p
          className={`reader-toast ${downloadNote.tone === 'error' ? 'is-error' : ''} ${downloadNote.tone === 'progress' ? 'is-progress' : ''}`}
          role="status"
        >
          {downloadNote.tone === 'progress' && <Loader2 className="animate-spin" aria-hidden="true" />}
          <span>{downloadNote.message}</span>
        </p>
      )}
    </main>
  );
}
