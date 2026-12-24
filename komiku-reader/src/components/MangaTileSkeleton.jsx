const TILE_LINES = {
  rail: [
    'skeleton-shimmer h-3 w-11/12',
    'skeleton-shimmer mt-1.5 h-2.5 w-6/12',
  ],
  grid: [
    'skeleton-shimmer h-3 w-11/12',
    'skeleton-shimmer mt-1.5 h-2.5 w-8/12',
  ],
  compact: [
    'skeleton-shimmer h-3 w-10/12',
    'skeleton-shimmer mt-1.5 h-3 w-6/12',
  ],
  minimal: [
    'skeleton-shimmer h-3 w-10/12',
  ],
  search: [
    'skeleton-shimmer h-3 w-full',
    'skeleton-shimmer mt-1.5 h-3 w-8/12',
    'skeleton-shimmer mt-3 h-4 w-full',
  ],
};

export default function MangaTileSkeleton({
  variant = 'rail',
  ariaHidden = true,
  className = '',
}) {
  const rootClass = className ? ` ${className}` : '';
  const hidden = ariaHidden ? true : undefined;

  if (variant === 'page') {
    return (
      <div className={`page-skeleton-card${rootClass}`} aria-hidden={hidden}>
        <div className="page-skeleton-cover skeleton-shimmer" />
        <span className="skeleton-shimmer" />
        <span className="skeleton-shimmer" />
      </div>
    );
  }

  if (variant === 'pustaka') {
    return (
      <div className={`pustaka-skeleton-tile${rootClass}`} aria-hidden={hidden}>
        <span className="skeleton-shimmer" />
        <span className="skeleton-shimmer" />
        <span className="skeleton-shimmer" />
      </div>
    );
  }

  const lines = TILE_LINES[variant] || TILE_LINES.rail;
  return (
    <div className={`manga-tile${rootClass}`} aria-hidden={hidden}>
      <div className="manga-tile-cover skeleton-shimmer" />
      <div className="manga-tile-body">
        {lines.map((lineClass) => (
          <div key={lineClass} className={lineClass} />
        ))}
      </div>
    </div>
  );
}
