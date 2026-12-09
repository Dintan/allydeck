use crate::components::icons::{
    IconBattery, IconKeyboard, IconPlus, IconSearch, IconSettings, IconSliders, IconSort, IconX,
};
use crate::state::{ActiveOverlay, DeckState, APP_VERSION};
use allydeck_core::hardware::dialogs::pick_executable;
use allydeck_core::storage::{create_manual_game, save_games};
use dioxus::prelude::*;

const TABS: &[(&str, &str)] = &[
    ("all", "Library"),
    ("favorites", "Favorites"),
    ("steam", "Steam"),
    ("epic", "Epic"),
    ("xbox", "Game Pass"),
    ("gog", "GOG"),
    ("sideload", "Local"),
];

fn current_clock_string() -> String {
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

#[component]
pub fn TopNav(total_visible: usize) -> Element {
    let mut state = use_context::<DeckState>();
    let mut clock = use_signal(current_clock_string);

    use_effect(move || {
        spawn(async move {
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(10)).await;
                clock.set(current_clock_string());
            }
        });
    });

    let telemetry = state.telemetry.read().clone();
    let active_filter = state.filter.read().clone();
    let search = state.search_query.read().clone();
    let sort = state.sort_order.read().clone();

    let sort_label = match sort.as_str() {
        "playtime" => "Playtime",
        "alphabetical" => "A–Z",
        "added" => "Added",
        _ => "Recent",
    };

    let is_rog = telemetry.device_name.contains("Ally");
    let max_temp = telemetry.cpu_temp_c.max(telemetry.gpu_temp_c);

    rsx! {
        header { class: "top-rail",
            div { class: "rail-left",
                div { class: "brand-lockup", title: "AllyDeck v{APP_VERSION}",
                    span { class: "live-dot" }
                    span { class: "brand-name", "AllyDeck" }
                    if is_rog {
                        span { class: "brand-pill", "ROG" }
                    }
                }

                div { class: "rail-divider" }

                nav { class: "tab-strip",
                    for (id, label) in TABS {
                        {
                            let tab_id = (*id).to_string();
                            let is_active = active_filter == *id;
                            let show_count = *id == "all";
                            rsx! {
                                button {
                                    key: "{id}",
                                    class: if is_active { "tab-btn active" } else { "tab-btn" },
                                    onclick: move |_| {
                                        state.filter.set(tab_id.clone());
                                        state.focused_index.set(0);
                                    },
                                    span { "{label}" }
                                    if show_count {
                                        span { class: "tab-count tabular", "{total_visible}" }
                                    }
                                }
                            }
                        }
                    }
                }
            }

            div { class: "rail-right",
                div { class: "search-box",
                    span { style: "color:var(--muted);display:inline-flex;", IconSearch { size: 13 } }
                    input {
                        class: "search-input",
                        r#type: "text",
                        placeholder: "Filter library...",
                        value: "{search}",
                        oninput: move |ev| {
                            state.search_query.set(ev.value());
                            state.focused_index.set(0);
                        }
                    }
                    if !search.is_empty() {
                        button {
                            class: "icon-btn",
                            style: "width:22px;height:22px;border:none;background:transparent;",
                            title: "Clear search",
                            onclick: move |_| {
                                state.search_query.set(String::new());
                                state.focused_index.set(0);
                            },
                            IconX { size: 13 }
                        }
                    } else {
                        button {
                            class: "icon-btn",
                            style: "width:22px;height:22px;border:none;background:transparent;",
                            title: "On-screen keyboard",
                            onclick: move |_| state.overlay.set(ActiveOverlay::Keyboard),
                            IconKeyboard { size: 14 }
                        }
                    }
                }

                button {
                    class: "pill-btn",
                    title: "Cycle sort order",
                    onclick: move |_| {
                        let next = match state.sort_order.read().as_str() {
                            "recent" => "playtime",
                            "playtime" => "alphabetical",
                            "alphabetical" => "added",
                            _ => "recent",
                        };
                        state.sort_order.set(next.to_string());
                        state.focused_index.set(0);
                    },
                    IconSort { size: 13 }
                    span { "{sort_label}" }
                }

                button {
                    class: "pill-btn",
                    title: "Add local executable (.exe, .lnk, .iso)",
                    onclick: move |_| {
                        let hwnd = *state.main_hwnd.read();
                        let mut st = state;
                        spawn(async move {
                            let picked = tokio::task::spawn_blocking(move || pick_executable(hwnd))
                                .await
                                .ok()
                                .flatten();
                            if let Some(path) = picked {
                                let new_game = create_manual_game(&path);
                                let new_id = new_game.id.clone();
                                let new_title = new_game.title.clone();
                                {
                                    let mut list = st.games.write();
                                    list.push(new_game);
                                    save_games(&list);
                                }
                                st.detail_game_id.set(Some(new_id));
                                st.overlay.set(ActiveOverlay::Details);
                                st.notify(format!("Added {new_title}"));
                            }
                        });
                    },
                    span { style: "color:var(--emerald);display:inline-flex;", IconPlus { size: 14 } }
                    span { "Add game" }
                }

                div { class: "telemetry-chip tabular",
                    if max_temp >= 80 {
                        span { class: "temp-warn", "{max_temp}°C" }
                    }
                    if telemetry.has_battery {
                        if telemetry.is_charging {
                            span { class: "bat-charging", style: "display:inline-flex;align-items:center;gap:4px;",
                                IconBattery { size: 14, charging: true }
                                "{telemetry.battery_percent}%"
                            }
                        } else if telemetry.battery_percent <= 15 {
                            span { class: "bat-low", style: "display:inline-flex;align-items:center;gap:4px;",
                                IconBattery { size: 14, charging: false }
                                "{telemetry.battery_percent}%"
                            }
                        } else {
                            span { style: "display:inline-flex;align-items:center;gap:4px;",
                                IconBattery { size: 14, charging: false }
                                "{telemetry.battery_percent}%"
                            }
                        }
                    }
                    if telemetry.supports_tdp {
                        span { style: "color:var(--muted);", "{state.tdp_watts}W" }
                    }
                    span { style: "color:var(--ivory);font-weight:600;", "{clock}" }
                }

                button {
                    class: "pill-btn",
                    title: "Quick Access Menu (Start)",
                    onclick: move |_| {
                        let next = if *state.overlay.read() == ActiveOverlay::Qam {
                            ActiveOverlay::None
                        } else {
                            ActiveOverlay::Qam
                        };
                        state.overlay.set(next);
                    },
                    IconSliders { size: 14 }
                    span { "QAM" }
                }

                button {
                    class: "icon-btn",
                    title: "System settings (View)",
                    onclick: move |_| {
                        let next = if *state.overlay.read() == ActiveOverlay::Settings {
                            ActiveOverlay::None
                        } else {
                            ActiveOverlay::Settings
                        };
                        state.overlay.set(next);
                    },
                    IconSettings { size: 15 }
                }
            }
        }
    }
}
