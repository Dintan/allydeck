use crate::components::hero_stage::{launch_game_action, source_label};
use crate::components::icons::{IconDrive, IconHeart, IconPlay, IconPlus};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::dialogs::pick_executable;
use allydeck_core::scanners::{
    scan_real_directory_games, scan_real_epic_games, scan_real_gog_games, scan_real_steam_games,
    scan_real_xbox_games,
};
use allydeck_core::storage::{
    create_manual_game, extract_drive_letter, merge_scanned_games, save_games,
};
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
        state.games.set(merged.clone());
        state.drives.set(allydeck_core::directory::get_mounted_drives());
        state.is_scanning.set(false);
        state.scan_status.set(format!("{count} games in library"));
        state.sfx("success");
        state.notify(format!("Scan complete — {count} games found"));

        // Automatically enrich top visible games missing metadata or HLTB in the background
        for g in merged.into_iter().filter(|g| !g.is_hidden).take(8) {
            state.ensure_game_enriched(g);
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
        }
    });
}

#[component]
pub fn GameDock(games: Vec<Game>) -> Element {
    let mut state = use_context::<DeckState>();
    let layout = state.settings.read().layout.clone();
    let focused = *state.focused_index.read();
    let playing_id = state.session.read().as_ref().map(|s| s.game_id.clone());

    // Keep the focused card smoothly centered on handheld screens during XInput/keyboard nav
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
                p { style: "font-size: 13.5px; color: var(--mute); max-width: 420px;",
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
                                    let enrich_target = g.clone();
                                    {
                                        let mut list = st.games.write();
                                        list.push(g);
                                        save_games(&list);
                                    }
                                    st.ensure_game_enriched(enrich_target);
                                    st.sfx("success");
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
    let hero_off = layout.hero_mode == "off";
    let shape_cls = if layout.card_shape == "square" { "square" } else { "vertical" };
    let size_cls = match layout.card_size.as_str() {
        "S" => "size-S",
        "L" => "size-L",
        _ => "size-M",
    };
    let grid_style = if is_grid {
        let cols = state.grid_columns();
        format!("grid-template-columns: repeat({cols}, minmax(0, 1fr));")
    } else {
        String::new()
    };

    rsx! {
        div { class: "dock-wrap",
            div {
                id: "ally-game-track",
                class: if is_grid { "grid-track" } else { "carousel-track" },
                style: "{grid_style}",
                onwheel: move |ev| {
                    if !is_grid {
                        let dy = ev.delta().strip_units().y;
                        if dy.abs() > 0.5 {
                            let delta = dy * 1.4;
                            let _ = document::eval(&format!(
                                "var t=document.getElementById('ally-game-track'); if(t) t.scrollLeft += {delta};"
                            ));
                        }
                    }
                },
                for (idx, game) in games.into_iter().enumerate() {
                    {
                        let is_focused = idx == focused;
                        let is_playing = playing_id.as_deref() == Some(game.id.as_str());
                        let art = if layout.card_shape == "square" {
                            game.square_cover_url.clone().or_else(|| game.cover_url.clone()).or_else(|| game.hero_url.clone())
                        } else {
                            game.cover_url.clone().or_else(|| game.hero_url.clone())
                        };
                        let drive = if hero_off && is_focused { extract_drive_letter(&game) } else { None };
                        let src_lbl = source_label(&game.source);
                        let g_launch = game.clone();
                        let g_quick_play = game.clone();
                        let g_det_id = game.id.clone();
                        let show_grid_footer = is_grid && hero_off;
                        let card_sub = game
                            .developer
                            .clone()
                            .filter(|d| !d.is_empty() && d != "Unknown")
                            .unwrap_or_else(|| src_lbl.to_string());

                        rsx! {
                            div {
                                key: "{game.id}",
                                class: "card-slot",
                                // Switch-2 floating title pill when Hero Banner is hidden
                                if hero_off && is_focused && !is_grid {
                                    div { class: "switch-float-header",
                                        span { "{game.title}" }
                                        span { style: "margin-left:8px;font-size:11px;color:var(--mute);font-weight:500;", "{src_lbl}" }
                                        if let Some(letter) = drive {
                                            span { style: "margin-left:6px;font-size:11px;color:var(--mute);display:inline-flex;align-items:center;gap:3px;",
                                                IconDrive { size: 11 }
                                                "{letter}:"
                                            }
                                        }
                                    }
                                }
                                div {
                                    class: if is_focused {
                                        "game-card {shape_cls} {size_cls} focused"
                                    } else {
                                        "game-card {shape_cls} {size_cls}"
                                    },
                                    onclick: move |_| {
                                        if *state.focused_index.read() == idx {
                                            launch_game_action(state, g_launch.clone());
                                        } else {
                                            state.sfx("nav");
                                            state.focused_index.set(idx);
                                        }
                                    },
                                    ondoubleclick: move |_| {
                                        state.sfx("drawer");
                                        state.detail_game_id.set(Some(g_det_id.clone()));
                                        state.detail_tab.set("overview".to_string());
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
                                        span { class: "card-badge-tl",
                                            IconHeart { size: 12, filled: true }
                                        }
                                    }
                                    if is_playing {
                                        div { class: "card-badge-playing", "Playing" }
                                    }
                                    if show_grid_footer {
                                        div {
                                            style: "position:absolute;inset:auto 0 0 0;padding:24px 10px 9px;background:linear-gradient(180deg,transparent 0%,rgba(8,9,12,0.88) 55%,rgba(8,9,12,0.96) 100%);display:flex;align-items:flex-end;justify-content:space-between;gap:8px;z-index:3;",
                                            div { style: "min-width:0;flex:1;",
                                                div { style: "font-size:12.5px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
                                                    "{game.title}"
                                                }
                                                div { class: "tabular", style: "font-size:11px;color:var(--mute);display:flex;align-items:center;gap:6px;margin-top:2px;",
                                                    span { style: "white-space:nowrap;overflow:hidden;text-overflow:ellipsis;", "{card_sub}" }
                                                    if let Some(ref h) = game.hltb {
                                                        if h.main > 0 {
                                                            span { style: "color:#7dd3fc;flex-shrink:0;", "{h.main}h" }
                                                        }
                                                    }
                                                    if let Some(r) = game.rating {
                                                        span { style: "color:var(--amber);flex-shrink:0;", "{r}%" }
                                                    }
                                                }
                                            }
                                            button {
                                                class: "btn-primary",
                                                style: "height:28px;width:28px;padding:0;border-radius:7px;flex-shrink:0;",
                                                title: "Launch {game.title}",
                                                onclick: move |ev| {
                                                    ev.stop_propagation();
                                                    state.focused_index.set(idx);
                                                    launch_game_action(state, g_quick_play.clone());
                                                },
                                                IconPlay { size: 12 }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
