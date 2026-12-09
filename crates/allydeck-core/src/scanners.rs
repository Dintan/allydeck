use crate::directory::get_mounted_drives;
use crate::metadata::{resolve_multi_source_metadata, MetadataSearchOptions};
use crate::Game;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use regex::Regex;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const UTILITY_BLACKLIST: &[&str] = &[
    "program files", "program files (x86)", "windows", "system32", "syswow64",
    "appdata", "system volume information", "$recycle.bin", "recovery", "perflogs",
    "programdata", "common files", "msocache", "config.msi", "users",
    "playnite", "playnitefse", "playnitefse_app", "playnitefse_installer", "playnitefse app", "playnitefse installer",
    "stabilitymatrix", "uesaveeditor", "saveeditor", "modorganizer",
    "vortex", "cheatengine", "fluffy", "weimod", "trainer", "dxsetup", "reshade",
    "blender", "blender addons", "biglybt", "bittorrent", "utorrent", "qbittorrent", "transmission",
    "chrome", "firefox", "vlc", "obs", "discord", "spotify", "slack", "zoom", "teams",
    "visual studio", "vscode", "notepad", "calculator", "7-zip", "winrar",
    "msi afterburner", "hwinfo", "cpu-z", "gpu-z", "onedrive", "dropbox",
    "google drive", "my drive", "gdrive", "icloud", "calibre", "geist_mono", "fonts",
    "office", "excel", "word", "powerpoint", "outlook", "acrobat", "adobe",
    "powershell", "terminal", "docker", "virtualbox", "vmware", "anydesk", "teamviewer",
    "wallpaper engine", "wallpaper-engine", "claude", "claude code", "claude-code",
    "claude-code-main", "claude code main", "node_modules", "github", "git", "tmp", "temp",
];

const CONTAINER_TITLES: &[&str] = &[
    "games", "pc games", "my games", "steamlibrary", "epic games", "roms",
    "installed games", "game", "binaries", "win64", "win32", "content", "launcher", "bin",
    "my drive", "google drive", "onedrive", "dropbox", "drives", "drive",
];

const EXECUTABLE_BLACKLIST: &[&str] = &[
    "unins", "setup", "dxsetup", "vcredist", "dotnet", "oalinst", "directx",
    "crashpad", "crashreport", "crashhandler", "unitycrashhandler", "epicgames",
    "socialclub", "easyanticheat", "battleye", "dowser", "saveeditor", "matrix",
    "playnite", "patcher", "updater", "launcher_helper", "helper", "cef",
    "webview", "d3d11", "d3d12", "steam_api", "gog", "redist", "benchmark",
    "dedicated", "server", "config", "install", "repair",
];

pub fn is_non_game_software(title: &str, file_path: &str) -> bool {
    let t = title.to_lowercase();
    let t = t.trim();
    let folder_base = Path::new(file_path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    let folder_base = folder_base.trim();

    if CONTAINER_TITLES.contains(&t) || CONTAINER_TITLES.contains(&folder_base) {
        return true;
    }
    if UTILITY_BLACKLIST.contains(&t) || UTILITY_BLACKLIST.contains(&folder_base) {
        return true;
    }
    if folder_base.ends_with("-main")
        || folder_base.ends_with("-master")
        || folder_base.ends_with("-dev")
        || folder_base.starts_with("claude-")
        || folder_base.starts_with("claude_")
        || t.starts_with("claude code")
        || t.starts_with("claude-code")
        || t == "my drive"
    {
        return true;
    }
    for b in UTILITY_BLACKLIST {
        if folder_base.starts_with(&format!("{b}-")) || folder_base.starts_with(&format!("{b}_")) {
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, Default)]
struct CachedArt {
    cover_url: Option<String>,
    hero_url: Option<String>,
    logo_url: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
    release_date: Option<String>,
    genres: Option<Vec<String>>,
    summary: Option<String>,
    rating: Option<u32>,
    rating_desc: Option<String>,
}

static ARTWORK_CACHE: Lazy<Mutex<HashMap<String, CachedArt>>> =
    Lazy::new(|| Mutex::new(HashMap::new()));

async fn resolve_game_artwork(title: &str) -> CachedArt {
    let key = title.trim().to_lowercase();
    if let Some(cached) = ARTWORK_CACHE.lock().get(&key).cloned() {
        return cached;
    }
    let res = tokio::time::timeout(
        std::time::Duration::from_millis(4500),
        resolve_multi_source_metadata(title, &MetadataSearchOptions::default()),
    )
    .await;

    let art = match res {
        Ok(Some(meta)) => CachedArt {
            cover_url: meta.cover_url,
            hero_url: meta.hero_url,
            logo_url: meta.logo_url,
            developer: meta.developer.clone(),
            publisher: meta.publisher.or(meta.developer),
            release_date: meta.release_date,
            genres: meta.genres,
            summary: meta.summary,
            rating: meta.rating,
            rating_desc: meta.rating_desc,
        },
        _ => CachedArt::default(),
    };

    if art.cover_url.is_some() || art.developer.is_some() || art.summary.is_some() {
        ARTWORK_CACHE.lock().insert(key, art.clone());
    }
    art
}

pub fn unescape_vdf_path(raw: &str) -> String {
    let mut p = raw.trim().replace('/', "\\");
    while p.contains("\\\\") {
        p = p.replace("\\\\", "\\");
    }
    p
}

fn parse_vdf_flat_kv(content: &str) -> HashMap<String, String> {
    static KV_RE: Lazy<Regex> =
        Lazy::new(|| Regex::new(r#""([^"]+)"\s+"([^"]*)""#).unwrap());
    let mut map = HashMap::new();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with("//") {
            continue;
        }
        if let Some(caps) = KV_RE.captures(trimmed) {
            let k = caps[1].to_lowercase();
            let v = unescape_vdf_path(&caps[2]);
            map.entry(k).or_insert(v);
        }
    }
    map
}

fn extract_library_paths_from_vdf(vdf_path: &Path) -> Vec<String> {
    static RE_MODERN: Lazy<Regex> =
        Lazy::new(|| Regex::new(r#"(?i)"path"\s+"([^"]+)""#).unwrap());
    static RE_LEGACY: Lazy<Regex> =
        Lazy::new(|| Regex::new(r#"(?i)"\d+"\s+"([A-Za-z]:\\[^"]+)""#).unwrap());

    let Ok(text) = std::fs::read_to_string(vdf_path) else {
        return vec![];
    };
    let mut out = Vec::new();
    for caps in RE_MODERN.captures_iter(&text) {
        out.push(unescape_vdf_path(&caps[1]));
    }
    for caps in RE_LEGACY.captures_iter(&text) {
        out.push(unescape_vdf_path(&caps[1]));
    }
    out
}

fn resolve_steamapps_dir(candidate: &str) -> Option<PathBuf> {
    let root = unescape_vdf_path(candidate);
    if root.is_empty() {
        return None;
    }
    let root_path = PathBuf::from(&root);
    if !root_path.exists() {
        return None;
    }
    if root.to_lowercase().ends_with("steamapps") {
        return Some(root_path);
    }
    let sa = root_path.join("steamapps");
    if sa.exists() {
        return Some(sa);
    }
    for sub in [
        r"SteamLibrary\steamapps",
        r"Steam\steamapps",
        r"Games\Steam\steamapps",
        r"Games\SteamLibrary\steamapps",
    ] {
        let cand = root_path.join(sub);
        if cand.exists() {
            return Some(cand);
        }
    }
    if let Ok(entries) = std::fs::read_dir(&root_path) {
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().to_lowercase();
            if name.starts_with("appmanifest_") && (name.ends_with(".acf") || name.ends_with(".vdf"))
            {
                return Some(root_path);
            }
        }
    }
    None
}

fn add_steam_library(target: &mut HashMap<String, PathBuf>, candidate: &str) {
    if let Some(sa) = resolve_steamapps_dir(candidate) {
        let key = sa.to_string_lossy().to_lowercase();
        target.entry(key).or_insert(sa);
    }
}

pub fn read_steam_registry_paths() -> Vec<String> {
    let mut roots = Vec::new();
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
        use winreg::RegKey;
        if let Ok(k) = RegKey::predef(HKEY_CURRENT_USER).open_subkey(r"Software\Valve\Steam") {
            if let Ok(p) = k.get_value::<String, _>("SteamPath") {
                roots.push(unescape_vdf_path(&p));
            }
        }
        if let Ok(k) =
            RegKey::predef(HKEY_LOCAL_MACHINE).open_subkey(r"SOFTWARE\WOW6432Node\Valve\Steam")
        {
            if let Ok(p) = k.get_value::<String, _>("InstallPath") {
                roots.push(unescape_vdf_path(&p));
            }
        }
    }
    roots
}

pub fn scan_real_steam_games(custom_paths: &[String]) -> Vec<Game> {
    let mut games = Vec::new();
    let mut library_folders: HashMap<String, PathBuf> = HashMap::new();
    let mut steam_roots = read_steam_registry_paths();

    for def in [r"C:\Program Files (x86)\Steam", r"C:\Program Files\Steam"] {
        if Path::new(def).exists() && !steam_roots.iter().any(|r| r.eq_ignore_ascii_case(def)) {
            steam_roots.push(def.to_string());
        }
    }
    for d in get_mounted_drives() {
        let cand = Path::new(&d.root).join("Steam");
        let cand_str = cand.to_string_lossy().to_string();
        if cand.exists() && !steam_roots.iter().any(|r| r.eq_ignore_ascii_case(&cand_str)) {
            steam_roots.push(cand_str);
        }
    }

    for sp in &steam_roots {
        if !Path::new(sp).exists() {
            continue;
        }
        add_steam_library(&mut library_folders, sp);
        for rel in [
            r"steamapps\libraryfolders.vdf",
            r"config\libraryfolders.vdf",
            "libraryfolders.vdf",
        ] {
            for lib in extract_library_paths_from_vdf(&Path::new(sp).join(rel)) {
                add_steam_library(&mut library_folders, &lib);
            }
        }
    }

    for drive in get_mounted_drives() {
        for name in [
            "SteamLibrary",
            "Steam",
            "steamapps",
            r"Games\Steam",
            r"Games\SteamLibrary",
            r"SteamLibrary\steamapps",
        ] {
            let full = Path::new(&drive.root).join(name);
            add_steam_library(&mut library_folders, &full.to_string_lossy());
            for vdf in ["libraryfolders.vdf", r"steamapps\libraryfolders.vdf"] {
                for lib in extract_library_paths_from_vdf(&full.join(vdf)) {
                    add_steam_library(&mut library_folders, &lib);
                }
            }
        }
    }

    for cp in custom_paths {
        if cp.is_empty() {
            continue;
        }
        add_steam_library(&mut library_folders, cp);
        for vdf in ["libraryfolders.vdf", r"steamapps\libraryfolders.vdf"] {
            for lib in extract_library_paths_from_vdf(&Path::new(cp).join(vdf)) {
                add_steam_library(&mut library_folders, &lib);
            }
        }
    }

    let mut seen_app_ids: HashSet<String> = HashSet::new();
    let skip_ids = ["228980", "1070560", "250820", "1391110", "241100"];

    for sa_path in library_folders.into_values() {
        let Ok(entries) = std::fs::read_dir(&sa_path) else {
            continue;
        };
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_string();
            let lower = fname.to_lowercase();
            if !(lower.starts_with("appmanifest_")
                && (lower.ends_with(".acf") || lower.ends_with(".vdf")))
            {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            let kv = parse_vdf_flat_kv(&content);
            let fallback_id = lower
                .trim_start_matches("appmanifest_")
                .trim_end_matches(".acf")
                .trim_end_matches(".vdf")
                .to_string();
            let app_id = kv
                .get("appid")
                .cloned()
                .unwrap_or(fallback_id)
                .trim()
                .to_string();
            let name = kv
                .get("name")
                .or_else(|| kv.get("title"))
                .cloned()
                .unwrap_or_default()
                .trim()
                .to_string();
            let install_dir_name = kv
                .get("installdir")
                .cloned()
                .unwrap_or_default()
                .trim()
                .to_string();

            if app_id.is_empty()
                || name.is_empty()
                || skip_ids.contains(&app_id.as_str())
                || seen_app_ids.contains(&app_id)
            {
                continue;
            }

            if let Some(flags_str) = kv.get("stateflags") {
                if let Ok(0) = flags_str.parse::<u64>() {
                    let size: u64 = kv
                        .get("sizeondisk")
                        .or_else(|| kv.get("bytesdownloaded"))
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(0);
                    if size == 0 {
                        continue;
                    }
                }
            }

            let common_dir = sa_path.join("common").join(&install_dir_name);
            // If the game's common/<installdir> folder no longer exists on disk, it was uninstalled
            if !install_dir_name.is_empty() && !common_dir.exists() {
                continue;
            }
            let install_dir = if !install_dir_name.is_empty() {
                common_dir.to_string_lossy().to_string()
            } else {
                sa_path.to_string_lossy().to_string()
            };

            seen_app_ids.insert(app_id.clone());
            games.push(Game {
                id: format!("steam_{app_id}"),
                title: name,
                source: "steam".to_string(),
                app_id: Some(app_id.clone()),
                install_dir: Some(install_dir),
                executable_path: None,
                launch_uri: format!("steam://rungameid/{app_id}"),
                cover_url: Some(format!(
                    "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_600x900_2x.jpg"
                )),
                square_cover_url: None,
                hero_url: Some(format!(
                    "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_hero.jpg"
                )),
                logo_url: Some(format!(
                    "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/logo.png"
                )),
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
                tags: Some(vec!["Steam".to_string()]),
                emulator_name: None,
                rom_path: None,
                hltb: None,
            });
        }
    }

    games
}

pub async fn scan_real_epic_games(custom_paths: &[String]) -> Vec<Game> {
    let mut games = Vec::new();
    let mut manifest_dirs = vec![PathBuf::from(
        r"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests",
    )];

    for d in get_mounted_drives() {
        let p = Path::new(&d.root).join(r"ProgramData\Epic\EpicGamesLauncher\Data\Manifests");
        if p.exists() && !manifest_dirs.contains(&p) {
            manifest_dirs.push(p);
        }
    }
    for cp in custom_paths {
        if !cp.is_empty() {
            let p = Path::new(cp).join(r"EpicGamesLauncher\Data\Manifests");
            if p.exists() && !manifest_dirs.contains(&p) {
                manifest_dirs.push(p);
            }
        }
    }

    // Cross-reference Epic's LauncherInstalled.dat for the live InstallLocation (handles moved games)
    let mut epic_live_paths: HashMap<String, String> = HashMap::new();
    let installed_dat = Path::new(r"C:\ProgramData\Epic\UnrealEngineLauncher\LauncherInstalled.dat");
    if let Ok(raw) = std::fs::read_to_string(installed_dat) {
        if let Ok(j) = serde_json::from_str::<serde_json::Value>(&raw) {
            if let Some(list) = j.get("InstallationList").and_then(|v| v.as_array()) {
                for item in list {
                    if let (Some(app), Some(loc)) = (
                        item.get("AppName").and_then(|v| v.as_str()),
                        item.get("InstallLocation").and_then(|v| v.as_str()),
                    ) {
                        let norm = unescape_vdf_path(loc);
                        if !norm.is_empty() && Path::new(&norm).exists() {
                            epic_live_paths.insert(app.to_string(), norm);
                        }
                    }
                }
            }
        }
    }

    let mut seen = HashSet::new();
    for dir in manifest_dirs {
        let Ok(entries) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let fname = entry.file_name().to_string_lossy().to_lowercase();
            if !fname.ends_with(".item") {
                continue;
            }
            let Ok(content) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) else {
                continue;
            };
            let app_name = json
                .get("AppName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            let title = json
                .get("DisplayName")
                .and_then(|v| v.as_str())
                .unwrap_or(&app_name)
                .to_string();
            let raw_install_loc = json
                .get("InstallLocation")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let mut install_loc = epic_live_paths
                .get(&app_name)
                .cloned()
                .unwrap_or_else(|| unescape_vdf_path(raw_install_loc));
            // If Epic manifest points to a drive where the folder no longer exists, check other mounted drives
            if !install_loc.is_empty() && !Path::new(&install_loc).exists() && install_loc.len() > 3 {
                let rel = install_loc[3..].trim_start_matches('\\');
                for d in get_mounted_drives() {
                    let cand = Path::new(&d.root).join(rel);
                    if cand.exists() {
                        install_loc = cand.to_string_lossy().to_string();
                        break;
                    }
                }
            }
            let launch_exe = json
                .get("LaunchExecutable")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());

            if title.is_empty() || install_loc.is_empty() || !Path::new(&install_loc).exists() {
                continue;
            }
            if app_name.starts_with("UnrealEngine")
                || app_name.starts_with("EpicOnlineServices")
                || app_name.starts_with("Vault")
            {
                continue;
            }
            let dedupe_key = if app_name.is_empty() {
                title.clone()
            } else {
                app_name.clone()
            };
            if !seen.insert(dedupe_key.clone()) {
                continue;
            }

            let full_exe = launch_exe
                .map(|e| Path::new(&install_loc).join(e))
                .filter(|p| p.exists())
                .map(|p| p.to_string_lossy().to_string());
            let art = resolve_game_artwork(&title).await;

            games.push(Game {
                id: format!(
                    "epic_{}",
                    if app_name.is_empty() {
                        urlencoding::encode(&title).into_owned()
                    } else {
                        app_name.clone()
                    }
                ),
                title,
                source: "epic".to_string(),
                app_id: if app_name.is_empty() { None } else { Some(app_name.clone()) },
                install_dir: Some(install_loc),
                executable_path: full_exe,
                launch_uri: format!("com.epicgames.launcher://apps/{app_name}?action=launch&silent=true"),
                cover_url: art.cover_url,
                square_cover_url: None,
                hero_url: art.hero_url,
                logo_url: art.logo_url,
                icon_url: None,
                developer: art.developer,
                publisher: art.publisher,
                release_date: art.release_date,
                genres: art.genres,
                summary: art.summary,
                rating: art.rating,
                rating_desc: art.rating_desc,
                play_time_minutes: 0,
                last_played: None,
                is_favorite: false,
                is_hidden: false,
                tags: Some(vec!["Epic Games".to_string()]),
                emulator_name: None,
                rom_path: None,
                hltb: None,
            });
        }
    }

    games
}

pub async fn scan_real_gog_games(custom_paths: &[String]) -> Vec<Game> {
    let mut games = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();

    #[cfg(windows)]
    {
        let reg_entries: Vec<(String, String, String, Option<String>)> = {
            use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
            use winreg::RegKey;

            let mut found = Vec::new();
            let reg_sources = [
                (HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\GOG.com\Games"),
                (HKEY_LOCAL_MACHINE, r"SOFTWARE\GOG.com\Games"),
                (HKEY_CURRENT_USER, r"Software\GOG.com\Games"),
            ];

            for (hive, subkey_path) in reg_sources {
                let Ok(root) = RegKey::predef(hive).open_subkey(subkey_path) else {
                    continue;
                };
                for game_id in root.enum_keys().flatten() {
                    if seen_ids.contains(&game_id) {
                        continue;
                    }
                    let Ok(sub) = root.open_subkey(&game_id) else {
                        continue;
                    };
                    let game_name = sub
                        .get_value::<String, _>("gameName")
                        .or_else(|_| sub.get_value::<String, _>("GameName"))
                        .unwrap_or_default()
                        .trim()
                        .to_string();
                    let install_path = sub
                        .get_value::<String, _>("path")
                        .or_else(|_| sub.get_value::<String, _>("PATH"))
                        .or_else(|_| sub.get_value::<String, _>("InstallPath"))
                        .unwrap_or_default()
                        .trim()
                        .to_string();
                    let exe = sub
                        .get_value::<String, _>("exe")
                        .or_else(|_| sub.get_value::<String, _>("EXE"))
                        .or_else(|_| sub.get_value::<String, _>("launchCommand"))
                        .unwrap_or_default()
                        .trim()
                        .to_string();

                    if game_id.is_empty()
                        || game_name.is_empty()
                        || install_path.is_empty()
                        || !Path::new(&install_path).exists()
                    {
                        continue;
                    }
                    seen_ids.insert(game_id.clone());

                    let resolved_exe = if !exe.is_empty() {
                        let p = PathBuf::from(&exe);
                        let full = if p.is_absolute() {
                            p
                        } else {
                            Path::new(&install_path).join(p)
                        };
                        if full.exists() {
                            Some(full.to_string_lossy().to_string())
                        } else {
                            None
                        }
                    } else {
                        None
                    };
                    found.push((game_id, game_name, install_path, resolved_exe));
                }
            }
            found
        };

        for (game_id, game_name, install_path, resolved_exe) in reg_entries {
            let art = resolve_game_artwork(&game_name).await;
            let launch_uri = resolved_exe
                .clone()
                .unwrap_or_else(|| format!("goggalaxy://openGameView/{game_id}"));

            games.push(Game {
                id: format!("gog_{game_id}"),
                title: game_name,
                source: "gog".to_string(),
                app_id: Some(game_id),
                install_dir: Some(install_path),
                executable_path: resolved_exe,
                launch_uri,
                cover_url: art.cover_url,
                square_cover_url: None,
                hero_url: art.hero_url,
                logo_url: art.logo_url,
                icon_url: None,
                developer: art.developer,
                publisher: art.publisher,
                release_date: art.release_date,
                genres: art.genres,
                summary: art.summary,
                rating: art.rating,
                rating_desc: art.rating_desc,
                play_time_minutes: 0,
                last_played: None,
                is_favorite: false,
                is_hidden: false,
                tags: Some(vec!["GOG".to_string()]),
                emulator_name: None,
                rom_path: None,
                hltb: None,
            });
        }
    }

    // 2. Scan drives & custom paths for goggame-*.info
    let mut search_roots = Vec::new();
    for d in get_mounted_drives() {
        for sub in ["GOG Games", r"GOG Galaxy\Games", r"Games\GOG", "GOG", "Games"] {
            let p = Path::new(&d.root).join(sub);
            if p.exists() && !search_roots.contains(&p) {
                search_roots.push(p);
            }
        }
    }
    for cp in custom_paths {
        let p = PathBuf::from(cp);
        if p.exists() && !search_roots.contains(&p) {
            search_roots.push(p);
        }
    }

    for root_dir in search_roots {
        let Ok(entries) = std::fs::read_dir(&root_dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() {
                continue;
            }
            let game_dir = entry.path();
            let Ok(files) = std::fs::read_dir(&game_dir) else {
                continue;
            };
            let info_file = files.flatten().find(|f| {
                let l = f.file_name().to_string_lossy().to_lowercase();
                l.starts_with("goggame-") && l.ends_with(".info")
            });
            let Some(info_entry) = info_file else {
                continue;
            };
            let Ok(content) = std::fs::read_to_string(info_entry.path()) else {
                continue;
            };
            let Ok(json) = serde_json::from_str::<serde_json::Value>(&content) else {
                continue;
            };
            let folder_name = entry.file_name().to_string_lossy().to_string();
            let game_id = json
                .get("gameId")
                .or_else(|| json.get("rootGameId"))
                .and_then(|v| v.as_str().map(|s| s.to_string()).or_else(|| v.as_u64().map(|n| n.to_string())))
                .unwrap_or_else(|| folder_name.clone());
            if !seen_ids.insert(game_id.clone()) {
                continue;
            }
            let game_name = json
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| folder_name.replace(['_', '-', '.'], " ").trim().to_string());

            let mut primary_exe = None;
            if let Some(tasks) = json.get("playTasks").and_then(|v| v.as_array()) {
                let primary = tasks
                    .iter()
                    .find(|t| {
                        t.get("isPrimary").and_then(|v| v.as_bool()).unwrap_or(false)
                            && t.get("type").and_then(|v| v.as_str()) == Some("FileTask")
                    })
                    .or_else(|| tasks.first());
                if let Some(task) = primary {
                    if let Some(rel) = task.get("path").and_then(|v| v.as_str()) {
                        let target = game_dir.join(rel);
                        if target.exists() {
                            primary_exe = Some(target.to_string_lossy().to_string());
                        }
                    }
                }
            }

            let art = resolve_game_artwork(&game_name).await;
            let launch_uri = primary_exe
                .clone()
                .unwrap_or_else(|| format!("goggalaxy://openGameView/{game_id}"));

            games.push(Game {
                id: format!("gog_{game_id}"),
                title: game_name,
                source: "gog".to_string(),
                app_id: Some(game_id),
                install_dir: Some(game_dir.to_string_lossy().to_string()),
                executable_path: primary_exe,
                launch_uri,
                cover_url: art.cover_url,
                square_cover_url: None,
                hero_url: art.hero_url,
                logo_url: art.logo_url,
                icon_url: None,
                developer: art.developer,
                publisher: art.publisher,
                release_date: art.release_date,
                genres: art.genres,
                summary: art.summary,
                rating: art.rating,
                rating_desc: art.rating_desc,
                play_time_minutes: 0,
                last_played: None,
                is_favorite: false,
                is_hidden: false,
                tags: Some(vec!["GOG".to_string()]),
                emulator_name: None,
                rom_path: None,
                hltb: None,
            });
        }
    }

    games
}

pub async fn scan_real_xbox_games() -> Vec<Game> {
    let mut games = Vec::new();
    let mut xbox_dirs: Vec<PathBuf> = Vec::new();
    for d in get_mounted_drives() {
        for sub in ["XboxGames", r"Games\XboxGames"] {
            let p = Path::new(&d.root).join(sub);
            if p.exists() && !xbox_dirs.contains(&p) {
                xbox_dirs.push(p);
            }
        }
    }

    for root in xbox_dirs {
        if !root.exists() {
            continue;
        }
        let Ok(entries) = std::fs::read_dir(root) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            if !ft.is_dir() {
                continue;
            }
            let game_folder = entry.path();
            let content_folder = game_folder.join("Content");
            let search_dir = if content_folder.exists() {
                content_folder
            } else {
                game_folder.clone()
            };
            let Ok(files) = std::fs::read_dir(&search_dir) else {
                continue;
            };
            let game_exe = files.flatten().find(|f| {
                let l = f.file_name().to_string_lossy().to_lowercase();
                l.ends_with(".exe") && !l.contains("unins") && !l.contains("crash")
            });
            let Some(exe_entry) = game_exe else { continue };

            let folder_name = entry.file_name().to_string_lossy().to_string();
            let title = folder_name.replace(['_', '-', '.'], " ").trim().to_string();
            let game_folder_str = game_folder.to_string_lossy().to_string();
            if is_non_game_software(&title, &game_folder_str) {
                continue;
            }
            let exe_path = exe_entry.path().to_string_lossy().to_string();
            let art = resolve_game_artwork(&title).await;

            games.push(Game {
                id: format!("xbox_{}", urlencoding::encode(&game_folder_str)),
                title,
                source: "xbox".to_string(),
                app_id: None,
                install_dir: Some(game_folder_str),
                executable_path: Some(exe_path.clone()),
                launch_uri: format!("file:///{}", exe_path.replace('\\', "/")),
                cover_url: art.cover_url,
                square_cover_url: None,
                hero_url: art.hero_url,
                logo_url: art.logo_url,
                icon_url: None,
                developer: art.developer,
                publisher: art.publisher,
                release_date: art.release_date,
                genres: art.genres,
                summary: art.summary,
                rating: art.rating,
                rating_desc: art.rating_desc,
                play_time_minutes: 0,
                last_played: None,
                is_favorite: false,
                is_hidden: false,
                tags: Some(vec!["Game Pass".to_string()]),
                emulator_name: None,
                rom_path: None,
                hltb: None,
            });
        }
    }
    games
}

pub fn find_best_game_executable(game_dir: &Path, max_depth: usize) -> Option<PathBuf> {
    let folder_name: String = game_dir
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();

    let mut candidates: Vec<(PathBuf, i32)> = Vec::new();

    fn walk(
        current: &Path,
        depth: usize,
        max_depth: usize,
        folder_name: &str,
        out: &mut Vec<(PathBuf, i32)>,
    ) {
        if depth > max_depth {
            return;
        }
        let Ok(entries) = std::fs::read_dir(current) else {
            return;
        };
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else { continue };
            let name = entry.file_name().to_string_lossy().to_string();
            let lower = name.to_lowercase();
            let full = entry.path();

            if ft.is_dir() {
                if lower.starts_with('.')
                    || lower.starts_with('$')
                    || matches!(
                        lower.as_str(),
                        "_commonredist"
                            | "redist"
                            | "directx"
                            | "support"
                            | "installers"
                            | "crashpad"
                    )
                {
                    continue;
                }
                walk(&full, depth + 1, max_depth, folder_name, out);
            } else if ft.is_file() && lower.ends_with(".exe") {
                if EXECUTABLE_BLACKLIST.iter().any(|b| lower.contains(b)) {
                    continue;
                }
                let mut score = 10i32;
                let clean: String = lower
                    .trim_end_matches(".exe")
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric())
                    .collect();

                if !folder_name.is_empty()
                    && !clean.is_empty()
                    && (clean.contains(folder_name) || folder_name.contains(&clean))
                {
                    score += 150;
                }
                if lower.contains("shipping") {
                    score += 100;
                }
                if lower.contains("game") || lower.contains("start") || lower.contains("play") {
                    score += 60;
                }
                let dir_lower = current.to_string_lossy().to_lowercase();
                if dir_lower.contains(r"binaries\win64")
                    || dir_lower.contains("bin/win64")
                    || dir_lower.contains(r"bin\x64")
                {
                    score += 80;
                } else if dir_lower.contains("bin") || dir_lower.contains("binaries") {
                    score += 40;
                }
                if depth == 0 {
                    score += 30;
                } else if depth == 1 {
                    score += 20;
                }
                if let Ok(meta) = entry.metadata() {
                    if meta.len() > 10 * 1024 * 1024 {
                        score += 40;
                    } else if meta.len() > 2 * 1024 * 1024 {
                        score += 20;
                    }
                }
                out.push((full, score));
            }
        }
    }

    walk(game_dir, 0, max_depth, &folder_name, &mut candidates);
    candidates.sort_by(|a, b| b.1.cmp(&a.1));
    candidates.into_iter().next().map(|(p, _)| p)
}

pub async fn scan_real_directory_games(directories: &[String], max_depth: usize) -> Vec<Game> {
    let mut games = Vec::new();
    let mut seen_titles = HashSet::new();
    let mut seen_dirs: HashSet<String> = HashSet::new();
    let container_names = [
        "games",
        "my games",
        "pc games",
        "gog games",
        "local games",
        "non-steam games",
        "steamlibrary",
        "epic games",
        "roms",
        "installed games",
    ];
    let default_drive_subdirs = [
        "Games",
        "PC Games",
        "My Games",
        "Installed Games",
        "Local Games",
        "Non-Steam Games",
    ];

    let mut root_inputs: Vec<PathBuf> = directories
        .iter()
        .filter(|d| !d.trim().is_empty())
        .map(PathBuf::from)
        .collect();

    // Always probe standard local game folders across all mounted drives so locally
    // installed (non-Steam/Epic/GOG) games are discovered automatically out of the box.
    for d in get_mounted_drives() {
        for sub in default_drive_subdirs {
            let cand = Path::new(&d.root).join(sub);
            if cand.exists() && cand.is_dir() && !root_inputs.contains(&cand) {
                root_inputs.push(cand);
            }
        }
    }

    // Track user-supplied roots so custom folders containing multiple game subfolders get expanded
    let explicit_roots: HashSet<String> = root_inputs
        .iter()
        .map(|p| p.to_string_lossy().trim_end_matches('\\').to_lowercase())
        .collect();

    let mut to_visit: Vec<PathBuf> = root_inputs;

    while let Some(folder_path) = to_visit.pop() {
        if !folder_path.exists() || !folder_path.is_dir() {
            continue;
        }
        let folder_str = folder_path.to_string_lossy().to_string();
        let norm_key = folder_str.trim_end_matches('\\').to_lowercase();
        if !seen_dirs.insert(norm_key.clone()) {
            continue;
        }
        // Skip Steam/Xbox internal trees so we never duplicate store-managed titles
        if norm_key.contains("\\steamapps")
            || norm_key.contains("\\xboxgames")
            || norm_key.ends_with("\\steam")
        {
            continue;
        }

        let folder_name = folder_path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_string();
        let folder_lower = folder_name.trim().to_lowercase();

        // Check if this is a drive root, known container, OR an explicit user folder that
        // has no top-level game executable and instead holds multiple game subdirectories.
        let is_drive_or_container = container_names.contains(&folder_lower.as_str())
            || folder_str.len() <= 3
            || folder_name.is_empty()
            || folder_str.ends_with(":\\");

        let is_explicit_collection = explicit_roots.contains(&norm_key)
            && find_best_game_executable(&folder_path, 0).is_none();

        if is_drive_or_container || is_explicit_collection {
            if let Ok(entries) = std::fs::read_dir(&folder_path) {
                for sub in entries.flatten() {
                    if sub.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                        to_visit.push(sub.path());
                    }
                }
            }
            continue;
        }

        if folder_name.starts_with('$')
            || folder_name.starts_with('.')
            || folder_lower.starts_with("program files")
            || matches!(
                folder_lower.as_str(),
                "windows" | "users" | "appdata" | "programdata" | "steamlibrary" | "xboxgames"
            )
            || is_non_game_software(&folder_name, &folder_str)
        {
            continue;
        }

        let Some(exe_path) = find_best_game_executable(&folder_path, max_depth.max(3)) else {
            continue;
        };
        if !exe_path.exists() {
            continue;
        }

        let clean_title = folder_name
            .split("_ElAmigos")
            .next()
            .unwrap_or(&folder_name)
            .replace(['_', '-', '.'], " ")
            .trim()
            .to_string();
        if clean_title.is_empty()
            || !seen_titles.insert(clean_title.to_lowercase())
            || is_non_game_software(&clean_title, &folder_str)
        {
            continue;
        }

        let exe_str = exe_path.to_string_lossy().to_string();
        let art = resolve_game_artwork(&clean_title).await;

        games.push(Game {
            id: format!("game_{}", urlencoding::encode(&folder_str)),
            title: clean_title,
            source: "sideload".to_string(),
            app_id: None,
            install_dir: Some(folder_str),
            executable_path: Some(exe_str.clone()),
            launch_uri: format!("file:///{}", exe_str.replace('\\', "/")),
            cover_url: art.cover_url,
            square_cover_url: None,
            hero_url: art.hero_url,
            logo_url: art.logo_url,
            icon_url: None,
            developer: art.developer,
            publisher: art.publisher,
            release_date: art.release_date,
            genres: art.genres,
            summary: art.summary,
            rating: art.rating,
            rating_desc: art.rating_desc,
            play_time_minutes: 0,
            last_played: None,
            is_favorite: false,
            is_hidden: false,
            tags: Some(vec!["PC Game".to_string()]),
            emulator_name: None,
            rom_path: None,
            hltb: None,
        });
    }

    games
}
