import '../pages/MangaDetail.css';

// Kerangka halaman detail yang dipakai bersama oleh fallback rute lazy dan
// state loading MangaDetail, supaya refresh tidak sempat menampilkan kerangka
// beranda lebih dulu.
export default function MangaDetailSkeleton() {
  return (
    <main className="detail-main" aria-busy="true">
      <span className="sr-only">Memuat detail judul</span>
      <div className="detail-topbar">
        <div className="skeleton-shimmer h-9 w-9" />
        <div className="skeleton-shimmer hidden h-3 w-32 sm:block" />
      </div>
      <div className="detail-hero">
        <div className="detail-aside">
          <div className="detail-cover skeleton-shimmer" />
          <div className="detail-actions">
            <div className="skeleton-shimmer h-10 w-full" />
            <div className="skeleton-shimmer h-10 w-full" />
          </div>
        </div>
        <div className="detail-content">
          <div className="skeleton-shimmer h-2.5 w-24" />
          <div className="skeleton-shimmer mt-4 h-12 w-4/5" />
          <div className="skeleton-shimmer mt-3 h-12 w-3/5" />
          <div className="mt-5 flex gap-2">
            <div className="skeleton-shimmer h-5 w-16" />
            <div className="skeleton-shimmer h-5 w-20" />
            <div className="skeleton-shimmer h-5 w-14" />
          </div>
          <div className="skeleton-shimmer mt-7 h-3 w-full" />
          <div className="skeleton-shimmer mt-2 h-3 w-11/12" />
          <div className="skeleton-shimmer mt-2 h-3 w-9/12" />
          <div className="detail-meta mt-7">
            {[...Array(4)].map((_, i) => (
              <div key={i} className="detail-meta-item">
                <div className="skeleton-shimmer h-2 w-14" />
                <div className="skeleton-shimmer mt-2 h-3 w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
      <div className="detail-section detail-chapter-panel">
        <div className="skeleton-shimmer h-6 w-40" />
        <div className="chapter-grid mt-5">
          {[...Array(8)].map((_, i) => (
            <div key={i} className="skeleton-shimmer h-14" />
          ))}
        </div>
      </div>
    </main>
  );
}
