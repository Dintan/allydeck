pub mod asus;
pub mod audio;
pub mod dialogs;
pub mod display;
pub mod drive_watcher;
pub mod fse;
pub mod hid;
pub mod power;
pub mod process;
pub mod ubisoft;

use crate::{allydeck_user_dir, AllyButtonEvent, HardwareTelemetry};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HardwareSpecsCache {
    manufacturer: String,
    model: String,
    device_name: String,
    is_handheld: bool,
    device_kind: String,
    cpu_name: String,
    is_amd_cpu: bool,
    is_intel_cpu: bool,
    gpu_name: String,
}

impl Default for HardwareSpecsCache {
    fn default() -> Self {
        Self {
            manufacturer: "PC".to_string(),
            model: "Windows System".to_string(),
            device_name: "Windows System".to_string(),
            is_handheld: false,
            device_kind: "desktop".to_string(),
            cpu_name: "CPU / APU".to_string(),
            is_amd_cpu: false,
            is_intel_cpu: false,
            gpu_name: "GPU".to_string(),
        }
    }
}

struct HardwareRuntime {
    cached_brightness: u32,
    last_brightness_poll: Option<Instant>,
    refresh_rate: u32,
    target_tdp_watts: u32,
    target_tdp_prof: String,
    has_user_set_tdp: bool,
    last_ally_button: Option<AllyButtonEvent>,
}

pub struct HardwareManager {
    specs: HardwareSpecsCache,
    supports_tdp: bool,
    supports_brightness: bool,
    acpi_supported: bool,
    runtime: Mutex<HardwareRuntime>,
    brightness_seq: Arc<AtomicU64>,
    brightness_lock: Arc<Mutex<()>>,
    tdp_seq: AtomicU64,
}

impl HardwareManager {
    pub fn new() -> Arc<Self> {
        let specs = load_or_detect_specs();
        let is_asus = specs.device_name == "ROG Ally"
            || specs.manufacturer.to_uppercase().contains("ASUS");
        let acpi_supported = if is_asus { asus::has_acpi() } else { false };
        let supports_tdp = acpi_supported || (specs.is_amd_cpu && asus::find_ryzenadj_exe().is_some());
        // Probe brightness on a worker thread so WMI's COINIT_MULTITHREADED never
        // poisons the main UI thread (which tao/WebView2 requires to be STA / OleInitialize).
        let initial_brightness = std::thread::spawn(display::get_brightness)
            .join()
            .ok()
            .flatten();
        let supports_brightness = specs.device_kind == "handheld"
            || specs.device_kind == "laptop"
            || initial_brightness.is_some();
        let refresh_rate = display::get_current_refresh_rate();

        if fse::is_active() {
            process::sweep_store_popups();
        }

        Arc::new(Self {
            specs,
            supports_tdp,
            supports_brightness,
            acpi_supported,
            runtime: Mutex::new(HardwareRuntime {
                cached_brightness: initial_brightness.unwrap_or(80),
                last_brightness_poll: Some(Instant::now()),
                refresh_rate,
                target_tdp_watts: 15,
                target_tdp_prof: "performance".to_string(),
                has_user_set_tdp: false,
                last_ally_button: None,
            }),
            brightness_seq: Arc::new(AtomicU64::new(0)),
            brightness_lock: Arc::new(Mutex::new(())),
            tdp_seq: AtomicU64::new(0),
        })
    }

    pub fn start_hid_listener<F>(self: &Arc<Self>, on_summon: F)
    where
        F: Fn(&'static str) + Send + Sync + 'static,
    {
        let is_asus = self.specs.device_name == "ROG Ally"
            || self.specs.manufacturer.to_uppercase().contains("ASUS");
        if !is_asus {
            return;
        }
        let this = Arc::clone(self);
        hid::start_ally_hid_listener(move |btn| {
            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis() as u64)
                .unwrap_or(0);
            this.runtime.lock().last_ally_button = Some(AllyButtonEvent {
                button: btn.to_string(),
                timestamp: ts,
            });
            on_summon(btn);
        });
    }

    pub fn consume_ally_button_event(&self, since_timestamp: u64) -> Option<AllyButtonEvent> {
        let rt = self.runtime.lock();
        if let Some(ref ev) = rt.last_ally_button {
            if ev.timestamp > since_timestamp {
                return Some(ev.clone());
            }
        }
        None
    }

    pub fn set_volume(&self, volume: f32) {
        let scalar = if volume > 1.0 { volume / 100.0 } else { volume };
        audio::set_volume(scalar);
    }

    pub fn set_brightness(&self, brightness: u32) {
        let clamped = brightness.clamp(5, 100);
        {
            let mut rt = self.runtime.lock();
            rt.cached_brightness = clamped;
            rt.last_brightness_poll = Some(Instant::now());
        }
        let seq = self.brightness_seq.fetch_add(1, Ordering::SeqCst) + 1;
        let seq_ref = Arc::clone(&self.brightness_seq);
        let lock_ref = Arc::clone(&self.brightness_lock);
        std::thread::spawn(move || {
            let _guard = lock_ref.lock();
            // Skip stale intermediate slider drags if a newer brightness value already arrived
            if seq_ref.load(Ordering::SeqCst) != seq {
                return;
            }
            let _ = display::set_brightness(clamped);
        });
    }

    pub fn set_refresh_rate(&self, hz: u32) {
        let _ = display::set_refresh_rate(hz);
        let live = display::get_current_refresh_rate();
        self.runtime.lock().refresh_rate = live;
    }

    fn apply_tdp_internal(&self, profile: &str, watts: u32, sync_operating_mode: bool) {
        if !self.supports_tdp {
            return;
        }
        let prof_lower = profile.to_lowercase();
        let w = if watts > 0 {
            watts
        } else {
            match prof_lower.as_str() {
                "silent" => 10,
                "turbo" => 25,
                "ultra" => 35,
                _ => 15,
            }
        }
        .clamp(7, 35);

        let my_seq = self.tdp_seq.fetch_add(1, Ordering::SeqCst) + 1;

        {
            let mut rt = self.runtime.lock();
            rt.target_tdp_watts = w;
            rt.target_tdp_prof = prof_lower.clone();
            rt.has_user_set_tdp = true;
        }

        // If another slider tick arrived before we hit the hardware, skip this stale write
        if self.tdp_seq.load(Ordering::SeqCst) != my_seq {
            return;
        }

        let is_asus = self.specs.device_name == "ROG Ally"
            || self.specs.manufacturer.to_uppercase().contains("ASUS");
        if is_asus {
            let _ = asus::apply_asus_tdp_limits(w, &prof_lower, sync_operating_mode);
        }
        if self.tdp_seq.load(Ordering::SeqCst) != my_seq {
            return;
        }
        power::apply_power_profile(w);
        if self.specs.is_amd_cpu {
            let _ = asus::apply_ryzenadj_if_present(w);
        }
    }

    pub fn set_tdp(&self, profile: &str, watts: u32) {
        self.apply_tdp_internal(profile, watts, true);
    }

    pub fn reapply_tdp(&self) {
        let (should, w, prof) = {
            let rt = self.runtime.lock();
            (
                rt.has_user_set_tdp && self.supports_tdp,
                rt.target_tdp_watts,
                rt.target_tdp_prof.clone(),
            )
        };
        if should {
            // Re-assert SPL/sPPT/fPPT quietly without toggling 0x00120075 (which would reset PPT)
            self.apply_tdp_internal(&prof, w, false);
        }
    }

    pub fn set_fse(&self, enable: bool) {
        if !enable {
            process::sweep_store_popups();
        }
        let _ = fse::set_active(enable);
    }

    pub fn get_telemetry(&self) -> HardwareTelemetry {
        let (has_battery, battery_percent, is_charging) = power::get_battery_info();
        let cpu_load = power::get_cpu_load();
        let volume = (audio::get_volume() * 100.0).round() as u32;

        let brightness = {
            let mut rt = self.runtime.lock();
            let need_poll = self.supports_brightness
                && rt
                    .last_brightness_poll
                    .map(|t| t.elapsed().as_secs() >= 10)
                    .unwrap_or(true);
            if need_poll {
                rt.last_brightness_poll = Some(Instant::now());
                if let Some(b) = display::get_brightness() {
                    rt.cached_brightness = b;
                }
            }
            rt.cached_brightness
        };

        let cpu_temp_c = if self.acpi_supported {
            asus::get_cpu_temp().unwrap_or_else(|| {
                let base = if is_charging { 52.0 } else { 45.0 };
                (base + (cpu_load as f32 * 0.35)).round() as i32
            })
        } else {
            let base = if is_charging { 52.0 } else { 45.0 };
            (base + (cpu_load as f32 * 0.35)).round() as i32
        };
        let gpu_temp_c = cpu_temp_c - 4;

        let live_hz = display::get_current_refresh_rate();
        {
            let mut rt = self.runtime.lock();
            if live_hz > 0 {
                rt.refresh_rate = live_hz;
            }
        }
        let refresh_rate = self.runtime.lock().refresh_rate;
        let is_elevated = power::is_process_elevated();
        let fse_status = fse::get_fse_status();

        HardwareTelemetry {
            device_name: self.specs.device_name.clone(),
            device_kind: self.specs.device_kind.clone(),
            is_handheld: self.specs.is_handheld,
            supports_tdp: self.supports_tdp,
            supports_brightness: self.supports_brightness,
            min_tdp: 7,
            max_tdp: 35,
            cpu_name: self.specs.cpu_name.clone(),
            gpu_name: self.specs.gpu_name.clone(),
            has_battery,
            battery_percent,
            is_charging,
            charge_rate_watts: if is_charging { 45.0 } else { 18.5 },
            volume,
            brightness,
            refresh_rate,
            cpu_temp_c,
            gpu_temp_c,
            cpu_load,
            is_elevated,
            acpi_active: self.acpi_supported || is_elevated,
            fse_supported: fse_status.api_available,
            fse_active: fse_status.fse_active,
            fse_home_registered: fse_status.is_ally_deck_registered,
            fse_startup_enabled: fse_status.startup_to_gaming_home,
            fse_current_home_app: fse_status.current_home_app,
            ubisoft_vault_configured: ubisoft::is_vault_configured(),
        }
    }
}

fn load_or_detect_specs() -> HardwareSpecsCache {
    let cache_file = allydeck_user_dir().join("hw-specs-v1.json");
    if let Ok(text) = std::fs::read_to_string(&cache_file) {
        if let Ok(cached) = serde_json::from_str::<HardwareSpecsCache>(&text) {
            if !cached.device_name.is_empty() {
                return cached;
            }
        }
    }

    let specs = detect_specs_native();
    if let Ok(json) = serde_json::to_string_pretty(&specs) {
        let _ = std::fs::write(&cache_file, json);
    }
    specs
}

#[cfg(windows)]
fn detect_specs_native() -> HardwareSpecsCache {
    use winreg::enums::HKEY_LOCAL_MACHINE;
    use winreg::RegKey;

    let mut manufacturer = "PC".to_string();
    let mut model = "Windows System".to_string();
    let mut cpu_name = "CPU / APU".to_string();
    let mut gpu_name = "GPU".to_string();

    let hklm = RegKey::predef(HKEY_LOCAL_MACHINE);
    if let Ok(bios) = hklm.open_subkey(r"HARDWARE\DESCRIPTION\System\BIOS") {
        if let Ok(m) = bios.get_value::<String, _>("SystemManufacturer") {
            if !m.trim().is_empty() {
                manufacturer = m.trim().to_string();
            }
        }
        if let Ok(p) = bios.get_value::<String, _>("SystemProductName") {
            if !p.trim().is_empty() {
                model = p.trim().to_string();
            }
        }
    }

    if let Ok(cpu) = hklm.open_subkey(r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") {
        if let Ok(name) = cpu.get_value::<String, _>("ProcessorNameString") {
            if !name.trim().is_empty() {
                cpu_name = name.trim().to_string();
            }
        }
    }

    if let Ok(video) = hklm.open_subkey(
        r"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}",
    ) {
        for sub_name in video.enum_keys().flatten() {
            if let Ok(sub) = video.open_subkey(&sub_name) {
                if let Ok(desc) = sub.get_value::<String, _>("DriverDesc") {
                    let lower = desc.to_lowercase();
                    if !desc.trim().is_empty()
                        && !lower.contains("basic")
                        && !lower.contains("virtual")
                    {
                        gpu_name = desc
                            .replace("NVIDIA", "")
                            .replace("AMD", "")
                            .replace("Generation", "")
                            .replace("Laptop GPU", "")
                            .trim()
                            .to_string();
                        break;
                    }
                }
            }
        }
    }

    let model_up = model.to_uppercase();
    let (device_name, is_handheld) = if model_up.contains("ALLY")
        || model_up.contains("RC71")
        || model_up.contains("RC72")
        || model_up.contains("RC73")
    {
        ("ROG Ally".to_string(), true)
    } else if model_up.contains("LEGION GO") || model_up.contains("83E1") {
        ("Lenovo Legion Go".to_string(), true)
    } else if model_up.contains("CLAW") || model_up.contains("A1M") {
        ("MSI Claw".to_string(), true)
    } else if model_up.contains("GPD") {
        ("GPD Handheld".to_string(), true)
    } else if model_up.contains("STEAM DECK")
        || model_up.contains("JUPITER")
        || model_up.contains("GALILEO")
    {
        ("Steam Deck".to_string(), true)
    } else if model_up.contains("AYANEO")
        || model_up.contains("AOKZOE")
        || model_up.contains("ONEXPLAYER")
    {
        let short = model.chars().take(20).collect::<String>();
        (short, true)
    } else {
        (format!("{manufacturer} {model}"), false)
    };

    let (has_bat, _, _) = power::get_battery_info();
    let device_kind = if is_handheld {
        "handheld".to_string()
    } else if has_bat {
        "laptop".to_string()
    } else {
        "desktop".to_string()
    };

    let cpu_up = cpu_name.to_uppercase();
    let is_amd_cpu = cpu_up.contains("AMD");
    let is_intel_cpu = cpu_up.contains("INTEL");
    let clean_cpu = cpu_name
        .replace("Intel(R)", "")
        .replace("AMD", "")
        .replace("(TM)", "")
        .replace("Processor", "")
        .replace("Core", "")
        .trim()
        .to_string();

    HardwareSpecsCache {
        manufacturer,
        model,
        device_name,
        is_handheld,
        device_kind,
        cpu_name: if clean_cpu.is_empty() {
            "CPU / APU".to_string()
        } else {
            clean_cpu
        },
        is_amd_cpu,
        is_intel_cpu,
        gpu_name,
    }
}

#[cfg(not(windows))]
fn detect_specs_native() -> HardwareSpecsCache {
    HardwareSpecsCache::default()
}
