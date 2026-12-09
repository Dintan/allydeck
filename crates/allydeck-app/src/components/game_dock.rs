use crate::components::hero_stage::{launch_game_action, source_label};
use crate::components::icons::{
    ControllerGlyph, IconClock, IconDrive, IconHeart, IconPlay, IconPlus, IconSliders, IconStar,
};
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
        let mut pruned_sources: Vec<&'static str> = vec!["sideload"];

        if cfg.steam_enabled {
            state.scan_status.set("Scanning Steam libraries...".to_string());
            pruned_sources.push("steam");
            let c = custom.clone();
            if let Ok(s) = tokio::task::spawn_blocking(move || scan_real_steam_games(&c)).await {
                found.extend(s);
            }
        }
        if cfg.epic_enabled {
            state.scan_status.set("Scanning Epic Games...".to_string());
            pruned_sources.push("epic");
            found.extend(scan_real_epic_games(&custom).await);
        }
        if cfg.gog_enabled {
            state.scan_status.set("Scanning GOG Galaxy...".to_string());
            pruned_sources.push("gog");
            found.extend(scan_real_gog_games(&custom).await);
        }
        if cfg.xbox_enabled {
            state.scan_status.set("Scanning Xbox / Game Pass...".to_string());
            pruned_sources.push("xbox");
            found.extend(scan_real_xbox_games().await);
        }

        // Always scan local game folders (standard <Drive>:\Games etc. + custom folders + selected drives),
        // skipping any directory already claimed by Steam/Epic/GOG/Xbox so there are no duplicates.
        state.scan_status.set("Scanning local game folders...".to_string());
        let store_dirs: std::collections::HashSet<String> = found
            .iter()
            .filter_map(|g| g.install_dir.as_ref())
            .map(|d| d.trim_end_matches('\\').to_lowercase())
            .collect();
        let dir_games = scan_real_directory_games(&custom, cfg.scan_depth).await;
        for dg in dir_games {
            let norm = dg
                .install_dir
                .as_deref()
                .unwrap_or("")
                .trim_end_matches('\\')
                .to_lowercase();
            if norm.is_empty() || !store_dirs.contains(&norm) {
                found.push(dg);
            }
        }

        let existing = state.games.read().clone();
        let merged = merge_scanned_games(existing, found, &pruned_sources);
        let count = merged.len();
        save_games(&merged);
        state.games.set(merged.clone());
        state.drives.set(allydeck_core::directory::get_mounted_drives());
        state.is_scanning.set(false);
        state.scan_status.set(format!("{count} games in library"));
        state.sfx("success");
        state.notify(format!("Scan complete — {count} games found"));

        // Non-blocking background enrichment for games missing covers/metadata/HLTB
        let to_enrich: Vec<Game> = merged
            .into_iter()
            .filter(|g| !g.is_hidden && (g.cover_url.is_none() || g.summary.is_none() || g.hltb.is_none()))
            .take(24)
            .collect();
        for g in to_enrich {
            state.ensure_game_enriched(g);
            tokio::time::sleep(std::time::Duration::from_millis(220)).await;
        }
    });
}

/// Exact v2.1.0 viewport-responsive card sizing hierarchy (GameCard.tsx)
fn carousel_card_size_style(
    is_square: bool,
    hero_mode: &str,
    show_header: bool,
    size: &str,
) -> &'static str {
    match (is_square, hero_mode, show_header, size) {
        // Square + Hero OFF (Switch-2 commanding tiles, up to 52vh)
        (true, "off", _, "S") => "width:min(270px,34vh);height:min(270px,34vh);",
        (true, "off", _, "L") => "width:min(410px,52vh);height:min(410px,52vh);",
        (true, "off", _, _) => "width:min(340px,43vh);height:min(340px,43vh);",
        // Square + Hero COMPACT (no header)
        (true, "compact", false, "S") => "width:min(235px,31vh);height:min(235px,31vh);",
        (true, "compact", false, "L") => "width:min(360px,48vh);height:min(360px,48vh);",
        (true, "compact", false, _) => "width:min(290px,39vh);height:min(290px,39vh);",
        // Square + Hero COMPACT (with header)
        (true, "compact", true, "S") => "width:min(220px,29vh);height:min(220px,29vh);",
        (true, "compact", true, "L") => "width:min(330px,44vh);height:min(330px,44vh);",
        (true, "compact", true, _) => "width:min(270px,36vh);height:min(270px,36vh);",
        // Square + Hero ON (Full)
        (true, _, _, "S") => "width:min(200px,26vh);height:min(200px,26vh);",
        (true, _, _, "L") => "width:min(285px,37vh);height:min(285px,37vh);",
        (true, _, _, _) => "width:min(240px,31vh);height:min(240px,31vh);",

        // Vertical + Hero OFF (Switch-2 tall posters, up to 52vh)
        (false, "off", _, "S") => "width:min(180px,22.6vh);height:min(270px,34vh);",
        (false, "off", _, "L") => "width:min(270px,34.6vh);height:min(405px,52vh);",
        (false, "off", _, _) => "width:min(226px,28.6vh);height:min(340px,43vh);",
        // Vertical + Hero COMPACT (no header)
        (false, "compact", false, "S") => "width:min(156px,20.6vh);height:min(235px,31vh);",
        (false, "compact", false, "L") => "width:min(240px,32vh);height:min(360px,48vh);",
        (false, "compact", false, _) => "width:min(194px,26vh);height:min(290px,39vh);",
        // Vertical + Hero COMPACT (with header)
        (false, "compact", true, "S") => "width:min(146px,19.3vh);height:min(220px,29vh);",
        (false, "compact", true, "L") => "width:min(220px,29.3vh);height:min(330px,44vh);",
        (false, "compact", true, _) => "width:min(180px,24vh);height:min(270px,36vh);",
        // Vertical + Hero ON (Full)
        (false, _, _, "S") => "width:min(134px,17.3vh);height:min(200px,26vh);",
        (false, _, _, "L") => "width:min(190px,24.6vh);height:min(285px,37vh);",
        (false, _, _, _) => "width:min(160px,20.6vh);height:min(240px,31vh);",
    }
}

#[component]
pub fn GameDock(games: Vec<Game>) -> Element {
    let mut state = use_context::<DeckState>();
    let layout = state.settings.read().layout.clone();
    let focused = *state.focused_index.read();
    let playing_id = state.session.read().as_ref().map(|s| s.game_id.clone());

    // Keep the focused card slot smoothly centered on handheld screens during XInput/keyboard nav
    use_effect(move || {
        let _idx = *state.focused_index.read();
        let is_carousel = state.settings.read().layout.mode != "grid";
        let inline_mode = if is_carousel { "center" } else { "nearest" };
        let js = format!(
            "const el = document.querySelector('.card-slot.is-active'); if (el) el.scrollIntoView({{ behavior: 'smooth', inline: '{inline_mode}', block: 'nearest' }});"
        );
        let _ = document::eval(&js);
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
    let is_square = layout.card_shape == "square";
    let shape_cls = if is_square { "square" } else { "vertical" };
    let card_dim_style = if is_grid {
        ""
    } else {
        carousel_card_size_style(
            is_square,
            &layout.hero_mode,
            layout.show_header,
            &layout.card_size,
        )
    };
    let track_cls = if is_grid {
        "grid-track"
    } else if hero_off {
        "carousel-track hero-off"
    } else {
        "carousel-track"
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
                class: "{track_cls}",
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
                        let art = if is_square {
                            game.square_cover_url
                                .clone()
                                .or_else(|| game.cover_url.clone())
                                .or_else(|| game.hero_url.clone())
                        } else {
                            game.cover_url.clone().or_else(|| game.hero_url.clone())
                        };
                        let drive = if hero_off && is_focused {
                            extract_drive_letter(&game)
                        } else {
                            None
                        };
                        let src_lbl = source_label(&game.source);
                        let g_launch = game.clone();
                        let g_quick_play = game.clone();
                        let g_dock_play = game.clone();
                        let g_det_id = game.id.clone();
                        let g_dock_det_id = game.id.clone();
                        let g_dock_fav_id = game.id.clone();
                        let show_grid_footer = is_grid && hero_off;
                        let card_sub = game
                            .developer
                            .clone()
                            .filter(|d| !d.is_empty() && d != "Unknown")
                            .unwrap_or_else(|| src_lbl.to_string());

                        rsx! {
                            div {
                                key: "{game.id}",
                                class: if is_focused { "card-slot is-active" } else { "card-slot" },

                                // Switch-2 Floating Title Header ABOVE focused card (exact v2.1.0 layout & strict truncation)
                                if hero_off && is_focused && !is_grid {
                                    div { class: "switch-float-header",
                                        div { class: "switch-header-meta tabular",
                                            span {
                                                style: "padding:1px 6px;border-radius:4px;background:rgba(255,255,255,0.09);border:1px solid rgba(255,255,255,0.09);color:rgba(255,255,255,0.92);font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.05em;flex-shrink:0;",
                                                "{src_lbl}"
                                            }
                                            if let Some(letter) = drive {
                                                span {
                                                    style: "display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:4px;background:rgba(0,0,0,0.42);border:1px solid rgba(255,255,255,0.08);color:rgba(255,255,255,0.68);font-size:10px;flex-shrink:0;",
                                                    IconDrive { size: 10 }
                                                    "{letter}:"
                                                }
                                            }
                                            if let Some(ref h) = game.hltb {
                                                if h.main > 0 {
                                                    span {
                                                        style: "display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:4px;background:rgba(8,47,73,0.55);border:1px solid rgba(56,189,248,0.22);color:#7dd3fc;font-size:10px;flex-shrink:0;",
                                                        IconClock { size: 10 }
                                                        "{h.main}h"
                                                    }
                                                }
                                            }
                                            if let Some(r) = game.rating {
                                                span {
                                                    style: "display:inline-flex;align-items:center;gap:3px;padding:1px 6px;border-radius:4px;background:rgba(0,0,0,0.42);border:1px solid rgba(255,255,255,0.08);color:#fcd34d;font-size:10px;flex-shrink:0;",
                                                    IconStar { size: 10 }
                                                    "{r}%"
                                                }
                                            }
                                        }
                                        div { class: "switch-header-title-row",
                                            span { class: "hud-tab-bar", style: "height:14px;" }
                                            span { class: "switch-header-title", "{game.title}" }
                                        }
                                    }
                                }

                                div {
                                    class: if is_focused {
                                        "game-card {shape_cls} focused"
                                    } else {
                                        "game-card {shape_cls}"
                                    },
                                    style: "{card_dim_style}",
                                    // Exact v2.1.0 click behavior: click unfocused -> focus; click focused -> Details; double-click -> Launch
                                    onclick: move |_| {
                                        if *state.focused_index.read() == idx {
                                            state.sfx("drawer");
                                            state.detail_game_id.set(Some(g_det_id.clone()));
                                            state.detail_tab.set("overview".to_string());
                                            state.detail_art_idx.set(0);
                                            state.overlay.set(ActiveOverlay::Details);
                                        } else {
                                            state.sfx("nav");
                                            state.focused_index.set(idx);
                                        }
                                    },
                                    ondoubleclick: move |_| {
                                        launch_game_action(state, g_launch.clone());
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
                                            style: "position:absolute;inset:auto 0 0 0;padding:24px 10px 9px;background:linear-gradient(180deg,transparent 0%,rgba(8,9,12,0.88) 55%,rgba(8,9,12,0.96) 100%);display:flex;align-items:flex-end;justify-content:space-between;gap:8px;z-index:3;overflow:hidden;",
                                            div { style: "min-width:0;flex:1;overflow:hidden;",
                                                div { style: "font-size:12.5px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
                                                    "{game.title}"
                                                }
                                                div { class: "tabular", style: "font-size:11px;color:var(--mute);display:flex;align-items:center;gap:6px;margin-top:2px;min-width:0;overflow:hidden;",
                                                    span { style: "min-width:0;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;", "{card_sub}" }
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

                                // Switch-2 Floating Action Dock BELOW focused card (Hero OFF + Carousel)
                                if hero_off && is_focused && !is_grid {
                                    div { class: "switch-float-dock",
                                        button {
                                            class: if is_playing { "btn-primary emerald btn-sm" } else { "btn-primary btn-sm" },
                                            style: "height:32px;padding:0 12px;",
                                            onclick: move |ev| {
                                                ev.stop_propagation();
                                                launch_game_action(state, g_dock_play.clone());
                                            },
                                            ControllerGlyph { button: "A" }
                                            IconPlay { size: 12 }
                                            span { if is_playing { "Resume" } else { "Play" } }
                                        }
                                        button {
                                            class: "btn-secondary btn-sm",
                                            style: "height:32px;padding:0 11px;",
                                            onclick: move |ev| {
                                                ev.stop_propagation();
                                                state.sfx("drawer");
                                                state.detail_game_id.set(Some(g_dock_det_id.clone()));
                                                state.detail_tab.set("overview".to_string());
                                                state.detail_art_idx.set(0);
                                                state.overlay.set(ActiveOverlay::Details);
                                            },
                                            ControllerGlyph { button: "X" }
                                            IconSliders { size: 12 }
                                            span { "Details" }
                                        }
                                        button {
                                            class: "icon-btn",
                                            style: if game.is_favorite { "height:32px;width:32px;border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.18);color:#f43f5e;" } else { "height:32px;width:32px;" },
                                            title: if game.is_favorite { "Remove from favorites" } else { "Add to favorites" },
                                            onclick: move |ev| {
                                                ev.stop_propagation();
                                                state.toggle_favorite(&g_dock_fav_id);
                                            },
                                            IconHeart { size: 13, filled: game.is_favorite }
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
