import MangaTileSkeleton from './MangaTileSkeleton';
import GenreCardSkeleton from './GenreCardSkeleton';

function RailSkeleton({ variant, count = 6 }) {
  return (
    <div className="manga-rail">
      {Array.from({ length: count }, (_, index) => (
        <MangaTileSkeleton key={index} variant={variant} />
      ))}
    </div>
  );
}

// Kerangka rute Cari yang dipakai bersama fallback lazy dan boot shell SEO.
export default function SearchLoadingSkeleton({ hasQuery = false }) {
  return (
    <main className="search-main" aria-busy="true">
      <span className="sr-only">
        {hasQuery ? 'Memuat hasil pencarian' : 'Memuat halaman pencarian'}
      </span>

      <div className="search-page-form mb-8" aria-hidden="true">
        <div className="search-line search-line-skeleton">
          <span className="skeleton-shimmer" />
          <span className="skeleton-shimmer" />
        </div>
      </div>

      {hasQuery ? (
        <div className="mb-12" aria-hidden="true">
          <div className="section-head">
            <div>
              <div className="skeleton-shimmer h-3 w-24 rounded" />
              <div className="skeleton-shimmer mt-2 h-7 w-48 rounded" />
            </div>
            <div className="skeleton-shimmer h-4 w-20 rounded" />
          </div>
          <div className="manga-grid">
            {Array.from({ length: 9 }, (_, index) => (
              <MangaTileSkeleton key={index} variant="search" />
            ))}
          </div>
        </div>
      ) : (
        <div className="mb-12 space-y-6" aria-hidden="true">
          <div className="mb-2">
            <div className="section-head">
              <div className="skeleton-shimmer route-skeleton-heading" />
              <div className="skeleton-shimmer route-skeleton-meta" />
            </div>
            <RailSkeleton variant="compact" />
          </div>

          <div className="mb-2">
            <div className="section-head">
              <div className="skeleton-shimmer route-skeleton-heading is-short" />
            </div>
            <div className="genre-index">
              {Array.from({ length: 8 }, (_, index) => (
                <GenreCardSkeleton key={index} />
              ))}
            </div>
          </div>

          {[0, 1].map((sectionIndex) => (
            <div key={sectionIndex}>
              <div className="section-head">
                <div className="skeleton-shimmer route-skeleton-heading is-mid" />
                <div className="skeleton-shimmer route-skeleton-meta is-short" />
              </div>
              <RailSkeleton variant="minimal" />
            </div>
          ))}
        </div>
      )}
    </main>
  );
}
