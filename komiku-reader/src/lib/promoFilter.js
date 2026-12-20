// Filter iklan/promo yang ikut masuk sebagai halaman chapter.
//
// Beberapa sumber menaruh banner promosi sebagai gambar biasa di daftar
// halaman, jadi tidak bisa dibedakan dari URL. Web menghitung fingerprint
// visual (dHash 9x8 dari versi kecil gambar yang dirata-rata per blok) lalu
// membandingkannya dengan fingerprint promo yang dikenal. Semua proses terjadi
// di sisi pembaca; server tidak diubah.

export const PROMO_FILTER_STORAGE_KEY = 'toonamora_filter_promo_pages';

// dHash 64-bit (16 digit hex) dari gambar promo yang dikenal.
// Tambahkan fingerprint baru di sini kalau sumber mengganti banner promonya.
const PROMO_FINGERPRINTS = [
  '8bc7a2a2b7b38ac6', // Banner Re-Yume (850x649)
  '8bc7a2a2b7b2aa46', // Banner Re-Yume (900x688)
  'adf0b1cc60da18c1', // Poster Looking for Staff + promo (900x2325)
  '177195e061da18c1', // Poster Looking for Staff + Voratoon (900x2325)
  '4c69ac9abce1f2c9', // Banner Voratoon (900x225)
  '4d62da998812d1c4', // Poster Looking for Staff (850x1062)
].map((value) => BigInt(`0x${value}`));

// Jarak Hamming maksimum agar variasi kompresi/ukuran gambar promo tetap
// cocok. Halaman komik biasa yang diuji berjarak >= 25 dari semua fingerprint.
const MAX_HAMMING_DISTANCE = 10;

const GRID_WIDTH = 9;
const GRID_HEIGHT = 8;
const BLOCK_SIZE = 16;
const CANVAS_WIDTH = GRID_WIDTH * BLOCK_SIZE;
const CANVAS_HEIGHT = GRID_HEIGHT * BLOCK_SIZE;

let sharedCanvas = null;
let sharedContext = null;

function getContext() {
  if (sharedContext) return sharedContext;
  if (typeof document === 'undefined') return null;
  sharedCanvas = document.createElement('canvas');
  sharedCanvas.width = CANVAS_WIDTH;
  sharedCanvas.height = CANVAS_HEIGHT;
  sharedContext = sharedCanvas.getContext('2d', { willReadFrequently: true });
  return sharedContext;
}

function hashCanvas(context) {
  const { data } = context.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  const cells = new Float64Array(GRID_WIDTH * GRID_HEIGHT);
  for (let by = 0; by < GRID_HEIGHT; by += 1) {
    for (let bx = 0; bx < GRID_WIDTH; bx += 1) {
      let sum = 0;
      for (let y = 0; y < BLOCK_SIZE; y += 1) {
        const row = (by * BLOCK_SIZE + y) * CANVAS_WIDTH;
        for (let x = 0; x < BLOCK_SIZE; x += 1) {
          const offset = (row + bx * BLOCK_SIZE + x) * 4;
          sum += data[offset] * 0.299 + data[offset + 1] * 0.587 + data[offset + 2] * 0.114;
        }
      }
      cells[by * GRID_WIDTH + bx] = sum / (BLOCK_SIZE * BLOCK_SIZE);
    }
  }
  let hash = 0n;
  let bit = 0;
  for (let y = 0; y < GRID_HEIGHT; y += 1) {
    for (let x = 0; x < GRID_WIDTH - 1; x += 1) {
      if (cells[y * GRID_WIDTH + x] > cells[y * GRID_WIDTH + x + 1]) {
        hash |= 1n << BigInt(bit);
      }
      bit += 1;
    }
  }
  return hash.toString(16).padStart(16, '0');
}

export function imageFingerprint(img) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return '';
  const context = getContext();
  if (!context) return '';
  try {
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    return hashCanvas(context);
  } catch {
    return '';
  }
}

export function tilesFingerprint(tiles) {
  if (!Array.isArray(tiles) || tiles.length === 0) return '';
  const context = getContext();
  if (!context) return '';
  const totalHeight = tiles.reduce((sum, tile) => sum + Math.max(0, Number(tile?.height) || 0), 0);
  if (!(totalHeight > 0)) return '';
  try {
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    let offsetY = 0;
    for (const tile of tiles) {
      const img = tile?.img;
      if (!img || !img.naturalWidth || !img.naturalHeight) return '';
      const height = Math.max(0, Number(tile?.height) || 0);
      const targetHeight = (height / totalHeight) * CANVAS_HEIGHT;
      context.drawImage(img, 0, offsetY, CANVAS_WIDTH, targetHeight);
      offsetY += targetHeight;
    }
    return hashCanvas(context);
  } catch {
    return '';
  }
}

function hammingDistance(left, right) {
  let value = left ^ right;
  let distance = 0;
  while (value) {
    value &= value - 1n;
    distance += 1;
  }
  return distance;
}

function matchesPromoFingerprint(fingerprint) {
  if (!fingerprint) return false;
  const hash = BigInt(`0x${fingerprint}`);
  return PROMO_FINGERPRINTS.some((promo) => hammingDistance(hash, promo) <= MAX_HAMMING_DISTANCE);
}

export function isPromoImage(img) {
  return matchesPromoFingerprint(imageFingerprint(img));
}

export function isPromoTiles(tiles) {
  return matchesPromoFingerprint(tilesFingerprint(tiles));
}

export function isPromoFilterEnabled() {
  try {
    return localStorage.getItem(PROMO_FILTER_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setPromoFilterEnabled(enabled) {
  try {
    localStorage.setItem(PROMO_FILTER_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    /* localStorage penuh atau diblokir */
  }
}
