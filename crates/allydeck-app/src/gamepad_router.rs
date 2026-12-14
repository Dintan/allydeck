use crate::components::game_dock::trigger_library_scan;
use crate::components::hero_stage::launch_game_action;
use crate::components::session_overlays::resume_active_session;
use crate::components::virtual_keyboard::KBD_ROWS;
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::gamepad::{spawn_xinput_poller, GamepadEvent};
use allydeck_core::hardware::power::system_power;
use dioxus::prelude::*;
use tokio::sync::mpsc;

const LIBRARY_TAB_IDS: [&str; 8] = [
    "all",
    "favorites",
    "steam",
    "epic",
    "xbox",
    "gog",
    "emulator",
    "sideload",
];
const SETTINGS_TAB_IDS: [&str; 6] = ["display", "storage", "stores", "system", "metadata", "audio"];
const DETAIL_TAB_IDS: [&str; 4] = ["overview", "artwork", "metadata", "launch"];
const SORT_ORDERS: [&str; 4] = ["recent", "playtime", "alphabetical", "added"];
const TDP_PRESETS: [(&str, u32); 4] = [
    ("silent", 10),
    ("performance", 15),
    ("turbo", 25),
    ("ultra", 35),
];

/// Starts the unified dual-backend gamepad router (Native 4-slot XInput + WebView2 WGI/GameInput
/// for Windows 11 Xbox Mode / FSE) and dispatches every 2D navigation event cleanly.
pub fn spawn_gamepad_router(state: DeckState) {
    let (tx, mut rx) = mpsc::unbounded_channel::<GamepadEvent>();

    // Source 1: Native Rust XInput (foreground-gated, all 4 slots merged)
    let tx_xinput = tx.clone();
    spawn_xinput_poller(move |ev| {
        let _ = tx_xinput.send(ev);
    });

    // Source 2: WebView2 WGI/GameInput (navigator.getGamepads()) — required for Windows 11 Xbox Mode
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
                      if (pressed[6] && !prevBtns[6]) emit('fast_left');
                      if (pressed[7] && !prevBtns[7]) emit('fast_right');
                      if (pressed[8] && !prevBtns[8]) emit('settings');
                      if (pressed[9] && !prevBtns[9]) emit('qam');
                      if (pressed[11] && !prevBtns[11]) emit('cycle_sort');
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
                "fast_left" => Some(GamepadEvent::FastLeft),
                "fast_right" => Some(GamepadEvent::FastRight),
                "cycle_sort" => Some(GamepadEvent::CycleSort),
                "qam" => Some(GamepadEvent::Qam),
                "settings" => Some(GamepadEvent::Settings),
                _ => None,
            };
            if let Some(e) = ev {
                let _ = tx_wgi.send(e);
            }
        }
    });

    // Event dispatcher
    let mut st = state;
    spawn(async move {
        let mut last_ev: Option<(GamepadEvent, std::time::Instant)> = None;
        while let Some(ev) = rx.recv().await {
            let now = std::time::Instant::now();
            if let Some((prev_ev, prev_t)) = last_ev {
                if prev_ev == ev && now.duration_since(prev_t).as_millis() < 80 {
                    continue;
                }
            }
            last_ev = Some((ev, now));
            handle_gamepad_event(&mut st, ev).await;
        }
    });
}

async fn handle_gamepad_event(st: &mut DeckState, ev: GamepadEvent) {
    // Fullscreen Now Playing Overlay takes priority when visible
    if *st.show_now_playing_overlay.read() && st.session.read().is_some() {
        match ev {
            GamepadEvent::Confirm => resume_active_session(*st),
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
        return;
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
        _ if cur_overlay == ActiveOverlay::Qam => handle_qam(st, ev).await,
        _ if cur_overlay == ActiveOverlay::Settings => handle_settings(st, ev),
        _ if cur_overlay == ActiveOverlay::Details => handle_details(st, ev),
        _ if cur_overlay == ActiveOverlay::FolderPicker => handle_folder_picker(st, ev),
        _ if cur_overlay == ActiveOverlay::Keyboard => handle_keyboard(st, ev),
        _ if cur_overlay == ActiveOverlay::None => handle_library(st, ev),
        _ => {}
    }
}

async fn handle_qam(st: &mut DeckState, ev: GamepadEvent) {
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
                    let pos = TDP_PRESETS.iter().position(|(p, _)| *p == cur_p).unwrap_or(1) as i32;
                    let next_i = (pos + delta).clamp(0, 3) as usize;
                    let (prof, w) = TDP_PRESETS[next_i];
                    st.tdp_profile.set(prof.to_string());
                    st.tdp_watts.set(w);
                    st.sfx("select");
                    let hw = st.hw();
                    let _ = tokio::task::spawn_blocking(move || hw.set_tdp(prof, w)).await;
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
                    let _ = tokio::task::spawn_blocking(move || hw.set_tdp("custom", next)).await;
                }
                2 => {
                    let hz = if delta > 0 { 120 } else { 60 };
                    st.sfx("select");
                    let hw = st.hw();
                    let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(hz)).await;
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
                    st.qam_power_col.set((col + delta).clamp(0, 3) as usize);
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
                        let _ = tokio::task::spawn_blocking(|| system_power("sleep")).await;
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
                        let _ = tokio::task::spawn_blocking(|| system_power("restart")).await;
                    }
                    3 => {
                        let _ = tokio::task::spawn_blocking(|| system_power("shutdown")).await;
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

fn handle_settings(st: &mut DeckState, ev: GamepadEvent) {
    let cur_tab = st.settings_tab.read().clone();
    let pos = SETTINGS_TAB_IDS.iter().position(|t| *t == cur_tab).unwrap_or(0);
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
            let next = if pos == 0 { SETTINGS_TAB_IDS.len() - 1 } else { pos - 1 };
            st.settings_tab.set(SETTINGS_TAB_IDS[next].to_string());
            st.settings_row.set(0);
            st.sfx("nav");
        }
        GamepadEvent::NextTab => {
            let next = (pos + 1) % SETTINGS_TAB_IDS.len();
            st.settings_tab.set(SETTINGS_TAB_IDS[next].to_string());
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
                                if cur == "carousel" { "grid" } else { "carousel" }.to_string();
                        }
                        1 => {
                            let cur = st.settings.read().layout.card_shape.clone();
                            st.settings.write().layout.card_shape =
                                if cur == "vertical" { "square" } else { "vertical" }.to_string();
                        }
                        2 => {
                            let sizes = ["S", "M", "L"];
                            let cur = st.settings.read().layout.card_size.clone();
                            let i = sizes.iter().position(|s| *s == cur).unwrap_or(1) as i32;
                            st.settings.write().layout.card_size =
                                sizes[(i + dir).rem_euclid(3) as usize].to_string();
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
                            st.settings.write().layout.hero_mode =
                                modes[(i + dir).rem_euclid(3) as usize].to_string();
                        }
                        5 => {
                            if ev == GamepadEvent::Left {
                                let c = st.settings.read().layout.show_header;
                                st.settings.write().layout.show_header = !c;
                            } else {
                                let c = st.settings.read().layout.show_footer;
                                st.settings.write().layout.show_footer = !c;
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
                        trigger_library_scan(*st);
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

fn handle_details(st: &mut DeckState, ev: GamepadEvent) {
    if *st.detail_confirm_open.read() {
        if ev == GamepadEvent::Confirm {
            let seq = st.detail_action.read().0.wrapping_add(1);
            st.detail_action.set((seq, "confirm_remove"));
        }
        return;
    }
    let cur = st.detail_tab.read().clone();
    let pos = DETAIL_TAB_IDS.iter().position(|t| *t == cur).unwrap_or(0);
    match ev {
        GamepadEvent::PrevTab => {
            let next = if pos == 0 { DETAIL_TAB_IDS.len() - 1 } else { pos - 1 };
            st.detail_tab.set(DETAIL_TAB_IDS[next].to_string());
            st.detail_art_idx.set(0);
            st.sfx("nav");
        }
        GamepadEvent::NextTab => {
            let next = (pos + 1) % DETAIL_TAB_IDS.len();
            st.detail_tab.set(DETAIL_TAB_IDS[next].to_string());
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

fn handle_folder_picker(st: &mut DeckState, ev: GamepadEvent) {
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

fn handle_keyboard(st: &mut DeckState, ev: GamepadEvent) {
    let (r, c) = *st.kbd_pos.read();
    match ev {
        GamepadEvent::Up => {
            let nr = r.saturating_sub(1);
            st.kbd_pos.set((nr, c.min(KBD_ROWS[nr].len() - 1)));
            st.sfx("nav");
        }
        GamepadEvent::Down => {
            let nr = (r + 1).min(KBD_ROWS.len() - 1);
            st.kbd_pos.set((nr, c.min(KBD_ROWS[nr].len() - 1)));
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

fn handle_library(st: &mut DeckState, ev: GamepadEvent) {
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
        GamepadEvent::FastLeft if len > 0 => {
            st.focused_index.set(idx.saturating_sub(5));
            st.sfx("nav");
        }
        GamepadEvent::FastRight if len > 0 => {
            st.focused_index.set((idx + 5).min(len - 1));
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
                launch_game_action(*st, g);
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
        GamepadEvent::CycleSort => {
            let cur = st.sort_order.read().clone();
            let pos = SORT_ORDERS.iter().position(|s| *s == cur).unwrap_or(0);
            let next = SORT_ORDERS[(pos + 1) % SORT_ORDERS.len()];
            st.sort_order.set(next.to_string());
            st.focused_index.set(0);
            st.sfx("select");
            st.notify(format!("Sorted by: {next}"));
        }
        GamepadEvent::PrevTab => {
            let cur = st.filter.read().clone();
            let pos = LIBRARY_TAB_IDS.iter().position(|t| *t == cur).unwrap_or(0);
            let next = if pos == 0 { LIBRARY_TAB_IDS.len() - 1 } else { pos - 1 };
            st.filter.set(LIBRARY_TAB_IDS[next].to_string());
            st.focused_index.set(0);
            st.sfx("nav");
        }
        GamepadEvent::NextTab => {
            let cur = st.filter.read().clone();
            let pos = LIBRARY_TAB_IDS.iter().position(|t| *t == cur).unwrap_or(0);
            let next = (pos + 1) % LIBRARY_TAB_IDS.len();
            st.filter.set(LIBRARY_TAB_IDS[next].to_string());
            st.focused_index.set(0);
            st.sfx("nav");
        }
        _ => {}
    }
}
