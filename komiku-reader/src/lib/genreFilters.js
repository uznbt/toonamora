// Keep this list aligned with rust-server/src/util.rs SENSITIVE_GENRE_SLUGS
// and EXPLICIT_GENRE_SLUGS. The API returns the same 84 slugs as sensitive.
export const SENSITIVE_GENRE_SLUGS = [
  'harem',
  'ecchi',
  'adult',
  'smut',
  'doujinshi',
  'gore',
  'yaoi',
  'yuri',
  'hentai',
  'mature',
  'shounen-ai',
  'shoujo-ai',
  'violence',
];

export const EXPLICIT_GENRE_SLUGS = [
  '18',
  'adult-mature',
  'ahegao',
  'anal',
  'aunt',
  'bdsm',
  'big-ass',
  'big-breast',
  'big-breasts',
  'big-penis',
  'bikini',
  'blindfold',
  'bloody',
  'blowjob',
  'bondage',
  'boys',
  'collar',
  'condom',
  'cunnilingus',
  'defloration',
  'dilf',
  'double-penetration',
  'exhibitionism',
  'femdom',
  'fetish',
  'ffm-threesome',
  'fingering',
  'foot',
  'footjob',
  'futanari',
  'garter-belt',
  'group',
  'hairy',
  'handjob',
  'huge-breast',
  'incest',
  'inflation',
  'inverted-nipples',
  'lactation',
  'lingerie',
  'lolicon',
  'masturbation',
  'milf',
  'mind-break',
  'mind-control',
  'mmf-threesome',
  'mother',
  'nakadashi',
  'ntr',
  'omegaverse',
  'oyakodon',
  'paizuri',
  'pantyhose',
  'pregnant',
  'rape',
  'sex-toys',
  'shotacon',
  'sleeping',
  'small-breast',
  'sole-female',
  'sole-male',
  'stocking',
  'sumata',
  'sweating',
  'swimsuit',
  'tanlines',
  'tentacles',
  'uncensored',
  'unusual-pupils',
  'virginity',
  'x-ray',
];

export const DEFAULT_HIDDEN_GENRES = [...SENSITIVE_GENRE_SLUGS, ...EXPLICIT_GENRE_SLUGS];
export const GENRE_FILTER_MIGRATION = 'sensitive-genres-v1';

// Keep aliases aligned with rust-server/src/util.rs normalize_genre_key so a
// blocked genre matches the same entries the API filters.
const GENRE_KEY_ALIASES = {
  advanture: 'adventure',
  aksi: 'action',
  fantasi: 'fantasy',
  horor: 'horror',
  komedi: 'comedy',
  misteri: 'mystery',
  olahraga: 'sports',
  sport: 'sports',
  petualangan: 'adventure',
  psikologis: 'psychological',
  romantis: 'romance',
  sejarah: 'historical',
  parodi: 'parody',
  demon: 'demons',
  monster: 'monsters',
  beast: 'beasts',
  ghost: 'ghosts',
  vampire: 'vampires',
  alien: 'aliens',
  animal: 'animals',
  dungeon: 'dungeons',
  game: 'game',
  games: 'game',
  'video-games': 'game',
  yakuza: 'yakuza',
  yakuzas: 'yakuza',
  'martial-art': 'martial-arts',
  'bela-diri': 'martial-arts',
  genderswap: 'gender-bender',
  supranatural: 'supernatural',
  'fiksi-ilmiah': 'sci-fi',
  shoujog: 'shoujo',
  'shoujo-g': 'shoujo',
  shounenb: 'shounen',
  'shounen-b': 'shounen',
  seinenm: 'seinen',
  'seinen-m': 'seinen',
  joseiw: 'josei',
  'josei-w': 'josei',
  'mc-rebirth': 'reincarnation',
  crossdress: 'crossdressing',
  nonhuman: 'non-human',
  office: 'office-workers',
  'emperor-s-daughter': 'emperors-daughter',
  'emperor-s-daughte': 'emperors-daughter',
  'emperors-daughter': 'emperors-daughter',
  obssesive: 'obsession',
  'obsessive-love': 'obsession',
  delinguents: 'delinquents',
  'cheating-infidelity': 'cheating',
  infidelity: 'cheating',
  criminal: 'crime',
  fight: 'fight',
  fighting: 'fight',
  netorare: 'ntr',
  'yaoi-bl': 'yaoi',
  'yuri-gl': 'yuri',
  'girls-love': 'yuri',
  xray: 'x-ray',
  adultmature: 'adult-mature',
  'omegavers-smut': 'omegaverse',
  'omegaverse-smut': 'omegaverse',
  webcomic: 'webtoons',
  'web-comic': 'webtoons',
  webtoon: 'webtoons',
  webtoons: 'webtoons',
  tamat: 'end',
  'kehidupan-sekolah': 'school-life',
  'potongan-kehidupan': 'slice-of-life',
};

export function normalizeGenreKey(value) {
  const raw = String(value || '').trim();
  const tail = raw.split('/').filter(Boolean).pop() || '';
  const key = tail
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!key) return '';
  return GENRE_KEY_ALIASES[key] || key;
}

export function readHiddenGenres() {
  try {
    const raw = localStorage.getItem('hidden_genres');
    if (raw === null) return [...DEFAULT_HIDDEN_GENRES];
    const saved = JSON.parse(raw);
    return Array.isArray(saved)
      ? saved.map((item) => String(item).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

export function revealGenres(genres) {
  const keys = new Set(
    (Array.isArray(genres) ? genres : [])
      .map((genre) => normalizeGenreKey(genre))
      .filter(Boolean),
  );
  if (keys.size === 0) return;
  const next = readHiddenGenres().filter((genre) => !keys.has(normalizeGenreKey(genre)));
  try {
    localStorage.setItem('hidden_genres', JSON.stringify(next));
    // Pilihan eksplisit pengguna tidak boleh ditimpa migrasi genre sensitif.
    localStorage.setItem('genre_filter_migration', GENRE_FILTER_MIGRATION);
  } catch {
    /* localStorage penuh atau diblokir */
  }
}

export function blockedGenresFromError(error) {
  if (!error || Number(error.status) !== 403) return [];
  const data = error.data && typeof error.data === 'object' ? error.data : {};
  if (Array.isArray(data.blocked_genres)) {
    const blocked = data.blocked_genres
      .map((item) => String(item || '').trim())
      .filter(Boolean);
    if (blocked.length > 0) return [...new Set(blocked)];
  }
  const message = String(data.error || error.message || '');
  if (data.code === 'genre_blocked' || error.code === 'genre_blocked' || /Genre terblokir:/i.test(message)) {
    const tail = message.replace(/^.*?Genre terblokir:\s*/i, '');
    const parsed = tail.split(',').map((item) => item.trim()).filter(Boolean);
    if (parsed.length > 0) return [...new Set(parsed)];
  }
  return [];
}

// Konteks judul ringan (identitas, sinopsis, genre, metadata) yang ikut pada
// balasan 403 agar halaman detail tetap bisa tampil dalam keadaan terblokir.
export function blockedContextFromError(error) {
  if (!error || Number(error.status) !== 403) return null;
  const data = error.data && typeof error.data === 'object' ? error.data : {};
  const title = String(data.title || '').trim();
  const cover = String(data.cover || '').trim();
  const type = String(data.type || '').trim();
  const desc = String(data.desc || '').trim();
  const source = String(data.source || '').trim();
  const sourceLabel = String(data.sourceLabel || data.source_label || '').trim();
  const genres = Array.isArray(data.genres)
    ? [...new Set(data.genres.map((genre) => String(genre || '').trim()).filter(Boolean))]
    : [];
  const metadata = data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
    ? Object.fromEntries(
      Object.entries(data.metadata).filter(
        ([key, value]) => !key.startsWith('_') && (typeof value === 'string' || typeof value === 'number'),
      ).map(([key, value]) => [key, String(value)]),
    )
    : {};
  const sources = Array.isArray(data.sources)
    ? data.sources
      .filter((item) => item && typeof item === 'object' && String(item.source || '').trim() !== '')
      .map((item) => ({
        source: String(item.source || '').trim(),
        label: String(item.label || '').trim(),
        slug: String(item.slug || '').trim(),
        type: String(item.type || '').trim(),
        chapter_count: Number(item.chapter_count) || 0,
        canonical: Boolean(item.canonical),
        title: String(item.title || '').trim(),
      }))
    : [];
  const hasMetadata = Object.keys(metadata).length > 0;
  if (
    !title && !cover && !type && !desc && !source && !sourceLabel
    && genres.length === 0 && sources.length === 0 && !hasMetadata
  ) {
    return null;
  }
  return { title, cover, type, desc, source, sourceLabel, genres, metadata, sources };
}

// Some English genre names appear in Indonesian descriptions/titles on the
// source site, so text matching checks these translations as well.
const GENRE_TEXT_ALIASES = {
  action: 'aksi',
  adventure: 'petualangan',
  fantasy: 'fantasi',
  romance: 'romantis',
  comedy: 'komedi',
  'sci fi': 'fiksi ilmiah',
  sports: 'olahraga',
  horror: 'horor',
  'martial arts': 'bela diri',
  historical: 'sejarah',
  psychological: 'psikologis',
  mystery: 'misteri',
  'slice of life': 'slice of life',
  'school life': 'school life',
};

const normalizeFilterText = (value) => String(value || '').toLowerCase().replace(/-/g, ' ');

export function createGenreMatcher(hiddenGenres) {
  const source = hiddenGenres instanceof Set
    ? hiddenGenres
    : (Array.isArray(hiddenGenres) ? hiddenGenres : readHiddenGenres());

  const hiddenKeys = new Set();
  const rawTerms = new Set();
  const textTerms = new Set();
  const explicitKeys = new Set(EXPLICIT_GENRE_SLUGS);

  for (const value of source) {
    const key = normalizeGenreKey(value);
    if (key) hiddenKeys.add(key);
    // Explicit tag names such as "anal", "ntr", or "18" are too short or
    // common to substring-match titles and descriptions; match them by genre
    // key only.
    if (!key || explicitKeys.has(key)) continue;

    const term = normalizeFilterText(value).trim();
    if (!term) continue;
    rawTerms.add(term);
    textTerms.add(term);
    const alias = GENRE_TEXT_ALIASES[term];
    if (alias) textTerms.add(alias);
  }

  const rawTermList = [...rawTerms];
  const textTermList = [...textTerms];

  const isGenreHidden = (slug, label) => {
    if (hiddenKeys.size === 0) return false;
    const slugKey = normalizeGenreKey(slug);
    if (slugKey && hiddenKeys.has(slugKey)) return true;
    const labelKey = normalizeGenreKey(label);
    return Boolean(labelKey && hiddenKeys.has(labelKey));
  };

  const isTextHidden = (value, includeAliases = true) => {
    const text = normalizeFilterText(value);
    if (!text) return false;
    const terms = includeAliases ? textTermList : rawTermList;
    return terms.some((term) => text.includes(term));
  };

  return { hiddenKeys, rawTerms: rawTermList, textTerms: textTermList, isGenreHidden, isTextHidden };
}

export function isGenreHidden(slug, label, hiddenGenres) {
  return createGenreMatcher(hiddenGenres).isGenreHidden(slug, label);
}

export function readBlockedSlugs() {
  try {
    const parsed = JSON.parse(localStorage.getItem('local_blocked_slugs') || '[]');
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter(Boolean));
  } catch {
    return new Set();
  }
}

export function readCatalogFilterSettings() {
  return {
    hiddenGenres: readHiddenGenres(),
    blockedSlugs: readBlockedSlugs(),
  };
}

/**
 * Build the catalog visibility predicate once from explicit settings or
 * localStorage. Passing the settings from React state keeps render paths free
 * of storage reads.
 */
export function createCatalogFilter({ hiddenGenres, blockedSlugs } = {}) {
  const resolvedHidden = hiddenGenres !== undefined ? hiddenGenres : readHiddenGenres();
  const matcher = createGenreMatcher(resolvedHidden);
  const resolvedBlocked = blockedSlugs instanceof Set
    ? blockedSlugs
    : (Array.isArray(blockedSlugs) ? new Set(blockedSlugs) : readBlockedSlugs());

  const isAllowed = (item) => {
    if (!item) return false;
    if (item.slug && resolvedBlocked.has(item.slug)) return false;
    const itemGenres = [
      ...(Array.isArray(item.db_genres) ? item.db_genres : []),
      ...(Array.isArray(item.genres) ? item.genres : []),
    ];
    if (itemGenres.some((genre) => matcher.isGenreHidden(genre, genre))) return false;
    const text = `${item.title || item.name || ''} ${item.slug || ''} ${item.desc || ''}`;
    return !matcher.isTextHidden(text);
  };

  return {
    hiddenGenres: resolvedHidden,
    blockedSlugs: resolvedBlocked,
    isGenreHidden: matcher.isGenreHidden,
    isTextHidden: matcher.isTextHidden,
    isAllowed,
  };
}
