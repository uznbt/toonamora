import { useState, useEffect } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import MangaCard from '../components/MangaCard';
import LibraryTile from '../components/LibraryTile';
import ReadingQueuePanel from '../components/ReadingQueuePanel';
import { removeHistoryItem } from '../lib/history';
import { useReadingQueue } from '../lib/readingQueue';
import {
  collectionTabFromParams,
  readStoredCollectionTab,
  rememberCollectionTab,
  resolveCollectionTab,
} from '../lib/collectionTab';
import { readCurrentProfileSignature, readRecommendationCache } from '../lib/recommendations';
import { readHomeCache } from '../lib/homeCache';
import { createCatalogFilter } from '../lib/genreFilters';
import { fetchHome, isAbortError } from '../lib/catalogApi';
import { mangaDetailHref, mangaReaderPath } from '../lib/format';
import './Bookmark.css';

export default function Bookmark() {
  const location = useLocation();
  if (window.innerWidth < 768) {
    const params = new URLSearchParams(location.search);
    params.set('mobile_view', 'bookmark');
    return <Navigate to={`/?${params.toString()}`} replace />;
  }
  return <BookmarkDesktop />;
}

function BookmarkDesktop() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [bookmarks, setBookmarks] = useState([]);
  const [history, setHistory] = useState([]);
  const [recommendations, setRecommendations] = useState(null);
  const readingQueue = useReadingQueue();

  useEffect(() => {
    let cancelled = false;
    let fallbackController = null;
    let fallbackRequestId = 0;
    const readStoredList = (key) => {
      try {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(parsed) ? parsed : [];
      } catch {
        return [];
      }
    };
    const refreshLists = () => {
      const savedBookmarks = readStoredList('toonamora_bookmarks');
      setBookmarks([...savedBookmarks].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)));
      setHistory(readStoredList('toonamora_history'));
    };

    const refreshRecommendations = () => {
      fallbackController?.abort();
      fallbackController = null;
      const requestId = ++fallbackRequestId;
      const { isAllowed } = createCatalogFilter();
      const cachedRecs = readRecommendationCache(readCurrentProfileSignature());
      if (cachedRecs?.data?.list?.length) {
        setRecommendations({
          ...cachedRecs.data,
          list: cachedRecs.data.list.filter(isAllowed),
        });
        return;
      }
      setRecommendations(null);

      const processFallback = (data) => {
        if (cancelled || requestId !== fallbackRequestId || !data?.sections) return;

        const rankSection = data.sections.find(s => s.isRanking);
        if (rankSection && rankSection.mingguan) {
          setRecommendations({ list: rankSection.mingguan.filter(isAllowed) });
        } else {
          const firstSection = data.sections.find(s => s.mangas && s.mangas.length > 0);
          if (firstSection) setRecommendations({ list: firstSection.mangas.filter(isAllowed) });
        }
      };

      const cachedSections = readHomeCache();
      if (cachedSections) {
        processFallback({ sections: cachedSections });
        return;
      }
      fallbackController = new AbortController();
      fetchHome({ signal: fallbackController.signal })
        .then(data => processFallback(data))
        .catch(err => {
          if (!cancelled && requestId === fallbackRequestId && !isAbortError(err)) {
            console.error(err);
          }
        });
    };

    const refreshAll = () => {
      refreshLists();
      refreshRecommendations();
    };

    refreshAll();
    window.addEventListener('toonamora:bookmarks', refreshAll);
    window.addEventListener('toonamora:history', refreshAll);
    window.addEventListener('toonamora:genres-changed', refreshRecommendations);
    window.addEventListener('toonamora:settings', refreshRecommendations);
    window.addEventListener('storage', refreshRecommendations);

    return () => {
      cancelled = true;
      fallbackRequestId += 1;
      fallbackController?.abort();
      window.removeEventListener('toonamora:bookmarks', refreshAll);
      window.removeEventListener('toonamora:history', refreshAll);
      window.removeEventListener('toonamora:genres-changed', refreshRecommendations);
      window.removeEventListener('toonamora:settings', refreshRecommendations);
      window.removeEventListener('storage', refreshRecommendations);
    };
  }, []);

  const orderedHistory = [...history].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const continueList = orderedHistory.filter(item => (item.progress || 0) < 100);
  const explicitTab = collectionTabFromParams(searchParams);
  const tab = resolveCollectionTab({
    explicit: explicitTab,
    stored: readStoredCollectionTab(),
    hasContinue: continueList.length > 0,
    hasHistory: orderedHistory.length > 0,
    hasQueue: readingQueue.count > 0,
    hasBookmarks: bookmarks.length > 0,
  });
  const setTab = (next) => {
    rememberCollectionTab(next);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.set('tab', next);
    setSearchParams(nextParams, { replace: true });
  };
  const list = tab === 'antrean'
    ? []
    : tab === 'histori'
      ? orderedHistory
      : tab === 'lanjut'
        ? continueList
        : [...bookmarks].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  const heading = tab === 'antrean'
    ? 'Antrean Membaca'
    : tab === 'bookmark' ? 'Koleksi' : tab === 'histori' ? 'Riwayat Membaca' : 'Lanjutkan Membaca';
  const canRemove = tab === 'histori' || tab === 'lanjut';

  const targetFor = (item) => {
    if (tab === 'bookmark') return mangaDetailHref(item, { includeSource: true });
    if (item.chapterUrl) return mangaReaderPath(item, item.chapterUrl);
    const historyItem = history.find(h => h.slug === item.slug);
    if (historyItem?.chapterUrl) return mangaReaderPath(historyItem, historyItem.chapterUrl);
    if (item.latestChapterUrl) return mangaReaderPath(item, item.latestChapterUrl);
    return mangaDetailHref(item, { includeSource: true });
  };

  return (
    <main className="bookmark-main">
      <h1 className="sr-only">{heading}</h1>

      <div className="mb-6">
        <div className="segmented" role="group" aria-label="Filter koleksi">
          <button type="button" aria-pressed={tab === 'lanjut'} onClick={() => setTab('lanjut')}>
            Lanjutkan
          </button>
          <button type="button" aria-pressed={tab === 'histori'} onClick={() => setTab('histori')}>
            Riwayat
          </button>
          <button type="button" aria-pressed={tab === 'antrean'} onClick={() => setTab('antrean')}>
            Antrean
          </button>
          <button type="button" aria-pressed={tab === 'bookmark'} onClick={() => setTab('bookmark')}>
            Bookmark
          </button>
        </div>
      </div>

      {tab === 'antrean' ? (
        <ReadingQueuePanel />
      ) : list.length === 0 && tab === 'bookmark' ? (
        <section className="bookmark-empty" aria-label="Bookmark kosong">
          <div className={`library-empty ${recommendations?.list?.length > 0 ? 'has-recs' : ''}`} role="status">
            <p>Belum ada bookmark</p>
          </div>

          {recommendations?.list?.length > 0 && (
            <div className="bookmark-recs">
              <div className="section-head">
                <div>
                  <p className="kicker">Mulai dari sini</p>
                  <h2>Pilihan untukmu</h2>
                </div>
                <Link to="/pustaka" className="section-link">Buka pustaka</Link>
              </div>
              <div className="manga-grid">
                {recommendations.list.slice(0, 5).map((rec, idx) => (
                  <MangaCard key={`rec-book-${idx}`} manga={rec} showDescription={false} />
                ))}
              </div>
            </div>
          )}
        </section>
      ) : list.length === 0 ? (
        <section className="bookmark-empty" aria-label={tab === 'histori' ? 'Riwayat kosong' : 'Lanjutkan kosong'}>
          <div className="library-empty" role="status">
            <p>{tab === 'histori' ? 'Belum ada riwayat' : 'Tidak ada yang perlu dilanjutkan'}</p>
          </div>
        </section>
      ) : (
        <div className="manga-grid">
          {list.map((item, idx) => (
            <LibraryTile
              key={`lib-${tab}-${item.slug}-${idx}`}
              manga={item}
              to={targetFor(item)}
              progress={tab !== 'bookmark' && item.chapterUrl ? item.progress || 0 : null}
              description={tab !== 'bookmark' && item.latestChapterName && !item.chapterUrl ? `Buka: ${item.latestChapterName}` : undefined}
              onRemove={canRemove ? () => removeHistoryItem(item.slug) : undefined}
              removeLabel={tab === 'lanjut'
                ? `Hapus ${item.title || 'judul ini'} dari Lanjutkan`
                : `Hapus ${item.title || 'judul ini'} dari Riwayat`}
            />
          ))}
        </div>
      )}
    </main>
  );
}
