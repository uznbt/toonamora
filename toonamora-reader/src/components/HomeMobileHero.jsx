import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { cleanChapterLabel, cleanDescToGenreAndView, mangaDetailPathFor } from '../lib/format';
import { coverHeroPhoneSize, proxyImageSrcSet } from '../lib/covers';

const PHONE_HERO_WIDTHS = [480, 640, 960, 1200];
const PHONE_HERO_SIZES = '(min-width: 768px) 480px, 100vw';

// Phone hero kept at the v0.1.38 layout: daily pick with read and save actions.
export default function HomeMobileHero({ manga, cover = '', saved, onToggleSave }) {
  if (!manga) {
    return (
      <section className="mobile-hero" aria-label="Rekomendasi utama">
        <div className="mobile-hero-skeleton" aria-hidden="true">
          <span className="skeleton-shimmer" />
          <span className="skeleton-shimmer" />
          <span className="skeleton-shimmer" />
        </div>
      </section>
    );
  }

  const desc = cleanDescToGenreAndView(manga.desc);
  const to = mangaDetailPathFor(manga);
  const imageSource = cover || manga.cover || '';
  const imageSrc = coverHeroPhoneSize(imageSource);
  const imageSrcSet = proxyImageSrcSet(imageSrc, PHONE_HERO_WIDTHS);
  const fallbackSrc = coverHeroPhoneSize(manga.cover || '');

  const handleImageError = (event) => {
    const img = event.currentTarget;
    img.removeAttribute('srcset');
    img.removeAttribute('sizes');
    if (cover && cover !== manga.cover && fallbackSrc
      && img.getAttribute('src') !== fallbackSrc) {
      img.src = fallbackSrc;
      return;
    }
    img.style.display = 'none';
  };

  return (
    <section className="mobile-hero" aria-labelledby="home-hero-title">
      <Link to={to} className="mobile-hero-media" aria-label={`Buka ${manga.title}`}>
        <img
          src={imageSrc}
          srcSet={imageSrcSet}
          sizes={imageSrcSet ? PHONE_HERO_SIZES : undefined}
          alt=""
          width="1200"
          height="900"
          fetchPriority="high"
          decoding="async"
          onError={handleImageError}
        />
        <span className="mobile-hero-scrim" aria-hidden="true" />
      </Link>

      <div className="mobile-hero-copy">
        <p className="mobile-hero-kicker">Pilihan hari ini</p>
        <h1 id="home-hero-title" className="mobile-hero-title">
          <Link to={to}>{manga.title}</Link>
        </h1>
        <p className="mobile-hero-meta">
          {manga.type || 'Manga'}
          {manga.chapter ? ` · ${cleanChapterLabel(manga.chapter)}` : ''}
        </p>
        {desc && <p className="mobile-hero-desc">{desc}</p>}
        <div className="mobile-hero-actions">
          <Link to={to} className="btn-primary">Baca sekarang</Link>
          <button
            type="button"
            aria-pressed={saved}
            onClick={() => onToggleSave(manga)}
            className="mobile-hero-save"
          >
            <Bookmark className={saved ? 'fill-current' : ''} aria-hidden="true" />
            {saved ? 'Tersimpan' : 'Simpan'}
          </button>
        </div>
      </div>
    </section>
  );
}
