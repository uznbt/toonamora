import { Link } from 'react-router-dom';
import { coverUrl } from '../lib/covers';
import './GenreCard.css';

export default function GenreCard({
  to,
  name,
  cover = '',
  index,
  count = '',
  onClick,
  pressed,
  title,
  ariaLabel,
  loading = 'lazy',
  variant = 'art',
}) {
  const number = index != null ? String(index).padStart(2, '0') : '';
  const cardClass = variant === 'tile' ? 'genre-card genre-card--tile' : 'genre-card';
  const content = (
    <>
      {cover && (
        <img
          className="genre-card-art"
          src={coverUrl(cover)}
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
        aria-label={ariaLabel}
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
      aria-label={ariaLabel}
    >
      {content}
    </button>
  );
}
