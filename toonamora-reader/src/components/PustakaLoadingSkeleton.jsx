import MangaTileSkeleton from './MangaTileSkeleton';

// Kerangka rute Pustaka yang dipakai fallback lazy per-pane mobile dan desktop.
// Strukturnya mengikuti halaman Pustaka: toolbar jenis, indeks genre, grid tile.
export default function PustakaLoadingSkeleton() {
  return (
    <main className="pustaka-main" aria-busy="true">
      <span className="pustaka-sr-only">Memuat Pustaka</span>

      <div className="pustaka-toolbar" aria-hidden="true">
        <div className="pustaka-types">
          {Array.from({ length: 4 }, (_, index) => (
            <span
              key={index}
              className="pustaka-type pustaka-loading-type skeleton-shimmer"
            />
          ))}
        </div>
      </div>

      <div className="pustaka-layout" aria-hidden="true">
        <aside className="pustaka-index pustaka-loading-index">
          <div className="pustaka-index-toggle">
            <span className="pustaka-loading-line is-toggle skeleton-shimmer" />
            <span className="pustaka-loading-chevron skeleton-shimmer" />
          </div>

          <div className="pustaka-genre-search">
            <span className="pustaka-loading-line is-search skeleton-shimmer" />
          </div>

          <div className="pustaka-genre-actions pustaka-loading-actions">
            <span className="pustaka-loading-action skeleton-shimmer" />
            <span className="pustaka-loading-action skeleton-shimmer" />
          </div>

          <div className="pustaka-loading-list">
            {Array.from({ length: 10 }, (_, index) => (
              <div key={index} className="pustaka-loading-row">
                <span className="pustaka-loading-row-no skeleton-shimmer" />
                <span className="pustaka-loading-row-name skeleton-shimmer" />
              </div>
            ))}
          </div>
        </aside>

        <section className="pustaka-results">
          <div className="pustaka-skeleton">
            {Array.from({ length: 8 }, (_, index) => (
              <MangaTileSkeleton key={index} variant="pustaka" ariaHidden={false} />
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
