import MangaTileSkeleton from './MangaTileSkeleton';

// Kerangka rute Koleksi desktop, juga dipakai saat tujuan redirect mobile
// sedang memuat shell Beranda.
export default function BookmarkLoadingSkeleton() {
  return (
    <main className="bookmark-main bookmark-loading" aria-busy="true">
      <span className="sr-only">Memuat koleksi</span>

      <div className="mb-6" aria-hidden="true">
        <div className="segmented bookmark-segmented-skeleton">
          {Array.from({ length: 4 }, (_, index) => (
            <span key={index} className="skeleton-shimmer" />
          ))}
        </div>
      </div>

      <div className="manga-grid" aria-hidden="true">
        {Array.from({ length: 12 }, (_, index) => (
          <MangaTileSkeleton key={index} variant="grid" />
        ))}
      </div>
    </main>
  );
}
