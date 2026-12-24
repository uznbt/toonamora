import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search } from 'lucide-react';
import BackIcon from '../components/BackIcon';
import { applySeo } from '../lib/seo';

export default function NotFound({ message }) {
  const navigate = useNavigate();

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

  return (
    <main className="notfound-page">
      <div className="notfound-main">
        <p className="kicker">Jalan buntu</p>
        <p className="notfound-code" aria-hidden="true">404.</p>
        <h1>Halaman tidak ditemukan</h1>
        <p className="notfound-copy">
          {message || 'Tautan ini mungkin sudah dihapus, berubah, atau tidak pernah ada. Coba kembali ke beranda atau cari judul lain.'}
        </p>
        <div className="mt-7 flex flex-col gap-2 sm:flex-row">
          <button type="button" onClick={() => navigate('/')} className="btn-primary">
            <BackIcon /> Kembali ke beranda
          </button>
          <button type="button" onClick={() => navigate('/cari')} className="btn-secondary">
            <Search className="h-4 w-4" /> Cari komik
          </button>
        </div>
      </div>
    </main>
  );
}
