use crate::{allydeck_user_dir, Game};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayoutSettings {
    pub mode: String,       // "carousel" | "grid"
    pub card_shape: String, // "vertical" | "square"
    pub card_size: String,  // "S" | "M" | "L"
    pub hero_mode: String,  // "on" | "compact" | "off"
    pub columns_auto: bool,
    pub manual_columns: u32,
    #[serde(default)]
    pub show_header: bool,
    #[serde(default)]
    pub show_footer: bool,
}

impl Default for LayoutSettings {
    fn default() -> Self {
        Self {
            mode: "carousel".to_string(),
            card_shape: "vertical".to_string(),
            card_size: "M".to_string(),
            hero_mode: "on".to_string(),
            columns_auto: true,
            manual_columns: 5,
            show_header: false,
            show_footer: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannerSettings {
    pub steam_enabled: bool,
    pub epic_enabled: bool,
    pub xbox_enabled: bool,
    pub gog_enabled: bool,
    pub drives_to_scan: Vec<String>,
    pub custom_folders_to_scan: Vec<String>,
    pub custom_extensions: Vec<String>,
    pub scan_depth: usize,
}

impl Default for ScannerSettings {
    fn default() -> Self {
        Self {
            steam_enabled: true,
            epic_enabled: true,
            xbox_enabled: true,
            gog_enabled: true,
            drives_to_scan: vec![],
            custom_folders_to_scan: vec![],
            custom_extensions: vec![
                ".exe".into(),
                ".iso".into(),
                ".chd".into(),
                ".nsp".into(),
                ".xci".into(),
            ],
            scan_depth: 3,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetadataSettings {
    #[serde(default)]
    pub steam_grid_db_api_key: String,
    #[serde(default)]
    pub rawg_api_key: String,
    #[serde(default)]
    pub igdb_client_id: String,
    #[serde(default)]
    pub igdb_client_secret: String,
    #[serde(default)]
    pub the_games_db_key: String,
    #[serde(default)]
    pub auto_fetch_covers: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FseSettings {
    pub suspend_launcher_on_game: bool,
    pub restore_on_exit: bool,
}

impl Default for FseSettings {
    fn default() -> Self {
        Self {
            suspend_launcher_on_game: true,
            restore_on_exit: true,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub layout: LayoutSettings,
    pub scanner: ScannerSettings,
    pub metadata: MetadataSettings,
    pub fse: FseSettings,
    pub sound_enabled: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            layout: LayoutSettings::default(),
            scanner: ScannerSettings::default(),
            metadata: MetadataSettings::default(),
            fse: FseSettings::default(),
            sound_enabled: true,
        }
    }
}

fn library_path() -> PathBuf {
    allydeck_user_dir().join("library.json")
}

fn settings_path() -> PathBuf {
    allydeck_user_dir().join("settings.json")
}

pub fn custom_artwork_dir() -> PathBuf {
    let dir = allydeck_user_dir().join("custom-artwork");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn load_games() -> Vec<Game> {
    let Ok(raw) = std::fs::read_to_string(library_path()) else {
        return vec![];
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_games(games: &[Game]) {
    if let Ok(json) = serde_json::to_string_pretty(games) {
        let path = library_path();
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, &json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        } else {
            let _ = std::fs::write(&path, &json);
        }
    }
}

pub fn load_settings() -> AppSettings {
    let Ok(raw) = std::fs::read_to_string(settings_path()) else {
        return AppSettings::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_settings(settings: &AppSettings) {
    if let Ok(json) = serde_json::to_string_pretty(settings) {
        let path = settings_path();
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, &json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        } else {
            let _ = std::fs::write(&path, &json);
        }
    }
}

/// Merges newly scanned games with existing saved games while preserving user customizations
/// (custom artwork, favorites, hidden flag, playtime, HLTB, metadata edits, and manual games).
pub fn merge_scanned_games(
    existing: Vec<Game>,
    scanned: Vec<Game>,
    pruned_sources: &[&str],
) -> Vec<Game> {
    let fresh_ids: std::collections::HashSet<String> =
        scanned.iter().map(|g| g.id.clone()).collect();

    // Keep all games EXCEPT uninstalled auto-scanned games whose store/scanner ran
    // in this scan and no longer reports them. Manual imports (manual_*) are always kept
    // unless explicitly removed by the user.
    let mut by_id: HashMap<String, Game> = existing
        .into_iter()
        .filter(|g| {
            if g.id.starts_with("manual_") {
                return true;
            }
            let src_pruned = pruned_sources
                .iter()
                .any(|s| s.eq_ignore_ascii_case(&g.source));
            if src_pruned {
                fresh_ids.contains(&g.id)
            } else {
                true
            }
        })
        .map(|g| (g.id.clone(), g))
        .collect();

    for fresh in scanned {
        if let Some(prev) = by_id.get_mut(&fresh.id) {
            if prev.cover_url.is_none() {
                prev.cover_url = fresh.cover_url;
            }
            if prev.hero_url.is_none() {
                prev.hero_url = fresh.hero_url;
            }
            if prev.logo_url.is_none() {
                prev.logo_url = fresh.logo_url;
            }
            if prev.developer.is_none() {
                prev.developer = fresh.developer;
            }
            if prev.publisher.is_none() {
                prev.publisher = fresh.publisher;
            }
            if prev.summary.is_none() {
                prev.summary = fresh.summary;
            }
            if prev.release_date.is_none() {
                prev.release_date = fresh.release_date;
            }
            if prev.genres.is_none() {
                prev.genres = fresh.genres;
            }
            if prev.rating.is_none() {
                prev.rating = fresh.rating;
                prev.rating_desc = fresh.rating_desc;
            }
            if let Some(ref fresh_dir) = fresh.install_dir {
                if Path::new(fresh_dir).exists() || prev.install_dir.is_none() {
                    prev.install_dir = Some(fresh_dir.clone());
                }
            }
            if let Some(ref fresh_exe) = fresh.executable_path {
                if Path::new(fresh_exe).exists() || prev.executable_path.is_none() {
                    prev.executable_path = Some(fresh_exe.clone());
                }
            }
        } else {
            by_id.insert(fresh.id.clone(), fresh);
        }
    }

    let mut out: Vec<Game> = by_id.into_values().collect();
    out.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    out
}

pub fn create_manual_game(exe_path: &str) -> Game {
    let p = Path::new(exe_path);
    let stem = p
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Local Game");
    let parent_name = p
        .parent()
        .and_then(|d| d.file_name())
        .and_then(|s| s.to_str());
    let title = parent_name
        .filter(|n| {
            let l = n.to_lowercase();
            !matches!(l.as_str(), "bin" | "win64" | "win32" | "binaries" | "content" | "x64")
        })
        .unwrap_or(stem)
        .replace(['_', '-', '.'], " ")
        .trim()
        .to_string();

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    Game {
        id: format!("manual_{ts}"),
        title: if title.is_empty() {
            "Local Game".to_string()
        } else {
            title
        },
        source: "sideload".to_string(),
        app_id: None,
        install_dir: p.parent().map(|d| d.to_string_lossy().to_string()),
        executable_path: Some(exe_path.to_string()),
        launch_uri: format!("file:///{}", exe_path.replace('\\', "/")),
        cover_url: None,
        square_cover_url: None,
        hero_url: None,
        logo_url: None,
        icon_url: None,
        developer: None,
        publisher: None,
        release_date: None,
        genres: None,
        summary: None,
        rating: None,
        rating_desc: None,
        play_time_minutes: 0,
        last_played: None,
        is_favorite: false,
        is_hidden: false,
        tags: Some(vec!["Local".to_string()]),
        emulator_name: None,
        rom_path: None,
        hltb: None,
    }
}

pub fn import_custom_artwork_file(src_path: &str, game_id: &str, slot: &str) -> Option<String> {
    let bytes = std::fs::read(src_path).ok()?;
    let ext = Path::new(src_path)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .filter(|e| matches!(e.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg"))
        .unwrap_or_else(|| "png".to_string());

    let sanitize = |s: &str, max: usize| -> String {
        s.chars()
            .map(|c| {
                if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                    c
                } else {
                    '_'
                }
            })
            .take(max)
            .collect()
    };
    let safe_id = sanitize(game_id, 64);
    let safe_slot = sanitize(slot, 24);
    let prefix = format!("{safe_id}_{safe_slot}_");
    let dir = custom_artwork_dir();

    if let Ok(entries) = std::fs::read_dir(&dir) {
        for e in entries.flatten() {
            if e.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let filename = format!("{prefix}{ts}.{ext}");
    let dest = dir.join(&filename);
    std::fs::write(&dest, bytes).ok()?;
    Some(format!("allydeck-art://localhost/{filename}"))
}

pub fn extract_drive_letter(game: &Game) -> Option<String> {
    let raw = game
        .install_dir
        .as_deref()
        .or(game.executable_path.as_deref())?;
    let trimmed = raw
        .trim()
        .trim_start_matches(r"\\?\")
        .trim_start_matches("file:///")
        .trim_start_matches("file://");
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        Some((bytes[0] as char).to_ascii_uppercase().to_string())
    } else {
        None
    }
}
