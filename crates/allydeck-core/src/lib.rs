pub mod artwork_color;
pub mod directory;
pub mod gamepad;
pub mod hardware;
pub mod launcher;
pub mod metadata;
pub mod profiles;
pub mod scanners;
pub mod server;
pub mod storage;
pub mod title_match;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HltbData {
    pub main: u32,
    pub extra: u32,
    pub completionist: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hltb_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Game {
    pub id: String,
    pub title: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub app_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub install_dir: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub executable_path: Option<String>,
    pub launch_uri: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub square_cover_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hero_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub icon_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating_desc: Option<String>,
    pub play_time_minutes: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_played: Option<u64>,
    pub is_favorite: bool,
    pub is_hidden: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tags: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emulator_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rom_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hltb: Option<HltbData>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HardwareTelemetry {
    pub device_name: String,
    pub device_kind: String,
    pub is_handheld: bool,
    pub supports_tdp: bool,
    pub supports_brightness: bool,
    pub min_tdp: u32,
    pub max_tdp: u32,
    pub cpu_name: String,
    pub gpu_name: String,
    pub has_battery: bool,
    pub battery_percent: u32,
    pub is_charging: bool,
    pub charge_rate_watts: f32,
    pub volume: u32,
    pub brightness: u32,
    pub refresh_rate: u32,
    pub cpu_temp_c: i32,
    pub gpu_temp_c: i32,
    pub cpu_load: u32,
    pub is_elevated: bool,
    pub acpi_active: bool,
    pub fse_supported: bool,
    pub fse_active: bool,
    pub fse_home_registered: bool,
    pub fse_startup_enabled: bool,
    pub fse_current_home_app: String,
    pub ubisoft_vault_configured: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AllyButtonEvent {
    pub button: String,
    pub timestamp: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemDrive {
    pub root: String,
    pub drive_letter: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub free_gb: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub used_gb: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryInfo {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub directories: Vec<String>,
}

/// Callback trait implemented by the desktop shell (Tauri) so the core HTTP server
/// can control the main window without coupling `allydeck-core` to Tauri.
pub trait WindowController: Send + Sync + 'static {
    fn is_fullscreen(&self) -> bool;
    fn toggle_fullscreen(&self) -> bool;
    fn set_fse_window(&self, enable: bool);
    fn minimize(&self);
    fn suspend_for_game(&self);
    fn resume_from_game(&self);
    fn summon_from_hid(&self);
    fn quit(&self);
    fn set_kiosk_temp(&self, kiosk: bool);
    fn main_hwnd(&self) -> Option<isize>;
}

pub fn allydeck_user_dir() -> std::path::PathBuf {
    let base = dirs::home_dir().unwrap_or_else(|| std::path::PathBuf::from("."));
    let dir = base.join(".allydeck");
    let _ = std::fs::create_dir_all(&dir);
    dir
}
