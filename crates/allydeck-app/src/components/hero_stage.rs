use crate::components::icons::{IconDrive, IconHeart, IconPlay, IconStar, IconStop};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::process::{focus_game_window, kill_game};
use allydeck_core::hardware::ubisoft::arm_ubisoft_auto_login;
use allydeck_core::launcher::launch_real_process;
use allydeck_core::storage::extract_drive_letter;
use allydeck_core::Game;
use dioxus::prelude::*;

fn format_playtime(minutes: u32) -> String {
    if minutes == 0 {
        return "Unplayed".to_string();
    }
    if minutes < 60 {
        return format!("{minutes}m played");
    }
    let hrs = minutes as f32 / 60.0;
    format!("{hrs:.1}h played")
}

fn source_label(src: &str) -> &'static str {
    match src {
        "steam" => "Steam",
        "epic" => "Epic Games",
        "xbox" => "Game Pass",
        "gog" => "GOG",
        "emulator" => "Emulation",
        _ => "Local",
    }
}

pub fn launch_game_action(mut state: DeckState, game: Game) {
    let uri = game.launch_uri.clone();
    let title = game.title.clone();
    state.notify(format!("Launching {title}..."));
    let suspend = state.settings.read().fse.suspend_launcher_on_game;
    let desktop = dioxus::desktop::window();

    spawn(async move {
        arm_ubisoft_auto_login();
        let res = launch_real_process(&uri).await;
        if res.success {
            state.record_launch(&game, res.pid);
            if suspend {
                desktop.set_fullscreen(false);
                desktop.set_minimized(true);
            }
            let pid = res.pid.unwrap_or(0);
            let dir = game.install_dir.clone().unwrap_or_default();
            if pid > 0 || !dir.is_empty() {
                let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
            }
        } else {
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

    let g_play = game.clone();
    let g_det = game.clone();
    let g_fav_id = game.id.clone();

    rsx! {
        section { class: if hero_mode == "compact" { "hero-stage compact" } else { "hero-stage" },
            if let Some(ref logo) = game.logo_url {
                img { class: "hero-logo", src: "{logo}", alt: "{game.title}" }
            } else {
                h1 { class: "hero-title", "{game.title}" }
            }

            div { class: "hero-meta tabular",
                if is_playing {
                    span { class: "meta-tag playing",
                        span { class: "live-dot" }
                        "Playing now"
                    }
                }
                span { class: "meta-tag", "{src}" }
                if let Some(letter) = drive {
                    span { class: "meta-tag",
                        IconDrive { size: 12 }
                        "Drive {letter}:"
                    }
                }
                span { class: "meta-tag", "{playtime}" }
                if let Some(ref hltb) = game.hltb {
                    if hltb.main > 0 {
                        span { class: "meta-tag", "Main {hltb.main}h" }
                    }
                }
                if let Some(rating) = game.rating {
                    span { class: "meta-tag",
                        span { style: "color:var(--amber);display:inline-flex;", IconStar { size: 12 } }
                        "{rating}"
                    }
                }
            }

            if hero_mode != "compact" {
                if let Some(ref summary) = game.summary {
                    if !summary.is_empty() {
                        p { class: "hero-summary", "{summary}" }
                    }
                }
            }

            div { class: "hero-actions",
                if is_playing {
                    button {
                        class: "btn-primary emerald",
                        onclick: move |_| {
                            let active_sess = state.session.read().clone();
                            if let Some(sess) = active_sess {
                                let pid = sess.pid.unwrap_or(0);
                                let dir = sess.install_dir.unwrap_or_default();
                                let desktop = dioxus::desktop::window();
                                desktop.set_fullscreen(false);
                                desktop.set_minimized(true);
                                spawn(async move {
                                    let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
                                });
                            }
                        },
                        IconPlay { size: 14 }
                        span { "Resume game" }
                    }
                    button {
                        class: "btn-danger",
                        onclick: move |_| {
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
                        IconStop { size: 13 }
                        span { "Stop" }
                    }
                } else {
                    button {
                        class: "btn-primary",
                        onclick: move |_| launch_game_action(state, g_play.clone()),
                        IconPlay { size: 14 }
                        span { "Play" }
                    }
                }

                button {
                    class: "btn-secondary",
                    onclick: move |_| {
                        state.detail_game_id.set(Some(g_det.id.clone()));
                        state.overlay.set(ActiveOverlay::Details);
                    },
                    "Details"
                }

                button {
                    class: "btn-secondary",
                    title: if game.is_favorite { "Remove from favorites" } else { "Add to favorites" },
                    onclick: move |_| state.toggle_favorite(&g_fav_id),
                    span {
                        style: if game.is_favorite { "color:#f43f5e;display:inline-flex;" } else { "display:inline-flex;" },
                        IconHeart { size: 14, filled: game.is_favorite }
                    }
                    span { if game.is_favorite { "Favorited" } else { "Favorite" } }
                }
            }
        }
    }
}
