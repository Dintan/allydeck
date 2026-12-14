use crate::components::icons::{
    ControllerGlyph, IconBattery, IconHeart, IconMaximize, IconPlus, IconSearch, IconSettings,
    IconSliders, IconX,
};
use crate::components::top_nav::LIBRARY_TABS;
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::dialogs::pick_executable;
use allydeck_core::storage::{create_manual_game, save_games};
use dioxus::prelude::*;

fn current_clock_short() -> String {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetLocalTime;
        let st = unsafe { GetLocalTime() };
        let hour12 = match st.wHour % 12 {
            0 => 12,
            h => h,
        };
        let suffix = if st.wHour >= 12 { "PM" } else { "AM" };
        return format!("{hour12}:{:02} {suffix}", st.wMinute);
    }
    #[cfg(not(windows))]
    String::new()
}

/// Unified Bottom Floating HUD (Left Battery/TDP/Clock · Center Category Dock · Right Settings/QAM/Fullscreen)
#[component]
pub fn BottomHud(total_visible: usize) -> Element {
    let mut state = use_context::<DeckState>();
    let mut clock = use_signal(current_clock_short);

    use_effect(move || {
        spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(10)).await;
                clock.set(current_clock_short());
            }
        });
    });

    let telemetry = state.telemetry.read().clone();
    let search_q = state.search_query.read().clone();
    let active_filter = state.filter.read().clone();
    let max_temp = telemetry.cpu_temp_c.max(telemetry.gpu_temp_c);
    let bat_cls = if telemetry.is_charging {
        "bat-charging"
    } else if telemetry.battery_percent <= 15 {
        "bat-low"
    } else {
        ""
    };
    let time_str = clock.read().clone();

    rsx! {
        div { class: "bottom-hud-bar",
            // Bottom-Left: Live Battery, Thermals, TDP & Clock Pill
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
                if !time_str.is_empty() {
                    span { class: "rail-divider", style: "height:12px;" }
                    span { style: "color:var(--body);", "{time_str}" }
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
