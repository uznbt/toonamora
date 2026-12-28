use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use regex::Regex;
use serde_json::Value;
use url::Url;

/// Reads a built frontend file from a shell that embeds it.
///
/// Shell kustom dapat menanam `dist` di binary lewat `CoreConfig::assets`;
/// standalone server dan shell debug desktop membaca `dist` dari disk. Shell
/// rilis desktop dan Android tidak mengisi provider ini karena UI diunduh
/// terpisah lewat `ui_sync`.
pub type AssetProvider = Arc<dyn Fn(&str) -> Option<Vec<u8>> + Send + Sync>;

static ASSET_PROVIDER: OnceLock<AssetProvider> = OnceLock::new();

pub fn set_asset_provider(provider: AssetProvider) -> Result<(), String> {
    ASSET_PROVIDER
        .set(provider)
        .map_err(|_| "asset provider sudah diatur".to_string())
}

pub fn embedded_asset(path: &str) -> Option<Vec<u8>> {
    ASSET_PROVIDER
        .get()
        .and_then(|provider| provider(path.trim_start_matches('/')))
}

/// Wurmz rotates chapter pages across several image CDNs. Keep them in one
/// list so proxying, referer selection, and DoH fallback stay aligned.
const WURMZ_IMAGE_HOST_SUFFIXES: &[&str] = &[
    "wurmz.net",
    "uqni.net",
    "img00.org",
    "img01.org",
    "img02.org",
    "cdn.kiryuu.io",
    "hwg.imgsvr.my.id",
    "img.klikcdn.com",
    "kiru.kyut.dev",
    "srvr1.bid-cdn.cloud",
    "blogger.googleusercontent.com",
];

pub const ALLOWED_IMAGE_HOST_SUFFIXES: &[&str] = &[
    "komiku.org",
    "komiku.co.id",
    "komiku.id",
    "komiku.to",
    "mangaku.top",
    "cgb.my.id",
    "cgbum.com",
    "voratoon.com",
    "comicvine.gamespot.com",
];
pub const ALLOWED_CHAPTER_HOST_SUFFIXES: &[&str] = &[
    "komiku.org",
    "komiku.co.id",
    "komiku.id",
    "komiku.to",
    "wurmz.net",
    "cgbum.com",
];

pub const SENSITIVE_GENRE_SLUGS: &[&str] = &[
    "harem",
    "ecchi",
    "adult",
    "smut",
    "doujinshi",
    "gore",
    "yaoi",
    "yuri",
    "hentai",
    "mature",
    "shounen-ai",
    "shoujo-ai",
    "violence",
];

/// Tags that are legal to list but should not sit in the general genre list.
/// CGBUM mixes these facet tags with real story genres, so they are kept
/// discoverable (and opt-in) through the sensitive section instead.
pub const EXPLICIT_GENRE_SLUGS: &[&str] = &[
    "18",
    "adult-mature",
    "ahegao",
    "anal",
    "aunt",
    "bdsm",
    "big-ass",
    "big-breast",
    "big-breasts",
    "big-penis",
    "bikini",
    "blindfold",
    "bloody",
    "blowjob",
    "bondage",
    "boys",
    "collar",
    "condom",
    "cunnilingus",
    "defloration",
    "dilf",
    "double-penetration",
    "exhibitionism",
    "femdom",
    "fetish",
    "ffm-threesome",
    "fingering",
    "foot",
    "footjob",
    "futanari",
    "garter-belt",
    "group",
    "hairy",
    "handjob",
    "huge-breast",
    "incest",
    "inflation",
    "inverted-nipples",
    "lactation",
    "lingerie",
    "lolicon",
    "masturbation",
    "milf",
    "mind-break",
    "mind-control",
    "mmf-threesome",
    "mother",
    "nakadashi",
    "ntr",
    "omegaverse",
    "oyakodon",
    "paizuri",
    "pantyhose",
    "pregnant",
    "rape",
    "sex-toys",
    "shotacon",
    "sleeping",
    "small-breast",
    "sole-female",
    "sole-male",
    "stocking",
    "sumata",
    "sweating",
    "swimsuit",
    "tanlines",
    "tentacles",
    "uncensored",
    "unusual-pupils",
    "virginity",
    "x-ray",
];

pub const IGNORED_GENRE_SLUGS: &[&str] = &[
    "manga",
    "manhwa",
    "manhua",
    "webtoon",
    "webtoons",
    "web-comic",
    "webcomic",
    "comic",
    "mangatoon",
    "long-strip",
    "oneshot",
    "one-shot",
    "mtl",
    "project",
    "full-color",
    "story-arc",
    "multi-work-series",
    "swormanship",
    "tess",
];

pub fn is_sensitive_genre(slug: &str) -> bool {
    let key = normalize_genre_key(slug);
    SENSITIVE_GENRE_SLUGS.contains(&key.as_str())
        || EXPLICIT_GENRE_SLUGS.contains(&key.as_str())
}

static BASE_OVERRIDE: OnceLock<PathBuf> = OnceLock::new();
static DB_OVERRIDE: OnceLock<PathBuf> = OnceLock::new();
static DIST_OVERRIDE: OnceLock<PathBuf> = OnceLock::new();

fn absolute_path(path: PathBuf) -> Result<PathBuf, String> {
    if path.is_absolute() {
        return Ok(path);
    }
    std::env::current_dir()
        .map(|cwd| cwd.join(path))
        .map_err(|err| format!("gagal menentukan folder kerja: {err}"))
}

fn set_override(
    cell: &'static OnceLock<PathBuf>,
    path: PathBuf,
    label: &str,
) -> Result<(), String> {
    let path = absolute_path(path)?;
    if cell.set(path.clone()).is_err() {
        if cell.get() == Some(&path) {
            return Ok(());
        }
        let current = cell
            .get()
            .map(|value| value.display().to_string())
            .unwrap_or_default();
        return Err(format!(
            "{label} sudah diatur ke {current}, tidak bisa diganti ke {}",
            path.display()
        ));
    }
    Ok(())
}

/// Override the application data directory. Relative paths are resolved from
/// the current working directory.
pub fn set_base_dir(path: PathBuf) -> Result<(), String> {
    set_override(&BASE_OVERRIDE, path, "base dir")
}

/// Override the SQLite database file. Relative paths are resolved from the
/// configured base directory.
pub fn set_db_path(path: PathBuf) -> Result<(), String> {
    let path = if path.is_absolute() {
        path
    } else {
        base_dir().join(path)
    };
    set_override(&DB_OVERRIDE, path, "database")
}

/// Override the directory containing the built frontend (`index.html`,
/// `assets/`). Relative paths are resolved from the configured base directory.
pub fn set_dist_dir(path: PathBuf) -> Result<(), String> {
    let path = if path.is_absolute() {
        path
    } else {
        base_dir().join(path)
    };
    set_override(&DIST_OVERRIDE, path, "dist dir")
}

pub fn base_dir() -> PathBuf {
    if let Some(path) = BASE_OVERRIDE.get() {
        return path.clone();
    }
    static BASE: OnceLock<PathBuf> = OnceLock::new();
    BASE.get_or_init(|| {
        if let Ok(value) =
            std::env::var("MANGATERMUX_BASE_DIR").or_else(|_| std::env::var("TOONAMORA_BASE_DIR"))
        {
            return PathBuf::from(value);
        }
        let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        if cwd.join("play.db").exists() || cwd.join("toonamora-reader").exists() {
            return cwd;
        }
        let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        manifest.parent().map(PathBuf::from).unwrap_or(manifest)
    })
    .clone()
}

/// APK served by `/api/apk` to mobile-web visitors.
///
/// Android writes the installed APK's path to `apk.path`; desktop installs can
/// drop `toonamora.apk` into the data dir or point `TOONAMORA_APK` at a file.
pub fn apk_path() -> Option<PathBuf> {
    if let Ok(value) = std::env::var("TOONAMORA_APK").or_else(|_| std::env::var("MANGATERMUX_APK"))
    {
        let path = PathBuf::from(value);
        if path.is_file() {
            return Some(path);
        }
    }
    let bundled = base_dir().join("toonamora.apk");
    if bundled.is_file() {
        return Some(bundled);
    }
    let pointer = std::fs::read_to_string(base_dir().join("apk.path")).ok()?;
    let path = PathBuf::from(pointer.trim());
    path.is_file().then_some(path)
}

pub fn db_path() -> PathBuf {
    if let Some(path) = DB_OVERRIDE.get() {
        return path.clone();
    }
    std::env::var("MANGATERMUX_DB")
        .or_else(|_| std::env::var("TOONAMORA_DB"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| base_dir().join("play.db"))
}

pub fn dist_dir() -> PathBuf {
    if let Some(path) = DIST_OVERRIDE.get() {
        return path.clone();
    }
    std::env::var("MANGATERMUX_DIST")
        .or_else(|_| std::env::var("TOONAMORA_DIST"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| base_dir().join("toonamora-reader").join("dist"))
}

pub fn host_matches(host: &str, suffixes: &[&str]) -> bool {
    let host = host.trim().to_ascii_lowercase();
    suffixes
        .iter()
        .any(|suffix| host == *suffix || host.ends_with(&format!(".{suffix}")))
}

pub fn is_public_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => is_public_ipv4(v4),
        std::net::IpAddr::V6(v6) => {
            if let Some(mapped) = v6.to_ipv4_mapped() {
                return is_public_ipv4(mapped);
            }
            let segments = v6.segments();
            // IPv4-compatible ::a.b.c.d dan NAT64 64:ff9b::/96 divalidasi
            // berdasarkan IPv4 yang tertanam, bukan dianggap IPv6 publik.
            if segments[0..6].iter().all(|&segment| segment == 0)
                || (segments[0] == 0x0064
                    && segments[1] == 0xff9b
                    && segments[2..6].iter().all(|&segment| segment == 0))
            {
                let embedded = std::net::Ipv4Addr::new(
                    (segments[6] >> 8) as u8,
                    (segments[6] & 0xff) as u8,
                    (segments[7] >> 8) as u8,
                    (segments[7] & 0xff) as u8,
                );
                return is_public_ipv4(embedded);
            }
            if v6.is_unspecified() || v6.is_loopback() || v6.is_multicast() {
                return false;
            }
            if (segments[0] & 0xfe00) == 0xfc00 {
                return false; // fc00::/7 unique local
            }
            if (segments[0] & 0xffc0) == 0xfe80 || (segments[0] & 0xffc0) == 0xfec0 {
                return false; // link-local dan site-local deprecated
            }
            if segments[0] == 0x2001 && matches!(segments[1], 0x0000 | 0x0db8) {
                return false; // Teredo/ORCHID dan dokumentasi 2001:db8::/32
            }
            if segments[0] == 0x2002 {
                return false; // 6to4
            }
            if segments[0] == 0x0100 && segments[1..4].iter().all(|&segment| segment == 0) {
                return false; // 100::/64 discard
            }
            if segments[0] == 0x3fff {
                return false; // dokumentasi 3fff::/20
            }
            true
        }
    }
}

fn is_public_ipv4(ip: std::net::Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !(a == 0
        || a == 10
        || a == 127
        || a >= 224
        || (a == 100 && (64..=127).contains(&b))
        || (a == 169 && b == 254)
        || (a == 172 && (16..=31).contains(&b))
        || (a == 192 && b == 168)
        || (a == 192 && b == 0 && (c == 0 || c == 2))
        || (a == 192 && b == 88 && c == 99)
        || (a == 198 && matches!(b, 18 | 19))
        || (a == 198 && b == 51 && c == 100)
        || (a == 203 && b == 0 && c == 113))
}

pub fn is_wurmz_image_host(host: &str) -> bool {
    host_matches(host, WURMZ_IMAGE_HOST_SUFFIXES)
}

pub fn is_allowed_image_host(host: &str) -> bool {
    host_matches(host, ALLOWED_IMAGE_HOST_SUFFIXES) || is_wurmz_image_host(host)
}

pub fn is_allowed_chapter_url(raw: &str) -> bool {
    let Ok(url) = Url::parse(raw) else {
        return false;
    };
    if !matches!(url.scheme(), "http" | "https") {
        return false;
    }
    url.host_str()
        .map(|host| host_matches(host, ALLOWED_CHAPTER_HOST_SUFFIXES))
        .unwrap_or(false)
}

pub fn image_referer_for_host(host: &str) -> &'static str {
    let host = host.to_ascii_lowercase();
    if host.ends_with("voratoon.com") {
        "https://cdn.voratoon.com/"
    } else if is_wurmz_image_host(&host) {
        "https://wurmz.net/"
    } else if host.ends_with("cgb.my.id") || host.ends_with("cgbum.com") {
        "https://cgbum.com/"
    } else if host == "comicvine.gamespot.com" || host.ends_with(".comicvine.gamespot.com") {
        // ComicVine rejects requests carrying the Komiku referer with a reset.
        "https://comicvine.gamespot.com/"
    } else if host == "komiku.to"
        || host.ends_with(".komiku.to")
        || host == "mangaku.top"
        || host.ends_with(".mangaku.top")
    {
        "https://komiku.to/"
    } else {
        "https://komiku.org/"
    }
}

/// Komiku moved legacy chapter images to `img.mangaku.top` and thumbnails to
/// `thumbnail.komiku.to`. Cached rows from older builds still point at the
/// retired hosts, whose DNS no longer resolves, while the old `/upload5/` paths
/// are unchanged on `img.mangaku.top`.
const RETIRED_IMAGE_HOSTS: &[(&str, &str)] = &[
    ("img.komiku.org", "img.mangaku.top"),
    ("img.komiku.co.id", "img.mangaku.top"),
    ("img.komiku.id", "img.mangaku.top"),
    ("thumbnail.komiku.org", "thumbnail.komiku.to"),
];

/// New Komiku chapters use `img.komiku.to/pub/...`, while legacy chapters use
/// `img.mangaku.top/upload5/...`. Keep each host on the path it serves and
/// repair cached `/pub/` URLs that were previously rewritten to the old host.
pub fn normalize_legacy_image_url(raw: &str) -> String {
    let Ok(mut url) = Url::parse(raw) else {
        return raw.to_string();
    };
    let Some(host) = url.host_str().map(str::to_ascii_lowercase) else {
        return raw.to_string();
    };
    let path = url.path().to_string();
    let current = if host == "img.komiku.to" {
        if path.starts_with("/pub/") {
            None
        } else {
            Some("img.mangaku.top")
        }
    } else if host == "img.mangaku.top" && path.starts_with("/pub/") {
        Some("img.komiku.to")
    } else {
        RETIRED_IMAGE_HOSTS
            .iter()
            .find(|(retired, _)| *retired == host)
            .map(|(_, current)| *current)
    };
    let Some(current) = current else {
        return raw.to_string();
    };
    if url.set_host(Some(current)).is_ok() {
        url.to_string()
    } else {
        raw.to_string()
    }
}

pub fn to_proxy_image_url(raw: &str) -> String {
    let raw = raw.trim();
    if raw.is_empty() || raw.starts_with("/api/") {
        return raw.to_string();
    }
    // Protocol-relative URLs resolve to whichever host the page is served
    // from; treat them as unknown remote images instead of passing them on.
    if raw.starts_with("//") {
        return String::new();
    }
    if raw.starts_with('/') {
        // Only the app's own `/api/...` paths are valid local images; any
        // other leading slash is either malformed or could be interpreted as
        // a protocol-relative URL by the browser.
        return String::new();
    }
    let raw = normalize_legacy_image_url(raw);
    let Ok(url) = Url::parse(&raw) else {
        return String::new();
    };
    match url.scheme() {
        "http" | "https" => match url.host_str() {
            Some(host) if is_allowed_image_host(host) => {
                format!("/api/proxy_image?url={}", urlencoding::encode(&raw))
            }
            // A raw third-party URL would be fetched directly by the browser
            // and stored as embedded data of the embedding origin (for example
            // gamespot.com showing up under toonamora.my.id). Unknown hosts
            // lose the image instead of leaking a request to the WebView.
            _ => String::new(),
        },
        "data" | "blob" => raw,
        _ => String::new(),
    }
}

/// Walk arbitrary JSON and proxy every `cover` URL; unknown hosts are cleared so
/// the WebView never receives a raw third-party image URL.
pub fn translate_covers(value: &mut Value) {
    match value {
        Value::Object(map) => {
            for (key, child) in map.iter_mut() {
                if key == "cover" {
                    if let Some(raw) = child.as_str() {
                        *child = Value::String(to_proxy_image_url(raw));
                        continue;
                    }
                }
                translate_covers(child);
            }
        }
        Value::Array(items) => {
            for item in items {
                translate_covers(item);
            }
        }
        _ => {}
    }
}

pub fn genre_slug(name: &str) -> String {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"[^a-z0-9]+").unwrap());
    re.replace_all(&name.to_ascii_lowercase(), "-")
        .trim_matches('-')
        .to_string()
}

pub fn normalize_genre_key(slug: &str) -> String {
    let key = genre_slug(slug.split('/').next_back().unwrap_or(""));
    match key.as_str() {
        "advanture" => "adventure",
        "aksi" => "action",
        "fantasi" => "fantasy",
        "horor" => "horror",
        "komedi" => "comedy",
        "misteri" => "mystery",
        "olahraga" | "sport" => "sports",
        "petualangan" => "adventure",
        "psikologis" => "psychological",
        "romantis" => "romance",
        "sejarah" => "historical",
        "parodi" => "parody",
        "demon" => "demons",
        "monster" => "monsters",
        "beast" => "beasts",
        "ghost" => "ghosts",
        "vampire" => "vampires",
        "alien" => "aliens",
        "animal" => "animals",
        "dungeon" => "dungeons",
        "game" | "games" | "video-games" => "game",
        "yakuza" | "yakuzas" => "yakuza",
        "martial-art" | "bela-diri" => "martial-arts",
        "genderswap" => "gender-bender",
        "supranatural" => "supernatural",
        "fiksi-ilmiah" => "sci-fi",
        "shoujog" | "shoujo-g" => "shoujo",
        "shounenb" | "shounen-b" => "shounen",
        "seinenm" | "seinen-m" => "seinen",
        "joseiw" | "josei-w" => "josei",
        "mc-rebirth" => "reincarnation",
        "crossdress" => "crossdressing",
        "nonhuman" => "non-human",
        "office" => "office-workers",
        "emperor-s-daughter" | "emperor-s-daughte" | "emperors-daughter" => "emperors-daughter",
        "obssesive" | "obsessive-love" => "obsession",
        "delinguents" => "delinquents",
        "cheating-infidelity" | "infidelity" => "cheating",
        "criminal" => "crime",
        "fight" | "fighting" => "fight",
        "netorare" => "ntr",
        "yaoi-bl" => "yaoi",
        "yuri-gl" | "girls-love" => "yuri",
        "xray" => "x-ray",
        "adultmature" => "adult-mature",
        "omegavers-smut" | "omegaverse-smut" => "omegaverse",
        "webcomic" | "web-comic" | "webtoon" | "webtoons" => "webtoons",
        "tamat" => "end",
        "kehidupan-sekolah" => "school-life",
        "potongan-kehidupan" => "slice-of-life",
        "one-shot" => "one-shot",
        _ => key.as_str(),
    }
    .to_string()
}

pub fn is_indexable_genre(slug: &str) -> bool {
    let key = normalize_genre_key(slug);
    !key.is_empty() && !IGNORED_GENRE_SLUGS.contains(&key.as_str())
}

pub fn genre_display_name(slug: &str) -> String {
    let special = match slug {
        "4-koma" => "4-Koma",
        "bdsm" => "BDSM",
        "dilf" => "DILF",
        "ffm-threesome" => "FFM Threesome",
        "milf" => "MILF",
        "mmf-threesome" => "MMF Threesome",
        "ntr" => "NTR",
        "sci-fi" => "Sci-Fi",
        "school-life" => "School Life",
        "slice-of-life" => "Slice of Life",
        "martial-arts" => "Martial Arts",
        "gender-bender" => "Gender Bender",
        "one-shot" => "One Shot",
        "super-power" => "Super Power",
        "shoujo-ai" => "Shoujo Ai",
        "shounen-ai" => "Shounen Ai",
        "x-ray" => "X-Ray",
        _ => "",
    };
    if !special.is_empty() {
        return special.to_string();
    }
    slug.split('-')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

pub fn genre_name_override(slug: &str) -> Option<&'static str> {
    Some(match slug {
        "18" => "18+",
        "fantasy" => "Fantasi",
        "romance" => "Romantis",
        "comedy" => "Komedi",
        "horror" => "Horor",
        "mystery" => "Misteri",
        "adventure" => "Petualangan",
        "historical" => "Sejarah",
        "psychological" => "Psikologis",
        "sports" | "sport" => "Olahraga",
        "school-life" => "School Life",
        "slice-of-life" => "Slice of Life",
        "sci-fi" => "Sci-Fi",
        "martial-arts" => "Martial Arts",
        "super-power" => "Super Power",
        "gender-bender" => "Gender Bender",
        "one-shot" => "One Shot",
        "shoujo-ai" => "Shoujo Ai",
        "shounen-ai" => "Shounen Ai",
        "emperors-daughter" => "Emperor's Daughter",
        _ => return None,
    })
}

#[derive(Clone, Debug, Default)]
pub struct UserFilters {
    pub age: i32,
    pub blocked: Vec<String>,
}

pub fn user_filters(
    headers: &axum::http::HeaderMap,
    query: Option<&std::collections::HashMap<String, String>>,
) -> UserFilters {
    let mut age_raw = query
        .and_then(|q| q.get("user_age"))
        .cloned()
        .unwrap_or_default();
    let mut blocked_raw = query
        .and_then(|q| q.get("blocked_genres"))
        .cloned()
        .unwrap_or_default();

    if age_raw.is_empty() {
        age_raw = headers
            .get("x-user-age")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("99")
            .to_string();
    }
    if blocked_raw.is_empty() {
        blocked_raw = headers
            .get("x-blocked-genres")
            .and_then(|v| v.to_str().ok())
            .unwrap_or("[]")
            .to_string();
    }

    let age = age_raw.parse::<i32>().unwrap_or(99);
    let mut blocked: Vec<String> = serde_json::from_str::<Vec<String>>(&blocked_raw)
        .unwrap_or_else(|_| {
            blocked_raw
                .split(',')
                .map(|part| part.trim().trim_matches('"').to_ascii_lowercase())
                .filter(|part| !part.is_empty())
                .collect()
        })
        .into_iter()
        .map(|part| normalize_genre_key(part.trim()))
        .filter(|part| !part.is_empty())
        .collect();
    blocked.sort();
    blocked.dedup();

    UserFilters { age, blocked }
}

pub fn rating_required_age(rating: &str) -> Option<i32> {
    static RE: OnceLock<Regex> = OnceLock::new();
    let re = RE.get_or_init(|| Regex::new(r"(\d+)\+").unwrap());
    re.captures(rating)
        .and_then(|cap| cap.get(1))
        .and_then(|m| m.as_str().parse::<i32>().ok())
}

pub fn is_manga_blocked(
    genres: &[String],
    metadata: &std::collections::BTreeMap<String, String>,
    filters: &UserFilters,
) -> Option<String> {
    for genre in genres {
        let key = normalize_genre_key(genre);
        if filters
            .blocked
            .iter()
            .any(|blocked| normalize_genre_key(blocked) == key)
        {
            return Some(format!("Genre diblokir: {genre}"));
        }
    }
    let rating = metadata
        .get("Rating:")
        .or_else(|| metadata.get("Rating"))
        .cloned()
        .unwrap_or_default();
    if let Some(required) = rating_required_age(&rating) {
        if filters.age < required {
            return Some(format!(
                "Rating usia diblokir: {rating} (Usia Anda: {})",
                filters.age
            ));
        }
    }
    None
}

/// Daftar genre pada judul yang sedang diblokir filter pengguna.
pub fn blocked_genre_names(
    genres: &[String],
    metadata: &std::collections::BTreeMap<String, String>,
    filters: &UserFilters,
) -> Vec<String> {
    let blocked: std::collections::HashSet<String> = filters
        .blocked
        .iter()
        .map(|genre| normalize_genre_key(genre))
        .filter(|key| !key.is_empty())
        .collect();
    let mut names = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for genre in genres {
        let label = genre.trim();
        let key = normalize_genre_key(label);
        if label.is_empty() || key.is_empty() || !blocked.contains(&key) || !seen.insert(key) {
            continue;
        }
        names.push(label.to_string());
    }
    let adult_raw = metadata
        .get("_is_adult")
        .map(|value| value.trim().to_ascii_lowercase())
        .unwrap_or_default();
    let is_adult = matches!(adult_raw.as_str(), "1" | "true" | "yes");
    if is_adult && (filters.age < 18 || blocked.contains("adult")) && !seen.contains("adult") {
        names.push("Adult".to_string());
    }
    names
}

pub fn strip_title_prefix(raw: &str) -> String {
    raw.trim()
        .trim_start_matches("Baca Komik ")
        .trim_start_matches("Baca Manga ")
        .trim_start_matches("Baca Manhwa ")
        .trim_start_matches("Baca Manhua ")
        .trim()
        .to_string()
}

/// Percent-decodes a URL slug so fallback titles never show escapes such as
/// `%e5%8d%8d` when the upstream heading can't be read.
pub fn decode_slug(raw: &str) -> String {
    urlencoding::decode(raw)
        .map(|value| value.into_owned())
        .unwrap_or_else(|_| raw.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn genre_aliases_collapse_to_one_key() {
        assert_eq!(normalize_genre_key("Fantasi"), "fantasy");
        assert_eq!(normalize_genre_key("genre/fantasy"), "fantasy");
        assert_eq!(normalize_genre_key("Horor"), "horror");
        assert_eq!(normalize_genre_key("Romantis"), "romance");
        assert_eq!(normalize_genre_key("olahraga"), "sports");
        assert_eq!(normalize_genre_key("Petualangan"), "adventure");
        assert_eq!(normalize_genre_key("Beast"), "beasts");
        assert_eq!(normalize_genre_key("Emperor's Daughter"), "emperors-daughter");
        assert_eq!(normalize_genre_key("Sci Fi"), "sci-fi");
        assert_eq!(normalize_genre_key("Web Comic"), "webtoons");
        assert_eq!(normalize_genre_key("Office Workers"), "office-workers");
        assert_eq!(normalize_genre_key("game"), normalize_genre_key("Video Games"));
    }

    #[test]
    fn indonesian_genre_aliases_match_frontend() {
        assert_eq!(normalize_genre_key("Aksi"), "action");
        assert_eq!(normalize_genre_key("Bela Diri"), "martial-arts");
        assert_eq!(normalize_genre_key("Fiksi Ilmiah"), "sci-fi");
        assert_eq!(normalize_genre_key("Kehidupan Sekolah"), "school-life");
        assert_eq!(normalize_genre_key("Potongan Kehidupan"), "slice-of-life");
        assert_eq!(normalize_genre_key("Tamat"), "end");
    }

    #[test]
    fn blocked_genres_are_normalized_before_filtering() {
        let mut query = std::collections::HashMap::new();
        query.insert(
            "blocked_genres".to_string(),
            "[\"genre/fantasy\",\"School Life\",\"Romantis\"]".to_string(),
        );
        let filters = user_filters(&axum::http::HeaderMap::new(), Some(&query));
        assert_eq!(
            filters.blocked,
            vec!["fantasy", "romance", "school-life"]
        );
    }

    #[test]
    fn format_tags_are_not_genres() {
        assert!(IGNORED_GENRE_SLUGS.contains(&normalize_genre_key("Manhwa").as_str()));
        assert!(IGNORED_GENRE_SLUGS.contains(&normalize_genre_key("One Shot").as_str()));
        assert!(IGNORED_GENRE_SLUGS.contains(&normalize_genre_key("Full Color").as_str()));
        assert!(IGNORED_GENRE_SLUGS.contains(&normalize_genre_key("MTL").as_str()));
    }

    #[test]
    fn sensitive_genre_taxonomy_has_84_unique_slugs() {
        let mut all: Vec<&str> = SENSITIVE_GENRE_SLUGS
            .iter()
            .chain(EXPLICIT_GENRE_SLUGS.iter())
            .copied()
            .collect();
        assert_eq!(all.len(), 84);
        all.sort_unstable();
        all.dedup();
        assert_eq!(all.len(), 84);
        assert!(all.iter().all(|slug| is_sensitive_genre(slug)));
    }

    #[test]
    fn explicit_tags_are_sensitive() {
        assert!(is_sensitive_genre("Ahegao"));
        assert!(is_sensitive_genre("Yaoi BL"));
        assert!(is_sensitive_genre("Omegaverse Smut"));
        assert!(!is_sensitive_genre("Action"));
        assert!(!is_sensitive_genre("Cooking"));
    }

    #[test]
    fn normalization_is_idempotent() {
        for genre in ["Fantasi", "Emperor's Daughter", "Video Games", "Sci Fi"] {
            let once = normalize_genre_key(genre);
            assert_eq!(normalize_genre_key(&once), once);
        }
    }

    #[test]
    fn retired_thumbnail_host_moves_to_current_mirror() {
        assert_eq!(
            normalize_legacy_image_url(
                "https://thumbnail.komiku.org/uploads/manga/study-group/manga_thumbnail.jpg?w=500"
            ),
            "https://thumbnail.komiku.to/uploads/manga/study-group/manga_thumbnail.jpg?w=500"
        );
        assert_eq!(
            normalize_legacy_image_url("https://thumbnail.komiku.to/a.webp?w=500"),
            "https://thumbnail.komiku.to/a.webp?w=500"
        );
    }

    #[test]
    fn retired_chapter_hosts_move_to_current_mirror() {
        for host in ["img.komiku.org", "img.komiku.co.id", "img.komiku.id"] {
            assert_eq!(
                normalize_legacy_image_url(&format!(
                    "https://{host}/upload5/manga/1/2026-12-05/1.webp"
                )),
                "https://img.mangaku.top/upload5/manga/1/2026-12-05/1.webp"
            );
        }
        assert_eq!(
            normalize_legacy_image_url("https://img.komiku.to/pub/job-change-log/chapter-61/page/1.webp"),
            "https://img.komiku.to/pub/job-change-log/chapter-61/page/1.webp"
        );
        assert_eq!(
            normalize_legacy_image_url("https://img.komiku.to/upload5/manga/1/1.webp"),
            "https://img.mangaku.top/upload5/manga/1/1.webp"
        );
        assert_eq!(
            normalize_legacy_image_url("https://img.mangaku.top/pub/job-change-log/chapter-61/page/1.webp"),
            "https://img.komiku.to/pub/job-change-log/chapter-61/page/1.webp"
        );
        assert_eq!(
            normalize_legacy_image_url("https://img.mangaku.top/upload5/manga/1/1.webp"),
            "https://img.mangaku.top/upload5/manga/1/1.webp"
        );
        assert_eq!(
            normalize_legacy_image_url("https://cdn.example.com/a.webp"),
            "https://cdn.example.com/a.webp"
        );
    }

    #[test]
    fn legacy_covers_are_proxied_through_the_mirror() {
        let proxied = to_proxy_image_url(
            "https://thumbnail.komiku.org/new/img/images/2026/05/13/cover.jpg?w=500",
        );
        assert!(proxied.starts_with("/api/proxy_image?url="));
        assert!(proxied.contains("thumbnail.komiku.to"));
        assert!(!proxied.contains("thumbnail.komiku.org"));
    }

    #[test]
    fn third_party_covers_are_proxied_or_dropped() {
        for raw in [
            "https://img.cgbum.com/covers/uji/cover.webp",
            "https://cdn-2.uqni.net/users/588/2026/12/page.png",
            "https://comicvine.gamespot.com/a/uploads/scale_small/1/cover.jpg",
        ] {
            let proxied = to_proxy_image_url(raw);
            assert!(proxied.starts_with("/api/proxy_image?url="), "{raw}");
            assert!(!proxied.contains("://"), "{raw}");
        }
        assert_eq!(to_proxy_image_url("https://tracker.example/pixel.png"), "");
        assert_eq!(to_proxy_image_url("//tracker.example/pixel.png"), "");
        assert_eq!(to_proxy_image_url(" //tracker.example/pixel.png"), "");
        assert_eq!(to_proxy_image_url("/\\tracker.example/pixel.png"), "");
        assert_eq!(to_proxy_image_url("javascript:alert(1)"), "");
        assert_eq!(
            to_proxy_image_url("/api/proxy_image?url=https%3A%2F%2Fexample.com%2Fa.jpg"),
            "/api/proxy_image?url=https%3A%2F%2Fexample.com%2Fa.jpg"
        );
    }

    #[test]
    fn wurmz_cdn_images_are_proxied() {
        for raw in [
            "https://i00.img00.org/_f/3b/page.webp",
            "https://i09.img01.org/_f/3b/page.webp",
            "https://i03.img02.org/_f/3b/page.webp",
            "https://cdn.kiryuu.io/D/series/1/1.jpg",
            "https://hwg.imgsvr.my.id/comic/series/chapter/001.webp",
            "https://img.klikcdn.com/data-manga/page/1.jpg",
            "https://kiru.kyut.dev/wp-content/scr/O/one-piece-academy/2/1.jpg",
            "https://srvr1.bid-cdn.cloud/R/series/Chapter-50/001.webp",
            "https://blogger.googleusercontent.com/img/b/abc/s0/001.webp",
        ] {
            let parsed = Url::parse(raw).unwrap();
            let host = parsed.host_str().unwrap();
            assert!(is_allowed_image_host(host), "{host}");
            let proxied = to_proxy_image_url(raw);
            assert!(proxied.starts_with("/api/proxy_image?url="), "{raw}");
            assert!(!proxied.contains("://"), "{raw}");
        }
        assert!(!is_allowed_image_host("img00.org.evil.example"));
        assert!(!is_allowed_image_host("cdn.kiryuu.io.evil.example"));
    }

    #[test]
    fn private_and_reserved_ips_are_rejected() {
        use std::net::IpAddr;
        for ip in [
            "127.0.0.1",
            "10.0.0.1",
            "172.16.0.1",
            "192.168.1.1",
            "169.254.169.254",
            "100.64.0.1",
            "0.0.0.0",
            "224.0.0.1",
            "::1",
            "::",
            "::ffff:127.0.0.1",
            "fc00::1",
            "fe80::1",
            "64:ff9b::7f00:1",
        ] {
            let parsed: IpAddr = ip.parse().unwrap();
            assert!(!is_public_ip(parsed), "{ip}");
        }
        for ip in [
            "104.21.68.74",
            "142.251.152.13",
            "2606:4700:3031::ac43:9104",
            "64:ff9b::6815:444a",
        ] {
            let parsed: IpAddr = ip.parse().unwrap();
            assert!(is_public_ip(parsed), "{ip}");
        }
    }

    #[test]
    fn translate_covers_clears_unknown_hosts() {
        let mut value = serde_json::json!({
            "cover": "https://tracker.example/pixel.png",
            "nested": [
                {"cover": "https://img.cgbum.com/covers/uji/cover.webp"},
                {"cover": "https://thumbnail.komiku.to/a.webp?w=500"}
            ]
        });
        translate_covers(&mut value);
        assert_eq!(value["cover"], "");
        assert!(
            value["nested"][0]["cover"]
                .as_str()
                .unwrap()
                .starts_with("/api/proxy_image?url=")
        );
        assert!(
            value["nested"][1]["cover"]
                .as_str()
                .unwrap()
                .starts_with("/api/proxy_image?url=")
        );
    }

    #[test]
    fn image_referers_match_their_cdn() {
        assert_eq!(
            image_referer_for_host("img.cgbum.com"),
            "https://cgbum.com/"
        );
        for host in [
            "cdn-2.uqni.net",
            "i00.img00.org",
            "i09.img01.org",
            "i03.img02.org",
            "cdn.kiryuu.io",
            "hwg.imgsvr.my.id",
            "img.klikcdn.com",
            "kiru.kyut.dev",
            "srvr1.bid-cdn.cloud",
            "blogger.googleusercontent.com",
        ] {
            assert_eq!(image_referer_for_host(host), "https://wurmz.net/", "{host}");
        }
        assert_eq!(
            image_referer_for_host("comicvine.gamespot.com"),
            "https://comicvine.gamespot.com/"
        );
        assert_eq!(
            image_referer_for_host("image.komiku.to"),
            "https://komiku.to/"
        );
        assert_eq!(
            image_referer_for_host("img.mangaku.top"),
            "https://komiku.to/"
        );
        assert_eq!(image_referer_for_host("img.komiku.org"), "https://komiku.org/");
    }
}
