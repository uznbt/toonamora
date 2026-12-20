// Filter iklan/promo yang ikut masuk sebagai halaman chapter.
//
// Beberapa sumber menaruh banner, poster, halaman kredit, atau placeholder
// sebagai gambar biasa di daftar halaman, jadi tidak bisa dibedakan dari URL.
// Web menggambar ulang gambar ke kanvas 144x128, merata-ratakan warna tiap blok
// 16x16 menjadi grid RGB 9x8, lalu membandingkannya dengan sidik promo yang
// dikenal. Rata-rata blok jauh lebih tahan noise scaling canvas daripada dHash;
// semua proses terjadi di sisi pembaca dan server tidak diubah.

import { PROMO_SIGNATURES } from './promoSignatures';

export const PROMO_FILTER_STORAGE_KEY = 'toonamora_filter_promo_pages';

const GRID_WIDTH = 9;
const GRID_HEIGHT = 8;
const BLOCK_SIZE = 16;
const CANVAS_WIDTH = GRID_WIDTH * BLOCK_SIZE;
const CANVAS_HEIGHT = GRID_HEIGHT * BLOCK_SIZE;
const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;
const SIGNATURE_LENGTH = CELL_COUNT * 3;

// Jarak MAE rata-rata per kanal RGB. Hasil audit 753 gambar:
// - halaman cerita terdekat berjarak >= 14,5 dari semua sidik promo,
// - warna solid terdekat berjarak >= 7,1,
// - variasi ukuran/kompresi gambar promo (0,5x + JPEG 40) berjarak <= 2,7,
// - noise canvas antar-load pada rata-rata blok < 0,05.
const MAX_SIGNATURE_DISTANCE = 6;

let sharedCanvas = null;
let sharedContext = null;
let decodedSignatures = null;

function getContext() {
  if (sharedContext) return sharedContext;
  if (typeof document === 'undefined') return null;
  sharedCanvas = document.createElement('canvas');
  sharedCanvas.width = CANVAS_WIDTH;
  sharedCanvas.height = CANVAS_HEIGHT;
  sharedContext = sharedCanvas.getContext('2d', { willReadFrequently: true });
  return sharedContext;
}

function decodeSignatures() {
  if (decodedSignatures) return decodedSignatures;
  decodedSignatures = PROMO_SIGNATURES.map((encoded) => {
    try {
      const binary = atob(encoded);
      const bytes = new Uint8Array(SIGNATURE_LENGTH);
      for (let i = 0; i < SIGNATURE_LENGTH; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      return bytes;
    } catch {
      return null;
    }
  }).filter(Boolean);
  return decodedSignatures;
}

function readSignature(context) {
  const { data } = context.getImageData(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  const signature = new Uint8Array(SIGNATURE_LENGTH);
  const blockArea = BLOCK_SIZE * BLOCK_SIZE;
  for (let by = 0; by < GRID_HEIGHT; by += 1) {
    for (let bx = 0; bx < GRID_WIDTH; bx += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      for (let y = 0; y < BLOCK_SIZE; y += 1) {
        const row = (by * BLOCK_SIZE + y) * CANVAS_WIDTH;
        for (let x = 0; x < BLOCK_SIZE; x += 1) {
          const offset = (row + bx * BLOCK_SIZE + x) * 4;
          sumR += data[offset];
          sumG += data[offset + 1];
          sumB += data[offset + 2];
        }
      }
      const cell = (by * GRID_WIDTH + bx) * 3;
      signature[cell] = Math.round(sumR / blockArea);
      signature[cell + 1] = Math.round(sumG / blockArea);
      signature[cell + 2] = Math.round(sumB / blockArea);
    }
  }
  return signature;
}

function extractImageSignature(img) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return null;
  const context = getContext();
  if (!context) return null;
  try {
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    context.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    return readSignature(context);
  } catch {
    return null;
  }
}

function extractTilesSignature(tiles) {
  if (!Array.isArray(tiles) || tiles.length === 0) return null;
  const totalHeight = tiles.reduce((sum, tile) => sum + Math.max(0, Number(tile?.height) || 0), 0);
  if (!(totalHeight > 0)) return null;
  const context = getContext();
  if (!context) return null;
  try {
    context.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    let offsetY = 0;
    for (const tile of tiles) {
      const img = tile?.img;
      if (!img || !img.naturalWidth || !img.naturalHeight) return null;
      const height = Math.max(0, Number(tile?.height) || 0);
      const targetHeight = (height / totalHeight) * CANVAS_HEIGHT;
      context.drawImage(img, 0, offsetY, CANVAS_WIDTH, targetHeight);
      offsetY += targetHeight;
    }
    return readSignature(context);
  } catch {
    return null;
  }
}

function matchesPromoSignature(signature) {
  if (!signature) return false;
  const maxTotalDifference = MAX_SIGNATURE_DISTANCE * SIGNATURE_LENGTH;
  const signatures = decodeSignatures();
  for (const promo of signatures) {
    let totalDifference = 0;
    for (let i = 0; i < SIGNATURE_LENGTH; i += 1) {
      totalDifference += Math.abs(signature[i] - promo[i]);
      if (totalDifference > maxTotalDifference) break;
    }
    if (totalDifference <= maxTotalDifference) return true;
  }
  return false;
}

export function imageSignature(img) {
  return extractImageSignature(img);
}

export function tilesSignature(tiles) {
  return extractTilesSignature(tiles);
}

export function isPromoImage(img) {
  return matchesPromoSignature(extractImageSignature(img));
}

export function isPromoTiles(tiles) {
  return matchesPromoSignature(extractTilesSignature(tiles));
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
