use parking_lot::Mutex;

#[cfg(windows)]
pub mod imp {
    use super::Mutex;
    use once_cell::sync::Lazy;
    use windows::core::{s, w, GUID};
    use windows::Win32::Foundation::{CloseHandle, LocalFree, FILETIME, HANDLE, HLOCAL};
    use windows::Win32::Security::{
        GetTokenInformation, TokenElevation, TOKEN_ELEVATION, TOKEN_QUERY,
    };
    use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
    use windows::Win32::System::Power::{
        GetSystemPowerStatus, PowerGetActiveScheme, PowerSetActiveScheme, PowerWriteACValueIndex,
        PowerWriteDCValueIndex, SetSuspendState, SYSTEM_POWER_STATUS,
    };
    use windows::Win32::System::Threading::{
        GetCurrentProcess, GetSystemTimes, OpenProcessToken,
    };

    const SCHEME_BALANCED: GUID = GUID::from_u128(0x381b4222_f694_41f0_9685_ff5bb260df2e);
    const OVERLAY_BETTER_BATTERY: GUID = GUID::from_u128(0x961cc777_2547_4f9d_8174_7d86181b8a7a);
    const OVERLAY_BALANCED: GUID = GUID::from_u128(0x00000000_0000_0000_0000_000000000000);
    const OVERLAY_BEST_PERFORMANCE: GUID = GUID::from_u128(0xded574b5_45a0_4f42_8737_46345c09c238);
    const SUB_PROCESSOR: GUID = GUID::from_u128(0x54533251_82be_4824_96c1_47b60b740d00);
    const GUID_PROCTHROTTLEMAX: GUID = GUID::from_u128(0xbc5038f7_23e0_4960_96da_33abaf5935ec);
    const GUID_PROCTHROTTLEMIN: GUID = GUID::from_u128(0x893dee8e_2bef_41e0_89c6_b55d0929964c);
    const GUID_PERFEPP: GUID = GUID::from_u128(0x36687f9e_1337_4240_8977_17eb9788f8d6);
    const GUID_PERFBOOSTMODE: GUID = GUID::from_u128(0x45821c2a_8d52_421a_8073_b7332c387792);

    struct CpuPrev {
        idle: u64,
        total: u64,
        last_load: u32,
    }

    static CPU_PREV: Lazy<Mutex<CpuPrev>> = Lazy::new(|| {
        Mutex::new(CpuPrev {
            idle: 0,
            total: 0,
            last_load: 12,
        })
    });

    fn ft_to_u64(ft: FILETIME) -> u64 {
        ((ft.dwHighDateTime as u64) << 32) | (ft.dwLowDateTime as u64)
    }

    pub fn get_battery_info() -> (bool, u32, bool) {
        unsafe {
            let mut sps = SYSTEM_POWER_STATUS::default();
            if GetSystemPowerStatus(&mut sps).is_ok() {
                let has_battery = sps.BatteryFlag != 128;
                let pct = if sps.BatteryLifePercent <= 100 {
                    sps.BatteryLifePercent as u32
                } else {
                    100
                };
                let is_charging = sps.ACLineStatus == 1 || (sps.BatteryFlag & 8) != 0;
                return (has_battery, pct, is_charging);
            }
        }
        (true, 100, true)
    }

    pub fn get_cpu_load() -> u32 {
        let mut idle = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let ok = unsafe { GetSystemTimes(Some(&mut idle), Some(&mut kernel), Some(&mut user)).is_ok() };
        if !ok {
            return CPU_PREV.lock().last_load;
        }
        let idle_u = ft_to_u64(idle);
        let total_u = ft_to_u64(kernel).saturating_add(ft_to_u64(user));

        let mut prev = CPU_PREV.lock();
        let diff_total = total_u.saturating_sub(prev.total);
        let diff_idle = idle_u.saturating_sub(prev.idle);
        let had_prev = prev.total > 0;
        prev.total = total_u;
        prev.idle = idle_u;

        if had_prev && diff_total > 0 {
            let busy = ((diff_total.saturating_sub(diff_idle)) * 100) / diff_total;
            prev.last_load = (busy as u32).clamp(1, 100);
        }
        prev.last_load
    }

    pub fn is_process_elevated() -> bool {
        unsafe {
            let mut token = HANDLE::default();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).is_err() {
                return false;
            }
            let mut elevation = TOKEN_ELEVATION::default();
            let mut ret_len = 0u32;
            let ok = GetTokenInformation(
                token,
                TokenElevation,
                Some(&mut elevation as *mut _ as *mut _),
                std::mem::size_of::<TOKEN_ELEVATION>() as u32,
                &mut ret_len,
            )
            .is_ok();
            let _ = CloseHandle(token);
            ok && elevation.TokenIsElevated != 0
        }
    }

    fn set_power_overlay_scheme(overlay: &GUID) {
        unsafe {
            type SetOverlayFn = unsafe extern "system" fn(*const GUID) -> u32;
            if let Ok(module) = LoadLibraryW(w!("powrprof.dll")) {
                if let Some(proc_addr) = GetProcAddress(module, s!("PowerSetActiveOverlayScheme")) {
                    let func: SetOverlayFn = std::mem::transmute(proc_addr);
                    let _ = func(overlay as *const GUID);
                }
            }
        }
    }

    pub fn apply_power_profile(watts: u32) {
        // Query the active scheme (Modern Standby handhelds like ROG Ally only have Balanced)
        let scheme = unsafe {
            let mut active_ptr: *mut GUID = std::ptr::null_mut();
            if PowerGetActiveScheme(None, &mut active_ptr).is_ok() && !active_ptr.is_null() {
                let g = *active_ptr;
                let _ = LocalFree(HLOCAL(active_ptr as *mut _));
                g
            } else {
                SCHEME_BALANCED
            }
        };

        let overlay = if watts <= 12 {
            OVERLAY_BETTER_BATTERY
        } else if watts >= 22 {
            OVERLAY_BEST_PERFORMANCE
        } else {
            OVERLAY_BALANCED
        };
        set_power_overlay_scheme(&overlay);

        let min_throttle = if watts >= 28 {
            100u32
        } else if watts >= 18 {
            10
        } else {
            5
        };
        let epp = if watts >= 28 {
            0u32
        } else if watts >= 18 {
            20
        } else if watts >= 12 {
            40
        } else {
            80
        };
        let boost = if watts >= 28 {
            2u32
        } else if watts >= 18 {
            1
        } else if watts >= 12 {
            3
        } else {
            0
        };

        unsafe {
            let _ = PowerWriteACValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PROCTHROTTLEMAX), 100);
            let _ = PowerWriteDCValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PROCTHROTTLEMAX), 100);
            let _ = PowerWriteACValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PROCTHROTTLEMIN), min_throttle);
            let _ = PowerWriteDCValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PROCTHROTTLEMIN), min_throttle);
            let _ = PowerWriteACValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PERFEPP), epp);
            let _ = PowerWriteDCValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PERFEPP), epp);
            let _ = PowerWriteACValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PERFBOOSTMODE), boost);
            let _ = PowerWriteDCValueIndex(None, &scheme, Some(&SUB_PROCESSOR), Some(&GUID_PERFBOOSTMODE), boost);
            let _ = PowerSetActiveScheme(None, Some(&scheme));
        }
    }

    pub fn system_power(action: &str) {
        match action {
            "sleep" => unsafe {
                let _ = SetSuspendState(false, false, false);
            },
            "restart" => {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("shutdown.exe")
                    .args(["/r", "/t", "0"])
                    .creation_flags(0x08000000)
                    .spawn();
            }
            "shutdown" => {
                use std::os::windows::process::CommandExt;
                let _ = std::process::Command::new("shutdown.exe")
                    .args(["/s", "/t", "0"])
                    .creation_flags(0x08000000)
                    .spawn();
            }
            _ => {}
        }
    }
}

#[cfg(not(windows))]
pub mod imp {
    pub fn get_battery_info() -> (bool, u32, bool) {
        (true, 100, true)
    }
    pub fn get_cpu_load() -> u32 {
        12
    }
    pub fn is_process_elevated() -> bool {
        false
    }
    pub fn apply_power_profile(_watts: u32) {}
    pub fn system_power(_action: &str) {}
}

pub use imp::{
    apply_power_profile, get_battery_info, get_cpu_load, is_process_elevated, system_power,
};
