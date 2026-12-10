#[cfg(windows)]
pub mod imp {
    use std::collections::HashSet;
    use std::thread;
    use std::time::Duration;
    use windows::core::PWSTR;
    use windows::Win32::Foundation::{BOOL, CloseHandle, HWND, LPARAM, RECT, WPARAM};
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Threading::{
        AttachThreadInput, GetCurrentThreadId, OpenProcess, QueryFullProcessImageNameW,
        TerminateProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
        PROCESS_TERMINATE, WaitForSingleObject,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::{keybd_event, KEYEVENTF_KEYUP};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetForegroundWindow, GetWindowLongW, GetWindowRect,
        GetWindowThreadProcessId, IsWindowVisible, PostMessageW, SetForegroundWindow,
        SetWindowLongW, SetWindowPos, ShowWindowAsync, SwitchToThisWindow, GWL_STYLE,
        HWND_NOTOPMOST, HWND_TOP, SWP_FRAMECHANGED, SWP_NOOWNERZORDER, SWP_SHOWWINDOW,
        SW_MINIMIZE, SW_RESTORE, SW_SHOW, WM_CLOSE, WS_OVERLAPPEDWINDOW, WS_POPUP, WS_VISIBLE,
    };

    const VK_TAB: u8 = 0x09;
    const VK_RETURN: u8 = 0x0D;
    const VK_CONTROL: u8 = 0x11;
    const VK_A: u8 = 0x41;
    const VK_V: u8 = 0x56;

    pub fn is_pid_alive(pid: u32) -> bool {
        if pid <= 4 {
            return false;
        }
        unsafe {
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return false;
            };
            // STILL_ACTIVE check via WaitForSingleObject(0) == WAIT_TIMEOUT (258)
            let wait = WaitForSingleObject(handle, 0);
            let _ = CloseHandle(handle);
            wait.0 == 258
        }
    }

    fn get_process_image_path(pid: u32) -> Option<String> {
        if pid <= 4 {
            return None;
        }
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let mut buf = [0u16; 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &mut len,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if ok && len > 0 {
                return Some(String::from_utf16_lossy(&buf[..len as usize]));
            }
        }
        None
    }

    fn list_processes() -> Vec<(u32, String)> {
        let mut out = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return out;
            };
            let mut entry = PROCESSENTRY32W {
                dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
                ..Default::default()
            };
            if Process32FirstW(snap, &mut entry).is_ok() {
                loop {
                    let end = entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len());
                    let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
                    out.push((entry.th32ProcessID, name));
                    if Process32NextW(snap, &mut entry).is_err() {
                        break;
                    }
                }
            }
            let _ = CloseHandle(snap);
        }
        out
    }

    fn normalize_dir(dir: &str) -> Option<String> {
        let trimmed = dir.trim().replace('/', "\\");
        let trimmed = trimmed.trim_end_matches('\\').to_lowercase();
        if trimmed.len() < 3 {
            None
        } else {
            Some(trimmed)
        }
    }

    fn path_matches_dir(img_path: &str, norm_dir: &str) -> bool {
        let norm_img = img_path.replace('/', "\\").to_lowercase();
        norm_img == norm_dir || norm_img.starts_with(&format!("{norm_dir}\\"))
    }

    pub fn is_steam_app_active(app_id: &str) -> bool {
        let Ok(target_id) = app_id.trim().parse::<u32>() else {
            return false;
        };
        use winreg::enums::HKEY_CURRENT_USER;
        use winreg::RegKey;
        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        if let Ok(steam) = hkcu.open_subkey(r"Software\Valve\Steam") {
            if let Ok(running_id) = steam.get_value::<u32, _>("RunningAppID") {
                if running_id == target_id {
                    return true;
                }
            }
        }
        let app_sub = format!(r"Software\Valve\Steam\Apps\{target_id}");
        if let Ok(app_key) = hkcu.open_subkey(&app_sub) {
            for flag in ["Running", "Updating", "Launching"] {
                if app_key.get_value::<u32, _>(flag).unwrap_or(0) == 1 {
                    return true;
                }
            }
        }
        false
    }

    pub fn is_directory_active(dir_path: &str) -> bool {
        let Some(norm_dir) = normalize_dir(dir_path) else {
            return false;
        };
        for (pid, _) in list_processes() {
            if pid <= 4 {
                continue;
            }
            if let Some(img) = get_process_image_path(pid) {
                if path_matches_dir(&img, &norm_dir) {
                    return true;
                }
            }
        }
        false
    }

    pub fn force_foreground_window(hwnd: HWND) {
        if hwnd.0.is_null() {
            return;
        }
        unsafe {
            let fg = GetForegroundWindow();
            let mut dummy_pid = 0u32;
            let fg_thread = if !fg.0.is_null() {
                GetWindowThreadProcessId(fg, Some(&mut dummy_pid))
            } else {
                0
            };
            let cur_thread = GetCurrentThreadId();

            keybd_event(0, 0, Default::default(), 0);

            if fg_thread != 0 && fg_thread != cur_thread {
                let _ = AttachThreadInput(cur_thread, fg_thread, true);
                let _ = ShowWindowAsync(hwnd, SW_RESTORE);
                let _ = ShowWindowAsync(hwnd, SW_SHOW);
                let _ = SetForegroundWindow(hwnd);
                SwitchToThisWindow(hwnd, true);
                let _ = AttachThreadInput(cur_thread, fg_thread, false);
            } else {
                let _ = ShowWindowAsync(hwnd, SW_RESTORE);
                let _ = ShowWindowAsync(hwnd, SW_SHOW);
                let _ = SetForegroundWindow(hwnd);
                SwitchToThisWindow(hwnd, true);
            }
        }
    }

    fn find_visible_window_for_pids(target_pids: &HashSet<u32>) -> Option<HWND> {
        struct Ctx<'a> {
            pids: &'a HashSet<u32>,
            found: Option<HWND>,
        }
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx<'_>);
            if !IsWindowVisible(hwnd).as_bool() {
                return BOOL(1);
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if ctx.pids.contains(&pid) {
                ctx.found = Some(hwnd);
                return BOOL(0);
            }
            BOOL(1)
        }
        let mut ctx = Ctx {
            pids: target_pids,
            found: None,
        };
        unsafe {
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut ctx as *mut _ as isize));
        }
        ctx.found
    }

    pub fn focus_game_window(pid: u32, dir_path: &str) -> bool {
        let mut target_pids = HashSet::new();
        if pid > 4 {
            target_pids.insert(pid);
        }
        if let Some(norm_dir) = normalize_dir(dir_path) {
            for (p, _) in list_processes() {
                if p <= 4 {
                    continue;
                }
                if let Some(img) = get_process_image_path(p) {
                    if path_matches_dir(&img, &norm_dir) {
                        target_pids.insert(p);
                    }
                }
            }
        }
        if target_pids.is_empty() {
            return false;
        }
        if let Some(hwnd) = find_visible_window_for_pids(&target_pids) {
            force_foreground_window(hwnd);
            return true;
        }
        false
    }

    pub fn kill_game(pid: u32, dir_path: &str) -> u32 {
        let norm_dir = normalize_dir(dir_path);
        let mut target_pids = HashSet::new();
        if pid > 4 {
            target_pids.insert(pid);
        }
        if let Some(ref nd) = norm_dir {
            for (p, _) in list_processes() {
                if p <= 4 {
                    continue;
                }
                if let Some(img) = get_process_image_path(p) {
                    if path_matches_dir(&img, nd) {
                        target_pids.insert(p);
                    }
                }
            }
        }

        // Send WM_CLOSE first to any visible window
        if let Some(hwnd) = find_visible_window_for_pids(&target_pids) {
            unsafe {
                let _ = PostMessageW(hwnd, WM_CLOSE, WPARAM(0), LPARAM(0));
            }
        }

        let mut killed = 0u32;
        for p in target_pids {
            unsafe {
                if let Ok(handle) = OpenProcess(PROCESS_TERMINATE, false, p) {
                    if TerminateProcess(handle, 1).is_ok() {
                        killed += 1;
                    }
                    let _ = CloseHandle(handle);
                }
            }
        }
        sweep_store_popups();
        killed
    }

    pub fn sweep_store_popups() {
        let popup_names = [
            "xboxpcapp.exe",
            "xboxpcappft.exe",
            "epicgameslauncher.exe",
            "galaxyclient.exe",
            "systemsettings.exe",
        ];
        let mut pids = HashSet::new();
        for (pid, name) in list_processes() {
            let lower = name.to_lowercase();
            if popup_names.contains(&lower.as_str()) {
                pids.insert(pid);
            }
        }
        if pids.is_empty() {
            return;
        }
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let pids = &*(lparam.0 as *const HashSet<u32>);
            if IsWindowVisible(hwnd).as_bool() {
                let mut pid = 0u32;
                GetWindowThreadProcessId(hwnd, Some(&mut pid));
                if pids.contains(&pid) {
                    let _ = ShowWindowAsync(hwnd, SW_MINIMIZE);
                }
            }
            BOOL(1)
        }
        unsafe {
            let _ = EnumWindows(Some(enum_cb), LPARAM(&pids as *const _ as isize));
        }
    }

    pub fn is_window_still_visible(hwnd_raw: isize) -> bool {
        if hwnd_raw == 0 {
            return false;
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() {
                return false;
            }
            let mut r = RECT::default();
            if GetWindowRect(hwnd, &mut r).is_ok() {
                return (r.right - r.left) >= 180 && (r.bottom - r.top) >= 120;
            }
        }
        false
    }

    pub fn find_ubisoft_popup_window() -> isize {
        let ubi_names = [
            "upc.exe",
            "uplaywebcore.exe",
            "ubisoftgamelauncher.exe",
            "uplay.exe",
        ];
        let mut ubi_pids = HashSet::new();
        for (pid, name) in list_processes() {
            let lower = name.to_lowercase();
            if ubi_names.contains(&lower.as_str()) {
                ubi_pids.insert(pid);
            }
        }
        if ubi_pids.is_empty() {
            return 0;
        }

        struct Ctx {
            pids: HashSet<u32>,
            found: isize,
        }
        unsafe extern "system" fn enum_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
            let ctx = &mut *(lparam.0 as *mut Ctx);
            let raw = hwnd.0 as isize;
            if !is_window_still_visible(raw) {
                return BOOL(1);
            }
            let mut pid = 0u32;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if ctx.pids.contains(&pid) {
                ctx.found = raw;
                return BOOL(0);
            }
            BOOL(1)
        }

        let mut ctx = Ctx {
            pids: ubi_pids,
            found: 0,
        };
        unsafe {
            let _ = EnumWindows(Some(enum_cb), LPARAM(&mut ctx as *mut _ as isize));
        }
        ctx.found
    }

    pub fn send_ctrl_v_and_enter(hwnd_raw: isize, press_tab_first: bool) {
        if hwnd_raw == 0 {
            return;
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        force_foreground_window(hwnd);
        thread::sleep(Duration::from_millis(150));

        unsafe {
            if press_tab_first {
                keybd_event(VK_TAB, 0, Default::default(), 0);
                thread::sleep(Duration::from_millis(30));
                keybd_event(VK_TAB, 0, KEYEVENTF_KEYUP, 0);
                thread::sleep(Duration::from_millis(120));
            }

            // Ctrl+A
            keybd_event(VK_CONTROL, 0, Default::default(), 0);
            keybd_event(VK_A, 0, Default::default(), 0);
            thread::sleep(Duration::from_millis(20));
            keybd_event(VK_A, 0, KEYEVENTF_KEYUP, 0);
            keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
            thread::sleep(Duration::from_millis(50));

            // Ctrl+V
            keybd_event(VK_CONTROL, 0, Default::default(), 0);
            keybd_event(VK_V, 0, Default::default(), 0);
            thread::sleep(Duration::from_millis(30));
            keybd_event(VK_V, 0, KEYEVENTF_KEYUP, 0);
            keybd_event(VK_CONTROL, 0, KEYEVENTF_KEYUP, 0);
            thread::sleep(Duration::from_millis(140));

            // Enter
            keybd_event(VK_RETURN, 0, Default::default(), 0);
            thread::sleep(Duration::from_millis(30));
            keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, 0);
        }
    }

    pub fn set_native_borderless_fullscreen(hwnd_raw: isize, fullscreen: bool) -> bool {
        if hwnd_raw == 0 {
            return false;
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            let hmon = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut mi = MONITORINFO {
                cbSize: std::mem::size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if !GetMonitorInfoW(hmon, &mut mi).as_bool() {
                return false;
            }
            let r = mi.rcMonitor;
            if fullscreen {
                let style = (WS_POPUP | WS_VISIBLE).0 as i32;
                SetWindowLongW(hwnd, GWL_STYLE, style);
                let _ = SetWindowPos(
                    hwnd,
                    HWND_TOP,
                    r.left,
                    r.top,
                    r.right - r.left,
                    r.bottom - r.top,
                    SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                );
                true
            } else {
                let style = (WS_OVERLAPPEDWINDOW | WS_VISIBLE).0 as i32;
                SetWindowLongW(hwnd, GWL_STYLE, style);
                let w = ((r.right - r.left) as f32 * 0.82) as i32;
                let h = ((r.bottom - r.top) as f32 * 0.82) as i32;
                let x = r.left + ((r.right - r.left) - w) / 2;
                let y = r.top + ((r.bottom - r.top) - h) / 2;
                let _ = SetWindowPos(
                    hwnd,
                    HWND_NOTOPMOST,
                    x,
                    y,
                    w.max(1024),
                    h.max(640),
                    SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW,
                );
                false
            }
        }
    }

    pub fn apply_dark_dwm_borderless(hwnd_raw: isize) {
        if hwnd_raw == 0 {
            return;
        }
        use windows::core::{s, w};
        use windows::Win32::Foundation::COLORREF;
        use windows::Win32::Graphics::Gdi::CreateSolidBrush;
        use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryW};
        use windows::Win32::UI::WindowsAndMessaging::{
            EnumChildWindows, SetClassLongPtrW, GCLP_HBRBACKGROUND,
        };

        type DwmSetAttrFn = unsafe extern "system" fn(HWND, u32, *const std::ffi::c_void, u32) -> i32;
        unsafe {
            // Paint the Win32 window class background brush #08090c (BGR: 0x000C0908) so any
            // 1px fractional-DPI seam between tao and WebView2 is obsidian, never white.
            let obsidian_bgr = COLORREF(0x000C_0908);
            let brush = CreateSolidBrush(obsidian_bgr);
            if !brush.0.is_null() {
                let _ = SetClassLongPtrW(HWND(hwnd_raw as *mut _), GCLP_HBRBACKGROUND, brush.0 as isize);
                unsafe extern "system" fn child_cb(child: HWND, lp: LPARAM) -> BOOL {
                    let _ = SetClassLongPtrW(child, GCLP_HBRBACKGROUND, lp.0);
                    BOOL(1)
                }
                let _ = EnumChildWindows(
                    HWND(hwnd_raw as *mut _),
                    Some(child_cb),
                    LPARAM(brush.0 as isize),
                );
            }

            let Ok(hmod) = LoadLibraryW(w!("dwmapi.dll")) else {
                return;
            };
            let Some(proc) = GetProcAddress(hmod, s!("DwmSetWindowAttribute")) else {
                return;
            };
            let dwm_set: DwmSetAttrFn = std::mem::transmute(proc);
            let hwnd = HWND(hwnd_raw as *mut _);
            // DWMWA_USE_IMMERSIVE_DARK_MODE = 20
            let dark: u32 = 1;
            let _ = dwm_set(hwnd, 20, &dark as *const u32 as *const _, 4);
            // DWMWA_WINDOW_CORNER_PREFERENCE = 33, DWMWCP_DONOTROUND = 1
            let no_round: u32 = 1;
            let _ = dwm_set(hwnd, 33, &no_round as *const u32 as *const _, 4);
            // DWMWA_BORDER_COLOR = 34 & DWMWA_CAPTION_COLOR = 35 -> exact #08090c (0x000C0908)
            let border_color: u32 = 0x000C_0908;
            let _ = dwm_set(hwnd, 34, &border_color as *const u32 as *const _, 4);
            let _ = dwm_set(hwnd, 35, &border_color as *const u32 as *const _, 4);

            // Reset any DWM extended frame margins to 0 so no 1px shadow/frame line bleeds in
            #[repr(C)]
            struct Margins {
                left: i32,
                right: i32,
                top: i32,
                bottom: i32,
            }
            type DwmExtendFn = unsafe extern "system" fn(HWND, *const Margins) -> i32;
            if let Some(ext_proc) = GetProcAddress(hmod, s!("DwmExtendFrameIntoClientArea")) {
                let dwm_extend: DwmExtendFn = std::mem::transmute(ext_proc);
                let zero = Margins {
                    left: 0,
                    right: 0,
                    top: 0,
                    bottom: 0,
                };
                let _ = dwm_extend(hwnd, &zero);
            }
        }
    }

    pub fn is_native_fullscreen(hwnd_raw: isize) -> bool {
        if hwnd_raw == 0 {
            return false;
        }
        let hwnd = HWND(hwnd_raw as *mut _);
        unsafe {
            let style = GetWindowLongW(hwnd, GWL_STYLE) as u32;
            (style & WS_POPUP.0) != 0 && (style & WS_OVERLAPPEDWINDOW.0) == 0
        }
    }
}

#[cfg(not(windows))]
pub mod imp {
    pub fn is_pid_alive(_pid: u32) -> bool {
        false
    }
    pub fn is_steam_app_active(_app_id: &str) -> bool {
        false
    }
    pub fn is_directory_active(_dir_path: &str) -> bool {
        false
    }
    pub fn focus_game_window(_pid: u32, _dir_path: &str) -> bool {
        false
    }
    pub fn kill_game(_pid: u32, _dir_path: &str) -> u32 {
        0
    }
    pub fn sweep_store_popups() {}
    pub fn is_window_still_visible(_hwnd_raw: isize) -> bool {
        false
    }
    pub fn find_ubisoft_popup_window() -> isize {
        0
    }
    pub fn send_ctrl_v_and_enter(_hwnd_raw: isize, _press_tab_first: bool) {}
    pub fn set_native_borderless_fullscreen(_hwnd_raw: isize, fullscreen: bool) -> bool {
        fullscreen
    }
    pub fn apply_dark_dwm_borderless(_hwnd_raw: isize) {}
    pub fn is_native_fullscreen(_hwnd_raw: isize) -> bool {
        true
    }
}

pub use imp::{
    apply_dark_dwm_borderless, find_ubisoft_popup_window, focus_game_window,
    is_directory_active, is_native_fullscreen, is_pid_alive, is_steam_app_active,
    is_window_still_visible, kill_game, send_ctrl_v_and_enter, set_native_borderless_fullscreen,
    sweep_store_popups,
};
