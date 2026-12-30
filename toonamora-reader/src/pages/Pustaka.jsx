import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronDown, Loader2, Search, X } from 'lucide-react';
import MangaCard from '../components/MangaCard';
import GenreCard from '../components/GenreCard';
import MangaTileSkeleton from '../components/MangaTileSkeleton';
import { createGenreMatcher, normalizeGenreKey, readHiddenGenres } from '../lib/genreFilters';
import {
  catalogErrorText,
  fetchGenres,
  isAbortError,
  isCatalogRequiredError,
  readCatalogJson,
} from '../lib/catalogApi';
import './Pustaka.css';

const DEFAULT_SHELF = 'populer-update';

const TYPES = [
  { value: '', label: 'Semua' },
  { value: 'manga', label: 'Manga' },
  { value: 'manhwa', label: 'Manhwa' },
  { value: 'manhua', label: 'Manhua' },
];

const TYPE_LABEL = {
  manga: 'Manga',
  manhwa: 'Manhwa',
  manhua: 'Manhua',
};

// The upstream genre feed is a tag soup with duplicates and adult tags.
// Pustaka keeps an editorial index of the genres a reader actually browses.
const PRIMARY_GENRES = [
  { slug: 'action', label: 'Action' },
  { slug: 'adventure', label: 'Adventure' },
  { slug: 'comedy', label: 'Comedy' },
  { slug: 'drama', label: 'Drama' },
  { slug: 'fantasy', label: 'Fantasy' },
  { slug: 'game', label: 'Game' },
  { slug: 'gender-bender', label: 'Gender Bender' },
  { slug: 'romance', label: 'Romance' },
  { slug: 'school-life', label: 'School Life' },
  { slug: 'slice-of-life', label: 'Slice of Life' },
  { slug: 'cooking', label: 'Cooking' },
  { slug: 'music', label: 'Music' },
  { slug: 'supernatural', label: 'Supernatural' },
  { slug: 'super-power', label: 'Super Power' },
  { slug: 'mystery', label: 'Mystery' },
  { slug: 'horror', label: 'Horror' },
  { slug: 'psychological', label: 'Psychological' },
  { slug: 'historical', label: 'Historical' },
  { slug: 'military', label: 'Military' },
  { slug: 'murim', label: 'Murim' },
  { slug: 'martial-arts', label: 'Martial Arts' },
  { slug: 'sports', label: 'Sports' },
  { slug: 'sci-fi', label: 'Sci-Fi' },
  { slug: 'medical', label: 'Medical' },
  { slug: 'isekai', label: 'Isekai' },
  { slug: 'reincarnation', label: 'Reincarnation' },
  { slug: 'magic', label: 'Magic' },
  { slug: 'shounen', label: 'Shounen' },
  { slug: 'seinen', label: 'Seinen' },
  { slug: 'villainess', label: 'Villainess' },
  { slug: 'shoujo', label: 'Shoujo' },
  { slug: 'josei', label: 'Josei' },
  { slug: 'mecha', label: 'Mecha' },
  { slug: 'tragedy', label: 'Tragedy' },
];

const prettySlug = (slug) => {
  const tail = String(slug || '').split('/').filter(Boolean).pop() || '';
  if (!tail) return '';
  if (tail === 'end' || tail === 'tamat') return 'Tamat';
  if (tail === 'populer-update') return 'Katalog terbaru';
  return tail
    .replace(/-/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
};

const genreMatchKey = (slug) => normalizeGenreKey(slug);

function CatalogSkeleton() {
  return (
    <div className="pustaka-skeleton" aria-hidden="true">
      {Array.from({ length: 8 }).map((_, index) => (
        <MangaTileSkeleton key={index} variant="pustaka" ariaHidden={false} />
      ))}
    </div>
  );
}

export default function Pustaka() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const rawType = (searchParams.get('tipe') || '').toLowerCase();
  const tipe = TYPE_LABEL[rawType] ? rawType : '';
  const rawGenreParam = (searchParams.get('genre') || '').trim();
  const selectedGenres = useMemo(() => {
    const list = [];
    const seen = new Set();
    for (const part of rawGenreParam.split(',')) {
      const slug = part.trim().replace(/^\/+|\/+$/g, '');
      if (!slug) continue;
      const key = genreMatchKey(slug);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push(slug);
    }
    return list;
  }, [rawGenreParam]);
  const [pinnedGenreKeys, setPinnedGenreKeys] = useState(
    () => selectedGenres.map(genreMatchKey).filter(Boolean),
  );
  const [apiGenres, setApiGenres] = useState([]);
  const [hiddenGenres, setHiddenGenres] = useState(() => readHiddenGenres());
  const [reloadToken, setReloadToken] = useState(0);
  const [genreOpen, setGenreOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetchGenres({ signal: controller.signal })
      .then((data) => {
        if (!cancelled && Array.isArray(data?.genres)) setApiGenres(data.genres);
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        if (!isCatalogRequiredError(err)) console.error('Failed to load genres:', err);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [reloadToken]);

  useEffect(() => {
    const refresh = () => setHiddenGenres(readHiddenGenres());
    window.addEventListener('toonamora:genres-changed', refresh);
    window.addEventListener('toonamora:settings', refresh);
    return () => {
      window.removeEventListener('toonamora:genres-changed', refresh);
      window.removeEventListener('toonamora:settings', refresh);
    };
  }, []);

  const allGenres = useMemo(() => {
    const coversBySlug = new Map();
    for (const item of apiGenres) {
      if (item?.slug && item?.cover) {
        coversBySlug.set(String(item.slug).toLowerCase(), item.cover);
      }
    }

    const merged = [];
    const seen = new Set();
    for (const item of PRIMARY_GENRES) {
      const key = item.slug.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ ...item, cover: coversBySlug.get(key) || '' });
    }

    const extras = apiGenres
      .filter((item) => item && item.slug)
      .map((item) => ({
        slug: item.slug,
        label: item.name || prettySlug(item.slug),
        cover: item.cover || coversBySlug.get(String(item.slug).toLowerCase()) || '',
      }))
      .filter((item) => !seen.has(item.slug.toLowerCase()))
      .sort((a, b) => a.label.localeCompare(b.label, 'id'));

    for (const item of extras) {
      const key = item.slug.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
    return merged;
  }, [apiGenres]);

  const genreMatcher = useMemo(
    () => createGenreMatcher(hiddenGenres),
    [hiddenGenres],
  );
  const visibleGenres = useMemo(
    () => allGenres.filter((item) => !genreMatcher.isGenreHidden(item.slug, item.label)),
    [allGenres, genreMatcher],
  );

  const genreByKey = useMemo(
    () => new Map(allGenres.map((item) => [genreMatchKey(item.slug), item])),
    [allGenres],
  );
  const genreLabelFor = (slug) => {
    const match = genreByKey.get(genreMatchKey(slug));
    return match?.label || prettySlug(slug);
  };
  const blockedSelectedGenres = selectedGenres.filter((slug) => (
    genreMatcher.isGenreHidden(slug, genreLabelFor(slug))
  ));
  const blockedSelectedKeys = new Set(blockedSelectedGenres.map(genreMatchKey));
  const activeSelectedGenres = selectedGenres.filter((slug) => (
    !blockedSelectedKeys.has(genreMatchKey(slug))
  ));
  const blockedOnly = selectedGenres.length > 0 && activeSelectedGenres.length === 0;
  const blockedGenreNames = blockedSelectedGenres.map(genreLabelFor);
  const genreParam = activeSelectedGenres.join(',');
  const hiddenGenresKey = hiddenGenres.map(genreMatchKey).filter(Boolean).sort().join('|');
  const activeKey = `${tipe}|${genreParam}|${blockedOnly ? 'blocked' : 'open'}|${hiddenGenresKey}`;
  const activeGenreKeys = new Set(selectedGenres.map(genreMatchKey));
  const [genreQuery, setGenreQuery] = useState('');
  const [catalog, setCatalog] = useState({
    key: activeKey,
    page: 1,
    items: [],
    hasMore: !blockedOnly,
    loading: !blockedOnly,
    loadingMore: false,
    error: '',
  });
  const resultsRef = useRef(null);

  useEffect(() => {
    if (catalog.key === activeKey) return;
    setCatalog({
      key: activeKey,
      page: 1,
      items: [],
      hasMore: !blockedOnly,
      loading: !blockedOnly,
      loadingMore: false,
      error: '',
    });
  }, [activeKey, blockedOnly, catalog.key]);

  useEffect(() => {
    if (catalog.key !== activeKey) return undefined;

    if (blockedOnly) {
      setCatalog((current) => (
        current.key === activeKey
          ? {
              ...current,
              items: [],
              hasMore: false,
              loading: false,
              loadingMore: false,
              error: '',
            }
          : current
      ));
      return undefined;
    }

    const controller = new AbortController();
    let cancelled = false;

    setCatalog((current) => (
      current.key === activeKey
        ? {
            ...current,
            loading: current.page === 1,
            loadingMore: current.page > 1,
            error: '',
          }
        : current
    ));

    const params = new URLSearchParams();
    if (tipe) params.set('tipe', tipe);
    if (genreParam) params.set('genre', genreParam);
    if (!tipe && !genreParam) params.set('genre', DEFAULT_SHELF);
    params.set('page', String(catalog.page));

    fetch(`/api/pustaka?${params.toString()}`, { signal: controller.signal })
      .then((response) => readCatalogJson(response))
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.results) ? data.results : [];
        const hasMore = typeof data?.has_more === 'boolean' ? data.has_more : list.length > 0;
        setCatalog((current) => {
          if (current.key !== activeKey) return current;
          const items = current.page === 1 ? list : [...current.items, ...list];
          return {
            ...current,
            items,
            hasMore: hasMore && current.page < 40,
            loading: false,
            loadingMore: false,
            error: '',
          };
        });
      })
      .catch((error) => {
        if (cancelled || isAbortError(error)) return;
        setCatalog((current) => (
          current.key === activeKey
            ? {
                ...current,
                loading: false,
                loadingMore: false,
                error: catalogErrorText(error, 'Katalog tidak dapat dimuat.'),
              }
            : current
        ));
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [activeKey, blockedOnly, catalog.key, catalog.page, genreParam, reloadToken, tipe]);

  const applyFilters = (nextType, nextGenres) => {
    const params = new URLSearchParams();
    if (nextType) params.set('tipe', nextType);
    const list = Array.isArray(nextGenres) ? nextGenres : [];
    if (list.length > 0) params.set('genre', list.join(','));
    const search = params.toString().replace(/%2C/gi, ',');
    navigate({ pathname: '/pustaka', search: search ? `?${search}` : '' });
  };

  const toggleGenre = (slug) => {
    const key = genreMatchKey(slug);
    const exists = activeGenreKeys.has(key);
    if (exists) {
      setPinnedGenreKeys((current) => (
        current.includes(key) ? current.filter((item) => item !== key) : current
      ));
    }
    const next = exists
      ? selectedGenres.filter((item) => genreMatchKey(item) !== key)
      : [...selectedGenres, slug];
    applyFilters(tipe, next);
  };

  const pinSelectedGenres = () => {
    setPinnedGenreKeys(selectedGenres.map(genreMatchKey).filter(Boolean));
  };

  const openGenrePanel = () => {
    if (!genreOpen) pinSelectedGenres();
    setGenreOpen(true);
  };

  const closeGenrePanel = () => {
    setGenreOpen(false);
    setGenreQuery('');
    setPinnedGenreKeys([]);
  };

  const showResults = () => {
    pinSelectedGenres();
    setGenreOpen(false);
    setGenreQuery('');
    if (window.matchMedia('(max-width: 899px)').matches) {
      window.requestAnimationFrame(() => {
        resultsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  };

  const resetGenreFilter = () => {
    setGenreQuery('');
    setPinnedGenreKeys([]);
    if (selectedGenres.length > 0) applyFilters(tipe, []);
  };

  const resetFilters = () => {
    setGenreOpen(false);
    setGenreQuery('');
    setPinnedGenreKeys([]);
    if (tipe || selectedGenres.length > 0) applyFilters('', []);
  };

  const toggleGenrePanel = () => {
    if (genreOpen) {
      closeGenrePanel();
    } else {
      openGenrePanel();
    }
  };

  const loadMore = () => {
    setCatalog((current) => (
      current.key === activeKey && current.hasMore && !current.loadingMore
        ? { ...current, page: current.page + 1 }
        : current
    ));
  };

  const retry = () => setReloadToken((token) => token + 1);

  const activeGenreLabels = activeSelectedGenres.map(genreLabelFor);
  const activeGenreName = blockedOnly
    ? 'Genre dinonaktifkan'
    : activeGenreLabels.join(' + ');
  const typeName = TYPE_LABEL[tipe] || '';
  const hasFilter = Boolean(tipe || selectedGenres.length > 0);
  const resultTitle = blockedOnly
    ? 'Genre dinonaktifkan'
    : activeGenreName && typeName
      ? `${typeName} · ${activeGenreName}`
      : activeGenreName
        ? activeGenreName
        : typeName
          ? `Katalog ${typeName}`
          : 'Katalog terbaru';
  const resultKicker = hasFilter ? 'Hasil saringan' : 'Seluruh rak';
  const normalizedGenreQuery = genreQuery.trim().toLowerCase();
  const matchesGenreQuery = (item) => (
    !normalizedGenreQuery
    || item.label.toLowerCase().includes(normalizedGenreQuery)
    || item.slug.toLowerCase().includes(normalizedGenreQuery)
  );
  const baseGenres = visibleGenres.map((item, index) => ({ ...item, no: index + 1 }));
  const pinnedKeySet = new Set(pinnedGenreKeys);
  const orderedGenres = pinnedGenreKeys.length > 0
    ? [
        ...pinnedGenreKeys
          .map((key) => baseGenres.find((item) => genreMatchKey(item.slug) === key))
          .filter(Boolean),
        ...baseGenres.filter((item) => !pinnedKeySet.has(genreMatchKey(item.slug))),
      ]
    : baseGenres;
  const listedGenres = orderedGenres.filter(matchesGenreQuery);
  const blockedQueryMatches = normalizedGenreQuery
    ? allGenres.filter((item) => (
        matchesGenreQuery(item)
        && genreMatcher.isGenreHidden(item.slug, item.label)
      ))
    : [];
  const loadedCount = catalog.items.length;
  const showFirstLoading = catalog.loading && loadedCount === 0;

  return (
    <main className="pustaka-main">
      <h1 className="pustaka-sr-only">{tipe ? `Pustaka ${TYPE_LABEL[tipe]}` : 'Pustaka'}</h1>

      <div className="pustaka-toolbar">
        <div className="pustaka-types" role="group" aria-label="Jenis komik">
          {TYPES.map((type) => (
            <button
              key={type.value || 'semua'}
              type="button"
              className="pustaka-type"
              aria-pressed={tipe === type.value}
              onClick={() => applyFilters(type.value, selectedGenres)}
            >
              {type.label}
            </button>
          ))}
        </div>
        {hasFilter && (
          <button type="button" className="pustaka-reset" onClick={resetFilters}>
            Atur ulang
          </button>
        )}
      </div>

      <div className="pustaka-layout">
        <aside
          className={`pustaka-index${genreOpen ? ' is-open' : ''}${normalizedGenreQuery ? ' has-query' : ''}`}
          aria-label="Genre"
        >
          <div className="pustaka-index-head">
            <p className="kicker">Genre</p>
            <button
              type="button"
              className="pustaka-index-reset"
              onClick={resetGenreFilter}
              disabled={selectedGenres.length === 0}
            >
              Semua
            </button>
          </div>

          <button
            type="button"
            className="pustaka-index-toggle"
            aria-expanded={genreOpen}
            aria-controls="pustaka-genre-list"
            onClick={toggleGenrePanel}
          >
            <span title={activeGenreName || undefined}>{activeGenreName || 'Pilih genre'}</span>
            <ChevronDown aria-hidden="true" />
          </button>

          <div className="pustaka-genre-search">
            <Search className="pustaka-genre-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="pustaka-genre-search-input"
              value={genreQuery}
              placeholder="Cari genre…"
              aria-label="Cari genre"
              onChange={(event) => setGenreQuery(event.target.value)}
              onFocus={openGenrePanel}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setGenreQuery('');
                }
              }}
            />
            {genreQuery && (
              <button
                type="button"
                className="pustaka-genre-search-clear"
                aria-label="Hapus pencarian genre"
                onClick={() => setGenreQuery('')}
              >
                <X aria-hidden="true" />
              </button>
            )}
          </div>

          <div className="pustaka-genre-actions" role="group" aria-label="Aksi filter genre">
            <button
              type="button"
              className="pustaka-genre-reset"
              onClick={resetGenreFilter}
            >
              Atur Ulang
            </button>
            <button
              type="button"
              className="pustaka-genre-apply"
              onClick={showResults}
            >
              Terapkan
            </button>
          </div>

          <ul id="pustaka-genre-list" className="pustaka-genre-list">
            {listedGenres.map((item) => {
              const slug = item.slug;
              const isActive = activeGenreKeys.has(genreMatchKey(slug));
              return (
                <li key={slug}>
                  <GenreCard
                    name={item.label}
                    cover={item.cover}
                    index={item.no}
                    pressed={isActive}
                    onClick={() => toggleGenre(slug)}
                  />
                </li>
              );
            })}
          </ul>

          {blockedQueryMatches.length > 0 && (
            <p className="pustaka-genre-none pustaka-genre-blocked" role="status">
              {blockedQueryMatches.map((item) => `“${item.label}”`).join(', ')}
              {' '}dinonaktifkan di Pengaturan.{' '}
              <Link to="/pengaturan?section=konten">Buka Pengaturan</Link>
            </p>
          )}

          {listedGenres.length === 0 && blockedQueryMatches.length === 0 && (
            <p className="pustaka-genre-none" role="status">
              Tidak ada genre yang cocok dengan “{genreQuery.trim()}”.
            </p>
          )}
        </aside>

        <section
          className="pustaka-results"
          ref={resultsRef}
          aria-busy={catalog.loading || catalog.loadingMore}
          aria-labelledby="pustaka-results-title"
        >
          <div className="pustaka-result-head">
            <div>
              <p className="kicker">{resultKicker}</p>
              <h2 id="pustaka-results-title">{resultTitle}</h2>
            </div>
            <span className="section-count" aria-live="polite">
              {catalog.loading && loadedCount === 0 ? 'Memuat…' : `${loadedCount} judul`}
            </span>
          </div>

          {showFirstLoading && <CatalogSkeleton />}

          {blockedOnly && (
            <div className="pustaka-state" role="status">
              <p className="kicker">Filter Pengaturan</p>
              <h3>
                {blockedGenreNames.length === 1
                  ? `Genre ${blockedGenreNames[0]} dinonaktifkan.`
                  : 'Genre yang dipilih dinonaktifkan.'}
              </h3>
              <p>
                Genre ini disembunyikan oleh filter di Pengaturan, jadi judulnya
                tidak bisa ditampilkan di sini. Aktifkan lagi genrenya kalau ingin
                menjelajah.
              </p>
              <Link to="/pengaturan?section=konten" className="btn-text">
                Buka Pengaturan
              </Link>
            </div>
          )}

          {!blockedOnly && blockedGenreNames.length > 0 && (
            <div className="pustaka-inline-notice" role="status">
              <span>
                {blockedGenreNames.join(', ')} dinonaktifkan di Pengaturan dan
                tidak disertakan.
              </span>
              <Link to="/pengaturan?section=konten" className="pustaka-retry">
                Atur filter
              </Link>
            </div>
          )}

          {!showFirstLoading && loadedCount > 0 && (
            <div className="pustaka-grid">
              {catalog.items.map((manga, index) => (
                <MangaCard key={`${manga.slug || 'judul'}-${index}`} manga={manga} />
              ))}
            </div>
          )}

          {catalog.error && loadedCount === 0 && (
            <div className="pustaka-state" role="alert">
              <p className="kicker">Katalog terputus</p>
              <h3>Daftar judul gagal dimuat.</h3>
              <p>Periksa koneksi, lalu coba muat ulang katalog ini.</p>
              <button type="button" className="btn-text" onClick={retry}>
                Coba lagi
              </button>
            </div>
          )}

          {!blockedOnly && !catalog.loading && !catalog.error && loadedCount === 0 && (
            <div className="pustaka-state" role="status">
              <p className="kicker">Nol judul</p>
              <h3>Belum ada judul untuk saringan ini.</h3>
              <p>
                {activeSelectedGenres.length > 1
                  ? 'Tidak ada judul yang punya semua genre yang dipilih. Lepas salah satu saringan, atau mulai lagi dari seluruh katalog.'
                  : 'Lepas salah satu saringan, atau mulai lagi dari seluruh katalog.'}
              </p>
              <button type="button" className="btn-text" onClick={resetFilters}>
                Buka seluruh katalog
              </button>
            </div>
          )}

          {catalog.error && loadedCount > 0 && (
            <div className="pustaka-inline-error" role="alert">
              <span>Judul berikutnya gagal dimuat.</span>
              <button type="button" className="pustaka-retry" onClick={retry}>
                Coba lagi
              </button>
            </div>
          )}

          {catalog.hasMore && !catalog.loading && !catalog.error && loadedCount > 0 && (
            <div className="pustaka-more">
              <button
                type="button"
                className="btn-text"
                onClick={loadMore}
                disabled={catalog.loadingMore}
              >
                {catalog.loadingMore ? (
                  <>
                    <Loader2 aria-hidden="true" /> Memuat judul…
                  </>
                ) : (
                  'Muat judul berikutnya'
                )}
              </button>
            </div>
          )}

          {!catalog.hasMore && loadedCount > 0 && !catalog.error && (
            <p className="pustaka-end">Akhir daftar · {loadedCount} judul</p>
          )}
        </section>
      </div>
    </main>
  );
}
