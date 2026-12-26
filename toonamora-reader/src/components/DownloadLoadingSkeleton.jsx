export default function DownloadLoadingSkeleton() {
  return (
    <main className="dl-page-loading" aria-busy="true">
      <span className="sr-only">Memuat halaman unduhan</span>
      <div aria-hidden="true">
        <div className="dl-page-loading-hero">
          <div className="dl-page-loading-copy">
            <span className="skeleton-shimmer dl-page-loading-kicker" />
            <span className="skeleton-shimmer dl-page-loading-title" />
            <span className="skeleton-shimmer dl-page-loading-title is-short" />
            <span className="skeleton-shimmer dl-page-loading-lede" />
            <span className="skeleton-shimmer dl-page-loading-lede is-short" />
            <div className="dl-page-loading-actions">
              <span className="skeleton-shimmer dl-page-loading-btn" />
              <span className="skeleton-shimmer dl-page-loading-btn is-secondary" />
            </div>
          </div>
          <div className="skeleton-shimmer dl-page-loading-visual" />
        </div>

        <div className="dl-page-loading-stats">
          {[0, 1, 2, 3].map((item) => (
            <div className="dl-page-loading-stat" key={item}>
              <span className="skeleton-shimmer dl-page-loading-stat-value" />
              <span className="skeleton-shimmer dl-page-loading-stat-label" />
            </div>
          ))}
        </div>

        <div className="dl-page-loading-section">
          <span className="skeleton-shimmer dl-page-loading-heading" />
          <span className="skeleton-shimmer dl-page-loading-sub" />
          <div className="dl-page-loading-cards">
            {[0, 1].map((card) => (
              <div className="dl-page-loading-card" key={card}>
                <div className="dl-page-loading-card-head">
                  <span className="skeleton-shimmer dl-page-loading-icon" />
                  <span className="skeleton-shimmer dl-page-loading-card-title" />
                </div>
                {[0, 1, 2, 3].map((row) => (
                  <div className="dl-page-loading-row" key={row}>
                    <span className="skeleton-shimmer dl-page-loading-row-label" />
                    <span className="skeleton-shimmer dl-page-loading-row-pill" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
