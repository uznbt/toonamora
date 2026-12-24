import { useState, useEffect, useRef, useCallback, useContext } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { Search, Loader2, ArrowRight, X } from 'lucide-react';
import { MangaCacheContext } from '../App';
import MangaCard from '../components/MangaCard';
import GenreCard from '../components/GenreCard';
import MangaTileSkeleton from '../components/MangaTileSkeleton';
import GenreCardSkeleton from '../components/GenreCardSkeleton';
import { readRecommendationCache } from '../lib/recommendations';
import { writeHomeCache } from '../lib/homeCache';
import { fetchHome } from '../lib/catalogApi';
import { createCatalogFilter } from '../lib/genreFilters';
import { isTunnelCommand, tunnelPassphrase, tunnelPlatform, tunnelResultNote, unlockTunnel } from '../lib/tunnel';

const formatCount = (value) => {
  const count = Number(value);
  if (!Number.isFinite(count) || count <= 0) return '';
  if (count >= 1000) return `${(count / 1000).toFixed(1).replace('.0', '').replace('.', ',')}rb`;
  return count.toLocaleString('id-ID');
};

export default function SearchMobile() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const query = searchParams.get('q') || '';
  const [searchInput, setSearchInput] = useState(query);

  const { homeCache, setHomeCache } = useContext(MangaCacheContext);

  const [results, setResults] = useState([]);
  const [resultsQuery, setResultsQuery] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [latest, setLatest] = useState([]);
  const [recommendations, setRecommendations] = useState(null);
  const [loadingLatest, setLoadingLatest] = useState(!homeCache && !query);
  const [keyNote, setKeyNote] = useState(null);
  const [unlocking, setUnlocking] = useState(false);

  useEffect(() => {
    setSearchInput(query);
  }, [query]);

  useEffect(() => {
    if (!keyNote || unlocking) return;
    const timer = setTimeout(() => setKeyNote(null), 8000);
    return () => clearTimeout(timer);
  }, [keyNote, unlocking]);

  const observer = useRef();
  const lastElementRef = useCallback(node => {
    if (observer.current) observer.current.disconnect();
    if (!node || loading || !hasMore || !query || resultsQuery !== query) return;
    observer.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting) {
        setPage(prevPage => prevPage + 1);
      }
    });
    observer.current.observe(node);
  }, [loading, hasMore, query, resultsQuery]);

  // Load rekomendasi personal dari cache yang sama dengan Home.jsx
  useEffect(() => {
    if (query) return; // Don't need recommendations if searching
    const cached = readRecommendationCache();
    const parsedRecs = cached?.data;
    if (parsedRecs) {
      try {
        const { isAllowed } = createCatalogFilter();
        if (parsedRecs.list) {
          parsedRecs.list = parsedRecs.list.filter(isAllowed);
        }
        setRecommendations(parsedRecs);
      } catch (err) {}
    }
    
    // Fetch discovery sections
    const fetchDiscovery = async () => {
      const { isGenreHidden, isAllowed } = createCatalogFilter();

      const processData = (data) => {
        if (!data || !data.sections) return [];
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

      if (homeCache && homeCache.length > 0) {
        processData({ sections: homeCache });
        setLoadingLatest(false);
      } else {
        setLoadingLatest(true);
        try {
          const data = await fetchHome();
          const filteredSections = processData(data);
          if (filteredSections.length > 0) {
            setHomeCache(filteredSections);
            writeHomeCache(filteredSections);
          }
        } catch (err) {
          console.error("Failed to fetch discovery:", err);
        } finally {
          setLoadingLatest(false);
        }
      }
    };
    fetchDiscovery();
  }, [query]);

  // Handle Search Fetching
  useEffect(() => {
    if (resultsQuery !== query) {
      setResultsQuery(query);
      setResults([]);
      setPage(1);
      setHasMore(true);
      setLoading(Boolean(query.trim()));
      setError(null);
      return;
    }

    let cancelled = false;
    const fetchResults = async () => {
      if (!query.trim() || !hasMore) return;

      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(query)}&page=${page}`);
        const data = await res.json();
        if (cancelled) return;
        if (data.error) throw new Error(data.error);

        const rawResults = data.results || [];
        const { isAllowed } = createCatalogFilter();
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
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchResults();
    return () => { cancelled = true; };
  }, [query, page, resultsQuery, hasMore]);

  return (
    <main className="search-main">
      <h1 className="sr-only">Cari komik</h1>
      <div className="search-page-form mb-8 animate-fade-in">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const value = searchInput.trim();
            if (!value) return;
            if (isTunnelCommand(value)) {
              setSearchInput('');
              setKeyNote(null);
              if (tunnelPlatform() === 'web' || unlocking) return;
              const passphrase = tunnelPassphrase(value);
              // A bare `kunci` stays silent; a wrong passphrase gets a short
              // note from the desktop bridge so the case-sensitive key is clear.
              if (!passphrase) return;
              setUnlocking(true);
              const result = await unlockTunnel(passphrase);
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
            <Search className="h-5 w-5 flex-shrink-0 text-slate-500" aria-hidden="true" />
            <input
              id="mobile-search-input"
              name="q"
              type="search"
              enterKeyHint="search"
              autoComplete="off"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari judul komik..."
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
              <ArrowRight className="h-4 w-4" />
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
        <div className="text-red-400 text-center mb-8 bg-red-400/10 py-3 border border-red-400/20">
          Error: {error}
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
              <p>Coba ejaan lain, judul yang lebih pendek, atau telusuri lewat indeks genre.</p>
              <button type="button" onClick={() => setSearchInput('')} className="btn-text">
                Bersihkan pencarian <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Skeleton loader for Discovery/Genres when loadingLatest is true */}
      {!query && latest.length === 0 && loadingLatest && (
        <div className="mb-12 animate-fade-in space-y-6">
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
        <div className="mb-12 animate-fade-in space-y-6">
          
          {recommendations && recommendations.list && recommendations.list.length > 0 && (
            <div className="mb-2">
              <div className="section-head">
                <div>
                  <p className="kicker">Dipilih untukmu</p>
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
              const visibleGenres = section.items.slice(0, 12);
              return (
                <div key={sidx} className="mb-2">
                  <div className="section-head">
                    <div>
                      <p className="kicker">Indeks katalog</p>
                      <h2>Eksplorasi Genre</h2>
                    </div>
                    <Link to="/" className="section-link">
                      Indeks lengkap
                    </Link>
                  </div>
                  <div className="genre-index">
                    {visibleGenres.map((genItem, idx) => (
                      <GenreCard
                        key={`genre-${idx}`}
                        to={`/pustaka?genre=${encodeURIComponent(genItem.slug)}`}
                        title={genItem.count ? `${formatCount(genItem.count)} judul` : undefined}
                        name={genItem.name}
                        index={idx + 1}
                        count={genItem.count ? formatCount(genItem.count) : ''}
                        variant="tile"
                      />
                    ))}
                  </div>
                </div>
              );
            }

            return (
              <div key={sidx}>
                <div className="section-head">
                  <div>
                    <p className="kicker">Dari katalog</p>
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
                        : `/manga/${encodeURIComponent(manga.slug)}`}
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
