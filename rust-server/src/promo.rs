use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

use base64::Engine as _;
use sha2::{Digest, Sha256};
use url::Url;

const GRID_WIDTH: usize = 9;
const GRID_HEIGHT: usize = 8;
const BLOCK_SIZE: usize = 16;
const CANVAS_WIDTH: u32 = (GRID_WIDTH * BLOCK_SIZE) as u32;
const CANVAS_HEIGHT: u32 = (GRID_HEIGHT * BLOCK_SIZE) as u32;
const SIGNATURE_LENGTH: usize = GRID_WIDTH * GRID_HEIGHT * 3;
const SIGNATURE_BASE64_LENGTH: usize = 288;
/// Same threshold as `MAX_SIGNATURE_DISTANCE` in promoFilter.js: mean
/// absolute error per RGB cell must stay within 6 levels.
const MAX_TOTAL_DIFFERENCE: u32 = 6 * SIGNATURE_LENGTH as u32;

/// The promo audit lives in the web app; both sides read the exact same
/// signature table so a newly added creative never needs a second edit here.
const SIGNATURES_SOURCE: &str =
    include_str!("../../komiku-reader/src/lib/promoSignatures.js");

static SIGNATURES: OnceLock<Vec<[u8; SIGNATURE_LENGTH]>> = OnceLock::new();
static FILE_VERDICTS: OnceLock<Mutex<HashMap<(PathBuf, u64), bool>>> = OnceLock::new();

fn signatures() -> &'static Vec<[u8; SIGNATURE_LENGTH]> {
    SIGNATURES.get_or_init(|| {
        let mut out = Vec::new();
        for candidate in SIGNATURES_SOURCE.split('\'') {
            if candidate.len() != SIGNATURE_BASE64_LENGTH {
                continue;
            }
            let Ok(decoded) = base64::engine::general_purpose::STANDARD.decode(candidate) else {
                continue;
            };
            let Ok(bytes) = <[u8; SIGNATURE_LENGTH]>::try_from(decoded.as_slice()) else {
                continue;
            };
            out.push(bytes);
        }
        out
    })
}

/// Berubah setiap kali tabel signature atau ambangnya berubah. Vonis promo yang
/// disimpan di disk memakai nilai ini supaya diperiksa ulang saat tabel baru.
pub fn table_fingerprint() -> &'static str {
    static FINGERPRINT: OnceLock<String> = OnceLock::new();
    FINGERPRINT.get_or_init(|| {
        let mut hasher = Sha256::new();
        hasher.update(MAX_TOTAL_DIFFERENCE.to_le_bytes());
        for signature in signatures() {
            hasher.update(signature);
        }
        hex::encode(hasher.finalize())
    })
}

fn signature_from_image(image: &image::DynamicImage) -> [u8; SIGNATURE_LENGTH] {
    let resized = image
        .resize_exact(
            CANVAS_WIDTH,
            CANVAS_HEIGHT,
            image::imageops::FilterType::Triangle,
        )
        .to_rgb8();
    let pixels = resized.as_raw();
    let mut signature = [0u8; SIGNATURE_LENGTH];
    let mut offset = 0usize;
    for block_y in 0..GRID_HEIGHT {
        for block_x in 0..GRID_WIDTH {
            let mut sums = [0u32; 3];
            for y in 0..BLOCK_SIZE {
                let row = (block_y * BLOCK_SIZE + y) * CANVAS_WIDTH as usize;
                for x in 0..BLOCK_SIZE {
                    let pixel = (row + block_x * BLOCK_SIZE + x) * 3;
                    sums[0] += pixels[pixel] as u32;
                    sums[1] += pixels[pixel + 1] as u32;
                    sums[2] += pixels[pixel + 2] as u32;
                }
            }
            for sum in sums {
                signature[offset] = ((sum + 128) / 256) as u8;
                offset += 1;
            }
        }
    }
    signature
}

fn signature_from_bytes(bytes: &[u8]) -> Option<[u8; SIGNATURE_LENGTH]> {
    let image = image::load_from_memory(bytes).ok()?;
    Some(signature_from_image(&image))
}

pub fn is_promo_signature(signature: &[u8]) -> bool {
    if signature.len() != SIGNATURE_LENGTH {
        return false;
    }
    for promo in signatures() {
        let mut total = 0u32;
        for (actual, expected) in signature.iter().zip(promo.iter()) {
            total += actual.abs_diff(*expected) as u32;
            if total > MAX_TOTAL_DIFFERENCE {
                break;
            }
        }
        if total <= MAX_TOTAL_DIFFERENCE {
            return true;
        }
    }
    false
}

/// Same verdict as `is_promo_image_bytes` for a caller that already decoded
/// the image.
pub fn is_promo_image(image: &image::DynamicImage) -> bool {
    is_promo_signature(&signature_from_image(image))
}

/// Decode an image, average its 9x8 blocks of 16x16 pixels on a 144x128
/// canvas, and compare it with the shared promo signature table. Formats the
/// server's `image` build cannot decode simply produce `false`.
pub fn is_promo_image_bytes(bytes: &[u8]) -> bool {
    signature_from_bytes(bytes).is_some_and(|signature| is_promo_signature(&signature))
}

fn softkomik_host(host: &str) -> bool {
    host.split('.').any(|label| label == "softkomik")
}

/// URL-level filter for known banner sources. The redirect endpoints and
/// static decoy URLs are rejected before a request is made; content whose URL
/// is not known yet is still caught by `is_promo_image_bytes` on the body.
pub fn is_promo_url(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower.contains("baca-image.jpeg") || lower.contains("t4kmwztku-977353.png") {
        return true;
    }
    let Ok(url) = Url::parse(trimmed) else {
        return false;
    };
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    // cdn4.wurmz.net exists only to 302 toward softkomik.co; real Wurmz pages
    // sit on cdn7/cdn-2 and other hosts.
    if host == "cdn4.wurmz.net" || softkomik_host(&host) {
        return true;
    }
    let path = url.path().to_ascii_lowercase();
    path.contains("baca-image.jpeg")
        || path
            .rsplit('/')
            .next()
            .is_some_and(|name| name == "t4kmwztku-977353.png")
}

/// Cache verdicts for files on disk so repeated reads (HTTP cache hits,
/// offline chapter reloads) do not decode the same image every time. The size
/// is part of the key because these files are immutable once written.
pub fn is_promo_file_bytes(path: &Path, bytes: &[u8]) -> bool {
    let key = (path.to_path_buf(), bytes.len() as u64);
    if let Some(verdict) = FILE_VERDICTS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
        .ok()
        .and_then(|map| map.get(&key).copied())
    {
        return verdict;
    }
    let verdict = is_promo_image_bytes(bytes);
    if let Ok(mut map) = FILE_VERDICTS
        .get_or_init(|| Mutex::new(HashMap::new()))
        .lock()
    {
        if map.len() > 4096 {
            map.clear();
        }
        map.insert(key, verdict);
    }
    verdict
}

pub fn is_promo_file(path: &Path) -> bool {
    let Ok(bytes) = std::fs::read(path) else {
        return false;
    };
    is_promo_file_bytes(path, &bytes)
}

#[cfg(test)]
pub(crate) fn synthetic_promo_jpeg(index: usize) -> Vec<u8> {
    let signature = signatures()[index];
    let mut image = image::RgbImage::new(CANVAS_WIDTH, CANVAS_HEIGHT);
    for block_y in 0..GRID_HEIGHT {
        for block_x in 0..GRID_WIDTH {
            let cell = (block_y * GRID_WIDTH + block_x) * 3;
            let color = image::Rgb([
                signature[cell],
                signature[cell + 1],
                signature[cell + 2],
            ]);
            for y in 0..BLOCK_SIZE {
                for x in 0..BLOCK_SIZE {
                    image.put_pixel(
                        (block_x * BLOCK_SIZE + x) as u32,
                        (block_y * BLOCK_SIZE + y) as u32,
                        color,
                    );
                }
            }
        }
    }
    let mut output = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut output, 92);
    encoder
        .encode_image(&image::DynamicImage::ImageRgb8(image))
        .expect("encode synthetic promo");
    output
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loads_shared_signature_table() {
        let list = signatures();
        assert!(list.len() >= 113, "signatures: {}", list.len());
        assert!(list.iter().all(|sig| sig.len() == SIGNATURE_LENGTH));
    }

    #[test]
    fn detects_banner_signatures_after_jpeg_roundtrip() {
        for index in [0usize, 109, signatures().len() - 1] {
            let jpeg = synthetic_promo_jpeg(index);
            assert!(
                is_promo_image_bytes(&jpeg),
                "signature {index} should be detected"
            );
        }
    }

    #[test]
    fn ignores_normal_manga_like_image() {
        let mut image = image::RgbImage::new(720, 1024);
        let mut seed = 0x1234_5678u32;
        for y in 0..1024 {
            for x in 0..720 {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let base = ((x * 255 / 720) + (y * 255 / 1024)) / 2;
                let color = image::Rgb([
                    ((base + (seed >> 24) % 48) % 256) as u8,
                    ((base + (seed >> 16) % 48) % 256) as u8,
                    ((base + (seed >> 8) % 48) % 256) as u8,
                ]);
                image.put_pixel(x, y, color);
            }
        }
        let mut output = Vec::new();
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut output, 85);
        encoder
            .encode_image(&image::DynamicImage::ImageRgb8(image))
            .unwrap();
        assert!(!is_promo_image_bytes(&output));
    }

    #[test]
    fn filters_known_promo_urls_only() {
        assert!(is_promo_url(
            "https://cdn4.wurmz.net/img/v1491b4b319e0c-abc.webp"
        ));
        assert!(is_promo_url(
            "https://softkomik.co/baca-image.jpeg?id=T4Kmwztku"
        ));
        assert!(is_promo_url(
            "https://softkomik.app/baca-image.jpeg?id=T4Kmwztku"
        ));
        assert!(is_promo_url(
            "https://cdn-2.uqni.net/users/588/2026/12/t4kmwztku-977353.png"
        ));
        assert!(!is_promo_url(
            "https://cdn7.wurmz.net/img/v1bda32d923524-abc.webp"
        ));
        assert!(!is_promo_url(
            "https://cdn-2.uqni.net/users/149/2026/12/809969dmkks9kmn7ly8qy001-683768.webp"
        ));
        assert!(!is_promo_url(
            "https://img.mangaku.top/upload5/manga/1/1.webp"
        ));
    }
}
