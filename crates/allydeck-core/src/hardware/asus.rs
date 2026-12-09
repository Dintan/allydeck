use std::path::PathBuf;

const CONTROL_CODE: u32 = 0x0022240C;
const DEVS: u32 = 0x53564544;
const DSTS: u32 = 0x53545344;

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
        if ok {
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
    let args = 0x00120094u32.to_le_bytes(); // Temp_CPU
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
    if let Some(res) = call_method_native(DEVS, &args) {
        if res == 1 || res == 0 {
            return true;
        }
    }
    false
}

pub fn has_acpi() -> bool {
    let args = 0x00120075u32.to_le_bytes();
    call_method_native(DSTS, &args).is_some()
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

/// Strictly updates APU power limits (SPL, sPPT, fPPT) without touching
/// 0x00120075 (Operating Mode) or 0x00110022/0x00110023 (Fan PWM Range)
/// so Armoury Crate fan curves remain 100% intact.
pub fn apply_asus_tdp_limits(watts: u32) {
    let spl = watts;
    let sppt = watts + 2;
    let fppt = watts + 3;

    let _ = set_device(0x001200A3, spl);  // Primary APU Sustained Power Limit (SPL)
    let _ = set_device(0x001200A0, sppt); // APU Slow Boost (sPPT)
    let _ = set_device(0x001200C1, fppt); // APU Fast Boost (fPPT)
    let _ = set_device(0x001200B0, spl);  // CPU PPT Limit
    let _ = set_device(0x001200B1, fppt); // Total System Package PPT Limit
}

pub fn apply_ryzenadj_if_present(watts: u32) {
    if let Some(path) = find_ryzenadj_exe() {
        let mw = watts * 1000;
        let mut cmd = std::process::Command::new(path);
        cmd.args([
            format!("--stapm-limit={mw}"),
            format!("--fast-limit={mw}"),
            format!("--slow-limit={mw}"),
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
        let _ = cmd.output();
    }
}
