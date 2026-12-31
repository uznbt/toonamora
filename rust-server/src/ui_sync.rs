//! Sinkronisasi bundel UI terpisah dari APK dan desktop.
//!
//! Frontend bisa dirilis lewat rilis GitHub `ui-data` tanpa membangun ulang
//! APK atau binary desktop. Modul ini mengambil `ui-manifest.json`, memeriksa
//! kompatibilitas versi aplikasi, mengunduh `ui.zip`, memverifikasi ukuran dan
//! SHA-256, mengekstraknya ke folder versi di `<base_dir>/ui`, lalu
//! mengaktifkan versi itu secara atomik. Handler statis core menyajikan folder
//! aktif lebih dulu sebelum `dist` di disk (khusus standalone/debug).

use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::{LazyLock, Mutex, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;
use url::Url;

use crate::util;

const DEFAULT_MANIFEST_URL: &str =
    "https://github.com/uznbt/toonamora/releases/download/ui-data/ui-manifest.json";
const MANIFEST_URL_ENV: &str = "TOONAMORA_UI_MANIFEST_URL";
const AUTO_UPDATE_ENV: &str = "TOONAMORA_UI_AUTO_UPDATE";
const MAX_MANIFEST_BYTES: u64 = 64 * 1024;
const MIN_UI_BYTES: u64 = 1024;
const MAX_UI_BYTES: u64 = 64 * 1024 * 1024;
const MAX_EXTRACTED_BYTES: u64 = 256 * 1024 * 1024;
const MAX_UI_ENTRIES: usize = 4096;
const MANIFEST_ATTEMPTS: usize = 4;
const DOWNLOAD_ATTEMPTS: usize = 6;
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(10 * 60);
const DOWNLOAD_IDLE_TIMEOUT: Duration = Duration::from_secs(60);
const CHECK_INTERVAL: Duration = Duration::from_secs(6 * 60 * 60);
const STARTUP_CHECK_DELAY: Duration = Duration::from_secs(10);
const LAST_CHECK_FILE: &str = "last-check";

fn client() -> &'static reqwest::Client {
    static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
        reqwest::Client::builder()
            .user_agent("ToonAmora-UI/1.0")
            .timeout(Duration::from_secs(30))
            .redirect(reqwest::redirect::Policy::limited(10))
            .build()
            .expect("ui HTTP client")
    });
    &CLIENT
}

#[derive(Clone, Debug, Deserialize, Serialize)]
struct Manifest {
    schema: u32,
    version: u64,
    file: String,
    size: u64,
    sha256: String,
    min_app_version: String,
    #[serde(default)]
    commit: String,
}

impl Manifest {
    fn parse(bytes: &[u8]) -> Result<Self, String> {
        let mut manifest: Self = serde_json::from_slice(bytes)
            .map_err(|err| format!("manifest UI tidak valid: {err}"))?;
        if manifest.schema != 1 {
            return Err(format!(
                "skema manifest UI {} tidak didukung",
                manifest.schema
            ));
        }
        if manifest.version == 0 {
            return Err("versi UI di manifest tidak valid".to_string());
        }
        if !valid_ui_filename(&manifest.file) {
            return Err("nama berkas UI di manifest tidak valid".to_string());
        }
        if !(MIN_UI_BYTES..=MAX_UI_BYTES).contains(&manifest.size) {
            return Err(format!(
                "ukuran UI di manifest tidak wajar: {}",
                manifest.size
            ));
        }
        let digest = manifest
            .sha256
            .trim()
            .trim_start_matches("sha256:")
            .to_ascii_lowercase();
        if digest.len() != 64 || !digest.bytes().all(|byte| byte.is_ascii_hexdigit()) {
            return Err("SHA-256 UI di manifest tidak valid".to_string());
        }
        manifest.sha256 = digest;
        let min_version = manifest.min_app_version.trim().trim_start_matches('v');
        if parse_version(min_version).is_none() {
            return Err("min_app_version UI di manifest tidak valid".to_string());
        }
        manifest.min_app_version = min_version.to_string();
        manifest.commit = manifest.commit.trim().to_string();
        Ok(manifest)
    }
}

fn valid_ui_filename(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 128
        && name.ends_with(".zip")
        && !name.starts_with('.')
        && !name.contains("..")
        && name
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_'))
}

fn trusted_ui_url(url: &Url) -> bool {
    if url.scheme() != "https" {
        return false;
    }
    let Some(host) = url.host_str() else {
        return false;
    };
    let host = host.to_ascii_lowercase();
    host == "github.com"
        || host == "api.github.com"
        || host.ends_with(".githubusercontent.com")
}

fn resolve_asset_url(
    manifest_url: &str,
    file: &str,
    trusted_only: bool,
) -> Result<String, String> {
    let base = Url::parse(manifest_url)
        .map_err(|err| format!("URL manifest UI tidak valid: {err}"))?;
    if !matches!(base.scheme(), "http" | "https") {
        return Err("URL manifest UI harus HTTP atau HTTPS".to_string());
    }
    if trusted_only && !trusted_ui_url(&base) {
        return Err("URL manifest UI harus berasal dari GitHub".to_string());
    }
    let asset = base
        .join(file)
        .map_err(|err| format!("URL berkas UI tidak valid: {err}"))?;
    if !matches!(asset.scheme(), "http" | "https") {
        return Err("URL berkas UI harus HTTP atau HTTPS".to_string());
    }
    if trusted_only && !trusted_ui_url(&asset) {
        return Err("URL berkas UI harus berasal dari GitHub".to_string());
    }
    Ok(asset.into())
}

struct FetchFailure {
    message: String,
    retryable: bool,
}

async fn fetch_manifest_once(
    manifest_url: &str,
    trusted_only: bool,
) -> Result<(Manifest, String), FetchFailure> {
    let response = client()
        .get(manifest_url)
        .header(reqwest::header::ACCEPT, "application/json")
        .send()
        .await
        .map_err(|err| FetchFailure {
            message: format!("gagal menghubungi server UI: {err}"),
            retryable: true,
        })?;
    let status = response.status();
    if !status.is_success() {
        let retryable = status.is_server_error() || matches!(status.as_u16(), 403 | 408 | 429);
        return Err(FetchFailure {
            message: format!("server UI menjawab {status}"),
            retryable,
        });
    }
    if let Some(length) = response.content_length() {
        if length > MAX_MANIFEST_BYTES {
            return Err(FetchFailure {
                message: "manifest UI terlalu besar".to_string(),
                retryable: false,
            });
        }
    }
    let mut stream = response.bytes_stream();
    let mut body = Vec::new();
    loop {
        let chunk = match tokio::time::timeout(Duration::from_secs(30), stream.next()).await {
            Ok(Some(Ok(chunk))) => chunk,
            Ok(Some(Err(err))) => {
                return Err(FetchFailure {
                    message: format!("gagal membaca manifest UI: {err}"),
                    retryable: true,
                });
            }
            Ok(None) => break,
            Err(_) => {
                return Err(FetchFailure {
                    message: "koneksi manifest UI terlalu lama".to_string(),
                    retryable: true,
                });
            }
        };
        if body.len() as u64 + chunk.len() as u64 > MAX_MANIFEST_BYTES {
            return Err(FetchFailure {
                message: "manifest UI terlalu besar".to_string(),
                retryable: false,
            });
        }
        body.extend_from_slice(&chunk);
    }
    let manifest = Manifest::parse(&body).map_err(|message| FetchFailure {
        message,
        retryable: false,
    })?;
    let asset_url = resolve_asset_url(manifest_url, &manifest.file, trusted_only).map_err(
        |message| FetchFailure {
            message,
            retryable: false,
        },
    )?;
    Ok((manifest, asset_url))
}

async fn fetch_manifest(
    manifest_url: &str,
    trusted_only: bool,
) -> Result<(Manifest, String), String> {
    let mut last_error = String::from("manifest UI gagal diunduh");
    for attempt in 1..=MANIFEST_ATTEMPTS {
        match fetch_manifest_once(manifest_url, trusted_only).await {
            Ok(result) => return Ok(result),
            Err(err) => {
                last_error = err.message;
                if !err.retryable || attempt == MANIFEST_ATTEMPTS {
                    break;
                }
                sleep_backoff(attempt).await;
            }
        }
    }
    Err(last_error)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Phase {
    Idle,
    Checking,
    Downloading,
    Verifying,
    Installing,
    Ready,
    Incompatible,
    Error,
}

impl Default for Phase {
    fn default() -> Self {
        Self::Idle
    }
}

impl Phase {
    fn as_str(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Checking => "checking",
            Self::Downloading => "downloading",
            Self::Verifying => "verifying",
            Self::Installing => "installing",
            Self::Ready => "ready",
            Self::Incompatible => "incompatible",
            Self::Error => "error",
        }
    }
}

#[derive(Clone, Debug, Default)]
struct StatusData {
    phase: Phase,
    downloaded: u64,
    total: u64,
    error: Option<String>,
}

static STATUS: LazyLock<Mutex<StatusData>> = LazyLock::new(|| Mutex::new(StatusData::default()));
static CHECK_LOCK: LazyLock<tokio::sync::Mutex<()>> = LazyLock::new(|| tokio::sync::Mutex::new(()));

#[derive(Clone, Debug)]
struct ActiveUi {
    version: u64,
    dir: PathBuf,
}

static ACTIVE: RwLock<Option<ActiveUi>> = RwLock::new(None);

#[derive(Serialize, Deserialize)]
struct ActivePointer {
    version: u64,
    #[serde(default)]
    min_app_version: String,
}

fn lock_status() -> std::sync::MutexGuard<'static, StatusData> {
    STATUS
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn update_status(update: impl FnOnce(&mut StatusData)) {
    let mut state = lock_status();
    update(&mut state);
}

fn set_phase(phase: Phase) {
    update_status(|state| {
        state.phase = phase;
        state.error = None;
    });
}

fn set_download_progress(downloaded: u64, total: u64) {
    update_status(|state| {
        state.phase = Phase::Downloading;
        state.downloaded = downloaded;
        state.total = total;
        state.error = None;
    });
}

fn ui_dir() -> PathBuf {
    util::base_dir().join("ui")
}

fn active_snapshot() -> Option<ActiveUi> {
    ACTIVE
        .read()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
        .clone()
}

pub fn active_version() -> Option<u64> {
    active_snapshot().map(|active| active.version)
}

/// Baca `index.html` dari UI aktif beserta versinya dalam satu snapshot.
pub fn active_index() -> Option<(u64, Vec<u8>)> {
    let active = active_snapshot()?;
    let bytes = std::fs::read(active.dir.join("index.html")).ok()?;
    Some((active.version, bytes))
}

/// Baca satu aset dari folder UI aktif. Path harus relatif dan aman.
pub fn read_active_asset(path: &str) -> Option<Vec<u8>> {
    let active = active_snapshot()?;
    let relative = safe_relative(path)?;
    std::fs::read(active.dir.join(relative)).ok()
}

pub fn status_json() -> Value {
    let version = active_version();
    let state = lock_status();
    let percent = if state.total > 0 {
        ((state.downloaded.min(state.total) as f64 / state.total as f64) * 100.0).round() as u64
    } else if state.phase == Phase::Ready {
        100
    } else {
        0
    };
    json!({
        "active": version.is_some(),
        "version": version.unwrap_or(0),
        "phase": state.phase.as_str(),
        "downloaded": state.downloaded,
        "total": state.total,
        "percent": percent,
        "error": state.error,
    })
}

fn safe_relative(raw: &str) -> Option<PathBuf> {
    let raw = raw.trim_start_matches('/');
    if raw.is_empty() || raw.contains('\0') || raw.contains('\\') {
        return None;
    }
    let mut relative = PathBuf::new();
    for component in Path::new(raw).components() {
        match component {
            Component::Normal(part) => relative.push(part),
            _ => return None,
        }
    }
    (!relative.as_os_str().is_empty()).then_some(relative)
}

fn parse_version(value: &str) -> Option<Vec<u64>> {
    let trimmed = value.trim().trim_start_matches('v');
    let core = trimmed.split(['-', '+']).next()?;
    if core.is_empty() {
        return None;
    }
    let parts: Vec<u64> = core
        .split('.')
        .map(|part| part.parse::<u64>().ok())
        .collect::<Option<_>>()?;
    if parts.is_empty() || parts.len() > 4 {
        return None;
    }
    Some(parts)
}

fn version_at_least(current: &str, minimum: &str) -> bool {
    let (Some(current), Some(minimum)) = (parse_version(current), parse_version(minimum)) else {
        return false;
    };
    let len = current.len().max(minimum.len());
    for index in 0..len {
        let left = current.get(index).copied().unwrap_or(0);
        let right = minimum.get(index).copied().unwrap_or(0);
        if left != right {
            return left > right;
        }
    }
    true
}

fn manifest_source() -> (String, bool) {
    match std::env::var(MANIFEST_URL_ENV) {
        Ok(value) if !value.trim().is_empty() => (value.trim().to_string(), true),
        _ => (DEFAULT_MANIFEST_URL.to_string(), false),
    }
}

fn auto_update_enabled() -> bool {
    if let Ok(value) = std::env::var(AUTO_UPDATE_ENV) {
        let value = value.trim().to_ascii_lowercase();
        return matches!(value.as_str(), "1" | "true" | "yes" | "on");
    }
    // Build pengembangan tidak boleh menimpa `dist` lokal dengan rilis publik
    // kecuali pengujian mengarahkan URL manifest secara eksplisit.
    if let Ok(value) = std::env::var(MANIFEST_URL_ENV) {
        if !value.trim().is_empty() {
            return true;
        }
    }
    // APK Android dan build rilis desktop tidak membawa UI ter-embed.
    if cfg!(target_os = "android") {
        return true;
    }
    !cfg!(debug_assertions)
}

async fn existing_len(path: &Path) -> u64 {
    tokio::fs::metadata(path)
        .await
        .map(|meta| if meta.is_file() { meta.len() } else { 0 })
        .unwrap_or(0)
}

async fn file_sha256(path: &Path) -> Result<String, String> {
    let path = path.to_path_buf();
    tokio::task::spawn_blocking(move || -> std::io::Result<String> {
        let mut file = std::fs::File::open(&path)?;
        let mut hasher = Sha256::new();
        let mut buffer = [0u8; 1 << 20];
        loop {
            let read = file.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            hasher.update(&buffer[..read]);
        }
        Ok(hex::encode(hasher.finalize()))
    })
    .await
    .map_err(|err| format!("gagal memeriksa checksum UI: {err}"))?
    .map_err(|err| format!("gagal membaca UI: {err}"))
}

async fn download_ui(url: &str, manifest: &Manifest, path: &Path) -> Result<(), String> {
    let mut last_error = String::from("unduhan UI gagal");
    for attempt in 1..=DOWNLOAD_ATTEMPTS {
        let mut existing = existing_len(path).await;
        if existing > manifest.size {
            let _ = tokio::fs::remove_file(path).await;
            existing = 0;
        }
        set_download_progress(existing, manifest.size);

        if existing == manifest.size {
            set_phase(Phase::Verifying);
            match file_sha256(path).await {
                Ok(hash) if hash.eq_ignore_ascii_case(&manifest.sha256) => return Ok(()),
                Ok(_) => {
                    let _ = tokio::fs::remove_file(path).await;
                    set_download_progress(0, manifest.size);
                    last_error = "checksum UI tidak cocok".to_string();
                }
                Err(err) => last_error = err,
            }
            if attempt == DOWNLOAD_ATTEMPTS {
                break;
            }
            sleep_backoff(attempt).await;
            continue;
        }

        let mut request = client()
            .get(url)
            .timeout(DOWNLOAD_TIMEOUT)
            .header(reqwest::header::ACCEPT_ENCODING, "identity");
        if existing > 0 {
            request = request.header(reqwest::header::RANGE, format!("bytes={existing}-"));
        }
        let response = match request.send().await {
            Ok(response) => response,
            Err(err) => {
                last_error = format!("gagal mengunduh UI: {err}");
                if attempt < DOWNLOAD_ATTEMPTS {
                    sleep_backoff(attempt).await;
                }
                continue;
            }
        };
        let status = response.status();
        if status.as_u16() == 416 {
            let _ = tokio::fs::remove_file(path).await;
            set_download_progress(0, manifest.size);
            last_error = "server menolak rentang lanjutan unduhan UI".to_string();
            if attempt < DOWNLOAD_ATTEMPTS {
                sleep_backoff(attempt).await;
            }
            continue;
        }
        if !status.is_success() {
            last_error = format!("server UI menolak unduhan ({status})");
            if status.is_client_error() && !matches!(status.as_u16(), 408 | 429) {
                return Err(last_error);
            }
            if attempt < DOWNLOAD_ATTEMPTS {
                sleep_backoff(attempt).await;
            }
            continue;
        }

        let append = status.as_u16() == 206 && existing > 0;
        let start_existing = if append { existing } else { 0 };
        let mut file = match tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .append(append)
            .truncate(!append)
            .open(path)
            .await
        {
            Ok(file) => file,
            Err(err) => {
                return Err(format!("gagal membuka berkas UI {}: {err}", path.display()));
            }
        };
        let mut downloaded = start_existing;
        let mut reported = start_existing;
        let mut stream = response.bytes_stream();
        let mut stream_error = None;
        let mut oversized = false;
        loop {
            let chunk = match tokio::time::timeout(DOWNLOAD_IDLE_TIMEOUT, stream.next()).await {
                Ok(chunk) => chunk,
                Err(_) => {
                    stream_error = Some("koneksi unduhan UI berhenti mengirim data".to_string());
                    break;
                }
            };
            let Some(chunk) = chunk else {
                break;
            };
            match chunk {
                Ok(bytes) => {
                    if downloaded + bytes.len() as u64 > manifest.size {
                        oversized = true;
                        stream_error =
                            Some("server mengirim UI melebihi ukuran manifest".to_string());
                        break;
                    }
                    if let Err(err) = file.write_all(&bytes).await {
                        stream_error = Some(format!("gagal menyimpan UI: {err}"));
                        break;
                    }
                    downloaded += bytes.len() as u64;
                    if downloaded - reported >= 128 * 1024 || downloaded == manifest.size {
                        set_download_progress(downloaded, manifest.size);
                        reported = downloaded;
                    }
                }
                Err(err) => {
                    stream_error = Some(format!("koneksi unduhan UI terputus: {err}"));
                    break;
                }
            }
        }
        let _ = file.flush().await;
        drop(file);
        let actual = existing_len(path).await;
        set_download_progress(actual.min(manifest.size), manifest.size);
        if oversized {
            let _ = tokio::fs::remove_file(path).await;
            set_download_progress(0, manifest.size);
        }
        if let Some(err) = stream_error {
            last_error = err;
            if attempt < DOWNLOAD_ATTEMPTS {
                sleep_backoff(attempt).await;
            }
            continue;
        }
        if actual != manifest.size {
            last_error = format!(
                "unduhan UI belum lengkap ({actual} dari {} byte)",
                manifest.size
            );
            if attempt < DOWNLOAD_ATTEMPTS {
                sleep_backoff(attempt).await;
            }
            continue;
        }
        set_phase(Phase::Verifying);
        match file_sha256(path).await {
            Ok(hash) if hash.eq_ignore_ascii_case(&manifest.sha256) => return Ok(()),
            Ok(_) => {
                let _ = tokio::fs::remove_file(path).await;
                set_download_progress(0, manifest.size);
                last_error = "checksum UI tidak cocok".to_string();
            }
            Err(err) => last_error = err,
        }
        if attempt < DOWNLOAD_ATTEMPTS {
            sleep_backoff(attempt).await;
        }
    }
    Err(last_error)
}

fn extract_into(archive_path: &Path, dest: &Path) -> Result<(), String> {
    let file = std::fs::File::open(archive_path)
        .map_err(|err| format!("gagal membuka arsip UI: {err}"))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|err| format!("arsip UI tidak valid: {err}"))?;
    if archive.len() > MAX_UI_ENTRIES {
        return Err(format!(
            "arsip UI berisi terlalu banyak berkas ({})",
            archive.len()
        ));
    }
    let mut extracted: u64 = 0;
    let mut written_total: u64 = 0;
    for index in 0..archive.len() {
        let entry = archive
            .by_index(index)
            .map_err(|err| format!("gagal membaca entri arsip UI: {err}"))?;
        let Some(relative) = entry.enclosed_name() else {
            return Err("path di arsip UI tidak aman".to_string());
        };
        if relative.as_os_str().is_empty()
            || relative
                .components()
                .any(|component| !matches!(component, Component::Normal(_)))
            || relative.to_string_lossy().contains('\\')
        {
            return Err("path di arsip UI tidak aman".to_string());
        }
        let output = dest.join(&relative);
        if entry.is_dir() {
            std::fs::create_dir_all(&output)
                .map_err(|err| format!("gagal membuat folder UI: {err}"))?;
            continue;
        }
        let declared = entry.size();
        if declared > MAX_UI_BYTES {
            return Err("berkas di arsip UI terlalu besar".to_string());
        }
        extracted = extracted.saturating_add(declared);
        if extracted > MAX_EXTRACTED_BYTES {
            return Err("ukuran ekstrak UI terlalu besar".to_string());
        }
        if let Some(parent) = output.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|err| format!("gagal membuat folder UI: {err}"))?;
        }
        let mut out = std::fs::File::create(&output)
            .map_err(|err| format!("gagal menulis berkas UI: {err}"))?;
        let mut limited = entry.take(MAX_UI_BYTES + 1);
        let mut buffer = [0u8; 64 * 1024];
        let mut written: u64 = 0;
        loop {
            let read = limited
                .read(&mut buffer)
                .map_err(|err| format!("gagal mengekstrak arsip UI: {err}"))?;
            if read == 0 {
                break;
            }
            written += read as u64;
            written_total = written_total.saturating_add(read as u64);
            if written > MAX_UI_BYTES || written_total > MAX_EXTRACTED_BYTES {
                return Err("ukuran ekstrak UI terlalu besar".to_string());
            }
            out.write_all(&buffer[..read])
                .map_err(|err| format!("gagal menulis berkas UI: {err}"))?;
        }
        if written != declared {
            return Err("ukuran entri arsip UI tidak konsisten".to_string());
        }
    }
    Ok(())
}

fn remove_path(path: &Path) {
    if path.is_dir() {
        let _ = std::fs::remove_dir_all(path);
    } else {
        let _ = std::fs::remove_file(path);
    }
}

fn cleanup_ui_dir(ui_root: &Path, keep: &[u64]) {
    let Ok(entries) = std::fs::read_dir(ui_root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        let path = entry.path();
        if name.starts_with(".tmp-") || name.starts_with(".active-") {
            remove_path(&path);
            continue;
        }
        if let Ok(version) = name.parse::<u64>() {
            if !keep.contains(&version) && path.is_dir() {
                let _ = std::fs::remove_dir_all(&path);
            }
        }
    }
    if let Ok(entries) = std::fs::read_dir(ui_root.join("download")) {
        for entry in entries.flatten() {
            remove_path(&entry.path());
        }
    }
}

fn extract_archive_into(
    archive_path: &Path,
    ui_root: &Path,
    version: u64,
) -> Result<PathBuf, String> {
    std::fs::create_dir_all(ui_root)
        .map_err(|err| format!("gagal membuat folder UI {}: {err}", ui_root.display()))?;
    let mut suffix = [0u8; 4];
    rand::RngCore::fill_bytes(&mut rand::rng(), &mut suffix);
    let temp = ui_root.join(format!(".tmp-{version}-{}", hex::encode(suffix)));
    std::fs::create_dir_all(&temp)
        .map_err(|err| format!("gagal membuat folder sementara UI: {err}"))?;
    if let Err(err) = extract_into(archive_path, &temp) {
        let _ = std::fs::remove_dir_all(&temp);
        return Err(err);
    }
    let index = temp.join("index.html");
    let valid = std::fs::metadata(&index)
        .map(|meta| meta.is_file() && meta.len() > 0)
        .unwrap_or(false);
    if !valid {
        let _ = std::fs::remove_dir_all(&temp);
        return Err("bundel UI tidak memiliki index.html yang valid".to_string());
    }
    let target = ui_root.join(version.to_string());
    if target.exists() {
        remove_path(&target);
    }
    if let Err(err) = std::fs::rename(&temp, &target) {
        let _ = std::fs::remove_dir_all(&temp);
        return Err(format!("gagal memindahkan UI ke folder versi: {err}"));
    }
    Ok(target)
}

fn write_active_pointer(ui_root: &Path, version: u64, min_app_version: &str) -> Result<(), String> {
    let pointer = ActivePointer {
        version,
        min_app_version: min_app_version.to_string(),
    };
    let bytes = serde_json::to_vec(&pointer)
        .map_err(|err| format!("gagal membuat penanda UI aktif: {err}"))?;
    let temp = ui_root.join(format!(".active-{version}.tmp"));
    std::fs::write(&temp, bytes).map_err(|err| format!("gagal menulis penanda UI: {err}"))?;
    if let Err(err) = std::fs::rename(&temp, ui_root.join("active.json")) {
        let _ = std::fs::remove_file(&temp);
        return Err(format!("gagal mengaktifkan UI: {err}"));
    }
    Ok(())
}

fn load_active_from(ui_root: &Path, app_version: Option<&str>) -> Option<ActiveUi> {
    let bytes = std::fs::read(ui_root.join("active.json")).ok()?;
    let pointer: ActivePointer = serde_json::from_slice(&bytes).ok()?;
    if pointer.version == 0 {
        return None;
    }
    let minimum = pointer.min_app_version.trim();
    if let Some(current) = app_version {
        if !minimum.is_empty() && !version_at_least(current, minimum) {
            return None;
        }
    }
    let dir = ui_root.join(pointer.version.to_string());
    if !dir.join("index.html").is_file() {
        return None;
    }
    Some(ActiveUi {
        version: pointer.version,
        dir,
    })
}

fn activate_version(version: u64, target: PathBuf, min_app_version: &str) -> Result<(), String> {
    let ui_root = ui_dir();
    write_active_pointer(&ui_root, version, min_app_version)?;
    let previous = active_version();
    *ACTIVE
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = Some(ActiveUi {
        version,
        dir: target,
    });
    let mut keep = vec![version];
    if let Some(previous) = previous {
        if previous != version {
            keep.push(previous);
        }
    }
    cleanup_ui_dir(&ui_root, &keep);
    Ok(())
}

/// Muat UI yang pernah diunduh selama masih kompatibel dengan versi aplikasi
/// ini dan bersihkan sisa unduhan lama. UI aktif sengaja tidak diikat ke versi
/// aplikasi yang mengunduhnya agar pembaruan aplikasi tidak memicu unduh ulang
/// dan muat ulang halaman. Dipanggil dari [`crate::init`].
pub fn init() {
    let ui_root = ui_dir();
    let _ = std::fs::create_dir_all(&ui_root);
    let app_version = crate::update::explicit_app_version();
    let active = load_active_from(&ui_root, app_version.as_deref());
    let keep = active
        .as_ref()
        .map(|item| vec![item.version])
        .unwrap_or_default();
    *ACTIVE
        .write()
        .unwrap_or_else(|poisoned| poisoned.into_inner()) = active;
    if keep.is_empty() {
        let _ = std::fs::remove_file(ui_root.join("active.json"));
    }
    cleanup_ui_dir(&ui_root, &keep);
}

enum Outcome {
    UpToDate,
    Incompatible,
    Installed(u64),
}

async fn run_pipeline() -> Result<Outcome, String> {
    let (manifest_url, overridden) = manifest_source();
    if !overridden {
        let parsed = Url::parse(&manifest_url)
            .map_err(|err| format!("URL manifest UI tidak valid: {err}"))?;
        if !trusted_ui_url(&parsed) {
            return Err("URL manifest UI harus berasal dari GitHub".to_string());
        }
    }
    let (manifest, asset_url) = fetch_manifest(&manifest_url, !overridden).await?;
    // Shell Tauri mengisi versi aplikasi dari package/Tauri; server mandiri
    // memakai versi crate yang jalurnya berbeda, jadi pemeriksaan
    // `min_app_version` hanya berlaku bila shell melaporkan versinya.
    if let Some(app_version) = crate::update::explicit_app_version() {
        if !version_at_least(&app_version, &manifest.min_app_version) {
            return Ok(Outcome::Incompatible);
        }
    }
    if let Some(active) = active_version() {
        if manifest.version <= active {
            return Ok(Outcome::UpToDate);
        }
    }

    let download_dir = ui_dir().join("download");
    tokio::fs::create_dir_all(&download_dir)
        .await
        .map_err(|err| format!("gagal membuat folder unduhan UI: {err}"))?;
    let part = download_dir.join(format!("{}.part", manifest.file));
    let existing = existing_len(&part).await.min(manifest.size);
    set_download_progress(existing, manifest.size);
    download_ui(&asset_url, &manifest, &part).await?;

    set_phase(Phase::Installing);
    let archive_path = part.clone();
    let version = manifest.version;
    let target = tokio::task::spawn_blocking(move || {
        extract_archive_into(&archive_path, &ui_dir(), version)
    })
    .await
    .map_err(|err| format!("gagal memasang UI: {err}"))??;
    activate_version(manifest.version, target, &manifest.min_app_version)?;
    let _ = tokio::fs::remove_file(&part).await;
    Ok(Outcome::Installed(manifest.version))
}

/// Periksa dan pasang pembaruan UI. Aman dipanggil berulang; hanya satu
/// pemeriksaan yang berjalan pada satu waktu.
pub async fn check_now() -> Result<(), String> {
    let _guard = CHECK_LOCK.lock().await;
    update_status(|state| {
        state.phase = Phase::Checking;
        state.downloaded = 0;
        state.total = 0;
        state.error = None;
    });
    match run_pipeline().await {
        Ok(Outcome::Installed(version)) => {
            update_status(|state| {
                state.phase = Phase::Ready;
                state.downloaded = 0;
                state.total = 0;
                state.error = None;
            });
            eprintln!("[toonamora] UI diperbarui ke versi {version}");
            Ok(())
        }
        Ok(Outcome::UpToDate) => {
            update_status(|state| {
                state.phase = Phase::Ready;
                state.downloaded = 0;
                state.total = 0;
                state.error = None;
            });
            Ok(())
        }
        Ok(Outcome::Incompatible) => {
            update_status(|state| {
                state.phase = Phase::Incompatible;
                state.downloaded = 0;
                state.total = 0;
                state.error = None;
            });
            Ok(())
        }
        Err(err) => {
            update_status(|state| {
                state.phase = Phase::Error;
                state.error = Some(err.clone());
            });
            Err(err)
        }
    }
}

fn retry_without_ui_delay(attempt: u32) -> Duration {
    let seconds = (5u64 << attempt.min(4)).min(60);
    Duration::from_secs(seconds)
}

fn last_check_time() -> Option<SystemTime> {
    let raw = std::fs::read_to_string(ui_dir().join(LAST_CHECK_FILE)).ok()?;
    let seconds = raw.trim().parse::<u64>().ok()?;
    UNIX_EPOCH.checked_add(Duration::from_secs(seconds))
}

fn record_last_check_time() {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let _ = std::fs::write(ui_dir().join(LAST_CHECK_FILE), seconds.to_string());
}

fn next_update_delay() -> Duration {
    match last_check_time() {
        Some(last) => {
            let elapsed = SystemTime::now()
                .duration_since(last)
                .unwrap_or(Duration::ZERO);
            CHECK_INTERVAL.saturating_sub(elapsed)
        }
        // Instalasi baru tanpa UI aktif harus segera mengambil UI.
        None if active_version().is_some() => STARTUP_CHECK_DELAY,
        None => Duration::ZERO,
    }
}

/// Jalankan pemeriksaan UI di latar belakang: tertunda setelah startup lalu
/// berkala. Waktu cek terakhir disimpan agar pembukaan ulang aplikasi dalam
/// interval 6 jam tidak menembak manifest GitHub lagi. Selama belum ada UI
/// aktif, kegagalan dicoba ulang dengan jeda pendek supaya jendela/splash
/// tidak macet sampai 6 jam.
pub fn start_background_updates() {
    if !auto_update_enabled() {
        return;
    }
    tokio::spawn(async {
        let mut retry_without_ui = 0u32;
        loop {
            let delay = next_update_delay();
            if !delay.is_zero() {
                tokio::time::sleep(delay).await;
            }
            if let Err(err) = check_now().await {
                eprintln!("[toonamora] ui: {err}");
            }
            if active_version().is_none() {
                let delay = retry_without_ui_delay(retry_without_ui);
                retry_without_ui = retry_without_ui.saturating_add(1);
                tokio::time::sleep(delay).await;
            } else {
                retry_without_ui = 0;
                // Catat percobaan (berhasil maupun gagal) supaya loop berikutnya
                // menunggu CHECK_INTERVAL dan restart tidak langsung menembak lagi.
                record_last_check_time();
            }
        }
    });
}

async fn sleep_backoff(attempt: usize) {
    let seconds = 1u64 << attempt.min(3);
    tokio::time::sleep(Duration::from_secs(seconds)).await;
}

#[cfg(test)]
mod tests {
    use super::*;

    fn manifest(overrides: Value) -> Value {
        let mut value = json!({
            "schema": 1,
            "version": 1700000000u64,
            "file": "ui.zip",
            "size": 2_345_678u64,
            "sha256": "a".repeat(64),
            "min_app_version": "1.0.88",
            "commit": "abcdef1234567890",
        });
        if let (Some(base), Some(extra)) = (value.as_object_mut(), overrides.as_object()) {
            for (key, item) in extra {
                base.insert(key.clone(), item.clone());
            }
        }
        value
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "toonamora-ui-{tag}-{}-{}",
            std::process::id(),
            rand::random::<u32>()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn build_zip(files: &[(&str, &[u8])]) -> Vec<u8> {
        use zip::write::SimpleFileOptions;
        let mut cursor = std::io::Cursor::new(Vec::new());
        {
            let mut writer = zip::ZipWriter::new(&mut cursor);
            let options = SimpleFileOptions::default();
            for (name, contents) in files {
                writer.start_file(*name, options).unwrap();
                writer.write_all(contents).unwrap();
            }
            writer.finish().unwrap();
        }
        cursor.into_inner()
    }

    #[test]
    fn parses_manifest_and_normalizes_hash() {
        let mut value = manifest(json!({}));
        value["sha256"] = json!(format!("sha256:{}", "AB".repeat(32)));
        let parsed = Manifest::parse(value.to_string().as_bytes()).unwrap();
        assert_eq!(parsed.version, 1_700_000_000);
        assert_eq!(parsed.file, "ui.zip");
        assert_eq!(parsed.sha256, "ab".repeat(32));
        assert_eq!(parsed.min_app_version, "1.0.88");
    }

    #[test]
    fn rejects_bad_manifests() {
        let bad_cases = [
            manifest(json!({"schema": 2})),
            manifest(json!({"version": 0})),
            manifest(json!({"file": "../ui.zip"})),
            manifest(json!({"file": "ui.tar"})),
            manifest(json!({"size": 10})),
            manifest(json!({"sha256": "bukan-hex"})),
            manifest(json!({"min_app_version": "baru"})),
        ];
        for value in bad_cases {
            assert!(
                Manifest::parse(value.to_string().as_bytes()).is_err(),
                "manifest seharusnya ditolak: {value}"
            );
        }
    }

    #[test]
    fn resolves_asset_next_to_the_manifest() {
        let url = resolve_asset_url(DEFAULT_MANIFEST_URL, "ui.zip", true).unwrap();
        assert_eq!(
            url,
            "https://github.com/uznbt/toonamora/releases/download/ui-data/ui.zip"
        );
    }

    #[test]
    fn rejects_untrusted_default_source() {
        let err = resolve_asset_url(
            "http://example.test/ui-data/ui-manifest.json",
            "ui.zip",
            true,
        )
        .unwrap_err();
        assert!(err.contains("GitHub"));
        assert!(
            resolve_asset_url(
                "http://127.0.0.1:8080/ui-manifest.json",
                "ui.zip",
                false
            )
            .is_ok()
        );
    }

    #[test]
    fn compares_versions() {
        assert!(version_at_least("1.0.88", "1.0.88"));
        assert!(version_at_least("1.0.88", "1.0"));
        assert!(version_at_least("v1.10.0", "1.9.9"));
        assert!(version_at_least("1.0.88-beta", "1.0.88"));
        assert!(!version_at_least("1.0.87", "1.0.88"));
        assert!(!version_at_least("1.0.9", "1.0.10"));
        assert!(!version_at_least("rusak", "1.0.88"));
    }

    #[test]
    fn relative_paths_reject_traversal() {
        assert_eq!(safe_relative("assets/app.js"), Some(PathBuf::from("assets/app.js")));
        assert_eq!(safe_relative("/index.html"), Some(PathBuf::from("index.html")));
        for raw in ["", "../secret", "assets/../../x", "a\\b", "a\0b"] {
            assert_eq!(safe_relative(raw), None, "{raw:?}");
        }
    }

    #[test]
    fn extracts_valid_bundle_and_rejects_traversal() {
        let root = temp_dir("extract");
        let valid_zip = root.join("valid.zip");
        std::fs::write(
            &valid_zip,
            build_zip(&[
                ("index.html", b"<html>ok</html>"),
                ("assets/app.js", b"console.log('ok')"),
            ]),
        )
        .unwrap();
        let target = extract_archive_into(&valid_zip, &root.join("ui"), 42).unwrap();
        assert!(target.join("index.html").is_file());
        assert!(target.join("assets/app.js").is_file());

        let bad_zip = root.join("bad.zip");
        std::fs::write(&bad_zip, build_zip(&[("../evil.txt", b"x")])).unwrap();
        assert!(extract_archive_into(&bad_zip, &root.join("ui"), 43).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_bundle_without_index_and_cleans_old_versions() {
        let root = temp_dir("cleanup");
        let ui_root = root.join("ui");
        let no_index = root.join("no-index.zip");
        std::fs::write(&no_index, build_zip(&[("assets/app.js", b"x")])).unwrap();
        assert!(extract_archive_into(&no_index, &ui_root, 9).is_err());
        assert!(!ui_root.join("9").exists());

        for version in ["8", "9", "10"] {
            std::fs::create_dir_all(ui_root.join(version)).unwrap();
            std::fs::write(ui_root.join(version).join("index.html"), b"<html>").unwrap();
        }
        std::fs::create_dir_all(ui_root.join(".tmp-1")).unwrap();
        std::fs::create_dir_all(ui_root.join("download")).unwrap();
        std::fs::write(ui_root.join("download").join("ui.zip.part"), b"x").unwrap();
        cleanup_ui_dir(&ui_root, &[10]);
        assert!(!ui_root.join("8").exists());
        assert!(!ui_root.join("9").exists());
        assert!(ui_root.join("10").exists());
        assert!(!ui_root.join(".tmp-1").exists());
        assert!(!ui_root.join("download").join("ui.zip.part").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn retries_ui_download_with_short_backoff() {
        assert_eq!(retry_without_ui_delay(0), Duration::from_secs(5));
        assert_eq!(retry_without_ui_delay(1), Duration::from_secs(10));
        assert_eq!(retry_without_ui_delay(2), Duration::from_secs(20));
        assert_eq!(retry_without_ui_delay(3), Duration::from_secs(40));
        assert_eq!(retry_without_ui_delay(4), Duration::from_secs(60));
        assert_eq!(retry_without_ui_delay(99), Duration::from_secs(60));
    }

    #[test]
    fn active_pointer_survives_app_upgrade_and_checks_min_version() {
        let root = temp_dir("pointer");
        let ui_root = root.join("ui");
        std::fs::create_dir_all(ui_root.join("7")).unwrap();
        std::fs::write(ui_root.join("7/index.html"), b"<html>v7</html>").unwrap();
        write_active_pointer(&ui_root, 7, "1.0.88").unwrap();
        assert_eq!(load_active_from(&ui_root, Some("1.0.88")).unwrap().version, 7);
        assert_eq!(load_active_from(&ui_root, Some("1.0.89")).unwrap().version, 7);
        assert_eq!(load_active_from(&ui_root, None).unwrap().version, 7);

        write_active_pointer(&ui_root, 7, "1.0.90").unwrap();
        assert!(load_active_from(&ui_root, Some("1.0.89")).is_none());
        assert_eq!(load_active_from(&ui_root, Some("1.0.90")).unwrap().version, 7);

        // Penanda lama yang belum menyimpan min_app_version tetap kompatibel.
        std::fs::write(
            ui_root.join("active.json"),
            br#"{"version":7,"app_version":"1.0.88"}"#,
        )
        .unwrap();
        assert_eq!(load_active_from(&ui_root, Some("1.0.91")).unwrap().version, 7);
        let _ = std::fs::remove_dir_all(&root);
    }
}
