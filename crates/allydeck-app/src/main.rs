#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod components;
mod sound;
mod state;

use allydeck_core::gamepad::{spawn_xinput_poller, GamepadEvent};
use allydeck_core::hardware::dialogs::pick_executable;
use allydeck_core::hardware::power::system_power;
use allydeck_core::hardware::process::{
    apply_dark_dwm_borderless, focus_game_window, is_directory_active, is_pid_alive,
    is_steam_app_active, kill_game, sweep_store_popups,
};
use allydeck_core::hardware::HardwareManager;
use allydeck_core::storage::{create_manual_game, custom_artwork_dir, save_games};
use components::detail_modal::DetailModal;
use components::folder_picker::FolderPickerModal;
use components::game_dock::{trigger_library_scan, GameDock};
use components::hero_stage::{launch_game_action, HeroStage};
use components::icons::{
    ControllerGlyph, IconBattery, IconHeart, IconMaximize, IconPlay, IconPlus, IconSearch,
    IconSettings, IconSliders, IconStop, IconX,
};
use components::qam_drawer::QamDrawer;
use components::settings_drawer::SettingsDrawer;
use components::top_nav::{TopNav, LIBRARY_TABS};
use components::virtual_keyboard::{VirtualKeyboard, KBD_ROWS};
use dioxus::desktop::tao::window::Fullscreen;
use dioxus::desktop::wry::http::Response as WryResponse;
use dioxus::desktop::{Config, LogicalSize, WindowBuilder};
use dioxus::prelude::*;
use once_cell::sync::OnceCell;
use state::{ActiveOverlay, DeckState};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

const STYLE_CSS: &str = include_str!("style.css");

static HW_GLOBAL: OnceCell<Arc<HardwareManager>> = OnceCell::new();
static HID_TX: OnceCell<mpsc::UnboundedSender<&'static str>> = OnceCell::new();
static HID_RX: OnceCell<Mutex<Option<mpsc::UnboundedReceiver<&'static str>>>> = OnceCell::new();

#[cfg(windows)]
fn init_windows_shell() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::GetLastError;
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;

    unsafe {
        // Match Windows 11 FSE Sparse Identity AUMID
        let _ = SetCurrentProcessExplicitAppUserModelID(w!(
            "Antigravity.AllyDeck_by4wjhxmygwn4!App"
        ));

        // Single-instance mutex
        let _ = CreateMutexW(None, true, w!("Local\\AllyDeckSingleInstanceV3"));
        if GetLastError().0 == 183 {
            // ERROR_ALREADY_EXISTS
            return false;
        }
    }
    true
}

#[cfg(windows)]
fn start_power_resume_listener(hw: Arc<HardwareManager>) {
    use windows::core::w;
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, MSG, WINDOW_EX_STYLE, WINDOW_STYLE, WM_POWERBROADCAST, WNDCLASSW,
    };

    const PBT_APMRESUMESUSPEND: usize = 0x0007;
    const PBT_APMRESUMEAUTOMATIC: usize = 0x0012;
    static PWR_HW: OnceCell<Arc<HardwareManager>> = OnceCell::new();
    let _ = PWR_HW.set(hw);

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if msg == WM_POWERBROADCAST
            && (wparam.0 == PBT_APMRESUMEAUTOMATIC || wparam.0 == PBT_APMRESUMESUSPEND)
        {
            if let Some(hw) = PWR_HW.get().cloned() {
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
            let cls = w!("AllyDeckPowerMonitorV3");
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

#[cfg(windows)]
fn find_our_main_hwnd() -> Option<isize> {
    use windows::Win32::Foundation::{BOOL, HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindowThreadProcessId, IsWindowVisible,
    };

    struct Ctx {
        my_pid: u32,
        found: isize,
    }
    unsafe extern "system" fn cb(hwnd: HWND, lp: LPARAM) -> BOOL {
        let ctx = &mut *(lp.0 as *mut Ctx);
        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        let mut pid = 0u32;
        GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == ctx.my_pid {
            ctx.found = hwnd.0 as isize;
            return BOOL(0);
        }
        BOOL(1)
    }
    let mut ctx = Ctx {
        my_pid: std::process::id(),
        found: 0,
    };
    unsafe {
        let _ = EnumWindows(Some(cb), LPARAM(&mut ctx as *mut _ as isize));
    }
    if ctx.found != 0 {
        Some(ctx.found)
    } else {
        None
    }
}

#[cfg(not(windows))]
fn find_our_main_hwnd() -> Option<isize> {
    None
}

fn mime_for_file(name: &str) -> &'static str {
    match Path::new(name)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        _ => "image/png",
    }
}

fn format_elapsed(secs: u64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    let s = secs % 60;
    if h > 0 {
        format!("{h:02}:{m:02}:{s:02}")
    } else {
        format!("{m:02}:{s:02}")
    }
}

fn resume_active_session(mut st: DeckState) {
    let Some(sess) = st.session.read().clone() else {
        return;
    };
    let pid = sess.pid.unwrap_or(0);
    let dir = sess.install_dir.clone().unwrap_or_default();
    st.sfx("launch");
    if *st.is_fullscreen.read() {
        st.toggle_fullscreen();
    }
    let win = dioxus::desktop::window();
    win.set_minimized(true);
    spawn(async move {
        let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
    });
}

fn main() {
    #[cfg(windows)]
    if !init_windows_shell() {
        return;
    }

    let hw = HardwareManager::new();
    let _ = HW_GLOBAL.set(Arc::clone(&hw));

    #[cfg(windows)]
    start_power_resume_listener(Arc::clone(&hw));

    let (hid_tx, hid_rx) = mpsc::unbounded_channel();
    let _ = HID_TX.set(hid_tx);
    let _ = HID_RX.set(Mutex::new(Some(hid_rx)));

    hw.start_hid_listener(|btn| {
        if let Some(tx) = HID_TX.get() {
            let _ = tx.send(btn);
        }
        let pid = std::process::id();
        std::thread::spawn(move || {
            let _ = focus_game_window(pid, "");
        });
    });

    #[cfg(windows)]
    let window = {
        use dioxus::desktop::tao::platform::windows::WindowBuilderExtWindows;
        WindowBuilder::new()
            .with_title("AllyDeck")
            .with_inner_size(LogicalSize::new(1280.0, 720.0))
            .with_decorations(false)
            .with_undecorated_shadow(false)
            .with_fullscreen(Some(Fullscreen::Borderless(None)))
    };
    #[cfg(not(windows))]
    let window = WindowBuilder::new()
        .with_title("AllyDeck")
        .with_inner_size(LogicalSize::new(1280.0, 720.0))
        .with_decorations(false)
        .with_fullscreen(Some(Fullscreen::Borderless(None)));

    let config = Config::new()
        .with_window(window)
        .with_background_color((8, 9, 12, 255))
        .with_custom_head(format!(
            "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1.0\"><style>{STYLE_CSS}</style>"
        ))
        .with_custom_protocol("allydeck-art".to_string(), |req| {
            let raw = req.uri().path().trim_start_matches('/');
            let safe = Path::new(raw)
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("");
            let full = custom_artwork_dir().join(safe);
            if let Ok(bytes) = std::fs::read(&full) {
                WryResponse::builder()
                    .status(200)
                    .header("Content-Type", mime_for_file(safe))
                    .header("Cache-Control", "public, max-age=31536000, immutable")
                    .body(std::borrow::Cow::Owned(bytes))
                    .unwrap()
            } else {
                WryResponse::builder()
                    .status(404)
                    .body(std::borrow::Cow::Owned(Vec::new()))
                    .unwrap()
            }
        });

    dioxus::LaunchBuilder::desktop()
        .with_cfg(config)
        .launch(App);
}

#[component]
fn App() -> Element {
    let hw = HW_GLOBAL
        .get()
        .cloned()
        .unwrap_or_else(HardwareManager::new);
    let mut state = use_context_provider(|| DeckState::init(hw, find_our_main_hwnd()));

    // Two-layer ambient key-art crossfade state
    let mut bg_a = use_signal(|| Option::<String>::None);
    let mut bg_b = use_signal(|| Option::<String>::None);
    let mut bg_active_a = use_signal(|| true);
    let mut session_tick = use_signal(|| 0u64);

    // Resolve HWND once window is visible, kill Windows 11 1px white DWM border,
    // focus window for Windows 11 Xbox Mode (FSE) input routing, and auto-scan if empty
    use_effect(move || {
        let mut st = state;
        spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            let win = dioxus::desktop::window();
            win.set_focus();
            let _ = document::eval("document.querySelector('.deck-root')?.focus();");
            #[cfg(windows)]
            let hwnd_opt = {
                use dioxus::desktop::tao::platform::windows::WindowExtWindows;
                win.window.set_undecorated_shadow(false);
                let h = win.window.hwnd();
                if h != 0 { Some(h) } else { find_our_main_hwnd() }
            };
            #[cfg(not(windows))]
            let hwnd_opt = st.main_hwnd.read().or_else(find_our_main_hwnd);
            if let Some(hwnd) = hwnd_opt {
                st.main_hwnd.set(Some(hwnd));
                apply_dark_dwm_borderless(hwnd);
            }
            if st.games.read().is_empty() {
                trigger_library_scan(st);
            }
        });
    });

    // Listen to physical ROG Ally HID buttons (Command Center -> QAM, Armoury Crate -> Settings)
    use_effect(move || {
        let mut st = state;
        let rx_opt = HID_RX
            .get()
            .and_then(|m| m.lock().ok())
            .and_then(|mut guard| guard.take());
        if let Some(mut rx) = rx_opt {
            spawn(async move {
                while let Some(btn) = rx.recv().await {
                    let cur = *st.overlay.read();
                    if btn.contains("command") || btn.contains("qam") {
                        let next = if cur == ActiveOverlay::Qam {
                            st.sfx("back");
                            ActiveOverlay::None
                        } else {
                            st.sfx("drawer");
                            ActiveOverlay::Qam
                        };
                        st.overlay.set(next);
                    } else {
                        let next = if cur == ActiveOverlay::Settings {
                            st.sfx("back");
                            ActiveOverlay::None
                        } else {
                            st.sfx("drawer");
                            ActiveOverlay::Settings
                        };
                        st.overlay.set(next);
                    }
                }
            });
        }
    });

    // Live hardware telemetry poller (every 2.5s) + Active game watchdog + 1s session timer tick
    use_effect(move || {
        let mut st = state;
        spawn(async move {
            let mut ticks = 0u64;
            loop {
                tokio::time::sleep(std::time::Duration::from_millis(1000)).await;
                ticks = ticks.wrapping_add(1);
                if st.session.read().is_some() {
                    session_tick.set(ticks);
                }

                if ticks % 3 == 0 {
                    let hw_clone = st.hw();
                    if let Ok(t) = tokio::task::spawn_blocking(move || hw_clone.get_telemetry()).await {
                        st.telemetry.set(t);
                    }

                    // Active game watchdog (store launchers like Steam get a 25s startup grace period,
                    // check Steam's live RunningAppID/Apps registry keys, and require 2 consecutive misses)
                    let active_sess = st.session.read().clone();
                    if let Some(sess) = active_sess {
                        let is_store_launch = matches!(
                            sess.source.as_str(),
                            "steam" | "epic" | "gog" | "xbox"
                        );
                        let grace_secs = if is_store_launch { 25 } else { 10 };
                        if sess.started_at.elapsed().as_secs() >= grace_secs {
                            let pid = sess.pid.unwrap_or(0);
                            let dir = sess.install_dir.clone().unwrap_or_default();
                            let steam_app = if sess.source == "steam" {
                                sess.app_id.clone()
                            } else {
                                None
                            };
                            let still_alive = tokio::task::spawn_blocking(move || {
                                (pid > 0 && is_pid_alive(pid))
                                    || (!dir.is_empty() && is_directory_active(&dir))
                                    || steam_app
                                        .as_deref()
                                        .map(is_steam_app_active)
                                        .unwrap_or(false)
                            })
                            .await
                            .unwrap_or(false);

                            if still_alive {
                                if sess.miss_count > 0 {
                                    if let Some(ref mut s) = *st.session.write() {
                                        s.miss_count = 0;
                                    }
                                }
                            } else if sess.miss_count < 1 {
                                if let Some(ref mut s) = *st.session.write() {
                                    s.miss_count = s.miss_count.saturating_add(1);
                                }
                            } else {
                                st.end_active_session();
                                if st.settings.read().fse.restore_on_exit {
                                    sweep_store_popups();
                                    let win = dioxus::desktop::window();
                                    win.set_minimized(false);
                                    if !*st.is_fullscreen.read() {
                                        st.toggle_fullscreen();
                                    }
                                    win.set_focus();
                                    let my_pid = std::process::id();
                                    let _ = tokio::task::spawn_blocking(move || {
                                        focus_game_window(my_pid, "")
                                    })
                                    .await;
                                }
                            }
                        }
                    }
                }
            }
        });
    });

    // Unified Dual-Backend Gamepad Loop:
    // 1. Native Rust XInput (all 4 slots merged, foreground-gated)
    // 2. WebView2 WGI/GameInput (navigator.getGamepads()) — REQUIRED for Windows 11 Xbox Mode (FSE)
    //    where Windows routes controller input to the FSE Home App via GameInput/WGI instead of XInput.
    use_effect(move || {
        let (tx, mut rx) = mpsc::unbounded_channel::<GamepadEvent>();

        // Source 1: Native Rust XInput poller
        let tx_xinput = tx.clone();
        spawn_xinput_poller(move |ev| {
            let _ = tx_xinput.send(ev);
        });

        // Source 2: WebView2 WGI/GameInput poller (works inside Windows 11 Xbox Mode / FSE)
        let tx_wgi = tx.clone();
        spawn(async move {
            let mut eval = document::eval(
                r#"
                if (!window.__allyWgiStarted) {
                  window.__allyWgiStarted = true;
                  let prevBtns = [];
                  let lastDir = '';
                  let lastDirTime = 0;
                  const emit = (ev) => { try { dioxus.send(ev); } catch {} };
                  const tick = () => {
                    try {
                      if (!document.hidden && navigator.getGamepads) {
                        const pads = Array.from(navigator.getGamepads() || []).filter(g => g && g.connected);
                        if (pads.length > 0) {
                          const pressed = new Array(17).fill(false);
                          let ax = 0, ay = 0;
                          for (const gp of pads) {
                            for (let i = 0; i < Math.min(17, gp.buttons.length); i++) {
                              const b = gp.buttons[i];
                              if (b && (b.pressed || b.value > 0.5)) pressed[i] = true;
                            }
                            if (Math.abs(gp.axes[0] || 0) > Math.abs(ax)) ax = gp.axes[0] || 0;
                            if (Math.abs(gp.axes[1] || 0) > Math.abs(ay)) ay = gp.axes[1] || 0;
                          }
                          if (pressed[0] && !prevBtns[0]) emit('confirm');
                          if (pressed[1] && !prevBtns[1]) emit('back');
                          if (pressed[2] && !prevBtns[2]) emit('details');
                          if (pressed[3] && !prevBtns[3]) emit('favorite');
                          if (pressed[4] && !prevBtns[4]) emit('prev_tab');
                          if (pressed[5] && !prevBtns[5]) emit('next_tab');
                          if (pressed[8] && !prevBtns[8]) emit('settings');
                          if (pressed[9] && !prevBtns[9]) emit('qam');
                          if (pressed[16] && !prevBtns[16]) emit('qam');
                          prevBtns = pressed;

                          const horiz = Math.abs(ax) >= Math.abs(ay);
                          const dLeft  = pressed[14] || (horiz && ax < -0.5);
                          const dRight = pressed[15] || (horiz && ax > 0.5);
                          const dUp    = pressed[12] || (!horiz && ay < -0.55);
                          const dDown  = pressed[13] || (!horiz && ay > 0.55);
                          const dir = dLeft ? 'left' : dRight ? 'right' : dUp ? 'up' : dDown ? 'down' : '';
                          const now = performance.now();
                          if (dir) {
                            if (dir !== lastDir || (now - lastDirTime) >= 165) {
                              emit(dir);
                              lastDir = dir;
                              lastDirTime = now;
                            }
                          } else {
                            lastDir = '';
                          }
                        } else {
                          prevBtns = [];
                          lastDir = '';
                        }
                      }
                    } catch {}
                    requestAnimationFrame(tick);
                  };
                  requestAnimationFrame(tick);
                }
                "#,
            );
            while let Ok(msg) = eval.recv::<String>().await {
                let ev = match msg.as_str() {
                    "up" => Some(GamepadEvent::Up),
                    "down" => Some(GamepadEvent::Down),
                    "left" => Some(GamepadEvent::Left),
                    "right" => Some(GamepadEvent::Right),
                    "confirm" => Some(GamepadEvent::Confirm),
                    "back" => Some(GamepadEvent::Back),
                    "details" => Some(GamepadEvent::Details),
                    "favorite" => Some(GamepadEvent::Favorite),
                    "prev_tab" => Some(GamepadEvent::PrevTab),
                    "next_tab" => Some(GamepadEvent::NextTab),
                    "qam" => Some(GamepadEvent::Qam),
                    "settings" => Some(GamepadEvent::Settings),
                    _ => None,
                };
                if let Some(e) = ev {
                    let _ = tx_wgi.send(e);
                }
            }
        });

        let mut st = state;
        spawn(async move {
            let mut last_ev: Option<(GamepadEvent, std::time::Instant)> = None;
            let library_tabs = [
                "all",
                "favorites",
                "steam",
                "epic",
                "xbox",
                "gog",
                "emulator",
                "sideload",
            ];
            let settings_tabs = ["display", "storage", "stores", "system", "metadata", "audio"];
            let detail_tabs = ["overview", "artwork", "metadata", "launch"];
            let tdp_presets: [(&'static str, u32); 4] = [
                ("silent", 10),
                ("performance", 15),
                ("turbo", 25),
                ("ultra", 35),
            ];

            while let Some(ev) = rx.recv().await {
                // Deduplicate simultaneous XInput + WGI/GameInput events within 80ms
                let now = std::time::Instant::now();
                if let Some((prev_ev, prev_t)) = last_ev {
                    if prev_ev == ev && now.duration_since(prev_t).as_millis() < 80 {
                        continue;
                    }
                }
                last_ev = Some((ev, now));
                // Fullscreen Now Playing Overlay takes priority when visible
                if *st.show_now_playing_overlay.read() && st.session.read().is_some() {
                    match ev {
                        GamepadEvent::Confirm => resume_active_session(st),
                        GamepadEvent::Back => {
                            st.sfx("back");
                            st.show_now_playing_overlay.set(false);
                        }
                        GamepadEvent::Details => {
                            if let Some(sess) = st.session.read().clone() {
                                st.sfx("drawer");
                                st.show_now_playing_overlay.set(false);
                                st.detail_game_id.set(Some(sess.game_id));
                                st.detail_tab.set("overview".to_string());
                                st.overlay.set(ActiveOverlay::Details);
                            }
                        }
                        _ => {}
                    }
                    continue;
                }

                let cur_overlay = *st.overlay.read();
                match ev {
                    GamepadEvent::Back => {
                        st.sfx("back");
                        if cur_overlay == ActiveOverlay::Details && *st.detail_confirm_open.read() {
                            st.detail_confirm_open.set(false);
                        } else if cur_overlay == ActiveOverlay::FolderPicker {
                            st.overlay.set(ActiveOverlay::Settings);
                        } else if cur_overlay != ActiveOverlay::None {
                            st.overlay.set(ActiveOverlay::None);
                        }
                    }
                    GamepadEvent::Qam => {
                        let next = if cur_overlay == ActiveOverlay::Qam {
                            st.sfx("back");
                            ActiveOverlay::None
                        } else {
                            st.sfx("drawer");
                            ActiveOverlay::Qam
                        };
                        st.overlay.set(next);
                    }
                    GamepadEvent::Settings => {
                        let next = if cur_overlay == ActiveOverlay::Settings {
                            st.sfx("back");
                            ActiveOverlay::None
                        } else {
                            st.sfx("drawer");
                            ActiveOverlay::Settings
                        };
                        st.overlay.set(next);
                    }

                    // ── QAM Drawer Full 2D XInput Controls (Rows 0..=6) ───────
                    _ if cur_overlay == ActiveOverlay::Qam => {
                        let row = *st.qam_row.read();
                        let supports_tdp = st.telemetry.read().supports_tdp;
                        let supports_bright = st.telemetry.read().supports_brightness;
                        match ev {
                            GamepadEvent::Up => {
                                let mut next = row.saturating_sub(1);
                                if next == 3 && !supports_bright {
                                    next = 2;
                                }
                                if !supports_tdp && next < 2 {
                                    next = 2;
                                }
                                st.qam_row.set(next);
                                st.sfx("nav");
                            }
                            GamepadEvent::Down => {
                                let mut next = (row + 1).min(6);
                                if next == 3 && !supports_bright {
                                    next = 4;
                                }
                                if !supports_tdp && next < 2 {
                                    next = 2;
                                }
                                st.qam_row.set(next);
                                st.sfx("nav");
                            }
                            GamepadEvent::Left | GamepadEvent::Right => {
                                let delta: i32 = if ev == GamepadEvent::Right { 1 } else { -1 };
                                match row {
                                    0 if supports_tdp => {
                                        let cur_p = st.tdp_profile.read().clone();
                                        let pos = tdp_presets
                                            .iter()
                                            .position(|(p, _)| *p == cur_p)
                                            .unwrap_or(1) as i32;
                                        let next_i = (pos + delta).clamp(0, 3) as usize;
                                        let (prof, w) = tdp_presets[next_i];
                                        st.tdp_profile.set(prof.to_string());
                                        st.tdp_watts.set(w);
                                        st.sfx("select");
                                        let hw = st.hw();
                                        let _ = tokio::task::spawn_blocking(move || {
                                            hw.set_tdp(prof, w)
                                        })
                                        .await;
                                    }
                                    1 if supports_tdp => {
                                        let min_w = st.telemetry.read().min_tdp as i32;
                                        let max_w = st.telemetry.read().max_tdp as i32;
                                        let cur = *st.tdp_watts.read() as i32;
                                        let next = (cur + delta).clamp(min_w, max_w) as u32;
                                        st.tdp_profile.set("custom".to_string());
                                        st.tdp_watts.set(next);
                                        st.sfx("nav");
                                        let hw = st.hw();
                                        let _ = tokio::task::spawn_blocking(move || {
                                            hw.set_tdp("custom", next)
                                        })
                                        .await;
                                    }
                                    2 => {
                                        let hz = if delta > 0 { 120 } else { 60 };
                                        st.sfx("select");
                                        let hw = st.hw();
                                        let _ = tokio::task::spawn_blocking(move || {
                                            hw.set_refresh_rate(hz)
                                        })
                                        .await;
                                        st.telemetry.write().refresh_rate = hz;
                                    }
                                    3 if supports_bright => {
                                        let cur = st.telemetry.read().brightness as i32;
                                        let next = (cur + delta * 5).clamp(5, 100) as u32;
                                        st.hw().set_brightness(next);
                                        st.telemetry.write().brightness = next;
                                        st.sfx("nav");
                                    }
                                    4 => {
                                        let cur = st.telemetry.read().volume as i32;
                                        let next = (cur + delta * 5).clamp(0, 100) as u32;
                                        st.hw().set_volume(next as f32);
                                        st.telemetry.write().volume = next;
                                        st.sfx("nav");
                                    }
                                    5 => {
                                        let col = *st.qam_power_col.read() as i32;
                                        let next = (col + delta).clamp(0, 3) as usize;
                                        st.qam_power_col.set(next);
                                        st.sfx("nav");
                                    }
                                    _ => {}
                                }
                            }
                            GamepadEvent::Confirm => match row {
                                5 => {
                                    let col = *st.qam_power_col.read();
                                    st.sfx("select");
                                    match col {
                                        0 => {
                                            let _ = tokio::task::spawn_blocking(|| {
                                                system_power("sleep")
                                            })
                                            .await;
                                        }
                                        1 => {
                                            st.hw().set_fse(false);
                                            if *st.is_fullscreen.read() {
                                                st.toggle_fullscreen();
                                            }
                                            dioxus::desktop::window().set_minimized(true);
                                            st.overlay.set(ActiveOverlay::None);
                                        }
                                        2 => {
                                            let _ = tokio::task::spawn_blocking(|| {
                                                system_power("restart")
                                            })
                                            .await;
                                        }
                                        3 => {
                                            let _ = tokio::task::spawn_blocking(|| {
                                                system_power("shutdown")
                                            })
                                            .await;
                                        }
                                        _ => {}
                                    }
                                }
                                6 => st.toggle_fullscreen(),
                                _ => {}
                            },
                            _ => {}
                        }
                    }

                    // ── Settings Drawer Full 2D XInput Navigation ─────────────
                    _ if cur_overlay == ActiveOverlay::Settings => {
                        let cur_tab = st.settings_tab.read().clone();
                        let pos = settings_tabs.iter().position(|t| *t == cur_tab).unwrap_or(0);
                        let max_row: usize = match cur_tab.as_str() {
                            "display" => 5,
                            "storage" => 4,
                            "stores" => 4,
                            "system" => 5,
                            "metadata" => 3,
                            "audio" => 1,
                            _ => 0,
                        };
                        let row = (*st.settings_row.read()).min(max_row);
                        match ev {
                            GamepadEvent::PrevTab => {
                                let next = if pos == 0 {
                                    settings_tabs.len() - 1
                                } else {
                                    pos - 1
                                };
                                st.settings_tab.set(settings_tabs[next].to_string());
                                st.settings_row.set(0);
                                st.sfx("nav");
                            }
                            GamepadEvent::NextTab => {
                                let next = (pos + 1) % settings_tabs.len();
                                st.settings_tab.set(settings_tabs[next].to_string());
                                st.settings_row.set(0);
                                st.sfx("nav");
                            }
                            GamepadEvent::Up => {
                                st.settings_row.set(row.saturating_sub(1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Down => {
                                st.settings_row.set((row + 1).min(max_row));
                                st.sfx("nav");
                            }
                            GamepadEvent::Left | GamepadEvent::Right | GamepadEvent::Confirm => {
                                let dir: i32 = if ev == GamepadEvent::Left { -1 } else { 1 };
                                match cur_tab.as_str() {
                                    "display" => {
                                        match row {
                                            0 => {
                                                let cur = st.settings.read().layout.mode.clone();
                                                st.settings.write().layout.mode =
                                                    if cur == "carousel" { "grid" } else { "carousel" }
                                                        .to_string();
                                            }
                                            1 => {
                                                let cur = st.settings.read().layout.card_shape.clone();
                                                st.settings.write().layout.card_shape =
                                                    if cur == "vertical" { "square" } else { "vertical" }
                                                        .to_string();
                                            }
                                            2 => {
                                                let sizes = ["S", "M", "L"];
                                                let cur = st.settings.read().layout.card_size.clone();
                                                let i = sizes.iter().position(|s| *s == cur).unwrap_or(1) as i32;
                                                let ni = (i + dir).rem_euclid(3) as usize;
                                                st.settings.write().layout.card_size = sizes[ni].to_string();
                                            }
                                            3 => {
                                                let is_auto = st.settings.read().layout.columns_auto;
                                                if ev == GamepadEvent::Confirm {
                                                    st.settings.write().layout.columns_auto = !is_auto;
                                                } else if !is_auto {
                                                    let c = st.settings.read().layout.manual_columns as i32;
                                                    st.settings.write().layout.manual_columns =
                                                        (c + dir).clamp(3, 10) as u32;
                                                } else {
                                                    st.settings.write().layout.columns_auto = false;
                                                }
                                            }
                                            4 => {
                                                let modes = ["on", "compact", "off"];
                                                let cur = st.settings.read().layout.hero_mode.clone();
                                                let i = modes.iter().position(|m| *m == cur).unwrap_or(0) as i32;
                                                let ni = (i + dir).rem_euclid(3) as usize;
                                                st.settings.write().layout.hero_mode = modes[ni].to_string();
                                            }
                                            5 => {
                                                if ev == GamepadEvent::Left {
                                                    let cur = st.settings.read().layout.show_header;
                                                    st.settings.write().layout.show_header = !cur;
                                                } else {
                                                    let cur = st.settings.read().layout.show_footer;
                                                    st.settings.write().layout.show_footer = !cur;
                                                }
                                            }
                                            _ => {}
                                        }
                                        st.persist_settings();
                                        st.sfx("select");
                                    }
                                    "storage" if ev == GamepadEvent::Confirm => match row {
                                        0 => {
                                            st.sfx("select");
                                            trigger_library_scan(st);
                                        }
                                        2 => {
                                            st.sfx("drawer");
                                            st.folder_row.set(0);
                                            st.overlay.set(ActiveOverlay::FolderPicker);
                                        }
                                        _ => {}
                                    },
                                    "stores" => {
                                        match row {
                                            0 => {
                                                let c = st.settings.read().scanner.steam_enabled;
                                                st.settings.write().scanner.steam_enabled = !c;
                                            }
                                            1 => {
                                                let c = st.settings.read().scanner.epic_enabled;
                                                st.settings.write().scanner.epic_enabled = !c;
                                            }
                                            2 => {
                                                let c = st.settings.read().scanner.gog_enabled;
                                                st.settings.write().scanner.gog_enabled = !c;
                                            }
                                            3 => {
                                                let c = st.settings.read().scanner.xbox_enabled;
                                                st.settings.write().scanner.xbox_enabled = !c;
                                            }
                                            _ => {}
                                        }
                                        st.persist_settings();
                                        st.sfx("select");
                                    }
                                    "system" if ev == GamepadEvent::Confirm => match row {
                                        1 => {
                                            let next = !st.telemetry.read().fse_active;
                                            st.hw().set_fse(next);
                                            st.telemetry.write().fse_active = next;
                                            st.notify(if next { "Windows 11 FSE active" } else { "Exited Windows 11 FSE" });
                                            st.sfx("select");
                                        }
                                        2 => {
                                            let c = st.settings.read().fse.suspend_launcher_on_game;
                                            st.settings.write().fse.suspend_launcher_on_game = !c;
                                            st.persist_settings();
                                            st.sfx("select");
                                        }
                                        3 => {
                                            let c = st.settings.read().fse.restore_on_exit;
                                            st.settings.write().fse.restore_on_exit = !c;
                                            st.persist_settings();
                                            st.sfx("select");
                                        }
                                        4 => st.toggle_fullscreen(),
                                        _ => {}
                                    },
                                    "audio" => match row {
                                        0 => {
                                            let next = !st.settings.read().sound_enabled;
                                            st.settings.write().sound_enabled = next;
                                            st.persist_settings();
                                            if next {
                                                st.sfx("success");
                                            }
                                        }
                                        1 if ev == GamepadEvent::Confirm => {
                                            let n = st.restore_hidden_games();
                                            st.sfx("success");
                                            st.notify(format!("Restored {n} hidden games"));
                                        }
                                        _ => {}
                                    },
                                    _ => {}
                                }
                            }
                            _ => {}
                        }
                    }

                    // ── Detail Modal LB/RB Tabs, 2D Artwork Grid & Confirm Dialog ──
                    _ if cur_overlay == ActiveOverlay::Details => {
                        if *st.detail_confirm_open.read() {
                            if ev == GamepadEvent::Confirm {
                                let seq = st.detail_action.read().0.wrapping_add(1);
                                st.detail_action.set((seq, "confirm_remove"));
                            }
                            continue;
                        }
                        let cur = st.detail_tab.read().clone();
                        let pos = detail_tabs.iter().position(|t| *t == cur).unwrap_or(0);
                        match ev {
                            GamepadEvent::PrevTab => {
                                let next = if pos == 0 {
                                    detail_tabs.len() - 1
                                } else {
                                    pos - 1
                                };
                                st.detail_tab.set(detail_tabs[next].to_string());
                                st.detail_art_idx.set(0);
                                st.sfx("nav");
                            }
                            GamepadEvent::NextTab => {
                                let next = (pos + 1) % detail_tabs.len();
                                st.detail_tab.set(detail_tabs[next].to_string());
                                st.detail_art_idx.set(0);
                                st.sfx("nav");
                            }
                            GamepadEvent::Left if cur == "artwork" => {
                                let idx = *st.detail_art_idx.read();
                                st.detail_art_idx.set(idx.saturating_sub(1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Right if cur == "artwork" => {
                                let idx = *st.detail_art_idx.read();
                                st.detail_art_idx.set((idx + 1).min(23));
                                st.sfx("nav");
                            }
                            GamepadEvent::Up if cur == "artwork" => {
                                let idx = *st.detail_art_idx.read();
                                st.detail_art_idx.set(idx.saturating_sub(5));
                                st.sfx("nav");
                            }
                            GamepadEvent::Down if cur == "artwork" => {
                                let idx = *st.detail_art_idx.read();
                                st.detail_art_idx.set((idx + 5).min(23));
                                st.sfx("nav");
                            }
                            GamepadEvent::Confirm if cur == "artwork" => {
                                let seq = st.detail_action.read().0.wrapping_add(1);
                                st.detail_action.set((seq, "apply_art"));
                            }
                            _ => {}
                        }
                    }

                    // ── Folder Picker Full Gamepad Navigation (Up/Down/A/X/Y/LB/RB) ──
                    _ if cur_overlay == ActiveOverlay::FolderPicker => {
                        let row = *st.folder_row.read();
                        let next_seq = st.folder_action.read().0.wrapping_add(1);
                        match ev {
                            GamepadEvent::Up => {
                                st.folder_row.set(row.saturating_sub(1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Down => {
                                st.folder_row.set(row + 1);
                                st.sfx("nav");
                            }
                            GamepadEvent::Confirm => st.folder_action.set((next_seq, "open")),
                            GamepadEvent::Details => st.folder_action.set((next_seq, "select")),
                            GamepadEvent::Favorite => st.folder_action.set((next_seq, "up")),
                            GamepadEvent::PrevTab => st.folder_action.set((next_seq, "prev_drive")),
                            GamepadEvent::NextTab => st.folder_action.set((next_seq, "next_drive")),
                            _ => {}
                        }
                    }

                    // ── Virtual Keyboard D-Pad + A/X/Y Navigation ─────────────
                    _ if cur_overlay == ActiveOverlay::Keyboard => {
                        let (r, c) = *st.kbd_pos.read();
                        match ev {
                            GamepadEvent::Up => {
                                let nr = r.saturating_sub(1);
                                let nc = c.min(KBD_ROWS[nr].len() - 1);
                                st.kbd_pos.set((nr, nc));
                                st.sfx("nav");
                            }
                            GamepadEvent::Down => {
                                let nr = (r + 1).min(KBD_ROWS.len() - 1);
                                let nc = c.min(KBD_ROWS[nr].len() - 1);
                                st.kbd_pos.set((nr, nc));
                                st.sfx("nav");
                            }
                            GamepadEvent::Left => {
                                st.kbd_pos.set((r, c.saturating_sub(1)));
                                st.sfx("nav");
                            }
                            GamepadEvent::Right => {
                                st.kbd_pos.set((r, (c + 1).min(KBD_ROWS[r].len() - 1)));
                                st.sfx("nav");
                            }
                            GamepadEvent::Confirm => {
                                if let Some(ch) = KBD_ROWS.get(r).and_then(|row| row.get(c)) {
                                    let mut q = st.search_query.read().clone();
                                    q.push_str(&ch.to_lowercase());
                                    st.search_query.set(q);
                                    st.focused_index.set(0);
                                    st.sfx("select");
                                }
                            }
                            GamepadEvent::Details => {
                                let mut q = st.search_query.read().clone();
                                q.pop();
                                st.search_query.set(q);
                                st.focused_index.set(0);
                                st.sfx("back");
                            }
                            GamepadEvent::Favorite => {
                                let mut q = st.search_query.read().clone();
                                q.push(' ');
                                st.search_query.set(q);
                                st.sfx("select");
                            }
                            _ => {}
                        }
                    }

                    // ── Main Library Grid & Carousel 2D Navigation ────────────
                    _ if cur_overlay == ActiveOverlay::None => {
                        let visible = st.filtered_games();
                        let len = visible.len();
                        let idx = *st.focused_index.read();
                        let cols = st.grid_columns();
                        let is_grid = st.settings.read().layout.mode == "grid";
                        match ev {
                            GamepadEvent::Left if len > 0 => {
                                st.focused_index.set(idx.saturating_sub(1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Right if len > 0 => {
                                st.focused_index.set((idx + 1).min(len - 1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Up if len > 0 && is_grid => {
                                st.focused_index.set(idx.saturating_sub(cols));
                                st.sfx("nav");
                            }
                            GamepadEvent::Down if len > 0 && is_grid => {
                                st.focused_index.set((idx + cols).min(len - 1));
                                st.sfx("nav");
                            }
                            GamepadEvent::Confirm => {
                                if let Some(g) = visible.get(idx).cloned() {
                                    launch_game_action(st, g);
                                }
                            }
                            GamepadEvent::Details => {
                                if let Some(g) = visible.get(idx) {
                                    st.sfx("drawer");
                                    st.detail_game_id.set(Some(g.id.clone()));
                                    st.detail_tab.set("overview".to_string());
                                    st.detail_art_idx.set(0);
                                    st.overlay.set(ActiveOverlay::Details);
                                }
                            }
                            GamepadEvent::Favorite => {
                                if let Some(g) = visible.get(idx) {
                                    st.toggle_favorite(&g.id);
                                }
                            }
                            GamepadEvent::PrevTab => {
                                let cur = st.filter.read().clone();
                                let pos = library_tabs.iter().position(|t| *t == cur).unwrap_or(0);
                                let next = if pos == 0 {
                                    library_tabs.len() - 1
                                } else {
                                    pos - 1
                                };
                                st.filter.set(library_tabs[next].to_string());
                                st.focused_index.set(0);
                                st.sfx("nav");
                            }
                            GamepadEvent::NextTab => {
                                let cur = st.filter.read().clone();
                                let pos = library_tabs.iter().position(|t| *t == cur).unwrap_or(0);
                                let next = (pos + 1) % library_tabs.len();
                                st.filter.set(library_tabs[next].to_string());
                                st.focused_index.set(0);
                                st.sfx("nav");
                            }
                            _ => {}
                        }
                    }
                    _ => {}
                }
            }
        });
    });

    let visible_games = state.filtered_games();
    let total_visible = visible_games.len();
    let focused_idx = (*state.focused_index.read()).min(total_visible.saturating_sub(1));
    let focused_game = visible_games.get(focused_idx).cloned();
    let backdrop_url = focused_game
        .as_ref()
        .and_then(|g| g.hero_url.clone().or_else(|| g.cover_url.clone()));

    // Automatic background Metadata + Artwork + HLTB enrichment on focus (zero manual clicks)
    {
        let fg = focused_game.clone();
        let fg_id = fg.as_ref().map(|g| g.id.clone());
        use_effect(use_reactive((&fg_id,), move |_| {
            if let Some(g) = fg.clone() {
                state.ensure_game_enriched(g);
            }
        }));
    }

    // Auto-dismiss toast notifications from the persistent root App scope
    // (child modal scopes can unmount/re-render and cancel component-local spawns)
    use_effect(move || {
        let seq = *state.toast_seq.read();
        if seq == 0 {
            return;
        }
        let mut st = state;
        spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            if *st.toast_seq.read() == seq {
                st.toast.set(None);
            }
        });
    });

    // Two-Layer Ambient Backdrop Crossfade updater
    {
        let next_bg = backdrop_url.clone();
        use_effect(use_reactive((&next_bg,), move |(url,)| {
            let active_is_a = *bg_active_a.read();
            let current_url = if active_is_a {
                bg_a.read().clone()
            } else {
                bg_b.read().clone()
            };
            if url != current_url {
                if active_is_a {
                    bg_b.set(url);
                    bg_active_a.set(false);
                } else {
                    bg_a.set(url);
                    bg_active_a.set(true);
                }
            }
        }));
    }

    let active_overlay = *state.overlay.read();
    let toast = state.toast.read().clone();
    let launching = state.launching.read().clone();
    let active_session = state.session.read().clone();
    let show_np_overlay = *state.show_now_playing_overlay.read();
    let show_header = state.settings.read().layout.show_header;
    let show_footer = state.settings.read().layout.show_footer;
    let active_filter = state.filter.read().clone();
    let _tick = *session_tick.read();

    let layer_a = bg_a.read().clone();
    let layer_b = bg_b.read().clone();
    let is_a_active = *bg_active_a.read();

    rsx! {
        div {
            class: "deck-root",
            tabindex: "0",
            onkeydown: move |ev| {
                match ev.key() {
                    Key::F11 => {
                        state.toggle_fullscreen();
                    }
                    Key::Escape => {
                        if *state.show_now_playing_overlay.read() {
                            state.sfx("back");
                            state.show_now_playing_overlay.set(false);
                        } else if *state.overlay.read() != ActiveOverlay::None {
                            state.sfx("back");
                            state.overlay.set(ActiveOverlay::None);
                        }
                    }
                    Key::ArrowLeft if *state.overlay.read() == ActiveOverlay::None => {
                        let cur = *state.focused_index.read();
                        state.focused_index.set(cur.saturating_sub(1));
                        state.sfx("nav");
                    }
                    Key::ArrowRight if *state.overlay.read() == ActiveOverlay::None => {
                        let len = state.filtered_games().len();
                        if len > 0 {
                            let cur = *state.focused_index.read();
                            state.focused_index.set((cur + 1).min(len - 1));
                            state.sfx("nav");
                        }
                    }
                    Key::ArrowUp if *state.overlay.read() == ActiveOverlay::None && state.settings.read().layout.mode == "grid" => {
                        let cur = *state.focused_index.read();
                        let cols = state.grid_columns();
                        state.focused_index.set(cur.saturating_sub(cols));
                        state.sfx("nav");
                    }
                    Key::ArrowDown if *state.overlay.read() == ActiveOverlay::None && state.settings.read().layout.mode == "grid" => {
                        let len = state.filtered_games().len();
                        if len > 0 {
                            let cur = *state.focused_index.read();
                            let cols = state.grid_columns();
                            state.focused_index.set((cur + cols).min(len - 1));
                            state.sfx("nav");
                        }
                    }
                    Key::Enter if *state.overlay.read() == ActiveOverlay::None => {
                        let list = state.filtered_games();
                        let idx = *state.focused_index.read();
                        if let Some(g) = list.get(idx).cloned() {
                            launch_game_action(state, g);
                        }
                    }
                    _ => {}
                }
            },

            // Two-Layer Ambient Key-Art Crossfade Backdrop
            div { class: "backdrop-layer",
                if let Some(ref bg) = layer_a {
                    img {
                        class: "backdrop-bloom",
                        src: "{bg}",
                        style: if is_a_active { "opacity:0.24;" } else { "opacity:0;" },
                        alt: ""
                    }
                    img {
                        class: "backdrop-img",
                        src: "{bg}",
                        style: if is_a_active { "opacity:1;" } else { "opacity:0;" },
                        alt: ""
                    }
                }
                if let Some(ref bg) = layer_b {
                    img {
                        class: "backdrop-bloom",
                        src: "{bg}",
                        style: if !is_a_active { "opacity:0.24;" } else { "opacity:0;" },
                        alt: ""
                    }
                    img {
                        class: "backdrop-img",
                        src: "{bg}",
                        style: if !is_a_active { "opacity:1;" } else { "opacity:0;" },
                        alt: ""
                    }
                }
                div { class: "backdrop-scrim" }
            }

            if show_header {
                TopNav { total_visible }
            }

            main { class: "deck-main",
                HeroStage { game: focused_game }
                GameDock { games: visible_games }
            }

            // Docked Now Playing Bar (visible when browsing library mid-session)
            if let Some(ref active_sess) = active_session {
                if !show_np_overlay {
                    div {
                        style: "position:relative;z-index:16;padding:8px 26px;background:rgba(13,16,23,0.94);border-top:1px solid rgba(16,185,129,0.4);display:flex;align-items:center;justify-content:space-between;gap:12px;",
                        div {
                            style: "display:flex;align-items:center;gap:10px;cursor:pointer;",
                            onclick: move |_| state.show_now_playing_overlay.set(true),
                            span { class: "live-dot" }
                            span { style: "font-size:13px;font-weight:600;color:var(--ink);", "Playing: {active_sess.game_title}" }
                            span { class: "tabular", style: "font-size:12px;color:var(--mute);",
                                "{format_elapsed(active_sess.started_at.elapsed().as_secs())}"
                            }
                        }
                        div { style: "display:flex;align-items:center;gap:8px;",
                            button {
                                class: "btn-primary emerald btn-sm",
                                onclick: move |_| resume_active_session(state),
                                IconPlay { size: 12 }
                                span { "Resume" }
                            }
                            button {
                                class: "btn-danger btn-sm",
                                onclick: move |_| {
                                    let sess = state.session.read().clone();
                                    if let Some(s) = sess {
                                        let pid = s.pid.unwrap_or(0);
                                        let dir = s.install_dir.unwrap_or_default();
                                        state.end_active_session();
                                        state.sfx("back");
                                        state.notify("Game session ended");
                                        spawn(async move {
                                            let _ = tokio::task::spawn_blocking(move || kill_game(pid, &dir)).await;
                                        });
                                    }
                                },
                                IconStop { size: 12 }
                                span { "End session" }
                            }
                        }
                    }
                }
            }

            // Unified Bottom Floating HUD (exact v2.1.0 shell: Left Battery/Clock · Center Category Dock · Right Settings/QAM)
            if !show_header {
                {
                    let telemetry = state.telemetry.read().clone();
                    let search_q = state.search_query.read().clone();
                    let max_temp = telemetry.cpu_temp_c.max(telemetry.gpu_temp_c);
                    let bat_cls = if telemetry.is_charging {
                        "bat-charging"
                    } else if telemetry.battery_percent <= 15 {
                        "bat-low"
                    } else {
                        ""
                    };
                    rsx! {
                        div { class: "bottom-hud-bar",
                            // Bottom-Left: Live Battery, Thermals & TDP Pill
                            div { class: "hud-pill hud-pill-left tabular",
                                if max_temp >= 80 {
                                    span { class: "temp-warn", "{max_temp}°C" }
                                    span { class: "rail-divider", style: "height:12px;" }
                                }
                                if telemetry.has_battery {
                                    span {
                                        class: "{bat_cls}",
                                        style: "display:inline-flex;align-items:center;gap:4px;",
                                        IconBattery { size: 13 }
                                        "{telemetry.battery_percent}%"
                                    }
                                }
                                if telemetry.supports_tdp {
                                    span { class: "rail-divider", style: "height:12px;" }
                                    span { style: "color:var(--mute);", "{*state.tdp_watts.read()}W" }
                                }
                            }

                            // Bottom-Center: Strictly Centered Category HUD Dock
                            div { class: "hud-category-dock",
                                button {
                                    class: "hud-icon-btn",
                                    style: "width:auto;padding:0 3px;",
                                    title: "Previous category (LB)",
                                    onclick: move |_| {
                                        let cur = state.filter.read().clone();
                                        let pos = LIBRARY_TABS.iter().position(|(id, _)| *id == cur).unwrap_or(0);
                                        let next = if pos == 0 { LIBRARY_TABS.len() - 1 } else { pos - 1 };
                                        state.filter.set(LIBRARY_TABS[next].0.to_string());
                                        state.focused_index.set(0);
                                        state.sfx("nav");
                                    },
                                    ControllerGlyph { button: "LB" }
                                }

                                div { class: "hud-tabs-scroll",
                                    for (id, label) in LIBRARY_TABS {
                                        {
                                            let tid = (*id).to_string();
                                            let active = active_filter == *id;
                                            let is_fav = *id == "favorites";
                                            rsx! {
                                                button {
                                                    key: "{id}",
                                                    class: if active { "hud-tab active" } else { "hud-tab" },
                                                    onclick: move |_| {
                                                        state.sfx("nav");
                                                        state.filter.set(tid.clone());
                                                        state.focused_index.set(0);
                                                    },
                                                    if active && !is_fav {
                                                        span { class: "hud-tab-bar" }
                                                    }
                                                    if is_fav {
                                                        span { style: "color:#f43f5e;display:inline-flex;",
                                                            IconHeart { size: 12, filled: active }
                                                        }
                                                    }
                                                    span { "{label}" }
                                                    if active {
                                                        span { class: "hud-tab-count tabular", "{total_visible}" }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }

                                button {
                                    class: "hud-icon-btn",
                                    style: "width:auto;padding:0 3px;",
                                    title: "Next category (RB)",
                                    onclick: move |_| {
                                        let cur = state.filter.read().clone();
                                        let pos = LIBRARY_TABS.iter().position(|(id, _)| *id == cur).unwrap_or(0);
                                        let next = (pos + 1) % LIBRARY_TABS.len();
                                        state.filter.set(LIBRARY_TABS[next].0.to_string());
                                        state.focused_index.set(0);
                                        state.sfx("nav");
                                    },
                                    ControllerGlyph { button: "RB" }
                                }

                                span { class: "rail-divider", style: "height:14px;margin:0 2px;" }

                                if !search_q.is_empty() {
                                    button {
                                        class: "hud-tab active",
                                        style: "color:#fda4af;border-color:rgba(244,63,94,0.35);background:rgba(244,63,94,0.16);padding:3px 8px;",
                                        title: "Clear search filter",
                                        onclick: move |_| {
                                            state.sfx("back");
                                            state.search_query.set(String::new());
                                            state.focused_index.set(0);
                                        },
                                        span { style: "max-width:72px;overflow:hidden;text-overflow:ellipsis;", "\"{search_q}\"" }
                                        IconX { size: 11 }
                                    }
                                } else {
                                    button {
                                        class: "hud-icon-btn",
                                        title: "Search library",
                                        onclick: move |_| {
                                            state.sfx("drawer");
                                            state.overlay.set(ActiveOverlay::Keyboard);
                                        },
                                        IconSearch { size: 13 }
                                    }
                                }

                                button {
                                    class: "hud-icon-btn",
                                    style: "color:#34d399;",
                                    title: "Add local game (.exe or .lnk)",
                                    onclick: move |_| {
                                        state.sfx("select");
                                        let hwnd = *state.main_hwnd.read();
                                        let mut st = state;
                                        spawn(async move {
                                            let picked = tokio::task::spawn_blocking(move || pick_executable(hwnd))
                                                .await
                                                .ok()
                                                .flatten();
                                            if let Some(path) = picked {
                                                let g = create_manual_game(&path);
                                                let gid = g.id.clone();
                                                let title = g.title.clone();
                                                let enrich_target = g.clone();
                                                {
                                                    let mut list = st.games.write();
                                                    list.push(g);
                                                    save_games(&list);
                                                }
                                                st.ensure_game_enriched(enrich_target);
                                                st.sfx("success");
                                                st.detail_game_id.set(Some(gid));
                                                st.detail_tab.set("overview".to_string());
                                                st.overlay.set(ActiveOverlay::Details);
                                                st.notify(format!("Added {title}"));
                                            }
                                        });
                                    },
                                    IconPlus { size: 13 }
                                }
                            }

                            // Bottom-Right: Compact Settings, QAM & Fullscreen Icon Pill
                            div { class: "hud-pill", style: "padding:3px 6px;gap:3px;",
                                button {
                                    class: "hud-icon-btn",
                                    title: "Settings (View)",
                                    onclick: move |_| {
                                        state.sfx("drawer");
                                        state.overlay.set(ActiveOverlay::Settings);
                                    },
                                    IconSettings { size: 13 }
                                }
                                span { class: "rail-divider", style: "height:11px;" }
                                button {
                                    class: "hud-icon-btn",
                                    title: "Quick Access & Performance (Start)",
                                    onclick: move |_| {
                                        state.sfx("drawer");
                                        state.overlay.set(ActiveOverlay::Qam);
                                    },
                                    IconSliders { size: 13 }
                                }
                                span { class: "rail-divider", style: "height:11px;" }
                                button {
                                    class: "hud-icon-btn",
                                    title: "Toggle Fullscreen (F11)",
                                    onclick: move |_| state.toggle_fullscreen(),
                                    IconMaximize { size: 12 }
                                }
                            }
                        }
                    }
                }
            }

            // Persistent Docked Controller Legend (colored physical glyphs)
            if show_footer {
                footer { class: "footer-rail",
                    div { class: "hint-group",
                        span { class: "hint-item", ControllerGlyph { button: "A" } "Play" }
                        span { class: "hint-item", ControllerGlyph { button: "X" } "Details" }
                        span { class: "hint-item", ControllerGlyph { button: "Y" } "Favorite" }
                        span { class: "hint-item", ControllerGlyph { button: "LB" } ControllerGlyph { button: "RB" } "Switch store" }
                    }
                    div { class: "hint-group",
                        span { class: "hint-item", ControllerGlyph { button: "Start" } "Quick Access" }
                        span { class: "hint-item", ControllerGlyph { button: "View" } "Settings" }
                        span { class: "hint-item", ControllerGlyph { button: "F11" } "Fullscreen" }
                    }
                }
            }

            // Fullscreen Now Playing Overlay
            if show_np_overlay {
                if let Some(ref active_sess) = active_session {
                    {
                        let sess_game = state
                            .games
                            .read()
                            .iter()
                            .find(|g| g.id == active_sess.game_id)
                            .cloned();
                        let cover = sess_game.as_ref().and_then(|g| g.cover_url.clone());
                        let elapsed = format_elapsed(active_sess.started_at.elapsed().as_secs());
                        let gid = active_sess.game_id.clone();
                        rsx! {
                            div { class: "launch-overlay", style: "z-index:65;",
                                if let Some(ref cov) = cover {
                                    img { class: "launch-cover", src: "{cov}", alt: "{active_sess.game_title}" }
                                }
                                div { style: "display:inline-flex;align-items:center;gap:8px;padding:4px 12px;border-radius:99px;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.45);color:#6ee7b7;font-size:12px;font-weight:700;",
                                    span { class: "live-dot" }
                                    span { "NOW PLAYING" }
                                    span { class: "tabular", "· {elapsed}" }
                                }
                                h2 { style: "font-size:30px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);",
                                    "{active_sess.game_title}"
                                }
                                div { style: "display:flex;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap;justify-content:center;",
                                    button {
                                        class: "btn-primary emerald",
                                        onclick: move |_| resume_active_session(state),
                                        ControllerGlyph { button: "A" }
                                        IconPlay { size: 14 }
                                        span { "Resume game" }
                                    }
                                    button {
                                        class: "btn-secondary",
                                        onclick: move |_| {
                                            state.sfx("back");
                                            state.show_now_playing_overlay.set(false);
                                        },
                                        ControllerGlyph { button: "B" }
                                        span { "Browse library" }
                                    }
                                    button {
                                        class: "btn-secondary",
                                        onclick: move |_| {
                                            state.sfx("drawer");
                                            state.show_now_playing_overlay.set(false);
                                            state.detail_game_id.set(Some(gid.clone()));
                                            state.detail_tab.set("overview".to_string());
                                            state.overlay.set(ActiveOverlay::Details);
                                        },
                                        ControllerGlyph { button: "X" }
                                        span { "Game details" }
                                    }
                                    button {
                                        class: "btn-danger",
                                        onclick: move |_| {
                                            let sess = state.session.read().clone();
                                            if let Some(s) = sess {
                                                let pid = s.pid.unwrap_or(0);
                                                let dir = s.install_dir.unwrap_or_default();
                                                state.end_active_session();
                                                state.sfx("back");
                                                state.notify("Game session ended");
                                                spawn(async move {
                                                    let _ = tokio::task::spawn_blocking(move || kill_game(pid, &dir)).await;
                                                });
                                            }
                                        },
                                        IconStop { size: 14 }
                                        span { "End session" }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            // Fullscreen Launch Handoff Overlay (ambient zoom backdrop + rising cover + sliding bar)
            if let Some(ref launch) = launching {
                {
                    let l_bg = launch.game.hero_url.clone().or_else(|| launch.game.cover_url.clone());
                    rsx! {
                        div { class: "launch-overlay",
                            if let Some(ref bg) = l_bg {
                                img { class: "launch-bg", src: "{bg}", alt: "" }
                            }
                            div { class: "launch-card-stack",
                                if let Some(ref cov) = launch.game.cover_url {
                                    img { class: "launch-cover", src: "{cov}", alt: "{launch.game.title}" }
                                }
                                h2 { style: "font-size:28px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);text-shadow:0 4px 20px rgba(0,0,0,0.85);",
                                    "{launch.game.title}"
                                }
                                div { style: "font-size:13px;color:var(--body);", "{launch.status}" }
                                div { class: "launch-bar-track",
                                    div { class: "launch-bar-fill" }
                                }
                            }
                        }
                    }
                }
            }

            if active_overlay == ActiveOverlay::Qam {
                QamDrawer {}
            }
            if active_overlay == ActiveOverlay::Settings {
                SettingsDrawer {}
            }
            if active_overlay == ActiveOverlay::Details {
                DetailModal {}
            }
            if active_overlay == ActiveOverlay::FolderPicker {
                FolderPickerModal {}
            }
            if active_overlay == ActiveOverlay::Keyboard {
                VirtualKeyboard {}
            }

            if let Some(msg) = toast {
                div {
                    class: "toast-banner",
                    style: "cursor:pointer;",
                    onclick: move |_| state.toast.set(None),
                    "{msg}"
                }
            }
        }
    }
}
