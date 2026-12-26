import { Link } from 'react-router-dom';
import { Eye, EyeOff, Settings } from 'lucide-react';
import BackIcon from './BackIcon';
import Wordmark from './Wordmark';
import { coverUrl } from '../lib/covers';
import { mangaTypeLabel } from '../lib/format';
import { revealGenres } from '../lib/genreFilters';
import './BlockedGenreNotice.css';

/**
 * State "Genre terblokir" yang memakai kerangka halaman judul: sampul ditahan,
 * judul dan genre yang disembunyikan tetap terlihat sebagai konteks, lalu gate
 * polos di tempat sinopsis. Reveal hanya melepas genre milik judul ini.
 */
export default function BlockedGenreNotice({
  genres = [],
  title = '',
  cover = '',
  type = '',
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
  const workTitle = String(title || '').trim();
  const workCover = coverUrl(cover);
  const rawType = String(type || '').trim();
  const typeLabel = rawType ? mangaTypeLabel({ type: rawType }) : '';

  const handleShow = () => {
    revealGenres(names);
    window.dispatchEvent(new Event('toonamora:settings'));
    window.location.reload();
  };

  const backControl = typeof onBack === 'function' ? (
    <button type="button" onClick={onBack} className="btn-secondary blocked-back">
      <BackIcon />
      <span>{backLabel}</span>
    </button>
  ) : (
    <Link to={backTo} className="btn-secondary blocked-back">
      <BackIcon />
      <span>{backLabel}</span>
    </Link>
  );

  return (
    <main className={`blocked-genre-page${standalone ? ' is-standalone' : ''}`}>
      {standalone && (
        <header className="blocked-standalone-bar">
          <Link to="/" className="brand blocked-brand" aria-label="ToonAmora, ke beranda">
            <span className="brand-name"><Wordmark /></span>
          </Link>
          <p className="blocked-breadcrumb">
            Pembaca
            {typeLabel && (
              <>
                {' '}<span aria-hidden="true">/</span> {typeLabel}
              </>
            )}
          </p>
        </header>
      )}

      <div className="blocked-shell">
        {!standalone && (
          <div className="blocked-topbar">
            <Link to={backTo} className="blocked-icon-back" aria-label={backLabel} title={backLabel}>
              <BackIcon />
            </Link>
            <p className="blocked-breadcrumb">
              Katalog
              <span aria-hidden="true"> / </span>
              {typeLabel || 'Judul'}
            </p>
          </div>
        )}

        <section className="blocked-hero" aria-labelledby="blocked-gate-title">
          <div className={`blocked-cover${workCover ? '' : ' is-empty'}`} aria-hidden="true">
            {workCover ? (
              <>
                <img src={workCover} alt="" width="400" height="500" loading="lazy" decoding="async" />
                <span className="blocked-cover-mark">
                  <EyeOff />
                </span>
              </>
            ) : (
              <span className="blocked-cover-mark">
                <EyeOff />
              </span>
            )}
          </div>

          <div className="blocked-identity">
            {typeLabel && <span className="blocked-type">{typeLabel}</span>}
            {workTitle && <p className="blocked-work-title">{workTitle}</p>}
            <ul className="blocked-tags" aria-label="Genre yang disembunyikan">
              {names.map((name) => (
                <li key={name} className="blocked-tag">
                  <EyeOff aria-hidden="true" />
                  <span>{name}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="blocked-gate">
            <h1 id="blocked-gate-title" className="blocked-gate-title">Genre terblokir</h1>
            <p className="blocked-lede">
              {workTitle ? `“${workTitle}”` : 'Judul ini'} memuat genre yang sedang kamu sembunyikan lewat filter konten.
            </p>
            <p className="blocked-scope">
              Menampilkan genre hanya berlaku untuk judul ini. Filter genre lain tetap aktif.
            </p>
            <div className="blocked-actions">
              <button type="button" onClick={handleShow} className="btn-primary blocked-reveal">
                <Eye aria-hidden="true" />
                <span>Tampilkan genre</span>
              </button>
              {backControl}
            </div>
            <Link to="/pengaturan?section=konten" className="blocked-settings-link">
              <Settings aria-hidden="true" />
              <span>Atur filter di Pengaturan</span>
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
