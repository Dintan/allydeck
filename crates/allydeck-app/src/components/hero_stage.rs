use crate::components::icons::{
    ControllerGlyph, IconClock, IconDrive, IconHeart, IconPlay, IconStar, IconStop,
};
use crate::state::{ActiveOverlay, DeckState, LaunchingState};
use allydeck_core::hardware::process::{focus_game_window, kill_game};
use allydeck_core::hardware::ubisoft::arm_ubisoft_auto_login;
use allydeck_core::launcher::launch_real_process;
use allydeck_core::profiles::get_game_profile;
use allydeck_core::storage::extract_drive_letter;
use allydeck_core::Game;
use dioxus::prelude::*;

fn format_playtime(minutes: u32) -> String {
    if minutes == 0 {
        return "Unplayed".to_string();
    }
    let hrs = minutes / 60;
    let mins = minutes % 60;
    if hrs > 0 {
        format!("{hrs}h {mins}m")
    } else {
        format!("{mins}m")
    }
}

pub fn source_label(src: &str) -> &'static str {
    match src {
        "steam" => "Steam",
        "epic" => "Epic Games",
        "xbox" => "Game Pass",
        "gog" => "GOG Galaxy",
        "emulator" => "Emulation",
        _ => "Local",
    }
}

pub fn launch_game_action(mut state: DeckState, game: Game) {
    let uri = game.launch_uri.clone();
    let title = game.title.clone();
    state.sfx("launch");
    state.launching.set(Some(LaunchingState {
        game: game.clone(),
        status: "Starting game process...".to_string(),
    }));
    let suspend = state.settings.read().fse.suspend_launcher_on_game;
    let desktop = dioxus::desktop::window();

    // Apply per-game TDP / Refresh Rate profile if configured (restored automatically on game exit)
    let profile = get_game_profile(&game.id);
    if let Some(w) = profile.tdp_watts {
        if state.telemetry.read().supports_tdp {
            let prev_p = state.tdp_profile.read().clone();
            let prev_w = *state.tdp_watts.read();
            state.prev_tdp_before_game.set(Some((prev_p, prev_w)));
            state.tdp_profile.set("custom".to_string());
            state.tdp_watts.set(w);
            let hw = state.hw();
            spawn(async move {
                let _ = tokio::task::spawn_blocking(move || hw.set_tdp("custom", w)).await;
            });
        }
    }
    if let Some(hz) = profile.refresh_rate {
        let prev_hz = state.telemetry.read().refresh_rate;
        state.prev_hz_before_game.set(Some(prev_hz));
        state.telemetry.write().refresh_rate = hz;
        let hw = state.hw();
        spawn(async move {
            let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(hz)).await;
        });
    }

    spawn(async move {
        arm_ubisoft_auto_login();
        let res = launch_real_process(&uri).await;
        state.launching.set(None);
        if res.success {
            state.record_launch(&game, res.pid);
            if suspend {
                desktop.set_minimized(true);
            }
            let pid = res.pid.unwrap_or(0);
            let dir = game.install_dir.clone().unwrap_or_default();
            if pid > 0 || !dir.is_empty() {
                let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
            }
        } else {
            state.sfx("back");
            let err = res.error.unwrap_or_else(|| "Launch failed".to_string());
            state.notify(format!("Could not launch {title}: {err}"));
        }
    });
}

#[component]
pub fn HeroStage(game: Option<Game>) -> Element {
    let mut state = use_context::<DeckState>();
    let hero_mode = state.settings.read().layout.hero_mode.clone();
    if hero_mode == "off" {
        return rsx! {};
    }

    let Some(game) = game else {
        return rsx! {};
    };

    let active_session = state.session.read().clone();
    let is_playing = active_session
        .as_ref()
        .map(|s| s.game_id == game.id)
        .unwrap_or(false);
    let drive = extract_drive_letter(&game);
    let playtime = format_playtime(game.play_time_minutes);
    let src = source_label(&game.source);
    let bg_img = game.hero_url.clone().or_else(|| game.cover_url.clone());
    let is_compact = hero_mode == "compact";

    let summary_text = game
        .summary
        .clone()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| {
            game.developer
                .clone()
                .filter(|d| !d.is_empty() && d != "Unknown")
                .map(|d| format!("Developed by {d}."))
        })
        .unwrap_or_else(|| "Installed and ready to launch.".to_string());

    let g_play = game.clone();
    let g_det = game.clone();
    let g_fav_id = game.id.clone();

    rsx! {
        section {
            key: "{game.id}",
            class: if is_compact { "hero-banner compact" } else { "hero-banner" },

            if let Some(ref bg) = bg_img {
                img { class: "hero-banner-bg", src: "{bg}", alt: "" }
            }
            div { class: "hero-banner-scrim" }

            div { class: "hero-banner-inner",
                if is_compact {
                    // Compact Single-Row HUD Strip (exact v2.1.0 compact HeroBanner)
                    div { style: "display:flex;align-items:center;gap:12px;min-width:0;flex:1;",
                        if let Some(ref logo) = game.logo_url {
                            img {
                                src: "{logo}",
                                style: "max-height:30px;max-width:180px;object-fit:contain;flex-shrink:0;",
                                alt: "{game.title}"
                            }
                        } else {
                            h1 { class: "hero-title", "{game.title}" }
                        }
                        div { class: "hero-meta tabular", style: "flex-shrink:0;",
                            span { class: "meta-chip", "{src}" }
                            if let Some(letter) = drive {
                                span { class: "meta-chip",
                                    IconDrive { size: 11 }
                                    if letter.eq_ignore_ascii_case("C") { "NVMe C:" } else { "MicroSD {letter}:" }
                                }
                            }
                            if let Some(ref hltb) = game.hltb {
                                if hltb.main > 0 {
                                    span { class: "meta-chip", "{hltb.main}h" }
                                }
                            }
                        }
                    }
                    div { style: "display:flex;align-items:center;gap:8px;flex-shrink:0;",
                        button {
                            class: if is_playing { "btn-primary emerald btn-sm" } else { "btn-primary btn-sm" },
                            onclick: move |_| launch_game_action(state, g_play.clone()),
                            ControllerGlyph { button: "A" }
                            IconPlay { size: 12 }
                            span { if is_playing { "Resume" } else { "Play" } }
                        }
                        button {
                            class: "btn-secondary btn-sm",
                            onclick: move |_| {
                                state.sfx("drawer");
                                state.detail_game_id.set(Some(g_det.id.clone()));
                                state.detail_tab.set("overview".to_string());
                                state.detail_art_idx.set(0);
                                state.overlay.set(ActiveOverlay::Details);
                            },
                            ControllerGlyph { button: "X" }
                            span { "Details" }
                        }
                        button {
                            class: "icon-btn",
                            style: if game.is_favorite { "border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.18);color:#f43f5e;" } else { "" },
                            onclick: move |_| state.toggle_favorite(&g_fav_id),
                            IconHeart { size: 14, filled: game.is_favorite }
                        }
                    }
                } else {
                    // Full Showcase Hero Banner (exact v2.1.0 HeroBanner.tsx)
                    div { class: "hero-meta tabular",
                        if is_playing {
                            span { class: "meta-chip playing",
                                span { class: "live-dot" }
                                "Playing now"
                            }
                        }
                        span { class: "meta-chip", "{src}" }
                        if let Some(letter) = drive {
                            span { class: "meta-chip",
                                IconDrive { size: 11 }
                                if letter.eq_ignore_ascii_case("C") { "NVMe C:" } else { "MicroSD {letter}:" }
                            }
                        }
                        if let Some(ref hltb) = game.hltb {
                            if hltb.main > 0 {
                                span { class: "meta-chip", "Main {hltb.main}h" }
                            }
                        }
                    }

                    if let Some(ref logo) = game.logo_url {
                        img { class: "hero-logo", src: "{logo}", alt: "{game.title}" }
                    } else {
                        h1 { class: "hero-title", "{game.title}" }
                    }

                    p { class: "hero-summary", "{summary_text}" }

                    // Action Bar (Left) & Inline Telemetry / Genres (Right)
                    div { style: "display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-top:2px;",
                        div { class: "hero-actions", style: "margin-top:0;",
                            if is_playing {
                                button {
                                    class: "btn-primary emerald btn-sm",
                                    onclick: move |_| {
                                        state.sfx("select");
                                        let active_sess = state.session.read().clone();
                                        if let Some(sess) = active_sess {
                                            let pid = sess.pid.unwrap_or(0);
                                            let dir = sess.install_dir.unwrap_or_default();
                                            let desktop = dioxus::desktop::window();
                                            desktop.set_minimized(true);
                                            spawn(async move {
                                                let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
                                            });
                                        }
                                    },
                                    ControllerGlyph { button: "A" }
                                    IconPlay { size: 13 }
                                    span { "Resume game" }
                                }
                                button {
                                    class: "btn-danger btn-sm",
                                    onclick: move |_| {
                                        state.sfx("back");
                                        let active_sess = state.session.read().clone();
                                        if let Some(sess) = active_sess {
                                            let pid = sess.pid.unwrap_or(0);
                                            let dir = sess.install_dir.unwrap_or_default();
                                            state.end_active_session();
                                            state.notify("Game session ended");
                                            spawn(async move {
                                                let _ = tokio::task::spawn_blocking(move || kill_game(pid, &dir)).await;
                                            });
                                        }
                                    },
                                    IconStop { size: 12 }
                                    span { "End session" }
                                }
                            } else {
                                button {
                                    class: "btn-primary btn-sm",
                                    onclick: move |_| launch_game_action(state, g_play.clone()),
                                    ControllerGlyph { button: "A" }
                                    IconPlay { size: 13 }
                                    span { "Play" }
                                }
                            }

                            button {
                                class: "btn-secondary btn-sm",
                                onclick: move |_| {
                                    state.sfx("drawer");
                                    state.detail_game_id.set(Some(g_det.id.clone()));
                                    state.detail_tab.set("overview".to_string());
                                    state.detail_art_idx.set(0);
                                    state.overlay.set(ActiveOverlay::Details);
                                },
                                ControllerGlyph { button: "X" }
                                span { "Details" }
                            }

                            button {
                                class: "icon-btn",
                                style: if game.is_favorite { "height:34px;width:34px;border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.18);color:#f43f5e;" } else { "height:34px;width:34px;" },
                                title: if game.is_favorite { "Remove from favorites" } else { "Add to favorites" },
                                onclick: move |_| state.toggle_favorite(&g_fav_id),
                                IconHeart { size: 14, filled: game.is_favorite }
                            }
                        }

                        div { style: "display:flex;align-items:center;gap:8px;flex-wrap:wrap;", class: "tabular",
                            if let Some(ref genres) = game.genres {
                                for g in genres.iter().take(3) {
                                    span { class: "meta-chip", "{g}" }
                                }
                            }
                            span { class: "meta-chip",
                                IconClock { size: 12 }
                                "{playtime}"
                            }
                            if let Some(rating) = game.rating {
                                span { class: "meta-chip",
                                    span { style: "color:var(--amber);display:inline-flex;", IconStar { size: 12 } }
                                    "{rating}%"
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
