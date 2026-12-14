#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod components;
mod gamepad_router;
mod sound;
mod state;

use allydeck_core::hardware::drive_watcher::{
    start_drive_hotplug_listener, DriveChangeEvent, DriveChangeKind,
};
use allydeck_core::hardware::process::{
    apply_dark_dwm_borderless, focus_game_window, is_directory_active, is_pid_alive,
    is_steam_app_active, sweep_store_popups,
};
use allydeck_core::hardware::HardwareManager;
use allydeck_core::storage::custom_artwork_dir;
use components::bottom_hud::BottomHud;
use components::detail_modal::DetailModal;
use components::folder_picker::FolderPickerModal;
use components::game_dock::{trigger_library_scan, GameDock};
use components::hero_stage::{launch_game_action, HeroStage};
use components::icons::ControllerGlyph;
use components::qam_drawer::QamDrawer;
use components::session_overlays::{DockedNowPlayingBar, FullscreenSessionOverlays};
use components::settings_drawer::SettingsDrawer;
use components::top_nav::TopNav;
use components::virtual_keyboard::VirtualKeyboard;
use dioxus::desktop::tao::window::Fullscreen;
use dioxus::desktop::wry::http::Response as WryResponse;
use dioxus::desktop::{Config, LogicalSize, WindowBuilder};
use dioxus::prelude::*;
use gamepad_router::spawn_gamepad_router;
use once_cell::sync::OnceCell;
use state::{ActiveOverlay, DeckState};
use std::path::Path;
use std::sync::{Arc, Mutex};
use tokio::sync::mpsc;

const STYLE_CSS: &str = include_str!("style.css");

static HW_GLOBAL: OnceCell<Arc<HardwareManager>> = OnceCell::new();
static HID_TX: OnceCell<mpsc::UnboundedSender<&'static str>> = OnceCell::new();
static HID_RX: OnceCell<Mutex<Option<mpsc::UnboundedReceiver<&'static str>>>> = OnceCell::new();
static DRIVE_TX: OnceCell<mpsc::UnboundedSender<DriveChangeEvent>> = OnceCell::new();
static DRIVE_RX: OnceCell<Mutex<Option<mpsc::UnboundedReceiver<DriveChangeEvent>>>> =
    OnceCell::new();

#[cfg(windows)]
fn init_windows_shell() -> bool {
    use windows::core::w;
    use windows::Win32::Foundation::GetLastError;
    use windows::Win32::System::Threading::CreateMutexW;
    use windows::Win32::UI::Shell::SetCurrentProcessExplicitAppUserModelID;

    unsafe {
        let _ = SetCurrentProcessExplicitAppUserModelID(w!(
            "Antigravity.AllyDeck_by4wjhxmygwn4!App"
        ));
        let _ = CreateMutexW(None, true, w!("Local\\AllyDeckSingleInstanceV3"));
        if GetLastError().0 == 183 {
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
    (ctx.found != 0).then_some(ctx.found)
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

fn main() {
    #[cfg(windows)]
    if !init_windows_shell() {
        return;
    }

    let hw = HardwareManager::new();
    let _ = HW_GLOBAL.set(Arc::clone(&hw));

    #[cfg(windows)]
    start_power_resume_listener(Arc::clone(&hw));

    // ROG Ally physical HID buttons channel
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

    // Native Windows WM_DEVICECHANGE removable drive hot-plug channel
    let (drv_tx, drv_rx) = mpsc::unbounded_channel();
    let _ = DRIVE_TX.set(drv_tx);
    let _ = DRIVE_RX.set(Mutex::new(Some(drv_rx)));
    start_drive_hotplug_listener(|ev| {
        if let Some(tx) = DRIVE_TX.get() {
            let _ = tx.send(ev);
        }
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

    // 1. Startup: exact HWND, DWM dark borderless fix, focus for Xbox Mode, and initial scan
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

    // 2. ROG Ally physical HID buttons listener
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
                    let target = if btn.contains("command") || btn.contains("qam") {
                        ActiveOverlay::Qam
                    } else {
                        ActiveOverlay::Settings
                    };
                    if cur == target {
                        st.sfx("back");
                        st.overlay.set(ActiveOverlay::None);
                    } else {
                        st.sfx("drawer");
                        st.overlay.set(target);
                    }
                }
            });
        }
    });

    // 3. Native WM_DEVICECHANGE Drive Hot-Plug Auto-Refresh (MicroSD / USB SSD connect & disconnect)
    use_effect(move || {
        let mut st = state;
        let rx_opt = DRIVE_RX
            .get()
            .and_then(|m| m.lock().ok())
            .and_then(|mut guard| guard.take());
        if let Some(mut rx) = rx_opt {
            spawn(async move {
                while let Some(ev) = rx.recv().await {
                    let label = ev.letters.join(", ");
                    let msg = match ev.kind {
                        DriveChangeKind::Connected => {
                            format!("Drive {label} connected — refreshing library...")
                        }
                        DriveChangeKind::Disconnected => {
                            format!("Drive {label} disconnected — updating library...")
                        }
                    };
                    st.sfx("select");
                    st.notify(msg);
                    // Brief settle delay so Windows finishes mounting/unmounting the volume
                    tokio::time::sleep(std::time::Duration::from_millis(900)).await;
                    st.drives.set(allydeck_core::directory::get_mounted_drives());
                    trigger_library_scan(st);
                }
            });
        }
    });

    // 4. Hardware telemetry poller + Active game watchdog + 1s session timer tick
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

                    let active_sess = st.session.read().clone();
                    if let Some(sess) = active_sess {
                        let is_store_launch =
                            matches!(sess.source.as_str(), "steam" | "epic" | "gog" | "xbox");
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

    // 5. Unified Dual-Backend Gamepad Router (XInput + WebView2 WGI/GameInput)
    use_effect(move || {
        spawn_gamepad_router(state);
    });

    // 6. Root-scoped Toast Auto-Dismiss Timer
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

    let visible_games = state.filtered_games();
    let total_visible = visible_games.len();
    let focused_idx = (*state.focused_index.read()).min(total_visible.saturating_sub(1));
    let focused_game = visible_games.get(focused_idx).cloned();
    let backdrop_url = focused_game
        .as_ref()
        .and_then(|g| g.hero_url.clone().or_else(|| g.cover_url.clone()));

    // Automatic background Metadata + Artwork + HLTB enrichment on focus
    {
        let fg = focused_game.clone();
        let fg_id = fg.as_ref().map(|g| g.id.clone());
        use_effect(use_reactive((&fg_id,), move |_| {
            if let Some(g) = fg.clone() {
                state.ensure_game_enriched(g);
            }
        }));
    }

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
    let show_header = state.settings.read().layout.show_header;
    let show_footer = state.settings.read().layout.show_footer;
    let tick = *session_tick.read();

    let layer_a = bg_a.read().clone();
    let layer_b = bg_b.read().clone();
    let is_a_active = *bg_active_a.read();

    rsx! {
        div {
            class: "deck-root",
            tabindex: "0",
            onkeydown: move |ev| {
                match ev.key() {
                    Key::F11 => state.toggle_fullscreen(),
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

            DockedNowPlayingBar { tick }

            if !show_header {
                BottomHud { total_visible }
            }

            if show_footer {
                footer { class: "footer-rail",
                    div { class: "hint-group",
                        span { class: "hint-item", ControllerGlyph { button: "A" } "Play" }
                        span { class: "hint-item", ControllerGlyph { button: "X" } "Details" }
                        span { class: "hint-item", ControllerGlyph { button: "Y" } "Favorite" }
                        span { class: "hint-item", ControllerGlyph { button: "LB" } ControllerGlyph { button: "RB" } "Store" }
                        span { class: "hint-item", ControllerGlyph { button: "LT" } ControllerGlyph { button: "RT" } "Jump 5" }
                    }
                    div { class: "hint-group",
                        span { class: "hint-item", ControllerGlyph { button: "R3" } "Sort" }
                        span { class: "hint-item", ControllerGlyph { button: "Start" } "Quick Access" }
                        span { class: "hint-item", ControllerGlyph { button: "View" } "Settings" }
                        span { class: "hint-item", ControllerGlyph { button: "F11" } "Fullscreen" }
                    }
                }
            }

            FullscreenSessionOverlays { tick }

            if active_overlay == ActiveOverlay::Qam { QamDrawer {} }
            if active_overlay == ActiveOverlay::Settings { SettingsDrawer {} }
            if active_overlay == ActiveOverlay::Details { DetailModal {} }
            if active_overlay == ActiveOverlay::FolderPicker { FolderPickerModal {} }
            if active_overlay == ActiveOverlay::Keyboard { VirtualKeyboard {} }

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
