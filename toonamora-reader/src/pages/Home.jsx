import { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import { Link, Navigate, useSearchParams, useLocation } from 'react-router-dom';
import { Loader2, ChevronRight } from 'lucide-react';
import { MangaCacheContext } from '../App';
import MangaCard from '../components/MangaCard';
import GenreIndexSection from '../components/GenreIndexSection';
import MangaTileSkeleton from '../components/MangaTileSkeleton';
import GenreCardSkeleton from '../components/GenreCardSkeleton';
import LibraryTile from '../components/LibraryTile';
import ReadingQueuePanel from '../components/ReadingQueuePanel';
import Settings from '../components/Settings';
import HomeMobileHero from '../components/HomeMobileHero';
import { removeHistoryItem } from '../lib/history';
import { useReadingQueue } from '../lib/readingQueue';
import {
  cleanDescToGenreAndView,
  mangaDetailHref,
  mangaDetailPathFor,
  mangaReaderPath,
  mangaTypeFor,
  normalizeRouteSlug,
  parseRankingMeta,
  primarySourceFor,
  sourceLabelFor,
} from '../lib/format';
import {
  buildCatalogFilterSignature,
  buildProfileSignature,
  fetchRecommendationCandidates,
  readRecommendationCache,
  RECOMMENDATION_CANDIDATES_PER_GENRE,
  RECOMMENDATION_MAX_GENRES,
  writeRecommendationCache,
} from '../lib/recommendations';
import { coverFullSize, coverHeroSize, proxyImageSrcSet } from '../lib/covers';
import {
  createCatalogFilter,
  normalizeGenreKey,
  readCatalogFilterSettings,
} from '../lib/genreFilters';
import { hasHomeGenreSection, readHomeCacheState, writeHomeCache } from '../lib/homeCache';
import {
  catalogErrorText,
  fetchHome,
  isAbortError,
  isCatalogRequiredError,
  readCatalogJson,
} from '../lib/catalogApi';
import {
  collectionTabFromParams,
  readStoredCollectionTab,
  rememberCollectionTab,
  resolveCollectionTab,
} from '../lib/collectionTab';
import useMediaQuery from '../lib/useMediaQuery';

const genreSectionName = (section) => {
  const title = String(section?.title || '');
  if (!/^komik\s+/i.test(title)) return null;
  return title.replace(/^komik\s+/i, '').trim();
};

/**
 * Urutkan section "Komik <genre>" mengikuti minat pembaca (genre teratas
 * dari histori baca, kunjungan, dan bookmark). Section non-genre tetap di
 * posisinya; genre yang tidak ada di profil mempertahankan urutan sumber.
 */
const orderGenreSections = (sections, priority) => {
  if (!Array.isArray(sections) || sections.length < 2 || !priority?.length) return sections;

  const rank = new Map(priority.map((genre, index) => [normalizeGenreKey(genre), index]));
  const genreSections = sections
    .map((section, index) => ({ section, index, name: genreSectionName(section) }))
    .filter(entry => entry.name)
    .sort((a, b) => {
      const rankA = rank.has(normalizeGenreKey(a.name)) ? rank.get(normalizeGenreKey(a.name)) : Number.MAX_SAFE_INTEGER;
      const rankB = rank.has(normalizeGenreKey(b.name)) ? rank.get(normalizeGenreKey(b.name)) : Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return a.index - b.index;
    })
    .map(entry => entry.section);

  let cursor = 0;
  return sections.map(section => (genreSectionName(section) ? genreSections[cursor++] : section));
};

function readDailyHeroCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem('toonamora_daily_hero') || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

const HERO_DETAIL_TTL_MS = 12 * 60 * 60 * 1000;

function readHeroDetailCache() {
  try {
    const parsed = JSON.parse(localStorage.getItem('toonamora_hero_detail_v1') || 'null');
    if (parsed && typeof parsed.slug === 'string' && parsed.slug && parsed.data && typeof parsed.data === 'object') {
      return {
        slug: parsed.slug,
        data: parsed.data,
        savedAt: Number(parsed.savedAt) || 0,
      };
    }
  } catch {
    /* abaikan cache rusak */
  }
  return { slug: '', data: null, savedAt: 0 };
}

function writeHeroDetailCache(slug, detail) {
  if (!slug || !detail) return;
  try {
    localStorage.setItem('toonamora_hero_detail_v1', JSON.stringify({
      savedAt: Date.now(),
      slug,
      data: {
        slug: detail.slug || slug,
        canonical_slug: detail.canonical_slug,
        canonical_type: detail.canonical_type,
        type: detail.type,
        genres: Array.isArray(detail.genres) ? detail.genres.slice(0, 3) : [],
        desc: typeof detail.desc === 'string' ? detail.desc : '',
      },
    }));
  } catch {
    /* localStorage penuh atau diblokir: detail hero tetap tampil untuk sesi ini. */
  }
}

const formatCompactCount = (value) => {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count >= 1000000) return `${(count / 1000000).toFixed(1).replace('.0', '').replace('.', ',')}jt`;
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace('.0', '').replace('.', ',')}rb`;
  return count.toLocaleString('id-ID');
};

const HERO_DESKTOP_WIDTHS = [640, 960, 1200, 1400];
const HERO_DESKTOP_SIZES = '(min-width: 900px) 1200px, 100vw';

const cleanBookmarkGenres = (...sources) => [...new Set(
  sources
    .flatMap((source) => (Array.isArray(source) ? source : []))
    .map((genre) => String(genre || '').trim())
    .filter(Boolean),
)].slice(0, 30);

export default function Home() {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const query = searchParams.get('s') || searchParams.get('q') || '';
  const tipe = searchParams.get('tipe') || '';
  const genre = searchParams.get('genre') || '';
  // /bookmark path → treat as mobile_view=bookmark
  const mobileView = location.pathname === '/bookmark' ? 'bookmark' : (searchParams.get('mobile_view') || '');
  const isHomeView = mobileView === '';
  const isLibraryView = mobileView === 'bookmark' || mobileView === 'history';
  const isSettingsView = mobileView === 'settings';

  const { homeCache, setHomeCache, detailCache, setDetailCache } = useContext(MangaCacheContext);
  const readingQueue = useReadingQueue();

  const [results, setResults] = useState([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [latest, setLatest] = useState(homeCache || []);
  const [loading, setLoading] = useState(false);
  const [loadingLatest, setLoadingLatest] = useState(!homeCache);
  const [homeRetry, setHomeRetry] = useState(0);
  const [error, setError] = useState(null);
  const [activeRankTab, setActiveRankTab] = useState('mingguan');
  const [activeBaruTab, setActiveBaruTab] = useState('Semua');
  const [activeDesktopGenre, setActiveDesktopGenre] = useState('');
  const [heroToast, setHeroToast] = useState(null);
  const [heroIndex, setHeroIndex] = useState(0);
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isWideDesktop = useMediaQuery('(min-width: 1280px)');
  const [heroDetail, setHeroDetail] = useState(readHeroDetailCache);
  const [history, setHistory] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('toonamora_history') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [bookmarks, setBookmarks] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [visits, setVisits] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem('toonamora_visits') || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [storedLibraryTab, setStoredLibraryTab] = useState(() => readStoredCollectionTab());
  const [filterSettings, setFilterSettings] = useState(() => readCatalogFilterSettings());
  const [dailyHeroCache, setDailyHeroCache] = useState(() => readDailyHeroCache());
  const explicitLibraryTab = collectionTabFromParams(searchParams, mobileView);
  const libraryTab = resolveCollectionTab({
    explicit: explicitLibraryTab,
    stored: storedLibraryTab,
    hasContinue: history.some((item) => (Number(item.progress) || 0) < 100),
    hasHistory: history.length > 0,
    hasQueue: readingQueue.count > 0,
    hasBookmarks: bookmarks.length > 0,
  });
  // Pane Koleksi memakai komponen Home yang sama, tetapi tidak perlu memuat
  // feed beranda kalau raknya sudah punya isi. Ini mencegah fetch ganda dan
  // DOM beranda tersembunyi ikut dibangun di tab Koleksi.
  const needsBookmarkSuggestions = isLibraryView
    && libraryTab === 'bookmark'
    && bookmarks.length === 0;
  const shouldFetchHomeFeed = isHomeView
    || (needsBookmarkSuggestions && !(homeCache && homeCache.length > 0));

  const catalogFilter = useMemo(
    () => createCatalogFilter(filterSettings),
    [filterSettings],
  );
  const { isGenreHidden, isAllowed, isTextHidden } = catalogFilter;
  const filterSignature = useMemo(
    () => buildCatalogFilterSignature(filterSettings),
    [filterSettings],
  );

  const observer = useRef();
  const lastElementRef = useCallback(node => {
    if (loading) return;
    if (observer.current) observer.current.disconnect();
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasMore) {
        setPage(prevPage => prevPage + 1);
      }
    });
    if (node) observer.current.observe(node);
  }, [loading, hasMore]);

  useEffect(() => () => {
    observer.current?.disconnect();
  }, []);

  useEffect(() => {
    const refresh = () => setFilterSettings(readCatalogFilterSettings());
    window.addEventListener('toonamora:genres-changed', refresh);
    window.addEventListener('toonamora:settings', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      window.removeEventListener('toonamora:genres-changed', refresh);
      window.removeEventListener('toonamora:settings', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);

  const selectLibraryTab = (next) => {
    rememberCollectionTab(next);
    setStoredLibraryTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };

  // Sinkronisasi latar belakang menulis langsung ke localStorage. Muat ulang
  // state rak saat data berubah supaya daftar tidak menampilkan versi basi.
  useEffect(() => {
    const readList = (key) => {
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    const refreshBookmarks = () => setBookmarks(readList('toonamora_bookmarks'));
    const refreshHistory = () => setHistory(readList('toonamora_history'));
    const refreshVisits = () => setVisits(readList('toonamora_visits'));
    window.addEventListener('toonamora:bookmarks', refreshBookmarks);
    window.addEventListener('toonamora:history', refreshHistory);
    window.addEventListener('toonamora:visits', refreshVisits);
    return () => {
      window.removeEventListener('toonamora:bookmarks', refreshBookmarks);
      window.removeEventListener('toonamora:history', refreshHistory);
      window.removeEventListener('toonamora:visits', refreshVisits);
    };
  }, []);

  const [recommendations, setRecommendations] = useState(null);
  const [genrePriority, setGenrePriority] = useState([]);
  const visibleRecommendations = useMemo(() => {
    if (!recommendations?.list?.length) return null;
    const list = recommendations.list.filter(isAllowed);
    return list.length > 0 ? { ...recommendations, list } : null;
  }, [recommendations, isAllowed]);

  useEffect(() => {
    if (!isHomeView && !needsBookmarkSuggestions) return undefined;
    const isSmartOn = localStorage.getItem('toonamora_smart_recommendation') !== 'false';
    if (!isSmartOn) {
      setRecommendations(null);
      setGenrePriority([]);
      return undefined;
    }

    const profileSignature = buildProfileSignature(history, bookmarks, visits, filterSignature);

    // === STEP 1: Build User Profile from READS + VISITS ===
    const now = Date.now();
    const genreScores = {};
    const typeCounts = { manga: 0, manhwa: 0, manhua: 0 };
    let hasGenres = false;

    // --- Source 1: Reading history (weight: 1.0x) ---
    history.forEach(item => {
      const timestamp = Number(item.timestamp) || now;
      const daysSince = Math.max(0, (now - timestamp) / (1000 * 60 * 60 * 24));
      const recencyWeight = 1 / (1 + daysSince * 0.15);
      const progress = Math.min(100, Math.max(0, Number(item.progress) || 0));
      const engagementWeight = (progress / 100) * 0.7 + 0.3;
      const combinedWeight = recencyWeight * engagementWeight;

      const t = mangaTypeFor(item);
      if (typeCounts[t] !== undefined) typeCounts[t] += combinedWeight;

      if (item.genres && item.genres.length > 0) {
        hasGenres = true;
        item.genres.forEach(g => {
          genreScores[g] = (genreScores[g] || 0) + combinedWeight;
        });
      }
    });

    // --- Source 2: Visit history / kunjungan (weight: 0.4x) ---
    const historySlugsSet = new Set(history.map(h => h.slug));

    visits.forEach(item => {
      const timestamp = Number(item.timestamp) || now;
      const daysSince = Math.max(0, (now - timestamp) / (1000 * 60 * 60 * 24));
      const recencyWeight = 1 / (1 + daysSince * 0.15);
      const visitCount = Math.max(1, Number(item.visitCount) || 1);
      const visitBoost = Math.min(1.0, 0.4 + (visitCount - 1) * 0.15);
      const alreadyRead = historySlugsSet.has(item.slug);
      const combinedWeight = alreadyRead ? 0 : recencyWeight * visitBoost;

      if (combinedWeight === 0) return;

      const t = mangaTypeFor(item);
      if (typeCounts[t] !== undefined) typeCounts[t] += combinedWeight;

      if (item.genres && item.genres.length > 0) {
        hasGenres = true;
        item.genres.forEach(g => {
          genreScores[g] = (genreScores[g] || 0) + combinedWeight;
        });
      }
    });

    // --- Source 3: Bookmarks = minat kuat (weight: 0.8x) ---
    bookmarks.forEach(item => {
      if (historySlugsSet.has(item.slug)) return; // sudah dihitung di history

      const rawTimestamp = item.timestamp;
      const timestamp = typeof rawTimestamp === 'number'
        ? rawTimestamp
        : (new Date(rawTimestamp || now).getTime() || now);
      const daysSince = Math.max(0, (now - timestamp) / (1000 * 60 * 60 * 24));
      const recencyWeight = 1 / (1 + daysSince * 0.15);
      const combinedWeight = recencyWeight * 0.8; // bookmark = niat kuat

      const t = mangaTypeFor(item);
      if (typeCounts[t] !== undefined) typeCounts[t] += combinedWeight;

      // Bookmark mungkin tidak punya genres, coba extract dari visits
      let genres = item.genres || [];
      if (genres.length === 0) {
        const visitMatch = visits.find(v => v.slug === item.slug);
        if (visitMatch) genres = visitMatch.genres || [];
      }

      if (genres.length > 0) {
        hasGenres = true;
        genres.forEach(g => {
          genreScores[g] = (genreScores[g] || 0) + combinedWeight;
        });
      }
    });

    if (!hasGenres) {
      setGenrePriority([]);
      setRecommendations(null);
      return;
    }

    // === STEP 2: Normalize genre affinity ===
    const totalScore = Object.values(genreScores).reduce((a, b) => a + b, 0);
    if (!Number.isFinite(totalScore) || totalScore <= 0) {
      setGenrePriority([]);
      setRecommendations(null);
      return;
    }
    const genreAffinity = {};
    Object.entries(genreScores).forEach(([g, s]) => {
      genreAffinity[g] = s / totalScore;
    });

    // Lookup genre kandidat dari DB memakai kunci yang dinormalisasi.
    const genreLookup = {};
    Object.entries(genreAffinity).forEach(([g, affinity]) => {
      const key = normalizeGenreKey(g) || g.toLowerCase();
      genreLookup[key] = (genreLookup[key] || 0) + affinity;
    });

    // ALL genres sorted by affinity (highest first): semua genre dihitung!
    const sortedGenres = Object.entries(genreAffinity).sort((a, b) => b[1] - a[1]);
    const allGenres = sortedGenres.map(([g]) => g);

    // Type preference memakai bobot recency/engagement yang sama dengan profil.
    const preferredType = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0] || 'manga';

    // Section genre di beranda mengikuti urutan minat pembaca.
    setGenrePriority(allGenres);

    const cached = readRecommendationCache(profileSignature);
    if (cached) {
      const filteredList = (cached.data.list || []).filter(isAllowed);
      setRecommendations({ ...cached.data, list: filteredList });
      return;
    }

    // Cukup genre teratas: satu request per 8 genre menahan beban server
    // tetap kecil dibanding mengirim seluruh genre profil.
    const safeGenres = allGenres
      .filter(g => !isGenreHidden(g, g))
      .slice(0, RECOMMENDATION_MAX_GENRES);
    if (safeGenres.length === 0) {
      setRecommendations(null);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();

    // === STEP 3: Fetch candidates from top safe genres in one request ===
    const fetchRekomendasi = async () => {
      try {
        const historySlugs = new Set(history.map(h => h.slug));
        const allCandidates = new Map(); // slug -> manga object with score

        const groups = await fetchRecommendationCandidates(safeGenres, {
          limit: RECOMMENDATION_CANDIDATES_PER_GENRE,
          signal: controller.signal,
        });
        if (cancelled) return;

        groups.forEach(({ genre, results }) => {
          const genreRank = Math.max(0, safeGenres.findIndex(g => normalizeGenreKey(g) === genre));
          // Rank bonus: #1 genre → 0.30, descending, min 0.05
          const rankBonus = Math.max(0.05, 0.30 - genreRank * 0.025);

          results.forEach(manga => {
            if (historySlugs.has(manga.slug) || !isAllowed(manga)) return;

            const existing = allCandidates.get(manga.slug);

            // Skor kecocokan genre memakai genre asli kandidat (db_genres).
            // Deskripsi dari API biasanya berisi jumlah view, bukan genre.
            const candidateGenres = Array.isArray(manga.db_genres) && manga.db_genres.length > 0
              ? manga.db_genres
              : [genre];
            let genreMatch = 0;
            candidateGenres.forEach(g => {
              const key = normalizeGenreKey(g) || String(g).toLowerCase();
              genreMatch += genreLookup[key] || 0;
            });
            genreMatch = Math.min(1, genreMatch);

            genreMatch += rankBonus;

            // Type bonus
            const mangaType = (manga.type || 'manga').toLowerCase();
            const typeBonus = mangaType === preferredType ? 0.15 : 0;

            const finalScore = genreMatch + typeBonus;

            if (existing) {
              // Muncul di beberapa genre → akumulasi (cross-genre bonus)
              existing._score += finalScore * 0.5;
              existing._genreHits = (existing._genreHits || 1) + 1;
            } else {
              allCandidates.set(manga.slug, { ...manga, _score: finalScore, _genreHits: 1 });
            }
          });
        });

        // === STEP 4: Cross-genre diversity bonus ===
        allCandidates.forEach((manga) => {
          if (manga._genreHits > 1) {
            manga._score *= (1 + (manga._genreHits - 1) * 0.1);
          }
        });

        // === STEP 5: Rank & filter blocked genres & return top 10 ===
        const ranked = [...allCandidates.values()]
          .filter(isAllowed)
          .sort((a, b) => b._score - a._score)
          .slice(0, 10);

        if (cancelled) return;
        if (ranked.length === 0) {
          setRecommendations(null);
          return;
        }

        const topLabel = safeGenres.slice(0, 2).join(' & ');
        const recData = { genre: topLabel, list: ranked };
        setRecommendations(recData);
        writeRecommendationCache(recData, profileSignature);
      } catch (e) {
        if (isAbortError(e)) return;
        if (!isCatalogRequiredError(e)) {
          console.error("Failed to fetch recommendations", e);
        }
      }
    };
    fetchRekomendasi();
    return () => {
      cancelled = true;
      controller.abort();
    };
    // isAllowed/isGenreHidden diturunkan dari filterSettings; perubahan
    // filter sudah diwakili filterSignature sehingga effect tidak diulang
    // ketika event settings menyegarkan objek dengan isi yang sama.
  }, [history, bookmarks, visits, isHomeView, needsBookmarkSuggestions, filterSignature]);

  useEffect(() => {
    let retryTimer = null;
    let cancelled = false;
    const hasCachedFeed = Boolean(homeCache && homeCache.length > 0);
    const controller = new AbortController();
    const fetchLatest = async () => {
      if (!hasCachedFeed) {
        setLoadingLatest(true);
      }
      let gotFeed = false;
      try {
        const data = await fetchHome({ force: homeRetry > 0, signal: controller.signal });
        if (cancelled) return;
        if (data.sections) {
          const filteredSections = data.sections
            .filter(sec => {
              const sectionGenre = genreSectionName(sec);
              if (sectionGenre && isGenreHidden(sectionGenre, sectionGenre)) return false;
              return !sec.title || !isTextHidden(sec.title);
            })
            .map(sec => {
              if (sec.isGenre) {
                const activeItems = sec.items.filter(item => (
                  !isGenreHidden(item.slug, item.name)
                ));
                return { ...sec, items: activeItems };
              }
              if (sec.isRanking) {
                return {
                  ...sec,
                  mingguan: (sec.mingguan || []).filter(isAllowed),
                  harian: (sec.harian || []).filter(isAllowed),
                  total: (sec.total || []).filter(isAllowed)
                };
              }
              if (sec.mangas) {
                return {
                  ...sec,
                  mangas: sec.mangas.filter(isAllowed)
                };
              }
              return sec;
            })
            .filter(sec => {
              if (sec.mangas && sec.mangas.length === 0) return false;
              if (sec.isGenre && sec.items && sec.items.length === 0) return false;
              return true;
            });
          gotFeed = filteredSections.some(section => {
            if (section.mangas && section.mangas.length > 0) return true;
            if (section.isRanking) {
              return ['mingguan', 'harian', 'total'].some(key => (section[key] || []).length > 0);
            }
            return false;
          });
          setLatest(filteredSections);
          setHomeCache(filteredSections);
          if (gotFeed) writeHomeCache(filteredSections);
        } else if (data.results) {
          const listRes = [{ title: "Baru Update", mangas: data.results }];
          gotFeed = data.results.length > 0;
          setLatest(listRes);
          setHomeCache(listRes);
          if (gotFeed) writeHomeCache(listRes);
        }
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        if (!isCatalogRequiredError(err)) {
          console.error("Failed to fetch latest:", err);
        }
      } finally {
        if (!cancelled) {
          setLoadingLatest(false);
          // A fresh install answers with genres first while the catalog is still
          // being scraped. Retry quietly until real comic sections arrive, but
          // never retry when cached sections are already on screen.
          if (!gotFeed && !hasCachedFeed && homeRetry < 6) {
            retryTimer = setTimeout(() => setHomeRetry(count => count + 1), 2500);
          }
        }
      }
    };
    if (!query && !tipe && !genre && shouldFetchHomeFeed) {
      // Cache segar yang sudah punya feed dan section genre tidak perlu
      // memicu /api/home lagi saat aplikasi dibuka. Filter yang berubah
      // menghapus cache localStorage sehingga jalur ini otomatis dilewati.
      const cacheState = readHomeCacheState();
      const cachedFresh = isHomeView && hasCachedFeed
        && cacheState.fresh
        && hasHomeGenreSection(cacheState.sections);
      if (cachedFresh) {
        setLoadingLatest(false);
      } else {
        fetchLatest();
      }
    }
    return () => {
      cancelled = true;
      controller.abort();
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [query, tipe, genre, homeRetry, shouldFetchHomeFeed, filterSignature, isHomeView]);

  useEffect(() => {
    setResults([]);
    setPage(1);
    setHasMore(true);
    setHomeRetry(0);
    window.scrollTo(0, 0);
  }, [query, tipe, genre, filterSignature]);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const fetchResults = async () => {
      if (!query.trim() && !tipe.trim() && !genre.trim()) {
        return;
      }
      if (!hasMore) return;

      if (genre) {
        const slugPart = (genre || '').split('/').pop();
        if (isGenreHidden(slugPart, slugPart)) {
          setHasMore(false);
          setLoading(false);
          return;
        }
      }

      setLoading(true);
      setError(null);
      try {
        let endpoint = '';
        if (query) {
          endpoint = `/api/search?q=${encodeURIComponent(query)}&page=${page}`;
        } else if (genre) {
          endpoint = `/api/pustaka?genre=${encodeURIComponent(genre)}&page=${page}`;
        } else if (tipe) {
          endpoint = `/api/pustaka?tipe=${encodeURIComponent(tipe)}&page=${page}`;
        }

        const res = await fetch(endpoint, { signal: controller.signal });
        const data = await readCatalogJson(res);
        if (cancelled) return;

        const rawResults = data.results || [];
        const newResults = rawResults.filter(isAllowed);


        if (rawResults.length === 0) {
          setHasMore(false);
        } else {
          // Prevent duplicates by checking against current results state
          const existingSlugs = new Set(results.map(r => r.slug));
          const filtered = newResults.filter(r => !existingSlugs.has(r.slug));

          setResults(prev => [...prev, ...filtered]);

          // Server pagination already filters blocked titles before LIMIT.
          if (typeof data.has_more === 'boolean' ? !data.has_more : rawResults.length < 10) {
            setHasMore(false);
          }
        }
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        setError(catalogErrorText(err, 'Katalog tidak dapat dimuat.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    // Slight delay to prevent double-fetching on rapid mounts
    const timeout = setTimeout(() => {
      fetchResults();
    }, 100);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timeout);
    };
  }, [query, tipe, genre, page, filterSignature]);

  const getPageTitle = () => {
    if (query) return `Hasil Pencarian: "${query}"`;
    if (genre) {
      const parts = genre.split('/');
      const genreName = parts[parts.length - 1];
      const displayName = genreName === 'end' ? 'Tamat' : genreName;
      return `Pustaka: ${displayName.charAt(0).toUpperCase() + displayName.slice(1)}`;
    }
    if (tipe) return `Pustaka: Komik ${tipe.charAt(0).toUpperCase() + tipe.slice(1)}`;
    return "Hasil Pencarian";
  };

  // Get daily manga for the lead hero
  const todaySeed = Math.floor(Date.now() / 86400000);
  const dailyHeroManga = useMemo(() => {
    if (!isHomeView) return null;
    const cachedHero = dailyHeroCache;
    if (cachedHero && cachedHero.seed === todaySeed && cachedHero.manga && isAllowed(cachedHero.manga)) {
      return cachedHero.manga;
    }
    if (visibleRecommendations?.list?.length) {
      const allowedRecs = visibleRecommendations.list;
      return allowedRecs[todaySeed % allowedRecs.length];
    }
    if (latest && latest.length > 0) {
      const allMangas = [];
      latest.forEach(section => {
        if (section.mangas) allMangas.push(...section.mangas);
        if (section.isRanking) {
          if (section.mingguan) allMangas.push(...section.mingguan);
          if (section.total) allMangas.push(...section.total);
        }
      });
      const allowedAll = allMangas.filter(isAllowed);
      if (allowedAll.length > 0) return allowedAll[todaySeed % allowedAll.length];
    }
    return null;
  }, [isHomeView, dailyHeroCache, todaySeed, visibleRecommendations, latest, isAllowed]);

  useEffect(() => {
    if (!isHomeView || !dailyHeroManga) return;
    if (dailyHeroCache?.seed === todaySeed && dailyHeroCache?.manga?.slug === dailyHeroManga.slug) {
      return;
    }
    const next = { seed: todaySeed, manga: dailyHeroManga };
    try {
      localStorage.setItem('toonamora_daily_hero', JSON.stringify(next));
    } catch {
      /* localStorage can be unavailable; the hero still renders for this session. */
    }
    setDailyHeroCache(next);
  }, [isHomeView, dailyHeroManga, dailyHeroCache, todaySeed]);

  const toggleBookmark = (manga) => {
    if (!manga) return;
    const saved = JSON.parse(localStorage.getItem('toonamora_bookmarks') || '[]');
    const cleanSlug = normalizeRouteSlug(manga.canonical_slug || manga.slug || '');
    const exists = saved.find(item => normalizeRouteSlug(item?.slug || '') === cleanSlug);
    let next;
    if (exists) {
      next = saved.filter(item => normalizeRouteSlug(item?.slug || '') !== cleanSlug);
    } else {
      const detail = detailCache[cleanSlug] || detailCache[manga.slug] || null;
      const info = detail || manga;
      const rawSource = String(info.selected_source || info.source || '').toLowerCase();
      const url = String(info.url || '').toLowerCase();
      let source = ['komiku', 'wurmz', 'cgbum'].includes(rawSource) ? rawSource : '';
      if (!source && cleanSlug.startsWith('wurmz~')) source = 'wurmz';
      else if (!source && cleanSlug.startsWith('cgbum~')) source = 'cgbum';
      else if (!source && url.includes('wurmz.net')) source = 'wurmz';
      else if (!source && url.includes('cgbum.com')) source = 'cgbum';
      else if (!source && info === manga && manga.source) source = String(manga.source).toLowerCase();
      next = [...saved, {
        title: info.title || manga.title,
        slug: cleanSlug,
        cover: info.cover || manga.cover,
        type: mangaTypeFor(info),
        source,
        primarySource: primarySourceFor(info) || info.primarySource || '',
        sourceSlug: info.source_slug || '',
        sourceLabel: info.sourceLabel || (source ? sourceLabelFor(source) : ''),
        genres: cleanBookmarkGenres(info.genres, manga.genres, info.db_genres, manga.db_genres),
        timestamp: Date.now(),
      }];
    }
    localStorage.setItem('toonamora_bookmarks', JSON.stringify(next));
    setBookmarks(next);
    window.dispatchEvent(new Event('toonamora:bookmarks'));
  };
  const heroSaved = Boolean(dailyHeroManga && bookmarks.find(
    item => normalizeRouteSlug(item?.slug || '') === normalizeRouteSlug(dailyHeroManga.slug || ''),
  ));

  // Lead carousel: the daily pick first, then the reader's ranked
  // recommendations, and finally the newest feed items for cold starts.
  const heroSlides = [];
  if (isHomeView) {
    const heroSlideSlugs = new Set();
    const pushHeroSlide = (manga) => {
      if (heroSlides.length >= 4) return;
      if (!manga?.slug || heroSlideSlugs.has(manga.slug) || !isAllowed(manga)) return;
      heroSlideSlugs.add(manga.slug);
      heroSlides.push(manga);
    };
    if (dailyHeroManga) pushHeroSlide(dailyHeroManga);
    (visibleRecommendations?.list || []).forEach(pushHeroSlide);
    if (heroSlides.length < 4) {
      latest.forEach(section => {
        (section.mangas || []).forEach(pushHeroSlide);
        if (section.isRanking) {
          (section.mingguan || []).forEach(pushHeroSlide);
          (section.total || []).forEach(pushHeroSlide);
        }
      });
    }
  }
  const heroCount = heroSlides.length;
  const safeHeroIndex = heroCount > 0 ? heroIndex % heroCount : 0;
  const activeHero = heroSlides[safeHeroIndex] || null;
  const activeHeroSlug = activeHero?.slug || '';

  useEffect(() => {
    if (!isHomeView) return undefined;
    if (!activeHeroSlug) {
      setHeroDetail({ slug: '', data: null });
      return undefined;
    }
    const cached = detailCache[activeHeroSlug];
    if (cached) {
      setHeroDetail(prev => (
        prev.slug === activeHeroSlug && prev.data === cached
          ? prev
          : { slug: activeHeroSlug, data: cached }
      ));
      return;
    }
    const stored = readHeroDetailCache();
    if (
      stored.slug === activeHeroSlug
      && stored.data
      && stored.savedAt > 0
      && Date.now() - stored.savedAt < HERO_DETAIL_TTL_MS
    ) {
      setHeroDetail(prev => (
        prev.slug === activeHeroSlug && prev.data
          ? prev
          : { slug: activeHeroSlug, data: stored.data }
      ));
      return undefined;
    }
    const controller = new AbortController();
    setHeroDetail(prev => (
      prev.slug === activeHeroSlug && prev.data
        ? prev
        : { slug: activeHeroSlug, data: null }
    ));
    fetch(`/api/manga?slug=${encodeURIComponent(activeHeroSlug)}`, { signal: controller.signal })
      .then(res => res.json())
      .then(data => {
        if (!data || data.error) return;
        setHeroDetail({ slug: activeHeroSlug, data });
        setDetailCache(prev => ({ ...prev, [activeHeroSlug]: data }));
        writeHeroDetailCache(activeHeroSlug, data);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [isHomeView, activeHeroSlug, detailCache, setDetailCache]);

  const activeHeroDetail = heroDetail.slug === activeHeroSlug ? heroDetail.data : null;
  const heroDetailPath = activeHero ? mangaDetailPathFor(activeHeroDetail || activeHero) : '/';
  const heroGenres = (activeHeroDetail?.genres?.length
    ? activeHeroDetail.genres
    : activeHero?.db_genres || []).slice(0, 3);
  const heroSynopsis = activeHeroDetail?.desc
    || (activeHero?.desc && activeHero.desc.length > 80 ? activeHero.desc : '');
  // Keep the feed cover as the single hero source so the image never swaps
  // when the detail request hydrates.
  const heroImage = activeHero?.cover || '';
  const heroSrc = coverHeroSize(heroImage);
  const heroSrcSet = proxyImageSrcSet(heroSrc, HERO_DESKTOP_WIDTHS);
  const handleHeroImageError = (event) => {
    const img = event.currentTarget;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    const full = coverFullSize(heroImage);
    if (img.dataset.fallback !== 'full' && full && img.getAttribute('src') !== full) {
      img.dataset.fallback = 'full';
      img.src = full;
      return;
    }
    img.style.display = 'none';
  };

  const feedModel = useMemo(() => {
    if (!isHomeView && !needsBookmarkSuggestions) {
      return {
        orderedLatest: [],
        desktopGenreSections: [],
        mainLatestSection: null,
        feedBuckets: [],
        combinedFeed: [],
        feedSectionIndex: -1,
      };
    }
    const ordered = orderGenreSections(latest, genrePriority);
    const desktopSections = ordered.filter(section =>
      !section.isRanking &&
      !section.isGenre &&
      /^komik\s+/i.test(section.title || '') &&
      Array.isArray(section.mangas) &&
      section.mangas.length > 0
    );
    const mainSection = latest.find(section => !section.source && /baca komik terbaru/i.test(section.title || ''));
    const buckets = [];
    const mainItems = (mainSection?.mangas || [])
      .filter(isAllowed)
      .map(manga => ({ ...manga, source: 'komiku', sourceLabel: 'Komiku' }));
    if (mainItems.length > 0) {
      buckets.push({ id: 'komiku', label: 'Komiku', items: mainItems });
    }
    latest.forEach(section => {
      if (section.source !== 'wurmz' && section.source !== 'cgbum') return;
      const items = (section.mangas || [])
        .filter(isAllowed)
        .map(manga => ({
          ...manga,
          source: section.source,
          sourceLabel: sourceLabelFor(section.source),
        }));
      if (items.length > 0) {
        buckets.push({
          id: section.source,
          label: sourceLabelFor(section.source),
          items,
        });
      }
    });
    const feed = [];
    const seen = new Set();
    let cursor = 0;
    while (feed.length < 36) {
      let added = false;
      for (const bucket of buckets) {
        const manga = bucket.items[cursor];
        if (!manga) continue;
        added = true;
        const key = manga.slug || manga.title;
        if (!seen.has(key)) {
          seen.add(key);
          feed.push(manga);
        }
      }
      if (!added) break;
      cursor += 1;
    }
    const feedIndex = ordered.findIndex(section =>
      section === mainSection ||
      section.source === 'wurmz' ||
      section.source === 'cgbum' ||
      /baca komik terbaru/i.test(section.title || '')
    );
    return {
      orderedLatest: ordered,
      desktopGenreSections: desktopSections,
      mainLatestSection: mainSection,
      feedBuckets: buckets,
      combinedFeed: feed,
      feedSectionIndex: feedIndex,
    };
  // isAllowed mengikuti filterSignature (hidden genres dan slug lokal).
  }, [latest, genrePriority, filterSignature, isHomeView, needsBookmarkSuggestions]);
  const {
    orderedLatest,
    desktopGenreSections,
    mainLatestSection,
    feedBuckets,
    combinedFeed,
    feedSectionIndex,
  } = feedModel;
  const activeDesktopGenreSection = desktopGenreSections.find(
    section => genreSectionName(section) === activeDesktopGenre
  ) || desktopGenreSections[0];

  return (
    <main className="home-main flex-1 w-full mx-auto px-4 sm:px-6 py-8 md:py-12 relative min-h-screen">

      {/* MOBILE SETTINGS VIEW */}
      {isSettingsView && (
        isPhone ? (
          <Settings layout="mobile" />
        ) : (
          <Navigate
            to={searchParams.get('section')
              ? `/pengaturan?section=${encodeURIComponent(searchParams.get('section'))}`
              : '/pengaturan'}
            replace
          />
        )
      )}


      {isHomeView && !query && !tipe && !genre && (activeHero || loadingLatest) && (
        isPhone ? (
          <HomeMobileHero
            manga={dailyHeroManga}
            saved={heroSaved}
            onToggleSave={toggleBookmark}
          />
        ) : (
        <section
          className="home-hero"
          aria-labelledby="home-hero-title"
          aria-roledescription="korsel"
          aria-label="Rekomendasi utama"
        >
          {activeHero ? (
            <>
              <Link
                to={heroDetailPath}
                className="home-hero-media"
                aria-label={`Buka ${activeHero.title}`}
              >
                <img
                  key={activeHero.slug}
                  src={heroSrc}
                  srcSet={heroSrcSet}
                  sizes={heroSrcSet ? HERO_DESKTOP_SIZES : undefined}
                  alt=""
                  width="1200"
                  height="900"
                  fetchPriority="high"
                  decoding="async"
                  onError={handleHeroImageError}
                />
                <span className="home-hero-scrim" aria-hidden="true" />
              </Link>

              <div className="home-hero-copy" key={activeHero.slug}>
                {heroGenres.length > 0 && (
                  <div className="home-hero-genres">
                    {heroGenres.map(genre => (
                      <span key={genre} className="home-hero-genre">{genre}</span>
                    ))}
                  </div>
                )}
                <h1 id="home-hero-title" className="home-hero-title">
                  <Link to={heroDetailPath}>{activeHero.title}</Link>
                </h1>
                <p className="home-hero-desc">{heroSynopsis}</p>
                <Link to={heroDetailPath} className="home-hero-cta">
                  <span className="home-hero-cta-label">Lihat lebih lanjut</span>
                  <span className="home-hero-cta-icon" aria-hidden="true">
                    <ChevronRight />
                  </span>
                </Link>
              </div>

              {heroCount > 1 && (
                <>
                  <button
                    type="button"
                    className="home-hero-arrow is-prev"
                    aria-label="Rekomendasi sebelumnya"
                    onClick={() => setHeroIndex(index => (index - 1 + heroCount) % heroCount)}
                  >
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M16.5 2 7 12l9.5 10"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="square"
                        strokeLinejoin="miter"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="home-hero-arrow is-next"
                    aria-label="Rekomendasi berikutnya"
                    onClick={() => setHeroIndex(index => (index + 1) % heroCount)}
                  >
                    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      <path
                        d="M7.5 2 17 12l-9.5 10"
                        stroke="currentColor"
                        strokeWidth="3"
                        strokeLinecap="square"
                        strokeLinejoin="miter"
                      />
                    </svg>
                  </button>
                  <div className="home-hero-dots" role="group" aria-label="Pilih rekomendasi">
                    {heroSlides.map((manga, index) => (
                      <button
                        key={manga.slug}
                        type="button"
                        className={`home-hero-dot${index === safeHeroIndex ? ' is-active' : ''}`}
                        aria-label={`Rekomendasi ${index + 1}: ${manga.title}`}
                        aria-current={index === safeHeroIndex ? 'true' : undefined}
                        onClick={() => setHeroIndex(index)}
                      />
                    ))}
                  </div>
                  <p className="sr-only" aria-live="polite">
                    Rekomendasi {safeHeroIndex + 1} dari {heroCount}: {activeHero.title}
                  </p>
                </>
              )}
            </>
          ) : (
            <div className="home-hero-skeleton" aria-hidden="true">
              <span className="skeleton-shimmer" />
              <span className="skeleton-shimmer" />
              <span className="skeleton-shimmer" />
            </div>
          )}
        </section>
        )
      )}

      {/* Search moved to Navbar */}

      {error && (
        <div className="text-red-400 text-center mb-8 bg-red-400/10 py-3 max-w-2xl mx-auto border border-red-400/20">
          Error: {error}
        </div>
      )}

      {results.length > 0 && (
        <div className={`mb-12 ${isHomeView ? 'block' : 'hidden md:block'}`}>
          <div className="section-head">
            <div>
              <p className="kicker">Hasil katalog</p>
              <h2>{getPageTitle()}</h2>
            </div>
            <span className="section-count">{results.length} judul</span>
          </div>
          <div className="manga-grid is-catalog">
            {results.map((manga, index) => (
              <MangaCard key={`${manga.slug}-${index}`} manga={manga} />
            ))}

          </div>
          <div ref={lastElementRef} className="h-4 w-full" />
          {loading && results.length > 0 && (
            <div className="w-full flex justify-center mt-8 pb-4">
              <Loader2 className="h-8 w-8 animate-spin text-[var(--ui-accent)]" />
            </div>
          )}
          {!hasMore && results.length > 0 && (
            <div className="w-full text-center mt-8 pb-4 text-slate-500 text-sm">
              Semua komik telah ditampilkan.
            </div>
          )}
        </div>
      )}

      {results.length === 0 && !loading && !error && (query || tipe || genre) && (
        <div className="search-empty">
          <p className="kicker">Nol hasil</p>
          <h3>Tidak ada judul yang cocok.</h3>
          <p>
            Tidak menemukan hasil untuk {query ? `“${query}”` : genre ? `kategori “${genre}”` : `kategori “${tipe}”`}. Coba kata kunci lain atau telusuri genre.
          </p>
        </div>
      )}

      {/* Perpustakaan Saya Section */}
      {results.length === 0 && !query && !tipe && !genre && (isLibraryView || history.length > 0 || bookmarks.length > 0 || readingQueue.count > 0) && (
        <div id="library-section" className={`mb-12 ${isLibraryView ? 'block' : 'hidden md:block'}`}>
          {/* Tabs */}
          <div className="mb-6">
            <div className="segmented" role="group" aria-label="Filter perpustakaan">
              <button type="button" aria-pressed={libraryTab === 'lanjut'} onClick={() => selectLibraryTab('lanjut')}>
                Lanjutkan
              </button>
              <button type="button" aria-pressed={libraryTab === 'histori'} onClick={() => selectLibraryTab('histori')}>
                Riwayat
              </button>
              <button type="button" aria-pressed={libraryTab === 'antrean'} onClick={() => selectLibraryTab('antrean')}>
                Antrean
              </button>
              <button type="button" aria-pressed={libraryTab === 'bookmark'} onClick={() => selectLibraryTab('bookmark')}>
                Bookmark
              </button>
            </div>
          </div>

          {(() => {
            if (libraryTab === 'antrean') {
              return <ReadingQueuePanel />;
            }
            let list = [];
            if (libraryTab === 'lanjut') {
              list = history
                .filter(item => (item.progress || 0) < 100)
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            } else if (libraryTab === 'histori') {
              list = [...history].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            } else if (libraryTab === 'bookmark') {
              list = [...bookmarks].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
            }

            if (list.length === 0) {
              if (libraryTab === 'bookmark') {
                const suggestions = visibleRecommendations?.list?.length
                  ? visibleRecommendations.list
                  : combinedFeed;
                return (
                  <div className="w-full">
                    <div className={`library-empty ${suggestions.length > 0 ? 'has-recs' : ''}`} role="status">
                      <p>Belum ada bookmark</p>
                    </div>
                    {suggestions.length > 0 && (
                      <div className="library-recs mt-6 w-full">
                        <p className="kicker mb-3">Coba baca ini dulu</p>
                        <div className="manga-grid is-two">
                          {suggestions.slice(0, 6).map((rec, idx) => (
                            <MangaCard key={`rec-book-${idx}`} manga={rec} showDescription={false} />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }
              if (libraryTab === 'histori') {
                return (
                  <div className="library-empty" role="status">
                    <p>Belum ada riwayat</p>
                  </div>
                );
              }
              if (libraryTab === 'lanjut') {
                return (
                  <div className="library-empty" role="status">
                    <p>Tidak ada yang perlu dilanjutkan</p>
                  </div>
                );
              }
              return <div className="text-center py-8 text-slate-500">Belum ada komik di bagian ini.</div>;
            }

            return (
              <div className="manga-grid library-grid">
                {list.map((item, idx) => {
                  let targetUrl = mangaDetailHref(item, { includeSource: true });
                  if (libraryTab !== 'bookmark') {
                    if (item.chapterUrl) {
                      targetUrl = mangaReaderPath(item, item.chapterUrl);
                    } else {
                      const hItem = history.find(
                        h => normalizeRouteSlug(h.slug || '') === normalizeRouteSlug(item.slug || ''),
                      );
                      if (hItem && hItem.chapterUrl) {
                        targetUrl = mangaReaderPath(hItem, hItem.chapterUrl);
                      } else if (item.latestChapterUrl) {
                        targetUrl = mangaReaderPath(item, item.latestChapterUrl);
                      }
                    }
                  }

                  const canRemove = libraryTab === 'histori' || libraryTab === 'lanjut';

                  return (
                    <LibraryTile
                      key={`lib-${libraryTab}-${item.slug}-${idx}`}
                      manga={item}
                      to={targetUrl}
                      progress={libraryTab !== 'bookmark' && item.chapterUrl ? item.progress || 0 : null}
                      description={libraryTab !== 'bookmark' && item.latestChapterName && !item.chapterUrl ? `Buka: ${item.latestChapterName}` : undefined}
                      onRemove={canRemove ? () => removeHistoryItem(item.slug) : undefined}
                      removeLabel={libraryTab === 'lanjut'
                        ? `Hapus ${item.title || 'judul ini'} dari Lanjutkan`
                        : `Hapus ${item.title || 'judul ini'} dari Riwayat`}
                    />
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}

      {/* Skeleton loader for Home feed when loadingLatest is true */}
      {isHomeView && results.length === 0 && !query && !tipe && !genre && loadingLatest && (
        <div className="mb-10 space-y-8 md:space-y-12">
          <div>
            <div className="section-head">
              <div className="h-6 w-40 rounded skeleton-shimmer"></div>
            </div>
            <div className="segmented mb-4">
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
            </div>
            <div className="grid grid-cols-1 gap-x-6 sm:grid-cols-2">
              {[...Array(6)].map((_, idx) => (
                <div key={idx} className="flex min-h-[66px] items-center gap-3 border-b border-slate-700/60 py-2 pl-8 relative">
                  <div className="absolute left-0 top-2.5 h-3 w-5 rounded skeleton-shimmer"></div>
                  <div className="h-[56px] w-[44px] rounded skeleton-shimmer"></div>
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-10/12 rounded skeleton-shimmer"></div>
                    <div className="h-2.5 w-5/12 rounded skeleton-shimmer"></div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="feed-head">
              <div className="feed-head-row">
                <div className="space-y-2">
                  <div className="h-2.5 w-32 rounded skeleton-shimmer"></div>
                  <div className="h-6 w-44 rounded skeleton-shimmer"></div>
                </div>
                <div className="segmented">
                  <div className="h-8 w-16 rounded skeleton-shimmer"></div>
                  <div className="h-8 w-16 rounded skeleton-shimmer"></div>
                </div>
              </div>
            </div>
            <div className="manga-rail">
              {[...Array(6)].map((_, idx) => (
                <MangaTileSkeleton key={idx} />
              ))}
            </div>
          </div>

          <div>
            <div className="section-head">
              <div className="h-6 w-40 rounded skeleton-shimmer"></div>
              <div className="h-4 w-20 rounded skeleton-shimmer"></div>
            </div>
            <div className="segmented mb-4">
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
              <div className="h-8 flex-1 rounded skeleton-shimmer"></div>
            </div>
            <div className="manga-grid">
              {[...Array(12)].map((_, idx) => (
                <MangaTileSkeleton key={idx} variant="grid" />
              ))}
            </div>
          </div>

          <div>
            <div className="section-head">
              <div className="h-6 w-32 rounded skeleton-shimmer"></div>
            </div>
            <div className="genre-index">
              {[...Array(8)].map((_, idx) => (
                <GenreCardSkeleton key={idx} />
              ))}
            </div>
          </div>

          {[...Array(2)].map((_, sidx) => (
            <div key={sidx}>
              <div className="section-head">
                <div className="h-6 w-36 rounded skeleton-shimmer"></div>
                <div className="h-4 w-16 rounded skeleton-shimmer"></div>
              </div>
              <div className="manga-rail">
                {[...Array(6)].map((_, idx) => (
                  <MangaTileSkeleton key={idx} />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Show Latest if not searching */}
      {isHomeView && results.length === 0 && !query && !tipe && !genre && latest.length > 0 && (
        <div className="home-sections mb-10 space-y-6 md:space-y-10">

          {isDesktop && activeDesktopGenreSection && (
            <div className="home-genre-browser">
              <div className="section-head">
                <div>
                  <p className="kicker">Rak genre</p>
                  <h2>Jelajahi genre</h2>
                </div>
                <Link to="/pustaka" className="section-link">Semua genre</Link>
              </div>
              <div className="genre-tabs" role="tablist" aria-label="Pilih genre">
                {desktopGenreSections.map((section) => {
                  const name = genreSectionName(section);
                  return (
                    <button
                      key={name}
                      type="button"
                      role="tab"
                      aria-selected={activeDesktopGenreSection === section}
                      onClick={() => setActiveDesktopGenre(name)}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              <div className="manga-grid genre-browser-grid">
                {activeDesktopGenreSection.mangas.slice(0, 6).map((manga, idx) => (
                  <MangaCard key={`desktop-genre-${manga.slug}-${idx}`} manga={manga} />
                ))}
              </div>
            </div>
          )}

          {visibleRecommendations && (
            <div className="home-rec">
              <div className="section-head">
                <div>
                  <p className="kicker">Dipilih untukmu</p>
                  <h2>Rekomendasi Untukmu</h2>
                </div>
                <span className="section-count max-w-[58%] truncate">
                  Karena kamu membaca {visibleRecommendations.genre}
                </span>
              </div>
              <div className="manga-rail">
                {visibleRecommendations.list.map((manga, idx) => (
                  <MangaCard key={`rec-${manga.slug}-${idx}`} manga={manga} />
                ))}
              </div>
            </div>
          )}

          {orderedLatest.map((section, sidx) => {
            // Strict filtering for blocked genres
            const titleLower = (section.title || '').toLowerCase().replace(/-/g, ' ');
            const sectionGenre = (section.title || '').replace(/^komik\s+/i, '');
            const isGenreShelf = /^komik\s+/i.test(section.title || '');
            if (isDesktop && isGenreShelf) return null;
            const isBlocked = isGenreHidden(sectionGenre, sectionGenre);
            if (isBlocked) return null;

            const isFeedSection = section === mainLatestSection ||
              section.source === 'wurmz' ||
              section.source === 'cgbum' ||
              titleLower.includes('baca komik terbaru');
            if (isFeedSection && feedBuckets.length > 0) {
              if (sidx !== feedSectionIndex) return null;
              return (
                <div key={sidx} id="update-terbaru" className="home-feed">
                  <div className="feed-head">
                    <div className="feed-head-row">
                      <div>
                        <h2 className="feed-title">Update Terbaru</h2>
                        <p className="feed-sub">Chapter baru dari katalog ToonAmora.</p>
                      </div>
                      <Link to="/pustaka" className="section-link">Semua</Link>
                    </div>
                  </div>
                  <div className="manga-rail">
                    {(isDesktop ? combinedFeed.slice(0, 8) : combinedFeed).map((manga, idx) => (
                      <MangaCard key={`${manga.slug}-${idx}`} manga={manga} showDescription={false} />
                    ))}
                  </div>
                  {combinedFeed.length === 0 && (
                    <p className="py-8 text-center text-sm text-slate-500">Belum ada update dari sumber ini.</p>
                  )}
                </div>
              );
            }

            if (section.isRanking) {
              const rankTabs = [
                { key: 'harian', label: 'Harian' },
                { key: 'mingguan', label: 'Mingguan' },
                { key: 'total', label: 'Total' },
              ].filter(tab => Array.isArray(section[tab.key]) && section[tab.key].length > 0);
              const effectiveRankTab = rankTabs.some(tab => tab.key === activeRankTab)
                ? activeRankTab
                : rankTabs[0]?.key;
              const activeList = (effectiveRankTab && section[effectiveRankTab]) || section.mingguan || section.harian || section.mangas || [];
              const displayedRankList = activeList.slice(
                0,
                isWideDesktop ? 9 : (isDesktop ? 8 : 10)
              );
              const rankRows = displayedRankList.map(manga => ({
                manga,
                meta: parseRankingMeta(manga.desc),
              }));
              const rankPeakViews = rankRows.reduce((peak, row) => Math.max(peak, row.meta.views), 0);
              return (
                <div key={sidx} className="home-ranking mb-2">
                  <div className="section-head">
                    <div>
                      <p className="kicker">Papan pilihan</p>
                      <h2>Peringkat ToonAmora</h2>
                    </div>
                  </div>

                  {rankTabs.length > 0 && (
                    <div className="segmented mb-4" role="group" aria-label="Periode peringkat">
                      {rankTabs.map(tab => (
                        <button
                          key={tab.key}
                          type="button"
                          aria-pressed={effectiveRankTab === tab.key}
                          onClick={() => setActiveRankTab(tab.key)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  )}

                  <div id="ranking-section">
                    {activeList.length === 0 && (
                      <p className="py-8 text-center text-sm text-slate-500">Peringkat belum tersedia.</p>
                    )}
                    {rankRows.map(({ manga, meta }, idx) => {
                      const viewLabel = formatCompactCount(meta.views);
                      const typeLabel = (manga.type || '').toUpperCase();
                      const meterWidth = rankPeakViews > 0
                        ? Math.max(6, Math.round((meta.views / rankPeakViews) * 100))
                        : 0;
                      return (
                        <MangaCard
                          key={`${manga.slug}-${idx}`}
                          manga={manga}
                          variant="ranking"
                          rank={idx + 1}
                          rankGenre={meta.genre || ''}
                          rankType={typeLabel}
                          rankViews={viewLabel}
                          rankMeter={meterWidth}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            }

            if (section.isGenre) {
              const filteredItems = (section.items || []).filter(item => (
                !isGenreHidden(item.slug, item.name)
              ));

              return (
                <GenreIndexSection key={sidx} id="genre-index" items={filteredItems} />
              );
            }

            if (section.title === 'Baru Ditambahkan') {
              const tabs = ['Semua', 'Manga', 'Manhwa', 'Manhua'];
              let filteredList = section.mangas;
              if (activeBaruTab !== 'Semua') {
                filteredList = section.mangas.filter(m => m.type === activeBaruTab.toLowerCase());
              }
              const displayList = filteredList.slice(0, isDesktop ? 8 : 12); // Desktop grid menampilkan 8, mobile 12

              return (
                <div id="baru-ditambahkan" key={sidx} className="mb-8">
                  <div className="section-head">
                    <div>
                      <p className="kicker">Katalog masuk</p>
                      <h2>{section.title}</h2>
                    </div>
                    <Link to="/pustaka" className="section-link">
                      Selengkapnya
                    </Link>
                  </div>

                  {/* Tabs */}
                  <div className="segmented mb-4" role="group" aria-label="Filter tipe komik">
                    {tabs.map(tab => (
                      <button
                        key={tab}
                        type="button"
                        aria-pressed={activeBaruTab === tab}
                        onClick={() => setActiveBaruTab(tab)}
                      >
                        {tab}
                      </button>
                    ))}
                  </div>

                  <div className="manga-grid">
                    {displayList.map((manga, idx) => (
                      <MangaCard
                        key={`baru-${manga.slug}-${idx}`}
                        manga={manga}
                        description={manga.desc}
                      />
                    ))}
                  </div>
                  {displayList.length === 0 && (
                    <div className="text-center py-8 text-slate-500 text-sm">
                      Tidak ada {activeBaruTab !== 'Semua' ? activeBaruTab : 'komik'} baru ditambahkan.
                    </div>
                  )}
                </div>
              );
            }

            const isGenreSection = section.title.toLowerCase().startsWith('komik') ||
              section.title.toLowerCase().includes('update') ||
              section.title.toLowerCase().includes('terbaru') ||
              section.title.toLowerCase().includes('ditambahkan') ||
              section.title.toLowerCase().includes('genre');

            return (
              <div key={sidx} className={`${isGenreSection ? 'mb-4' : ''} ${isGenreShelf ? 'home-genre-shelf' : ''}`.trim()}>
                <div className="section-head">
                  <h2 className="flex min-w-0 items-center gap-2">
                    <span className="truncate">{section.title}</span>
                    {section.total_db !== undefined && (
                      <span
                        className="shrink-0 text-xs font-normal text-slate-400 sm:text-sm"
                        title="Total komik di Komiku"
                      >
                        <span className="sr-only">Total </span>
                        {section.total_db.toLocaleString('id-ID')}
                        <span className="sr-only"> komik</span>
                      </span>
                    )}
                  </h2>
                  {section.externalUrl ? (
                    <a
                      href={section.externalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="section-link"
                    >
                      Selengkapnya
                    </a>
                  ) : (
                    <Link
                      to={
                        section.title.toLowerCase().includes('terbaru') ? '/pustaka' :
                          section.title.toLowerCase().includes('hot') ? '/pustaka?tipe=manga' :
                            `/pustaka?genre=genre/${section.title.toLowerCase().replace('komik ', '').replace(/\s+/g, '-')}`
                      }
                      className="section-link"
                    >
                      Selengkapnya
                    </Link>
                  )}
                </div>
                <div className="manga-rail">
                  {section.mangas.map((manga, idx) => (
                    <MangaCard key={`${manga.slug}-${idx}`} manga={manga} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
