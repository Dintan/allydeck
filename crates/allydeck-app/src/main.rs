#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod components;
mod state;

use allydeck_core::gamepad::{spawn_xinput_poller, GamepadEvent};
use allydeck_core::hardware::process::{
    focus_game_window, is_directory_active, is_pid_alive, sweep_store_popups,
};
use allydeck_core::hardware::HardwareManager;
use allydeck_core::storage::custom_artwork_dir;
use components::detail_modal::DetailModal;
use components::folder_picker::FolderPickerModal;
use components::game_dock::{trigger_library_scan, GameDock};
use components::hero_stage::{launch_game_action, HeroStage};
use components::qam_drawer::QamDrawer;
use components::settings_drawer::SettingsDrawer;
use components::top_nav::TopNav;
use components::virtual_keyboard::VirtualKeyboard;
use dioxus::desktop::tao::window::Fullscreen;
use dioxus::desktop::wry::http::Response as WryResponse;
use dioxus::desktop::{Config, LogicalSize, WindowBuilder};
use dioxus::prelude::*;
use once_cell::sync::OnceCell;
use state::{ActiveOverlay, DeckState};
use std::path::Path;
use std::sync::Arc;
use tokio::sync::mpsc;

const STYLE_CSS: &str = include_str!("style.css");

static HW_GLOBAL: OnceCell<Arc<HardwareManager>> = OnceCell::new();
static HID_TX: OnceCell<mpsc::UnboundedSender<&'static str>> = OnceCell::new();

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

fn main() {
    #[cfg(windows)]
    if !init_windows_shell() {
        return;
    }

    let hw = HardwareManager::new();
    let _ = HW_GLOBAL.set(Arc::clone(&hw));

    #[cfg(windows)]
    start_power_resume_listener(Arc::clone(&hw));

    let (hid_tx, _hid_rx) = mpsc::unbounded_channel();
    let _ = HID_TX.set(hid_tx);

    hw.start_hid_listener(|btn| {
        if let Some(tx) = HID_TX.get() {
            let _ = tx.send(btn);
        }
        let pid = std::process::id();
        std::thread::spawn(move || {
            let _ = focus_game_window(pid, "");
        });
    });

    let window = WindowBuilder::new()
        .with_title("AllyDeck")
        .with_inner_size(LogicalSize::new(1920.0, 1080.0))
        .with_decorations(false)
        .with_fullscreen(Some(Fullscreen::Borderless(None)));

    let config = Config::new()
        .with_window(window)
        .with_custom_head(format!("<style>{STYLE_CSS}</style>"))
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

    // Resolve HWND once window is visible + auto-scan on first launch if library is empty
    use_effect(move || {
        let mut st = state.clone();
        spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            if st.main_hwnd.read().is_none() {
                st.main_hwnd.set(find_our_main_hwnd());
            }
            if st.games.read().is_empty() {
                trigger_library_scan(st);
            }
        });
    });

    // Live hardware telemetry poller (every 2.5s) + Active game watchdog
    use_effect(move || {
        let mut st = state.clone();
        spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_millis(2500)).await;
                let hw_clone = st.hw();
                if let Ok(t) = tokio::task::spawn_blocking(move || hw_clone.get_telemetry()).await {
                    st.telemetry.set(t);
                }

                // Active game watchdog
                let active_sess = st.session.read().clone();
                if let Some(sess) = active_sess {
                    if sess.started_at.elapsed().as_secs() >= 8 {
                        let pid = sess.pid.unwrap_or(0);
                        let dir = sess.install_dir.clone().unwrap_or_default();
                        let still_alive = tokio::task::spawn_blocking(move || {
                            (pid > 0 && is_pid_alive(pid))
                                || (!dir.is_empty() && is_directory_active(&dir))
                        })
                        .await
                        .unwrap_or(false);

                        if !still_alive {
                            st.end_active_session();
                            if st.settings.read().fse.restore_on_exit {
                                sweep_store_popups();
                                let win = dioxus::desktop::window();
                                win.set_minimized(false);
                                win.set_fullscreen(true);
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
        });
    });

    // Native Windows XInput gamepad controller loop
    use_effect(move || {
        let (tx, mut rx) = mpsc::unbounded_channel::<GamepadEvent>();
        spawn_xinput_poller(move |ev| {
            let _ = tx.send(ev);
        });
        let mut st = state.clone();
        spawn(async move {
            let tabs = ["all", "favorites", "steam", "epic", "xbox", "gog", "sideload"];
            while let Some(ev) = rx.recv().await {
                let cur_overlay = *st.overlay.read();
                match ev {
                    GamepadEvent::Back => {
                        if cur_overlay != ActiveOverlay::None {
                            st.overlay.set(ActiveOverlay::None);
                        }
                    }
                    GamepadEvent::Qam => {
                        let next = if cur_overlay == ActiveOverlay::Qam {
                            ActiveOverlay::None
                        } else {
                            ActiveOverlay::Qam
                        };
                        st.overlay.set(next);
                    }
                    GamepadEvent::Settings => {
                        let next = if cur_overlay == ActiveOverlay::Settings {
                            ActiveOverlay::None
                        } else {
                            ActiveOverlay::Settings
                        };
                        st.overlay.set(next);
                    }
                    _ if cur_overlay == ActiveOverlay::None => {
                        let visible = st.filtered_games();
                        let len = visible.len();
                        let idx = *st.focused_index.read();
                        match ev {
                            GamepadEvent::Left if len > 0 => {
                                st.focused_index.set(idx.saturating_sub(1));
                            }
                            GamepadEvent::Right if len > 0 => {
                                st.focused_index.set((idx + 1).min(len - 1));
                            }
                            GamepadEvent::Confirm => {
                                if let Some(g) = visible.get(idx).cloned() {
                                    launch_game_action(st.clone(), g);
                                }
                            }
                            GamepadEvent::Details => {
                                if let Some(g) = visible.get(idx) {
                                    st.detail_game_id.set(Some(g.id.clone()));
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
                                let pos = tabs.iter().position(|t| *t == cur).unwrap_or(0);
                                let next = if pos == 0 { tabs.len() - 1 } else { pos - 1 };
                                st.filter.set(tabs[next].to_string());
                                st.focused_index.set(0);
                            }
                            GamepadEvent::NextTab => {
                                let cur = st.filter.read().clone();
                                let pos = tabs.iter().position(|t| *t == cur).unwrap_or(0);
                                let next = (pos + 1) % tabs.len();
                                st.filter.set(tabs[next].to_string());
                                st.focused_index.set(0);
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

    let active_overlay = *state.overlay.read();
    let toast = state.toast.read().clone();

    rsx! {
        div {
            class: "deck-root",
            tabindex: "0",
            onkeydown: move |ev| {
                match ev.key() {
                    Key::F11 => {
                        let win = dioxus::desktop::window();
                        let next = win.fullscreen().is_none();
                        win.set_fullscreen(next);
                    }
                    Key::Escape => {
                        if *state.overlay.read() != ActiveOverlay::None {
                            state.overlay.set(ActiveOverlay::None);
                        }
                    }
                    Key::ArrowLeft if *state.overlay.read() == ActiveOverlay::None => {
                        let cur = *state.focused_index.read();
                        state.focused_index.set(cur.saturating_sub(1));
                    }
                    Key::ArrowRight if *state.overlay.read() == ActiveOverlay::None => {
                        let len = state.filtered_games().len();
                        if len > 0 {
                            let cur = *state.focused_index.read();
                            state.focused_index.set((cur + 1).min(len - 1));
                        }
                    }
                    Key::Enter if *state.overlay.read() == ActiveOverlay::None => {
                        let list = state.filtered_games();
                        let idx = *state.focused_index.read();
                        if let Some(g) = list.get(idx).cloned() {
                            launch_game_action(state.clone(), g);
                        }
                    }
                    _ => {}
                }
            },

            // Ambient Full-Bleed Hero Backdrop
            div { class: "backdrop-layer",
                if let Some(ref bg) = backdrop_url {
                    img { class: "backdrop-img", src: "{bg}", alt: "" }
                }
                div { class: "backdrop-scrim" }
            }

            TopNav { total_visible }

            main { class: "deck-main",
                HeroStage { game: focused_game }
                GameDock { games: visible_games }
            }

            footer { class: "footer-rail",
                div { class: "hint-group",
                    span { class: "hint-item", span { class: "key-cap", "A" } "Play" }
                    span { class: "hint-item", span { class: "key-cap", "X" } "Details" }
                    span { class: "hint-item", span { class: "key-cap", "Y" } "Favorite" }
                    span { class: "hint-item", span { class: "key-cap", "LB / RB" } "Switch store" }
                }
                div { class: "hint-group",
                    span { class: "hint-item", span { class: "key-cap", "Start" } "Quick Access" }
                    span { class: "hint-item", span { class: "key-cap", "View" } "Settings" }
                    span { class: "hint-item", span { class: "key-cap", "F11" } "Fullscreen" }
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
                div { class: "toast-banner", "{msg}" }
            }
        }
    }
}
