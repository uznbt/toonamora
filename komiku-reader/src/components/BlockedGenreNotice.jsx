import { Link } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, Info, Settings } from 'lucide-react';
import BackIcon from './BackIcon';
import Wordmark from './Wordmark';
import { revealGenres } from '../lib/genreFilters';
import './BlockedGenreNotice.css';

function padCount(value) {
  return String(value).padStart(2, '0');
}

export default function BlockedGenreNotice({
  genres = [],
  title = '',
  backTo = '/',
  backLabel = 'Kembali ke beranda',
  onBack = null,
  standalone = false,
}) {
  const names = [...new Set(
    (Array.isArray(genres) ? genres : [])
      .map((genre) => String(genre || '').trim())
      .filter(Boolean),
  )];
  const count = names.length;
  const layoutClass = count >= 5 ? 'is-dense' : count >= 3 ? 'is-multi' : 'is-single';

  const handleShow = () => {
    revealGenres(names);
    window.dispatchEvent(new Event('toonamora:settings'));
    window.location.reload();
  };

  const backControl = typeof onBack === 'function' ? (
    <button type="button" onClick={onBack} className="blocked-back">
      <BackIcon /> {backLabel}
    </button>
  ) : (
    <Link to={backTo} className="blocked-back">
      <BackIcon /> {backLabel}
    </Link>
  );

  return (
    <main className={`blocked-genre-page${standalone ? ' is-standalone' : ''}`}>
      {standalone && (
        <header className="blocked-standalone-bar">
          <Link to="/" className="brand blocked-brand" aria-label="ToonAmora, ke beranda">
            <span className="brand-name"><Wordmark /></span>
          </Link>
          <span className="blocked-standalone-tag">Pustaka / Filter genre</span>
        </header>
      )}

      <div className="blocked-layout">
        <aside className={`blocked-poster ${layoutClass}`} aria-label="Genre yang sedang disembunyikan">
          <span className="blocked-poster-spine" aria-hidden="true">ToonAmora · Filter genre</span>

          <div className="blocked-poster-head" aria-hidden="true">
            <span className="blocked-poster-label">Daftar genre</span>
            <span className="blocked-poster-count">
              {padCount(count)}
              <small>genre</small>
            </span>
          </div>

          <ul className="blocked-poster-list">
            {names.map((name, index) => (
              <li key={name} className="blocked-poster-item">
                <span className="blocked-poster-index" aria-hidden="true">{padCount(index + 1)}</span>
                <span className="blocked-poster-name">{name}</span>
                <EyeOff className="blocked-poster-eye" aria-hidden="true" />
              </li>
            ))}
          </ul>

          <div className="blocked-poster-foot" aria-hidden="true">
            <span>Disembunyikan filter</span>
            <span className="blocked-poster-stamp">Tersegel</span>
          </div>
        </aside>

        <div className="blocked-head">
          <p className="blocked-kicker">
            <span className="blocked-kicker-mark" aria-hidden="true" />
            Filter genre <span aria-hidden="true">/</span> Akses ditahan
          </p>
          <h1 className="blocked-title">
            <span>Genre</span>{' '}
            <span className="blocked-title-accent">terblokir</span>
          </h1>
        </div>

        <div className="blocked-body">
          <p className="blocked-lede">
            {title ? `“${title}” ` : 'Judul ini '}
            memuat genre yang sedang kamu sembunyikan lewat filter.
          </p>

          <div className="blocked-note">
            <Info aria-hidden="true" />
            <p>Tampilkan genre hanya untuk judul ini. Filter genre lainnya tetap berlaku.</p>
          </div>

          <div className="blocked-actions">
            <button type="button" onClick={handleShow} className="btn-primary blocked-reveal">
              <Eye aria-hidden="true" />
              <span>Tampilkan genre</span>
              <ArrowRight aria-hidden="true" />
            </button>
            {backControl}
          </div>

          <Link to="/pengaturan?section=konten" className="blocked-settings-link">
            <Settings aria-hidden="true" />
            Atur filter di Pengaturan
          </Link>
        </div>
      </div>
    </main>
  );
}
