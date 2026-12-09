#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use allydeck_core::hardware::process::focus_game_window;
use allydeck_core::hardware::HardwareManager;
use allydeck_core::server::{start_http_server, StaticAssetResolver};
use allydeck_core::WindowController;
use include_dir::{include_dir, Dir};
use std::path::Path;
use std::sync::Arc;
use tauri::{AppHandle, Manager};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut, ShortcutState};

static DIST_DIR: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../dist");

fn mime_for_path(path: &str) -> &'static str {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "html" => "text/html; charset=UTF-8",
        "js" | "mjs" => "application/javascript; charset=UTF-8",
        "css" => "text/css; charset=UTF-8",
        "json" => "application/json; charset=UTF-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    }
}

struct TauriWindowController {
    app: AppHandle,
}

impl WindowController for TauriWindowController {
    fn is_fullscreen(&self) -> bool {
        self.app
            .get_webview_window("main")
            .and_then(|w| w.is_fullscreen().ok())
            .unwrap_or(false)
    }

    fn toggle_fullscreen(&self) -> bool {
        if let Some(w) = self.app.get_webview_window("main") {
            let is_full = w.is_fullscreen().unwrap_or(false);
            if is_full {
                let _ = w.set_fullscreen(false);
                let _ = w.maximize();
                return false;
            } else {
                let _ = w.unmaximize();
                let _ = w.set_fullscreen(true);
                return true;
            }
        }
        false
    }

    fn set_fse_window(&self, enable: bool) {
        if let Some(w) = self.app.get_webview_window("main") {
            if enable {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_fullscreen(true);
                let _ = w.set_focus();
            } else {
                let _ = w.set_fullscreen(false);
                let _ = w.minimize();
            }
        }
    }

    fn minimize(&self) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.minimize();
        }
    }

    fn suspend_for_game(&self) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.set_fullscreen(false);
            let _ = w.minimize();
        }
    }

    fn resume_from_game(&self) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_fullscreen(true);
            let _ = w.set_focus();
        }
    }

    fn summon_from_hid(&self) {
        self.resume_from_game();
        let pid = std::process::id();
        std::thread::spawn(move || {
            let _ = focus_game_window(pid, "");
        });
    }

    fn quit(&self) {
        self.app.exit(0);
    }

    fn set_kiosk_temp(&self, kiosk: bool) {
        if let Some(w) = self.app.get_webview_window("main") {
            let _ = w.set_always_on_top(kiosk);
            if kiosk {
                let _ = w.set_focus();
            }
        }
    }

    fn main_hwnd(&self) -> Option<isize> {
        #[cfg(windows)]
        {
            return self
                .app
                .get_webview_window("main")
                .and_then(|w| w.hwnd().ok())
                .map(|h| h.0 as isize);
        }
        #[cfg(not(windows))]
        None
    }
}

#[cfg(windows)]
fn set_fse_aumid() {
    use windows::core::w;
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;
    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(w!(
            "Antigravity.AllyDeck_by4wjhxmygwn4!App"
        ));
    }
}

/// Native Modern Standby / Sleep wake monitor: re-applies active TDP 2s after resume
/// when the ASUS EC resets limits.
#[cfg(windows)]
fn start_power_resume_listener(hw: Arc<HardwareManager>) {
    use once_cell::sync::OnceCell;
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_POWERBROADCAST, WNDCLASSW,
    };

    const PBT_APMRESUMESUSPEND: usize = 0x0007;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;

    static HW_CELL: OnceCell<Arc<HardwareManager>> = OnceCell::new();
    let _ = HW_CELL.set(hw);

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_POWERBROADCAST
            && (wparam.0 == PBT_APMRESUMEAUTOMATIC || wparam.0 == PBT_APMRESUMESUSPEND)
        {
            if let Some(hw) = HW_CELL.get().cloned() {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    hw.reapply_tdp();
                });
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    std::thread::Builder::new()
        .name("power-resume-monitor".to_string())
        .spawn(move || unsafe {
            let Ok(hinstance) = GetModuleHandleW(None) else {
                return;
            };
            let cls = w!("AllyDeckPowerMonitorV2");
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

fn main() {
    #[cfg(windows)]
    set_fse_aumid();

    tracing_subscriber::fmt::init();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_fullscreen(true);
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, shortcut, event| {
                    if event.state() == ShortcutState::Pressed
                        && shortcut.matches(tauri_plugin_global_shortcut::Modifiers::empty(), Code::F11)
                    {
                        if let Some(w) = app.get_webview_window("main") {
                            let is_full = w.is_fullscreen().unwrap_or(false);
                            if is_full {
                                let _ = w.set_fullscreen(false);
                                let _ = w.maximize();
                            } else {
                                let _ = w.unmaximize();
                                let _ = w.set_fullscreen(true);
                            }
                        }
                    }
                })
                .build(),
        )
        .setup(|app| {
            let handle = app.handle().clone();
            let _ = app
                .global_shortcut()
                .register(Shortcut::new(None, Code::F11));

            let hw = HardwareManager::new();
            let win_ctrl: Arc<dyn WindowController> =
                Arc::new(TauriWindowController { app: handle.clone() });

            let win_for_hid = Arc::clone(&win_ctrl);
            hw.start_hid_listener(move |_btn| {
                win_for_hid.summon_from_hid();
            });

            #[cfg(windows)]
            start_power_resume_listener(Arc::clone(&hw));

            let static_resolver: StaticAssetResolver = Arc::new(|rel_path: &str| {
                let clean = rel_path.trim_start_matches('/');
                DIST_DIR
                    .get_file(clean)
                    .map(|f| (f.contents().to_vec(), mime_for_path(clean)))
            });

            let actual_port = tauri::async_runtime::block_on(async move {
                start_http_server(3456, hw, win_ctrl, Some(static_resolver))
                    .await
                    .unwrap_or(3456)
            });

            if let Some(w) = handle.get_webview_window("main") {
                let target = if cfg!(debug_assertions) {
                    "http://localhost:5173".to_string()
                } else {
                    format!("http://127.0.0.1:{actual_port}")
                };
                if let Ok(url) = url::Url::parse(&target) {
                    let _ = w.navigate(url);
                }
                let _ = w.show();
                let _ = w.set_focus();
            }

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running AllyDeck");
}
