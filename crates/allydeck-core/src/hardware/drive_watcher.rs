//! Native Windows `WM_DEVICECHANGE` volume hot-plug listener.
//! Detects removable MicroSD cards and external USB drives the instant they are
//! connected or disconnected (zero polling overhead) and decodes the exact drive letters.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DriveChangeKind {
    Connected,
    Disconnected,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DriveChangeEvent {
    pub kind: DriveChangeKind,
    pub letters: Vec<String>,
}

#[cfg(windows)]
pub fn start_drive_hotplug_listener<F>(on_change: F)
where
    F: Fn(DriveChangeEvent) + Send + Sync + 'static,
{
    use once_cell::sync::OnceCell;
    use std::sync::Arc;
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_DEVICECHANGE, WNDCLASSW,
    };

    const DBT_DEVICEARRIVAL: usize = 0x8000;
    const DBT_DEVICEREMOVECOMPLETE: usize = 0x8004;
    const DBT_DEVTYP_VOLUME: u32 = 0x0000_0002;

    #[repr(C)]
    struct DevBroadcastHdr {
        dbch_size: u32,
        dbch_devicetype: u32,
        dbch_reserved: u32,
    }

    #[repr(C)]
    struct DevBroadcastVolume {
        dbcv_size: u32,
        dbcv_devicetype: u32,
        dbcv_reserved: u32,
        dbcv_unitmask: u32,
        dbcv_flags: u16,
    }

    static CALLBACK: OnceCell<Arc<dyn Fn(DriveChangeEvent) + Send + Sync>> = OnceCell::new();
    let _ = CALLBACK.set(Arc::new(on_change));

    fn decode_unitmask(mask: u32) -> Vec<String> {
        let mut out = Vec::new();
        for bit in 0..26u32 {
            if (mask & (1 << bit)) != 0 {
                let ch = (b'A' + bit as u8) as char;
                out.push(format!("{ch}:\\"));
            }
        }
        out
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_DEVICECHANGE
            && (wparam.0 == DBT_DEVICEARRIVAL || wparam.0 == DBT_DEVICEREMOVECOMPLETE)
            && lparam.0 != 0
        {
            let hdr = &*(lparam.0 as *const DevBroadcastHdr);
            if hdr.dbch_devicetype == DBT_DEVTYP_VOLUME
                && (hdr.dbch_size as usize) >= std::mem::size_of::<DevBroadcastVolume>()
            {
                let vol = &*(lparam.0 as *const DevBroadcastVolume);
                let letters = decode_unitmask(vol.dbcv_unitmask);
                if !letters.is_empty() {
                    let kind = if wparam.0 == DBT_DEVICEARRIVAL {
                        DriveChangeKind::Connected
                    } else {
                        DriveChangeKind::Disconnected
                    };
                    if let Some(cb) = CALLBACK.get() {
                        cb(DriveChangeEvent { kind, letters });
                    }
                }
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    std::thread::Builder::new()
        .name("drive-hotplug-watcher".to_string())
        .spawn(move || unsafe {
            let Ok(hinstance) = GetModuleHandleW(None) else {
                return;
            };
            let cls = w!("AllyDeckDriveWatcherV1");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinstance.into(),
                lpszClassName: cls,
                ..Default::default()
            };
            RegisterClassW(&wc);
            let _ = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                cls,
                w!(""),
                WINDOW_STYLE(0),
                0,
                0,
                0,
                0,
                None,
                None,
                hinstance,
                None,
            );
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_drive_hotplug_listener<F>(_on_change: F)
where
    F: Fn(DriveChangeEvent) + Send + Sync + 'static,
{
}
