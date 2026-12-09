#[cfg(windows)]
pub mod imp {
    use std::mem::size_of;
    use windows::core::{BSTR, PCWSTR, VARIANT};
    use windows::Win32::Graphics::Gdi::{
        ChangeDisplaySettingsExW, EnumDisplaySettingsW, CDS_UPDATEREGISTRY, DEVMODEW,
        DM_DISPLAYFREQUENCY, ENUM_CURRENT_SETTINGS,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoSetProxyBlanket, CLSCTX_INPROC_SERVER,
        COINIT_MULTITHREADED, EOAC_NONE, RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE,
    };
    use windows::Win32::System::Wmi::{
        IWbemLocator, IWbemServices, WbemLocator, WBEM_FLAG_FORWARD_ONLY,
        WBEM_FLAG_RETURN_IMMEDIATELY, WBEM_INFINITE,
    };

    const RPC_C_AUTHN_WINNT: u32 = 10;
    const RPC_C_AUTHZ_NONE: u32 = 0;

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

    fn connect_wmi(namespace: &str) -> Option<IWbemServices> {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            let locator: IWbemLocator =
                CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER).ok()?;
            let ns = BSTR::from(namespace);
            let services = locator
                .ConnectServer(&ns, &BSTR::new(), &BSTR::new(), &BSTR::new(), 0, &BSTR::new(), None)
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

    pub fn get_brightness() -> Option<u32> {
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
                        .Get(
                            windows::core::w!("CurrentBrightness"),
                            0,
                            &mut val,
                            None,
                            None,
                        )
                        .is_ok()
                    {
                        let n: i32 = i32::try_from(&val).unwrap_or(-1);
                        if (0..=100).contains(&n) {
                            return Some(n as u32);
                        }
                    }
                }
            }
        }
        None
    }

    pub fn set_brightness(brightness: u32) -> bool {
        let clamped = brightness.clamp(5, 100) as u8;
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
            let mut objs = [None];
            let mut returned = 0u32;
            if enumerator.Next(WBEM_INFINITE, &mut objs, &mut returned).is_ok() && returned > 0 {
                if let Some(inst) = &objs[0] {
                    let mut path_var = VARIANT::default();
                    if inst
                        .Get(windows::core::w!("__PATH"), 0, &mut path_var, None, None)
                        .is_err()
                    {
                        return false;
                    }
                    let Ok(inst_path) = BSTR::try_from(&path_var) else {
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
                        .GetMethod(
                            windows::core::w!("WmiSetBrightness"),
                            0,
                            &mut in_def,
                            std::ptr::null_mut(),
                        )
                        .is_err()
                    {
                        return false;
                    }
                    let Some(in_def) = in_def else { return false };
                    let Ok(in_params) = in_def.SpawnInstance(0) else {
                        return false;
                    };
                    let timeout_v = VARIANT::from(1u32);
                    let bright_v = VARIANT::from(clamped);
                    let _ = in_params.Put(windows::core::w!("Timeout"), 0, &timeout_v, 0);
                    let _ = in_params.Put(windows::core::w!("Brightness"), 0, &bright_v, 0);
                    return services
                        .ExecMethod(
                            &inst_path,
                            &BSTR::from("WmiSetBrightness"),
                            Default::default(),
                            None,
                            &in_params,
                            None,
                            None,
                        )
                        .is_ok();
                }
            }
        }
        false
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
