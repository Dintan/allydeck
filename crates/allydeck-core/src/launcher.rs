use crate::hardware::power::is_process_elevated;
use crate::hardware::process::{is_directory_active, is_pid_alive};
use crate::scanners::read_steam_registry_paths;
use regex::Regex;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct LaunchResult {
    pub success: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pid: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn resolve_steam_exe() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = read_steam_registry_paths()
        .into_iter()
        .map(|p| PathBuf::from(p).join("steam.exe"))
        .collect();
    candidates.push(PathBuf::from(r"C:\Program Files (x86)\Steam\steam.exe"));
    candidates.push(PathBuf::from(r"C:\Program Files\Steam\steam.exe"));
    candidates.into_iter().find(|p| p.exists())
}

fn parse_steam_app_id(launch_uri: &str) -> Option<String> {
    let re = Regex::new(r"(?i)^steam://(?:rungameid|run|launch)/(\d+)").ok()?;
    re.captures(launch_uri).map(|c| c[1].to_string())
}

fn spawn_detached(program: &str, args: &[&str], cwd: Option<&Path>, hide: bool) -> std::io::Result<std::process::Child> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let mut flags = 0x00000008u32; // DETACHED_PROCESS
        if hide {
            flags |= 0x08000000u32; // CREATE_NO_WINDOW
        }
        cmd.creation_flags(flags);
    }
    cmd.spawn()
}

fn launch_steam_like_playnite(app_id: &str) {
    let uri = format!("steam://rungameid/{app_id}");
    let Some(steam_exe) = resolve_steam_exe() else {
        let _ = spawn_detached("explorer.exe", &[&uri], None, true);
        return;
    };

    if !is_process_elevated() {
        let _ = spawn_detached(&steam_exe.to_string_lossy(), &["-silent", &uri], None, true);
        return;
    }

    // De-elevate: explorer runs the helper at medium integrity so Steam stays user-level
    let bat_path = std::env::temp_dir().join(format!("allydeck-steam-{app_id}.cmd"));
    let bat = format!(
        "@echo off\r\nstart \"\" \"{}\" -silent \"{}\"\r\ndel \"%~f0\"\r\n",
        steam_exe.display(),
        uri
    );
    if std::fs::write(&bat_path, bat).is_ok() {
        let _ = spawn_detached("explorer.exe", &[&bat_path.to_string_lossy()], None, true);
    }
}

pub async fn launch_real_process(launch_uri: &str) -> LaunchResult {
    if let Some(app_id) = parse_steam_app_id(launch_uri) {
        launch_steam_like_playnite(&app_id);
        tokio::time::sleep(Duration::from_millis(2500)).await;
        return LaunchResult {
            success: true,
            pid: None,
            error: None,
        };
    }

    if launch_uri.starts_with("com.epicgames.launcher://")
        || launch_uri.starts_with("goggalaxy://")
        || launch_uri.starts_with("shell:AppsFolder")
    {
        let _ = spawn_detached("explorer.exe", &[launch_uri], None, true);
        tokio::time::sleep(Duration::from_millis(2200)).await;
        return LaunchResult {
            success: true,
            pid: None,
            error: None,
        };
    }

    let stripped = launch_uri
        .strip_prefix("file:///")
        .or_else(|| launch_uri.strip_prefix("file://"))
        .unwrap_or(launch_uri);
    let clean_path = urlencoding::decode(stripped)
        .map(|s| s.into_owned())
        .unwrap_or_else(|_| stripped.to_string());
    let clean_path = clean_path.trim().to_string();

    let mut target_exe = clean_path.clone();
    let mut target_args: Vec<String> = Vec::new();

    if !Path::new(&clean_path).exists() {
        if let Some(rest) = clean_path.strip_prefix('"') {
            if let Some(end_q) = rest.find('"') {
                let cand = &rest[..end_q];
                if Path::new(cand).exists() {
                    target_exe = cand.to_string();
                    target_args = rest[end_q + 1..]
                        .split_whitespace()
                        .map(|s| s.to_string())
                        .collect();
                }
            }
        } else {
            let parts: Vec<&str> = clean_path.split_whitespace().collect();
            for i in (1..parts.len()).rev() {
                let cand = parts[..i].join(" ");
                if Path::new(&cand).exists() {
                    target_exe = cand;
                    target_args = parts[i..].iter().map(|s| s.to_string()).collect();
                    break;
                }
            }
        }
    }

    let exe_path = PathBuf::from(target_exe.replace('/', "\\"));
    let ext_lower = exe_path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();

    // Shortcuts (.lnk/.url) and scripts (.bat/.cmd) hand off to Windows Shell via explorer.exe
    if matches!(ext_lower.as_str(), "lnk" | "url" | "bat" | "cmd") {
        let _ = spawn_detached("explorer.exe", &[&exe_path.to_string_lossy()], None, true);
        tokio::time::sleep(Duration::from_millis(1200)).await;
        return LaunchResult {
            success: true,
            pid: None,
            error: None,
        };
    }

    let game_dir = exe_path.parent().map(Path::to_path_buf);
    let arg_refs: Vec<&str> = target_args.iter().map(|s| s.as_str()).collect();

    match spawn_detached(
        &exe_path.to_string_lossy(),
        &arg_refs,
        game_dir.as_deref(),
        false,
    ) {
        Ok(mut child) => {
            let pid = child.id();
            tokio::time::sleep(Duration::from_millis(550)).await;
            if is_pid_alive(pid) {
                return LaunchResult {
                    success: true,
                    pid: Some(pid),
                    error: None,
                };
            }

            // Many PC games (Unreal bootstrappers, launchers, DRM wrappers) spawn a child
            // process (e.g. Binaries\Win64\*-Shipping.exe) and exit cleanly with code 0.
            let dir_alive = game_dir
                .as_deref()
                .map(|d| is_directory_active(&d.to_string_lossy()))
                .unwrap_or(false);
            let exited_cleanly = child
                .try_wait()
                .ok()
                .flatten()
                .map(|st| st.success())
                .unwrap_or(false);

            if dir_alive || exited_cleanly {
                LaunchResult {
                    success: true,
                    pid: None,
                    error: None,
                }
            } else {
                LaunchResult {
                    success: false,
                    pid: None,
                    error: Some("Process exited with an error immediately after launch".to_string()),
                }
            }
        }
        Err(e) => LaunchResult {
            success: false,
            pid: None,
            error: Some(e.to_string()),
        },
    }
}
