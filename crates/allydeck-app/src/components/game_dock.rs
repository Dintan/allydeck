use crate::components::hero_stage::launch_game_action;
use crate::components::icons::{IconHeart, IconPlus};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::dialogs::pick_executable;
use allydeck_core::scanners::{
    scan_real_directory_games, scan_real_epic_games, scan_real_gog_games, scan_real_steam_games,
    scan_real_xbox_games,
};
use allydeck_core::storage::{create_manual_game, merge_scanned_games, save_games};
use allydeck_core::Game;
use dioxus::prelude::*;

pub fn trigger_library_scan(mut state: DeckState) {
    if *state.is_scanning.read() {
        return;
    }
    state.is_scanning.set(true);
    state.scan_status.set("Scanning mounted drives & stores...".to_string());

    let cfg = state.settings.read().scanner.clone();
    spawn(async move {
        let mut found = Vec::new();
        let mut custom = cfg.custom_folders_to_scan.clone();
        custom.extend(cfg.drives_to_scan.clone());

        if cfg.steam_enabled {
            let c = custom.clone();
            if let Ok(s) = tokio::task::spawn_blocking(move || scan_real_steam_games(&c)).await {
                found.extend(s);
            }
        }
        if cfg.epic_enabled {
            found.extend(scan_real_epic_games(&custom).await);
        }
        if cfg.gog_enabled {
            found.extend(scan_real_gog_games(&custom).await);
        }
        if cfg.xbox_enabled {
            found.extend(scan_real_xbox_games().await);
        }
        if !custom.is_empty() {
            found.extend(scan_real_directory_games(&custom, cfg.scan_depth).await);
        }

        let existing = state.games.read().clone();
        let merged = merge_scanned_games(existing, found);
        let count = merged.len();
        save_games(&merged);
        state.games.set(merged);
        state.drives.set(allydeck_core::directory::get_mounted_drives());
        state.is_scanning.set(false);
        state.scan_status.set(format!("{count} games in library"));
        state.notify(format!("Scan complete — {count} games found"));
    });
}

#[component]
pub fn GameDock(games: Vec<Game>) -> Element {
    let mut state = use_context::<DeckState>();
    let layout = state.settings.read().layout.clone();
    let focused = *state.focused_index.read();
    let playing_id = state.session.read().as_ref().map(|s| s.game_id.clone());

    // Keep the focused game card smoothly centered on handheld screens during XInput/keyboard nav
    use_effect(move || {
        let _idx = *state.focused_index.read();
        let _ = document::eval(
            "const el = document.querySelector('.game-card.focused'); if (el) el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });",
        );
    });

    if games.is_empty() {
        return rsx! {
            div { class: "empty-state",
                h2 { style: "font-size: 20px; font-weight: 700;", "No games in this view" }
                p { style: "font-size: 13.5px; color: var(--muted); max-width: 420px;",
                    "Scan your mounted drives and launchers, or import any local executable directly."
                }
                div { style: "display: flex; gap: 10px; margin-top: 6px;",
                    button {
                        class: "btn-primary btn-sm",
                        onclick: move |_| trigger_library_scan(state),
                        "Scan library"
                    }
                    button {
                        class: "btn-secondary btn-sm",
                        onclick: move |_| {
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
                                    {
                                        let mut list = st.games.write();
                                        list.push(g);
                                        save_games(&list);
                                    }
                                    st.detail_game_id.set(Some(gid));
                                    st.overlay.set(ActiveOverlay::Details);
                                    st.notify(format!("Added {title}"));
                                }
                            });
                        },
                        IconPlus { size: 13 }
                        span { "Add executable" }
                    }
                }
            }
        };
    }

    let is_grid = layout.mode == "grid";
    let shape_cls = if layout.card_shape == "square" { "square" } else { "vertical" };
    let size_cls = match layout.card_size.as_str() {
        "S" => "size-S",
        "L" => "size-L",
        _ => "size-M",
    };
    let grid_style = if is_grid {
        let cols = if layout.columns_auto {
            match (layout.card_shape.as_str(), layout.card_size.as_str()) {
                ("square", "S") => 7,
                ("square", "L") => 4,
                ("square", _) => 5,
                (_, "S") => 8,
                (_, "L") => 4,
                _ => 6,
            }
        } else {
            layout.manual_columns.clamp(3, 10)
        };
        format!("grid-template-columns: repeat({cols}, minmax(0, 1fr));")
    } else {
        String::new()
    };

    rsx! {
        div { class: "dock-wrap",
            div {
                class: if is_grid { "grid-track" } else { "carousel-track" },
                style: "{grid_style}",
                for (idx, game) in games.into_iter().enumerate() {
                    {
                        let is_focused = idx == focused;
                        let is_playing = playing_id.as_deref() == Some(game.id.as_str());
                        let art = if layout.card_shape == "square" {
                            game.square_cover_url.clone().or_else(|| game.cover_url.clone()).or_else(|| game.hero_url.clone())
                        } else {
                            game.cover_url.clone().or_else(|| game.hero_url.clone())
                        };
                        let g_launch = game.clone();
                        let g_det_id = game.id.clone();

                        rsx! {
                            div {
                                key: "{game.id}",
                                class: if is_focused {
                                    "game-card {shape_cls} {size_cls} focused"
                                } else {
                                    "game-card {shape_cls} {size_cls}"
                                },
                                onclick: move |_| {
                                    if *state.focused_index.read() == idx {
                                        launch_game_action(state, g_launch.clone());
                                    } else {
                                        state.focused_index.set(idx);
                                    }
                                },
                                ondoubleclick: move |_| {
                                    state.detail_game_id.set(Some(g_det_id.clone()));
                                    state.overlay.set(ActiveOverlay::Details);
                                },
                                if let Some(ref url) = art {
                                    img { class: "card-img", src: "{url}", alt: "{game.title}", loading: "lazy" }
                                } else {
                                    div { class: "card-fallback",
                                        span { class: "card-fallback-title", "{game.title}" }
                                    }
                                }
                                if game.is_favorite {
                                    span { class: "card-badge-tl", style: "color:#f43f5e;display:inline-flex;padding:4px;",
                                        IconHeart { size: 12, filled: true }
                                    }
                                }
                                if is_playing {
                                    div { class: "card-badge-playing", "Playing" }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
