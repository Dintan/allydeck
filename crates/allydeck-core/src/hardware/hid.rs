use std::sync::Arc;

/// Native ROG Ally Raw Input HID Listener (VID_0B05 & PID_1ABE / PID_1B4C & MI_02&COL01).
#[cfg(windows)]
pub fn start_ally_hid_listener<F>(on_button: F)
where
    F: Fn(&'static str) + Send + Sync + 'static,
{
    use once_cell::sync::OnceCell;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use windows::core::w;
    use windows::Win32::Foundation::{HANDLE, HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::Input::{
        GetRawInputData, GetRawInputDeviceInfoW, GetRawInputDeviceList, RegisterRawInputDevices,
        HRAWINPUT, RAWINPUTDEVICE, RAWINPUTDEVICELIST, RAWINPUTHEADER, RIDEV_INPUTSINK,
        RIDI_DEVICEINFO, RIDI_DEVICENAME, RID_DEVICE_INFO, RID_INPUT, RIM_TYPEHID,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_INPUT, WNDCLASSW,
    };

    static CALLBACK: OnceCell<Arc<dyn Fn(&'static str) + Send + Sync>> = OnceCell::new();
    static TARGET_DEVICE: AtomicIsize = AtomicIsize::new(0);
    static MODE_PRESSED: AtomicBool = AtomicBool::new(false);
    static STARTED: AtomicBool = AtomicBool::new(false);

    if STARTED.swap(true, Ordering::SeqCst) {
        return;
    }
    let _ = CALLBACK.set(Arc::new(on_button));

    fn find_ally_hid_device() -> Option<HANDLE> {
        unsafe {
            let mut num_devices = 0u32;
            let item_size = size_of::<RAWINPUTDEVICELIST>() as u32;
            GetRawInputDeviceList(None, &mut num_devices, item_size);
            if num_devices == 0 {
                return None;
            }
            let mut list = vec![RAWINPUTDEVICELIST::default(); num_devices as usize];
            let res = GetRawInputDeviceList(Some(list.as_mut_ptr()), &mut num_devices, item_size);
            if res == u32::MAX {
                return None;
            }
            for dev in list.iter().take(num_devices as usize) {
                if dev.dwType != RIM_TYPEHID {
                    continue;
                }
                let mut name_chars = 0u32;
                GetRawInputDeviceInfoW(dev.hDevice, RIDI_DEVICENAME, None, &mut name_chars);
                if name_chars == 0 {
                    continue;
                }
                let mut buf = vec![0u16; name_chars as usize + 2];
                let got = GetRawInputDeviceInfoW(
                    dev.hDevice,
                    RIDI_DEVICENAME,
                    Some(buf.as_mut_ptr() as *mut _),
                    &mut name_chars,
                );
                if got > 0 && got != u32::MAX {
                    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
                    let path = String::from_utf16_lossy(&buf[..end]).to_uppercase();
                    if path.contains("VID_0B05")
                        && (path.contains("PID_1ABE") || path.contains("PID_1B4C"))
                        && path.contains("MI_02")
                        && path.contains("COL01")
                    {
                        return Some(dev.hDevice);
                    }
                }
            }
        }
        None
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_INPUT {
            let mut dw_size = 0u32;
            let hdr_size = size_of::<RAWINPUTHEADER>() as u32;
            GetRawInputData(
                HRAWINPUT(lparam.0 as *mut _),
                RID_INPUT,
                None,
                &mut dw_size,
                hdr_size,
            );
            if dw_size > hdr_size && dw_size < 4096 {
                let mut buf = vec![0u8; dw_size as usize];
                let got = GetRawInputData(
                    HRAWINPUT(lparam.0 as *mut _),
                    RID_INPUT,
                    Some(buf.as_mut_ptr() as *mut _),
                    &mut dw_size,
                    hdr_size,
                );
                if got == dw_size {
                    let hdr = &*(buf.as_ptr() as *const RAWINPUTHEADER);
                    let target = TARGET_DEVICE.load(Ordering::Relaxed);
                    if hdr.dwType == RIM_TYPEHID.0
                        && (hdr.hDevice.0 as isize == target || target == 0)
                    {
                        let raw_offset = hdr_size as usize + 8;
                        if buf.len() >= raw_offset + 2 {
                            let code = buf[raw_offset + 1];
                            if code == 165 {
                                MODE_PRESSED.store(true, Ordering::Relaxed);
                            } else if code == 0 {
                                MODE_PRESSED.store(false, Ordering::Relaxed);
                            } else if code == 167
                                || code == 147
                                || (MODE_PRESSED.load(Ordering::Relaxed) && code == 56)
                            {
                                if let Some(cb) = CALLBACK.get() {
                                    cb("HOME");
                                }
                            } else if MODE_PRESSED.load(Ordering::Relaxed) && code == 166 {
                                if let Some(cb) = CALLBACK.get() {
                                    cb("QAM");
                                }
                            }
                        }
                    }
                }
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    let Some(dev) = find_ally_hid_device() else {
        return;
    };
    TARGET_DEVICE.store(dev.0 as isize, Ordering::SeqCst);

    let dev_raw = dev.0 as isize;
    std::thread::Builder::new()
        .name("ally-hid-listener".to_string())
        .spawn(move || unsafe {
            let Ok(hinstance) = GetModuleHandleW(None) else {
                return;
            };
            let class_name = w!("AllyDeckRawHidSinkV2");
            let wc = WNDCLASSW {
                lpfnWndProc: Some(wnd_proc),
                hInstance: hinstance.into(),
                lpszClassName: class_name,
                ..Default::default()
            };
            RegisterClassW(&wc);

            let Ok(hwnd) = CreateWindowExW(
                WINDOW_EX_STYLE(0),
                class_name,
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
            ) else {
                return;
            };

            let mut info = RID_DEVICE_INFO {
                cbSize: size_of::<RID_DEVICE_INFO>() as u32,
                ..Default::default()
            };
            let mut info_size = size_of::<RID_DEVICE_INFO>() as u32;
            let got = GetRawInputDeviceInfoW(
                HANDLE(dev_raw as *mut _),
                RIDI_DEVICEINFO,
                Some(&mut info as *mut _ as *mut _),
                &mut info_size,
            );
            if got > 0 && got != u32::MAX {
                let rid = [RAWINPUTDEVICE {
                    usUsagePage: info.Anonymous.hid.usUsagePage,
                    usUsage: info.Anonymous.hid.usUsage,
                    dwFlags: RIDEV_INPUTSINK,
                    hwndTarget: hwnd,
                }];
                let _ = RegisterRawInputDevices(&rid, size_of::<RAWINPUTDEVICE>() as u32);
            }

            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        })
        .ok();
}

#[cfg(not(windows))]
pub fn start_ally_hid_listener<F>(_on_button: F)
where
    F: Fn(&'static str) + Send + Sync + 'static,
{
}
