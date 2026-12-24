export default function GenreCardSkeleton({
  ariaHidden = true,
  className = '',
}) {
  return (
    <div
      className={`genre-card genre-card--tile genre-card--skeleton${className ? ` ${className}` : ''}`}
      aria-hidden={ariaHidden ? true : undefined}
    >
      <div className="h-3 w-20 rounded skeleton-shimmer" />
      <div className="h-2.5 w-8 rounded skeleton-shimmer" />
    </div>
  );
}
