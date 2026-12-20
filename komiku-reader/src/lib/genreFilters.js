export const DEFAULT_HIDDEN_GENRES = [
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
];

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

export function isGenreHidden(slug, label, hiddenGenres) {
  const keys = new Set();
  for (const value of [slug, label]) {
    const key = normalizeGenreKey(value);
    if (key) keys.add(key);
  }
  if (keys.size === 0) return false;
  for (const blocked of hiddenGenres || []) {
    const key = normalizeGenreKey(blocked);
    if (key && keys.has(key)) return true;
  }
  return false;
}
