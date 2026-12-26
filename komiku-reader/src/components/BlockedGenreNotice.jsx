import { Link } from 'react-router-dom';
import { Eye, Settings } from 'lucide-react';
import BackIcon from './BackIcon';
import { revealGenres } from '../lib/genreFilters';

export default function BlockedGenreNotice({
  genres = [],
  title = '',
  backTo = '/',
  backLabel = 'Kembali ke beranda',
  onBack = null,
}) {
  const names = [...new Set(
    (Array.isArray(genres) ? genres : [])
      .map((genre) => String(genre || '').trim())
      .filter(Boolean),
  )];

  const handleShow = () => {
    revealGenres(names);
    window.dispatchEvent(new Event('toonamora:settings'));
    window.location.reload();
  };

  const backControl = typeof onBack === 'function' ? (
    <button type="button" onClick={onBack} className="btn-secondary">
      <BackIcon /> {backLabel}
    </button>
  ) : (
    <Link to={backTo} className="btn-secondary">
      <BackIcon /> {backLabel}
    </Link>
  );

  return (
    <main className="notfound-page blocked-genre-page">
      <div className="notfound-main">
        <p className="kicker">Filter genre</p>
        <h1>Genre terblokir</h1>
        <p className="notfound-copy">
          {title ? `“${title}” ` : 'Judul ini '}
          memiliki genre <strong>{names.join(', ') || 'sensitif'}</strong> yang sedang disembunyikan.
          Tampilkan genre tersebut untuk membuka halaman ini. Hanya genre pada judul ini yang
          diaktifkan; filter genre lainnya tetap berlaku.
        </p>
        <div className="mt-7 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={handleShow} className="btn-primary">
            <Eye className="h-4 w-4" aria-hidden="true" />
            Tampilkan genre
          </button>
          {backControl}
          <Link to="/pengaturan?section=konten" className="btn-secondary">
            <Settings className="h-4 w-4" aria-hidden="true" />
            Atur filter
          </Link>
        </div>
      </div>
    </main>
  );
}
