use std::fs;
use std::io::Cursor;
use std::path::PathBuf;
use tauri::Manager;

const THEMES: &[(&str, &[u8])] = &[
    (
        "default",
        include_bytes!("../icons/celebrations/default-512.png"),
    ),
    (
        "natal",
        include_bytes!("../icons/celebrations/natal-512.png"),
    ),
    (
        "tahun_baru",
        include_bytes!("../icons/celebrations/tahun_baru-512.png"),
    ),
    (
        "valentine",
        include_bytes!("../icons/celebrations/valentine-512.png"),
    ),
    (
        "imlek",
        include_bytes!("../icons/celebrations/imlek-512.png"),
    ),
    (
        "ramadan",
        include_bytes!("../icons/celebrations/ramadan-512.png"),
    ),
    (
        "idul_fitri",
        include_bytes!("../icons/celebrations/idul_fitri-512.png"),
    ),
    (
        "hut_ri",
        include_bytes!("../icons/celebrations/hut_ri-512.png"),
    ),
    (
        "halloween",
        include_bytes!("../icons/celebrations/halloween-512.png"),
    ),
];

fn resolve_theme(theme: &str) -> (&'static str, &'static [u8]) {
    let wanted = theme.trim();
    THEMES
        .iter()
        .copied()
        .find(|(id, _)| *id == wanted)
        .unwrap_or(THEMES[0])
}

/// Updates the window/taskbar icon on every desktop platform and, on Linux,
/// the per-user hicolor icon used by desktop launchers and panels.
#[tauri::command]
pub fn set_celebration_icon(app: tauri::AppHandle, theme: String) -> Result<(), String> {
    let (theme_id, bytes) = resolve_theme(&theme);
    let image = tauri::image::Image::from_bytes(bytes)
        .map_err(|err| format!("gagal memuat ikon perayaan: {err}"))?;
    if let Some(window) = app.get_webview_window("main") {
        window
            .set_icon(image)
            .map_err(|err| format!("gagal memasang ikon jendela: {err}"))?;
    }

    #[cfg(target_os = "linux")]
    if let Err(err) = apply_linux_user_icon(&app, theme_id, bytes) {
        eprintln!("[TOONAMORA] Ikon launcher Linux tidak dapat diperbarui: {err}");
    }

    #[cfg(not(target_os = "linux"))]
    let _ = (&app, theme_id);

    Ok(())
}

#[cfg(target_os = "linux")]
fn apply_linux_user_icon(
    app: &tauri::AppHandle,
    theme_id: &str,
    bytes: &[u8],
) -> Result<(), String> {
    const SIZES: [u32; 5] = [32, 64, 128, 256, 512];

    let data_home = std::env::var_os("XDG_DATA_HOME")
        .map(PathBuf::from)
        .filter(|path| !path.as_os_str().is_empty())
        .or_else(|| {
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".local/share"))
        })
        .ok_or_else(|| "folder data pengguna tidak ditemukan".to_string())?;
    let hicolor = data_home.join("icons/hicolor");
    let apps_dir = |size: u32| hicolor.join(format!("{size}x{size}/apps"));
    let target_paths: Vec<PathBuf> = SIZES
        .iter()
        .map(|size| apps_dir(*size).join("toonamora-mark.png"))
        .collect();

    let marker_path = app
        .path()
        .app_data_dir()
        .ok()
        .map(|dir| dir.join("celebration-icon-theme.txt"));
    let marker_matches = marker_path
        .as_ref()
        .and_then(|path| fs::read_to_string(path).ok())
        .is_some_and(|value| value.trim() == theme_id);
    if marker_matches && target_paths.iter().all(|path| path.is_file()) {
        return Ok(());
    }

    let source =
        image::load_from_memory(bytes).map_err(|err| format!("gagal membaca PNG ikon: {err}"))?;

    for (index, size) in SIZES.iter().enumerate() {
        let dir = apps_dir(*size);
        fs::create_dir_all(&dir)
            .map_err(|err| format!("gagal membuat {}: {err}", dir.display()))?;
        let png_bytes = if *size == 512 {
            bytes.to_vec()
        } else {
            let resized = source.resize_exact(*size, *size, image::imageops::FilterType::Lanczos3);
            let mut buffer = Cursor::new(Vec::new());
            resized
                .write_to(&mut buffer, image::ImageFormat::Png)
                .map_err(|err| format!("gagal mengubah ukuran ikon {size}px: {err}"))?;
            buffer.into_inner()
        };
        let target = &target_paths[index];
        let temp = target.with_extension("png.tmp");
        fs::write(&temp, &png_bytes)
            .map_err(|err| format!("gagal menulis {}: {err}", temp.display()))?;
        fs::rename(&temp, target)
            .map_err(|err| format!("gagal mengganti {}: {err}", target.display()))?;
    }

    if let Some(marker) = marker_path {
        if let Some(parent) = marker.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let _ = fs::write(marker, format!("{theme_id}\n"));
    }

    refresh_linux_icon_caches(&hicolor);
    Ok(())
}

#[cfg(target_os = "linux")]
fn refresh_linux_icon_caches(hicolor: &std::path::Path) {
    use std::process::{Command, Stdio};

    if hicolor.join("index.theme").is_file() {
        let _ = Command::new("gtk-update-icon-cache")
            .args(["-f", "-t", "-q"])
            .arg(hicolor)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status();
    }

    if let Some(cache_home) = std::env::var_os("XDG_CACHE_HOME")
        .map(PathBuf::from)
        .filter(|path| !path.as_os_str().is_empty())
        .or_else(|| {
            std::env::var_os("HOME")
                .map(PathBuf::from)
                .map(|home| home.join(".cache"))
        })
    {
        // Plasma caches rendered application icons separately from the theme
        // cache; drop it so the new launcher artwork is picked up immediately.
        let _ = fs::remove_file(cache_home.join("icon-cache.kcache"));
    }

    for tool in ["kbuildsycoca6", "kbuildsycoca5"] {
        if Command::new("sh")
            .args(["-c", &format!("command -v {tool} >/dev/null 2>&1")])
            .status()
            .map(|status| status.success())
            .unwrap_or(false)
        {
            let _ = Command::new(tool)
                .arg("--noincremental")
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn();
            break;
        }
    }
}
