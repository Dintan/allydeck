use serde::Serialize;
use std::path::PathBuf;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FseStatus {
    pub api_available: bool,
    pub fse_active: bool,
    pub is_ally_deck_registered: bool,
    pub startup_to_gaming_home: bool,
    pub current_home_app: String,
}

#[cfg(windows)]
mod native {
    use once_cell::sync::Lazy;
    use windows::core::s;
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryA};

    type BoolFn = unsafe extern "system" fn() -> i32;
    type SetFseFn = unsafe extern "system" fn(i32) -> i32;

    struct FseApi {
        is_supported: Option<BoolFn>,
        is_active: Option<BoolFn>,
        set_fse: Option<SetFseFn>,
    }

    static API: Lazy<FseApi> = Lazy::new(|| unsafe {
        let Ok(hmod) = LoadLibraryA(s!("api-ms-win-gaming-experience-l1-1-0.dll")) else {
            return FseApi {
                is_supported: None,
                is_active: None,
                set_fse: None,
            };
        };
        let is_supported = GetProcAddress(hmod, s!("IsGamingFullScreenExperienceSupported"))
            .map(|f| std::mem::transmute::<_, BoolFn>(f));
        let is_active = GetProcAddress(hmod, s!("IsGamingFullScreenExperienceActive"))
            .map(|f| std::mem::transmute::<_, BoolFn>(f));
        let set_fse = GetProcAddress(hmod, s!("SetGamingFullScreenExperience"))
            .map(|f| std::mem::transmute::<_, SetFseFn>(f));
        FseApi {
            is_supported,
            is_active,
            set_fse,
        }
    });

    pub fn is_api_available() -> bool {
        API.is_active.is_some() && API.set_fse.is_some()
    }

    pub fn is_supported() -> bool {
        API.is_supported.map(|f| unsafe { f() != 0 }).unwrap_or(false)
    }

    pub fn is_active() -> bool {
        API.is_active.map(|f| unsafe { f() != 0 }).unwrap_or(false)
    }

    pub fn set_active(enable: bool) -> bool {
        API.set_fse
            .map(|f| unsafe { f(if enable { 1 } else { 0 }) >= 0 })
            .unwrap_or(false)
    }
}

#[cfg(not(windows))]
mod native {
    pub fn is_api_available() -> bool {
        false
    }
    pub fn is_supported() -> bool {
        false
    }
    pub fn is_active() -> bool {
        false
    }
    pub fn set_active(_enable: bool) -> bool {
        false
    }
}

pub use native::{is_active, is_api_available, is_supported, set_active};

pub fn get_fse_status() -> FseStatus {
    let api_available = is_api_available();
    let fse_active = is_active();
    let mut current_home_app = String::new();
    let mut startup_to_gaming_home = false;

    #[cfg(windows)]
    {
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        if let Ok(key) = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\GamingConfiguration")
        {
            if let Ok(app) = key.get_value::<String, _>("GamingHomeApp") {
                current_home_app = app;
            }
            if let Ok(v) = key.get_value::<u32, _>("StartupToGamingHome") {
                startup_to_gaming_home = v == 1;
            }
        }
    }

    let is_ally_deck_registered = current_home_app.starts_with("Antigravity.AllyDeck");

    FseStatus {
        api_available,
        fse_active,
        is_ally_deck_registered,
        startup_to_gaming_home,
        current_home_app,
    }
}

pub fn resolve_fse_identity_dir() -> PathBuf {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("fse-identity"));
            candidates.push(dir.to_path_buf());
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("fse-identity"));
    }
    for c in &candidates {
        if c.join("manage-fse.ps1").exists() {
            return c.clone();
        }
    }
    candidates.into_iter().next().unwrap_or_else(|| PathBuf::from("fse-identity"))
}

pub fn manage_fse_home(action: &str, install_dir: &str) -> serde_json::Value {
    let fse_dir = resolve_fse_identity_dir();
    let script = fse_dir.join("manage-fse.ps1");
    if !script.exists() {
        return serde_json::json!({
            "success": false,
            "error": format!("FSE registration script not found at {}", script.display())
        });
    }

    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-File",
        &script.to_string_lossy(),
        "-Action",
        action,
        "-InstallDir",
        install_dir,
    ]);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }

    match cmd.output() {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).trim().to_string();
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            for line in stdout.lines().rev() {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(line.trim()) {
                    return v;
                }
            }
            if out.status.success() {
                serde_json::json!({
                    "success": true,
                    "message": if stdout.is_empty() { "FSE registration updated" } else { &stdout }
                })
            } else {
                serde_json::json!({
                    "success": false,
                    "error": if !stderr.is_empty() { stderr } else if !stdout.is_empty() { stdout } else { "FSE registration failed".to_string() }
                })
            }
        }
        Err(e) => serde_json::json!({
            "success": false,
            "error": e.to_string()
        }),
    }
}
