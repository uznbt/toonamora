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
}) {
  const number = index != null ? String(index).padStart(2, '0') : '';
  const content = (
    <>
      {cover && (
        <img
          className="genre-card-art"
          src={coverUrl(cover)}
          alt=""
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
        className="genre-card"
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
      className="genre-card"
      aria-pressed={Boolean(pressed)}
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
    >
      {content}
    </button>
  );
}
