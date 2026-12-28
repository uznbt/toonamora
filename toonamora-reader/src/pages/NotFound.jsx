import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import BackIcon from '../components/BackIcon';
import BrandMark from '../components/BrandMark';
import { applySeo } from '../lib/seo';

export default function NotFound({ message }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');

  useEffect(() => {
    applySeo({
      title: 'Halaman tidak ditemukan — ToonAmora',
      description: 'Halaman yang kamu cari tidak tersedia di ToonAmora. Kembali ke beranda atau cari judul manga, manhwa, dan manhua lainnya.',
      canonicalPath: null,
      robots: 'noindex, follow',
      type: 'website',
      jsonLd: null,
    });
  }, []);

  const handleSearch = (event) => {
    event.preventDefault();
    const term = query.trim();
    navigate(term ? `/cari?q=${encodeURIComponent(term)}` : '/cari');
  };

  return (
    <main className="notfound-page">
      <div className="notfound-main">
        <div className="notfound-art" aria-hidden="true">
          <span className="notfound-art-halo" />
          <span className="notfound-art-dots" />
          <BrandMark className="notfound-mark" />
          <svg className="notfound-lens" viewBox="0 0 76 76" fill="none">
            <circle cx="31" cy="31" r="20" fill="color-mix(in srgb, var(--ui-bg) 62%, transparent)" stroke="currentColor" strokeWidth="7" />
            <path d="M18 24c4-7 11-11 19-10" stroke="var(--ui-bg)" strokeOpacity="0.55" strokeWidth="4" strokeLinecap="round" />
            <path d="M47 47 67 67" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
          </svg>
        </div>
        <p className="kicker notfound-kicker">Error 404</p>
        <h1>Halaman tidak ditemukan</h1>
        <p className="notfound-copy">
          {message || 'Tautan ini mungkin salah ketik, sudah dipindahkan, atau ceritanya memang belum ada. Coba cari judul lain di bawah ini.'}
        </p>
        <form className="notfound-search" role="search" onSubmit={handleSearch}>
          <Search className="notfound-search-icon" aria-hidden="true" />
          <input
            type="search"
            name="q"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Cari judul manga, manhwa, atau manhua..."
            aria-label="Cari judul komik"
            enterKeyHint="search"
            autoComplete="off"
          />
          <button type="submit" className="notfound-search-submit">
            <Search aria-hidden="true" />
            <span>Cari</span>
          </button>
        </form>
        <div className="notfound-actions">
          <button type="button" onClick={() => navigate('/')} className="btn-secondary">
            <BackIcon /> Kembali ke beranda
          </button>
        </div>
      </div>
    </main>
  );
}
