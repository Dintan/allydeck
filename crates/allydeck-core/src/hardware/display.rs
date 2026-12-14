#[cfg(windows)]
pub mod imp {
    use std::mem::size_of;
    use windows::core::{w, BSTR, PCWSTR, VARIANT};
    use windows::Win32::Devices::Display::{
        DestroyPhysicalMonitors, GetMonitorBrightness, GetNumberOfPhysicalMonitorsFromHMONITOR,
        GetPhysicalMonitorsFromHMONITOR, SetMonitorBrightness, PHYSICAL_MONITOR,
    };
    use windows::Win32::Foundation::{BOOL, CloseHandle, GENERIC_READ, GENERIC_WRITE, LPARAM, RECT};
    use windows::Win32::Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplayMonitors, EnumDisplaySettingsW, CDS_UPDATEREGISTRY,
        DEVMODEW, DM_DISPLAYFREQUENCY, ENUM_CURRENT_SETTINGS, HDC, HMONITOR,
    };
    use windows::Win32::Storage::FileSystem::{
        CreateFileW, FILE_FLAGS_AND_ATTRIBUTES, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoSetProxyBlanket, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE,
    };
    use windows::Win32::System::IO::DeviceIoControl;
    use windows::Win32::System::Wmi::{
        IWbemLocator, IWbemServices, WbemLocator, WBEM_FLAG_FORWARD_ONLY,
        WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_INFINITE,
    };

    const RPC_C_AUTHN_WINNT: u32 = 10;
    const RPC_C_AUTHZ_NONE: u32 = 0;

    // Direct Windows internal panel brightness IOCTLs (\\.\LCD)
    const IOCTL_VIDEO_QUERY_DISPLAY_BRIGHTNESS: u32 = 0x00230498;
    const IOCTL_VIDEO_SET_DISPLAY_BRIGHTNESS: u32 = 0x0023049C;
    const DISPLAYPOLICY_AC: u8 = 1;
    const DISPLAYPOLICY_DC: u8 = 2;
    const DISPLAYPOLICY_BOTH: u8 = DISPLAYPOLICY_AC | DISPLAYPOLICY_DC;

    #[repr(C)]
    #[derive(Default)]
    struct DisplayBrightness {
        uc_display_policy: u8,
        uc_ac_brightness: u8,
        uc_dc_brightness: u8,
    }

    pub fn get_current_refresh_rate() -> u32 {
        unsafe {
            let mut dm: DEVMODEW = std::mem::zeroed();
            dm.dmSize = size_of::<DEVMODEW>() as u16;
            if EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut dm).as_bool() {
                if dm.dmDisplayFrequency > 0 {
                    return dm.dmDisplayFrequency;
                }
            }
        }
        120
    }

    pub fn set_refresh_rate(hz: u32) -> bool {
        unsafe {
            let mut dm: DEVMODEW = std::mem::zeroed();
            dm.dmSize = size_of::<DEVMODEW>() as u16;
            if EnumDisplaySettingsW(PCWSTR::null(), ENUM_CURRENT_SETTINGS, &mut dm).as_bool() {
                dm.dmDisplayFrequency = hz;
                dm.dmFields = DM_DISPLAYFREQUENCY;
                let res = ChangeDisplaySettingsExW(
                    PCWSTR::null(),
                    Some(&dm),
                    None,
                    CDS_UPDATEREGISTRY,
                    None,
                );
                return res.0 == 0;
            }
        }
        false
    }

    // -------------------------------------------------------------------------
    // Path 1: Direct Win32 \\.\LCD IOCTL (fastest, zero COM/WMI overhead)
    // -------------------------------------------------------------------------

    fn get_brightness_ioctl() -> Option<u32> {
        unsafe {
            let handle = CreateFileW(
                w!(r"\\.\LCD"),
                GENERIC_READ.0,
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
            let mut out = DisplayBrightness::default();
            let mut returned = 0u32;
            let ok = DeviceIoControl(
                handle,
                IOCTL_VIDEO_QUERY_DISPLAY_BRIGHTNESS,
                None,
                0,
                Some(&mut out as *mut _ as *mut _),
                size_of::<DisplayBrightness>() as u32,
                Some(&mut returned),
                None,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if ok && returned >= size_of::<DisplayBrightness>() as u32 {
                let val = if out.uc_display_policy == DISPLAYPOLICY_DC {
                    out.uc_dc_brightness
                } else {
                    out.uc_ac_brightness
                };
                if val <= 100 {
                    return Some(val as u32);
                }
            }
        }
        None
    }

    fn set_brightness_ioctl(clamped: u8) -> bool {
        unsafe {
            let Ok(handle) = CreateFileW(
                w!(r"\\.\LCD"),
                GENERIC_READ.0 | GENERIC_WRITE.0,
                FILE_SHARE_READ | FILE_SHARE_WRITE,
                None,
                OPEN_EXISTING,
                FILE_FLAGS_AND_ATTRIBUTES(0),
                None,
            ) else {
                return false;
            };
            if handle.is_invalid() {
                return false;
            }
            let mut data = DisplayBrightness {
                uc_display_policy: DISPLAYPOLICY_BOTH,
                uc_ac_brightness: clamped,
                uc_dc_brightness: clamped,
            };
            let mut returned = 0u32;
            let ok = DeviceIoControl(
                handle,
                IOCTL_VIDEO_SET_DISPLAY_BRIGHTNESS,
                Some(&mut data as *mut _ as *const _),
                size_of::<DisplayBrightness>() as u32,
                None,
                0,
                Some(&mut returned),
                None,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            ok
        }
    }

    // -------------------------------------------------------------------------
    // Path 2: WMI root\wmi WmiMonitorBrightness / WmiSetBrightness
    // (Timeout MUST be VT_I4 (i32) and Brightness MUST be VT_UI1 (u8))
    // -------------------------------------------------------------------------

    fn connect_wmi(namespace: &str) -> Option<IWbemServices> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let locator: IWbemLocator =
                CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER).ok()?;
            let ns = BSTR::from(namespace);
            let services = locator
                .ConnectServer(
                    &ns,
                    &BSTR::new(),
                    &BSTR::new(),
                    &BSTR::new(),
                    0,
                    &BSTR::new(),
                    None,
                )
                .ok()?;
            let _ = CoSetProxyBlanket(
                &services,
                RPC_C_AUTHN_WINNT,
                RPC_C_AUTHZ_NONE,
                None,
                RPC_C_AUTHN_LEVEL_CALL,
                RPC_C_IMP_LEVEL_IMPERSONATE,
                None,
                EOAC_NONE,
            );
            Some(services)
        }
    }

    fn get_brightness_wmi() -> Option<u32> {
        unsafe {
            let services = connect_wmi(r"root\wmi")?;
            let enumerator = services
                .ExecQuery(
                    &BSTR::from("WQL"),
                    &BSTR::from("SELECT CurrentBrightness FROM WmiMonitorBrightness"),
                    WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                    None,
                )
                .ok()?;
            let mut objs = [None];
            let mut returned = 0u32;
            if enumerator.Next(WBEM_INFINITE, &mut objs, &mut returned).is_ok() && returned > 0 {
                if let Some(obj) = &objs[0] {
                    let mut val = VARIANT::default();
                    if obj
                        .Get(w!("CurrentBrightness"), 0, &mut val, None, None)
                        .is_ok()
                    {
                        // WmiMonitorBrightness.CurrentBrightness is uint8 (VT_UI1);
                        // Display/to_string handles VT_UI1, VT_I4, VT_UI4 uniformly in windows-core.
                        if let Ok(b) = val.to_string().trim().parse::<u32>() {
                            if b <= 100 {
                                return Some(b);
                            }
                        }
                    }
                }
            }
        }
        None
    }

    fn set_brightness_wmi(clamped: u8) -> bool {
        unsafe {
            let Some(services) = connect_wmi(r"root\wmi") else {
                return false;
            };
            let Ok(enumerator) = services.ExecQuery(
                &BSTR::from("WQL"),
                &BSTR::from("SELECT * FROM WmiMonitorBrightnessMethods"),
                WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY,
                None,
            ) else {
                return false;
            };
            let mut cls = None;
            if services
                .GetObject(
                    &BSTR::from("WmiMonitorBrightnessMethods"),
                    Default::default(),
                    None,
                    Some(&mut cls),
                    None,
                )
                .is_err()
            {
                return false;
            }
            let Some(cls) = cls else { return false };
            let mut in_def = None;
            if cls
                .GetMethod(w!("WmiSetBrightness"), 0, &mut in_def, std::ptr::null_mut())
                .is_err()
            {
                return false;
            }
            let Some(in_def) = in_def else { return false };

            let mut any_ok = false;
            loop {
                let mut objs = [None];
                let mut returned = 0u32;
                if enumerator
                    .Next(WBEM_INFINITE, &mut objs, &mut returned)
                    .is_err()
                    || returned == 0
                {
                    break;
                }
                let Some(inst) = &objs[0] else { continue };
                let mut path_var = VARIANT::default();
                if inst.Get(w!("__PATH"), 0, &mut path_var, None, None).is_err() {
                    continue;
                }
                let Ok(inst_path) = BSTR::try_from(&path_var) else {
                    continue;
                };
                let Ok(in_params) = in_def.SpawnInstance(0) else {
                    continue;
                };
                // WMI COM Automation strictly expects VT_I4 (i32) for uint32 Timeout
                // and VT_UI1 (u8) for uint8 Brightness. Passing u32 (VT_UI4) fails with WBEM_E_TYPE_MISMATCH.
                let timeout_v = VARIANT::from(1i32);
                let bright_v = VARIANT::from(clamped);
                if in_params.Put(w!("Timeout"), 0, &timeout_v, 0).is_err() {
                    continue;
                }
                if in_params.Put(w!("Brightness"), 0, &bright_v, 0).is_err() {
                    continue;
                }
                if services
                    .ExecMethod(
                        &inst_path,
                        &BSTR::from("WmiSetBrightness"),
                        Default::default(),
                        None,
                        &in_params,
                        None,
                        None,
                    )
                    .is_ok()
                {
                    any_ok = true;
                }
            }
            any_ok
        }
    }

    // -------------------------------------------------------------------------
    // Path 3: External / Docked Monitors via DDC/CI (dxva2)
    // -------------------------------------------------------------------------

    unsafe extern "system" fn collect_monitors(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        data: LPARAM,
    ) -> BOOL {
        let list = &mut *(data.0 as *mut Vec<HMONITOR>);
        list.push(hmon);
        BOOL(1)
    }

    fn enum_hmonitors() -> Vec<HMONITOR> {
        let mut monitors = Vec::<HMONITOR>::new();
        unsafe {
            let _ = EnumDisplayMonitors(
                HDC::default(),
                None,
                Some(collect_monitors),
                LPARAM(&mut monitors as *mut _ as isize),
            );
        }
        monitors
    }

    fn get_brightness_ddcci() -> Option<u32> {
        for hmon in enum_hmonitors() {
            unsafe {
                let mut count = 0u32;
                if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count).is_err() || count == 0 {
                    continue;
                }
                let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
                if GetPhysicalMonitorsFromHMONITOR(hmon, &mut phys).is_err() {
                    continue;
                }
                let mut result = None;
                for pm in &phys {
                    let (mut min_b, mut cur_b, mut max_b) = (0u32, 0u32, 0u32);
                    if GetMonitorBrightness(pm.hPhysicalMonitor, &mut min_b, &mut cur_b, &mut max_b) != 0
                        && max_b > min_b
                    {
                        let pct = ((cur_b.saturating_sub(min_b)) * 100) / (max_b - min_b);
                        result = Some(pct.min(100));
                        break;
                    }
                }
                let _ = DestroyPhysicalMonitors(&phys);
                if result.is_some() {
                    return result;
                }
            }
        }
        None
    }

    fn set_brightness_ddcci(clamped: u8) -> bool {
        let mut any_ok = false;
        for hmon in enum_hmonitors() {
            unsafe {
                let mut count = 0u32;
                if GetNumberOfPhysicalMonitorsFromHMONITOR(hmon, &mut count).is_err() || count == 0 {
                    continue;
                }
                let mut phys = vec![PHYSICAL_MONITOR::default(); count as usize];
                if GetPhysicalMonitorsFromHMONITOR(hmon, &mut phys).is_err() {
                    continue;
                }
                for pm in &phys {
                    let (mut min_b, mut cur_b, mut max_b) = (0u32, 0u32, 0u32);
                    if GetMonitorBrightness(pm.hPhysicalMonitor, &mut min_b, &mut cur_b, &mut max_b) != 0
                        && max_b > min_b
                    {
                        let target = min_b + ((max_b - min_b) * clamped as u32) / 100;
                        if SetMonitorBrightness(pm.hPhysicalMonitor, target) != 0 {
                            any_ok = true;
                        }
                    }
                }
                let _ = DestroyPhysicalMonitors(&phys);
            }
        }
        any_ok
    }

    // -------------------------------------------------------------------------
    // Public API: tries WMI (updates Windows OSD/Settings slider too) + \\.\LCD
    // IOCTL + DDC/CI fallback so both handheld panels & docked monitors work.
    // -------------------------------------------------------------------------

    pub fn get_brightness() -> Option<u32> {
        get_brightness_wmi()
            .or_else(get_brightness_ioctl)
            .or_else(get_brightness_ddcci)
    }

    pub fn set_brightness(brightness: u32) -> bool {
        let clamped = brightness.clamp(5, 100) as u8;
        // WMI updates Windows' internal brightness state + panel backlight together
        if set_brightness_wmi(clamped) {
            return true;
        }
        // Direct kernel \\.\LCD IOCTL fallback if WMI service/namespace is unavailable
        if set_brightness_ioctl(clamped) {
            return true;
        }
        // External / docked monitor DDC/CI fallback
        set_brightness_ddcci(clamped)
    }
}

#[cfg(not(windows))]
pub mod imp {
    pub fn get_current_refresh_rate() -> u32 {
        120
    }
    pub fn set_refresh_rate(_hz: u32) -> bool {
        false
    }
    pub fn get_brightness() -> Option<u32> {
        Some(80)
    }
    pub fn set_brightness(_b: u32) -> bool {
        false
    }
}

pub use imp::{get_brightness, get_current_refresh_rate, set_brightness, set_refresh_rate};
