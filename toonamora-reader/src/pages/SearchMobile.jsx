import { useState, useEffect, useRef, useCallback, useContext, useMemo } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { ArrowRight, Search, Loader2, X } from 'lucide-react';
import { MangaCacheContext } from '../App';
import MangaCard from '../components/MangaCard';
import GenreIndexSection from '../components/GenreIndexSection';
import MangaTileSkeleton from '../components/MangaTileSkeleton';
import GenreCardSkeleton from '../components/GenreCardSkeleton';
import {
  buildCatalogFilterSignature,
  readCurrentProfileSignature,
  readRecommendationCache,
} from '../lib/recommendations';
import { hasHomeGenreSection, readHomeCacheState, writeHomeCache } from '../lib/homeCache';
import {
  catalogErrorText,
  fetchHome,
  isAbortError,
  isCatalogRequiredError,
  readCatalogJson,
} from '../lib/catalogApi';
import { createCatalogFilter, readCatalogFilterSettings } from '../lib/genreFilters';
import { isTunnelCommand, tunnelToken, tunnelPlatform, tunnelResultNote, unlockTunnel } from '../lib/tunnel';
import { mangaDetailPathFor } from '../lib/format';

export default function SearchMobile() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const query = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(query);

  const { homeCache, setHomeCache } = useContext(MangaCacheContext);

  const [results, setResults] = useState([]);
  const [resultsKey, setResultsKey] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [latest, setLatest] = useState([]);
  const [recommendations, setRecommendations] = useState(null);
  const [loadingLatest, setLoadingLatest] = useState(!homeCache && !query);
  const [keyNote, setKeyNote] = useState(null);
  const [unlocking, setUnlocking] = useState(false);
  const [filterSettings, setFilterSettings] = useState(() => readCatalogFilterSettings());
  const catalogFilter = useMemo(
    () => createCatalogFilter(filterSettings),
    [filterSettings],
  );
  const { isAllowed, isGenreHidden } = catalogFilter;
  const filterSignature = useMemo(
    () => buildCatalogFilterSignature(filterSettings),
    [filterSettings],
  );
  const searchKey = `${query}\u0001${filterSignature}`;

  useEffect(() => {
    setSearchInput(query);
  }, [query]);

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

  useEffect(() => {
    if (!keyNote || unlocking) return;
    const timer = setTimeout(() => setKeyNote(null), 8000);
    return () => clearTimeout(timer);
  }, [keyNote, unlocking]);

  const observer = useRef();
  useEffect(() => () => {
    observer.current?.disconnect();
  }, []);
  const lastElementRef = useCallback(node => {
    if (observer.current) observer.current.disconnect();
    if (!node || loading || !hasMore || !query || resultsKey !== searchKey) return;
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        setPage(prevPage => prevPage + 1);
      }
    });
    observer.current.observe(node);
  }, [loading, hasMore, query, resultsKey, searchKey]);

  // Load rekomendasi personal dari cache yang sama dengan Home.jsx
  useEffect(() => {
    if (query) return undefined; // Don't need recommendations if searching
    let cancelled = false;
    const controller = new AbortController();
    const cached = readRecommendationCache(readCurrentProfileSignature());
    const parsedRecs = cached?.data;
    if (parsedRecs && Array.isArray(parsedRecs.list)) {
      try {
        setRecommendations({
          ...parsedRecs,
          list: parsedRecs.list.filter(isAllowed),
        });
      } catch (err) {}
    } else {
      setRecommendations(null);
    }
    
    // Fetch discovery sections
    const fetchDiscovery = async () => {
      const processData = (data) => {
        if (cancelled || !data || !data.sections) return [];
        const filteredSections = data.sections
          .filter(sec => {
            if (sec.title) {
              const titleLower = sec.title.toLowerCase().replace(/-/g, ' ');
              // Hide ranking and terbaru on search page
              if (sec.isRanking) return false;
              if (titleLower.includes('terbaru') || titleLower.includes('baru') || titleLower.includes('populer') || titleLower.includes('hot')) return false;

              const sectionGenre = sec.title.replace(/^komik\s+/i, '');
              if (isGenreHidden(sectionGenre, sectionGenre)) return false;
            }
            return true;
          })
          .map(sec => {
            if (sec.isGenre) {
              return { 
                ...sec, 
                items: (sec.items || []).filter(item => (
                  !isGenreHidden(item.slug, item.name)
                ))
              };
            }
            if (sec.mangas) {
              return { ...sec, mangas: sec.mangas.filter(isAllowed) };
            }
            return sec;
          })
          .filter(sec => {
            if (sec.mangas && sec.mangas.length === 0) return false;
            if (sec.isGenre && sec.items && sec.items.length === 0) return false;
            return true;
          });
        setLatest(filteredSections);
        return filteredSections;
      };

      const cachedState = readHomeCacheState();
      const cachedSections = homeCache && homeCache.length > 0 ? homeCache : null;
      const cachedSectionsFresh = Boolean(
        cachedSections
        && cachedState.fresh
        && hasHomeGenreSection(cachedSections),
      );
      if (cachedSections) {
        processData({ sections: cachedSections });
        setLoadingLatest(false);
      } else {
        setLoadingLatest(true);
      }

      // Cache segar yang sudah punya section genre tidak perlu memicu fetch
      // beranda lagi; cache lama tanpa genre tetap disegarkan di latar.
      if (cachedSectionsFresh) return;

      try {
        const data = await fetchHome({ signal: controller.signal });
        if (cancelled) return;
        const filteredSections = processData(data);
        if (!cancelled && filteredSections.length > 0) {
          setHomeCache(filteredSections);
          writeHomeCache(filteredSections);
        }
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        if (!isCatalogRequiredError(err)) {
          console.error("Failed to fetch discovery:", err);
        }
      } finally {
        if (!cancelled) setLoadingLatest(false);
      }
    };
    fetchDiscovery();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [query, filterSignature]);

  // Handle Search Fetching
  useEffect(() => {
    if (resultsKey !== searchKey) {
      setResultsKey(searchKey);
      setResults([]);
      setPage(1);
      setHasMore(true);
      setLoading(Boolean(query.trim()));
      setError(null);
      return;
    }

    let cancelled = false;
    const controller = new AbortController();
    const fetchResults = async () => {
      if (!query.trim() || !hasMore) return;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(query)}&page=${page}`,
          { signal: controller.signal },
        );
        const data = await readCatalogJson(res);
        if (cancelled) return;

        const rawResults = data.results || [];
        const filtered = rawResults.filter(isAllowed);
        setResults(prev => {
          const existingSlugs = new Set(prev.map(p => p.slug));
          const newUnique = filtered.filter(f => !existingSlugs.has(f.slug));
          return [...prev, ...newUnique];
        });

        if (typeof data.has_more === 'boolean' ? !data.has_more : rawResults.length < 10) {
          setHasMore(false);
        }
      } catch (err) {
        if (cancelled || isAbortError(err)) return;
        setError(catalogErrorText(err, 'Pencarian gagal. Coba lagi.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchResults();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [query, page, resultsKey, searchKey, hasMore]);

  useEffect(() => {
    setResults((prev) => {
      const next = prev.filter(isAllowed);
      return next.length === prev.length ? prev : next;
    });
  }, [isAllowed]);

  const searchReady = resultsKey === searchKey && !loading && !loadingLatest;

  return (
    <main className="search-main" data-search-ready={searchReady ? '1' : undefined}>
      <h1 className="sr-only">Cari komik</h1>
      <div className="search-page-form mb-8">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const value = searchInput.trim();
            if (!value) return;
            if (isTunnelCommand(value)) {
              setSearchInput('');
              setKeyNote(null);
              if (tunnelPlatform() === 'web' || unlocking) return;
              const token = tunnelToken(value);
              // A bare `kunci` stays silent; an invalid token gets a short note.
              if (!token) return;
              setUnlocking(true);
              const result = await unlockTunnel(token);
              setUnlocking(false);
              const note = tunnelResultNote(result);
              if (note) setKeyNote(note);
              return;
            }
            navigate(`/cari?q=${encodeURIComponent(value)}`);
          }}
          role="search"
        >
          <div className="search-line">
            <Search className="search-line-lead" aria-hidden="true" />
            <input
              id="mobile-search-input"
              name="q"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari judul..."
              aria-label="Cari judul komik"
              required
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput('');
                  if (query) navigate('/cari');
                }}
                aria-label="Bersihkan pencarian"
                className="flex h-9 w-9 flex-shrink-0 items-center justify-center text-slate-500 transition-colors hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            <button type="submit" aria-label="Cari" disabled={unlocking}>
              <Search className="search-line-submit-search h-5 w-5" aria-hidden="true" />
              <ArrowRight className="search-line-submit-arrow" aria-hidden="true" />
            </button>
          </div>
        </form>
        {keyNote && (
          <p
            role="status"
            className={`mt-4 border px-4 py-3 text-sm ${
              keyNote.tone === 'ok'
                ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300'
                : keyNote.tone === 'error'
                  ? 'border-red-400/30 bg-red-400/10 text-red-300'
                  : 'border-white/10 bg-white/5 text-slate-300'
            }`}
          >
            {keyNote.text}
          </p>
        )}
      </div>

      {error && (
        <div role="alert" className="text-red-400 text-center mb-8 bg-red-400/10 py-3 border border-red-400/20">
          {error}
        </div>
      )}

      {/* SEARCH RESULTS */}
      {query && (
        <div className="mb-12">
          <div className="section-head">
            <div>
              <p className="kicker">Hasil pencarian</p>
              <h2>“{query}”</h2>
            </div>
            <span className="section-count">{loading ? 'Mencari...' : results.length ? `${results.length} judul` : '0 judul'}</span>
          </div>
          {results.length === 0 && loading && (
            <div className="manga-grid">
              {[...Array(9)].map((_, idx) => (
                <MangaTileSkeleton key={idx} variant="search" ariaHidden={false} />
              ))}
            </div>
          )}

          <div className="manga-grid">
            {results.map((manga, index) => (
              <MangaCard key={`${manga.slug}-${index}`} manga={manga} />
            ))}
          </div>
          {results.length > 0 && <div ref={lastElementRef} className="h-4 w-full" />}
          {loading && results.length > 0 && (
            <div className="search-loading">
              <Loader2 aria-hidden="true" />
              <span>Memuat hasil lain...</span>
            </div>
          )}
          {!hasMore && results.length > 0 && (
            <p className="search-end">Semua hasil telah ditampilkan.</p>
          )}
          {results.length === 0 && !loading && !error && query && (
            <div className="search-empty">
              <p className="kicker">Nol hasil</p>
              <h3>Tidak ada judul untuk “{query}”.</h3>
              <p>Coba ejaan lain, judul yang lebih pendek, atau telusuri lewat genre.</p>
              <button type="button" onClick={() => setSearchInput('')} className="btn-text">
                Bersihkan pencarian <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Skeleton loader for Discovery/Genres when loadingLatest is true */}
      {!query && latest.length === 0 && loadingLatest && (
        <div className="mb-12 space-y-6">
          {/* Skeleton Recommendation Section */}
          <div className="mb-2">
            <div className="section-head">
              <div className="h-6 w-44 rounded skeleton-shimmer"></div>
              <div className="h-4 w-24 rounded skeleton-shimmer"></div>
            </div>
            <div className="manga-rail">
              {[...Array(6)].map((_, idx) => (
                <MangaTileSkeleton key={idx} variant="compact" />
              ))}
            </div>
          </div>

          {/* Skeleton Genre Exploration Section */}
          <div className="mb-2">
            <div className="section-head">
              <div className="h-6 w-40 rounded skeleton-shimmer"></div>
            </div>
            <div className="genre-index">
              {[...Array(8)].map((_, idx) => (
                <GenreCardSkeleton key={idx} />
              ))}
            </div>
          </div>

          {/* Skeleton Discovery Lists (General Section) */}
          {[...Array(2)].map((_, sidx) => (
            <div key={sidx}>
              <div className="section-head">
                <div className="h-6 w-36 rounded skeleton-shimmer"></div>
                <div className="h-4 w-20 rounded skeleton-shimmer"></div>
              </div>
              <div className="manga-rail">
                {[...Array(6)].map((_, idx) => (
                  <MangaTileSkeleton key={idx} variant="minimal" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* DISCOVERY / GENRES (If NOT searching) */}
      {!query && latest.length > 0 && (
        <div className="mb-12 space-y-6">
          
          {recommendations && recommendations.list && recommendations.list.length > 0 && (
            <div className="mb-2">
              <div className="section-head">
                <div>
                  <h2>Rekomendasi Untukmu</h2>
                </div>
                <span className="section-count">Berdasarkan minat</span>
              </div>
              <div className="manga-rail">
                {recommendations.list.slice(0, 10).map((manga, idx) => (
                  <MangaCard key={`rec-${manga.slug}-${idx}`} manga={manga} showDescription={false} />
                ))}
              </div>
            </div>
          )}

          {latest.map((section, sidx) => {
            if (section.isGenre) {
              return (
                <GenreIndexSection key={sidx} items={section.items || []} />
              );
            }

            return (
              <div key={sidx}>
                <div className="section-head">
                  <div>
                    <h2>{section.title}</h2>
                  </div>
                  {section.externalUrl ? (
                    <a href={section.externalUrl} target="_blank" rel="noopener noreferrer" className="section-link">
                      Selengkapnya
                    </a>
                  ) : (
                    <Link to={`/pustaka?genre=genre/${section.title.toLowerCase().replace('komik ', '').replace(/\s+/g, '-')}`} className="section-link">
                      Selengkapnya
                    </Link>
                  )}
                </div>
                <div className="manga-rail">
                  {(section.mangas || []).map((manga, idx) => (
                    <MangaCard
                      key={`${manga.slug}-${idx}`}
                      manga={manga}
                      to={section.isGenre
                        ? `/pustaka?genre=${encodeURIComponent(manga.slug)}`
                        : mangaDetailPathFor(manga)}
                      showDescription={false}
                    />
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
