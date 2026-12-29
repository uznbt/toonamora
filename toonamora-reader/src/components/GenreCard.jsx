import { Link } from 'react-router-dom';
import { coverUrl, proxyImageSrcSet, proxyImageVariant } from '../lib/covers';

const GENRE_ART_WIDTHS = [160, 240, 320, 480];
const GENRE_ART_SIZES = '(min-width: 768px) 240px, 50vw';

export default function GenreCard({
  to,
  name,
  cover = '',
  index,
  count = '',
  onClick,
  pressed,
  title,
  loading = 'lazy',
  variant = 'art',
}) {
  const number = index != null ? String(index).padStart(2, '0') : '';
  const cardClass = variant === 'tile' ? 'genre-card genre-card--tile' : 'genre-card';
  const artSrc = coverUrl(cover);
  const artSrcSet = proxyImageSrcSet(artSrc, GENRE_ART_WIDTHS);
  const content = (
    <>
      {cover && (
        <img
          className="genre-card-art"
          src={proxyImageVariant(artSrc, 320)}
          srcSet={artSrcSet}
          sizes={artSrcSet ? GENRE_ART_SIZES : undefined}
          alt=""
          width="360"
          height="200"
          loading={loading}
          decoding="async"
          aria-hidden="true"
          onError={(event) => {
            event.currentTarget.style.display = 'none';
          }}
        />
      )}
      {number && (
        <span className="genre-card-no" aria-hidden="true">{number}</span>
      )}
      <span className="genre-card-name">{name}</span>
      {count ? <span className="genre-card-count">{count}</span> : null}
    </>
  );

  if (to) {
    return (
      <Link
        to={to}
        className={cardClass}
        title={title}
        onClick={onClick}
      >
        {content}
      </Link>
    );
  }

  return (
    <button
      type="button"
      className={cardClass}
      aria-pressed={Boolean(pressed)}
      onClick={onClick}
      title={title}
    >
      {content}
    </button>
  );
}
