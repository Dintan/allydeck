use once_cell::sync::Lazy;
use parking_lot::Mutex;
use std::path::PathBuf;
use std::sync::atomic::{AtomicI32, Ordering};
use std::time::Duration;

const CONTROL_CODE: u32 = 0x0022240C;
const DEVS: u32 = 0x53564544;
const DSTS: u32 = 0x53545344;

// ASUS ATKACPI Device IDs (ROG Ally / Ally X / ROG AMD APU)
const DEVID_THROTTLE_THERMAL_POLICY: u32 = 0x00120075; // 0 = Balanced, 1 = Turbo, 2 = Silent
const DEVID_PPT_APU_SPL: u32 = 0x001200A3;             // Sustained Power Limit (PL1 / SPL)
const DEVID_PPT_APU_SPPT: u32 = 0x001200A0;            // Slow Boost Power Limit (PL2 / sPPT)
const DEVID_PPT_APU_FPPT: u32 = 0x001200C1;            // Fast Boost Power Limit (fPPT)
const DEVID_TEMP_CPU: u32 = 0x00120094;

static ACPI_LOCK: Lazy<Mutex<()>> = Lazy::new(|| Mutex::new(()));
static LAST_APPLIED_MODE: AtomicI32 = AtomicI32::new(-1);

#[cfg(windows)]
pub fn call_method_native(method_id: u32, args: &[u8]) -> Option<i32> {
    use windows::core::w;
    use windows::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE};
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows::Win32::System::IO::DeviceIoControl;

    let mut acpi_buf = Vec::with_capacity(8 + args.len());
    acpi_buf.extend_from_slice(&method_id.to_le_bytes());
    acpi_buf.extend_from_slice(&(args.len() as u32).to_le_bytes());
    acpi_buf.extend_from_slice(args);

    let mut out_buf = [0u8; 16];
    let mut bytes_returned = 0u32;

    unsafe {
        let handle = CreateFileW(
            w!(r"\\.\ATKACPI"),
            GENERIC_READ.0 | GENERIC_WRITE.0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            None,
            OPEN_EXISTING,
            FILE_FLAGS_AND_ATTRIBUTES(0),
            None,
        )
        .ok()?;
        if handle.is_invalid() {
            return None;
        }
        let ok = DeviceIoControl(
            handle,
            CONTROL_CODE,
            Some(acpi_buf.as_ptr() as *const _),
            acpi_buf.len() as u32,
            Some(out_buf.as_mut_ptr() as *mut _),
            out_buf.len() as u32,
            Some(&mut bytes_returned),
            None,
        )
        .is_ok();
        let _ = CloseHandle(handle);
        if ok && bytes_returned >= 4 {
            return Some(i32::from_le_bytes([
                out_buf[0], out_buf[1], out_buf[2], out_buf[3],
            ]));
        }
    }
    None
}

#[cfg(not(windows))]
pub fn call_method_native(_method_id: u32, _args: &[u8]) -> Option<i32> {
    None
}

pub fn get_cpu_temp() -> Option<i32> {
    let args = DEVID_TEMP_CPU.to_le_bytes();
    let res = call_method_native(DSTS, &args)?;
    if res > 65536 {
        let temp = (res - 65536) & 0xFF;
        if (25..=115).contains(&temp) {
            return Some(temp);
        }
    }
    None
}

pub fn set_device(device_id: u32, status: u32) -> bool {
    let mut args = [0u8; 8];
    args[0..4].copy_from_slice(&device_id.to_le_bytes());
    args[4..8].copy_from_slice(&status.to_le_bytes());
    matches!(call_method_native(DEVS, &args), Some(1))
}

pub fn has_acpi() -> bool {
    call_method_native(DSTS, &DEVID_THROTTLE_THERMAL_POLICY.to_le_bytes()).is_some()
        || call_method_native(DSTS, &DEVID_PPT_APU_SPL.to_le_bytes()).is_some()
}

pub fn find_ryzenadj_exe() -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from(r"C:\Program Files\RyzenAdj\ryzenadj.exe"),
        PathBuf::from(r"C:\RyzenAdj\ryzenadj.exe"),
        PathBuf::from(r"C:\Program Files\HandheldCompanion\RyzenAdj\ryzenadj.exe"),
        PathBuf::from(r"C:\ProgramData\RyzenAdj\ryzenadj.exe"),
    ];
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("ryzenadj.exe"));
        }
    }
    candidates.into_iter().find(|p| p.exists())
}

/// Applies ASUS ROG Ally / AMD APU TDP limits via `\\.\ATKACPI`.
///
/// On ROG Ally BIOS, `0x00120075` (Throttle Thermal Policy) sets the firmware
/// power ceiling & fan floor (2 = Silent, 0 = Balanced, 1 = Turbo). If we never
/// move `0x00120075` into the right band, BIOS clamps or ignores higher SPL/sPPT/fPPT
/// writes. When `sync_operating_mode` is true and the thermal band changes, we switch
/// `0x00120075` first, wait 350 ms for the EC to settle, then write SPL/sPPT/fPPT
/// with 25 ms spacing so the EC never drops packets.
pub fn apply_asus_tdp_limits(watts: u32, profile: &str, sync_operating_mode: bool) -> bool {
    let _guard = ACPI_LOCK.lock();

    let target_mode: u32 = match profile {
        "silent" => 2,
        "performance" => 0,
        "turbo" | "ultra" => 1,
        _ => {
            if watts <= 12 {
                2 // Silent
            } else if watts >= 22 {
                1 // Turbo (unlocks 25W-35W ceiling + fan curve)
            } else {
                0 // Balanced
            }
        }
    };

    let mut mode_ok = false;
    if sync_operating_mode && LAST_APPLIED_MODE.load(Ordering::Relaxed) != target_mode as i32 {
        mode_ok = set_device(DEVID_THROTTLE_THERMAL_POLICY, target_mode);
        if mode_ok {
            LAST_APPLIED_MODE.store(target_mode as i32, Ordering::Relaxed);
            // Allow the ASUS EC to finish applying its baseline mode table before overriding PPT
            std::thread::sleep(Duration::from_millis(350));
        }
    }

    let spl = watts.clamp(7, 35);
    let sppt = (spl + 2).min(43);
    let fppt = (spl + 5).min(53);

    let spl_ok = set_device(DEVID_PPT_APU_SPL, spl);
    std::thread::sleep(Duration::from_millis(25));
    let sppt_ok = set_device(DEVID_PPT_APU_SPPT, sppt);
    std::thread::sleep(Duration::from_millis(25));
    let fppt_ok = set_device(DEVID_PPT_APU_FPPT, fppt);

    spl_ok || sppt_ok || fppt_ok || mode_ok
}

pub fn apply_ryzenadj_if_present(watts: u32) -> bool {
    if let Some(path) = find_ryzenadj_exe() {
        let spl_mw = watts.clamp(7, 35) * 1000;
        let sppt_mw = (watts.clamp(7, 35) + 2).min(43) * 1000;
        let fppt_mw = (watts.clamp(7, 35) + 5).min(53) * 1000;
        let mut cmd = std::process::Command::new(path);
        cmd.args([
            format!("--stapm-limit={spl_mw}"),
            format!("--slow-limit={sppt_mw}"),
            format!("--fast-limit={fppt_mw}"),
            "--stapm-time=3600".to_string(),
            "--slow-time=128".to_string(),
            "--tctl-temp=95".to_string(),
            "--vrmmax-current=120000".to_string(),
        ]);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x08000000); // CREATE_NO_WINDOW
        }
        return cmd.output().map(|o| o.status.success()).unwrap_or(false);
    }
    false
}
