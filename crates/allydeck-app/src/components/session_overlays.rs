use crate::components::icons::{ControllerGlyph, IconPlay, IconStop};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::process::{focus_game_window, kill_game};
use dioxus::prelude::*;

pub fn format_elapsed(secs: u64) -> String {
    let h = secs / 3600;
    let m = (secs % 3600) / 60;
    let s = secs % 60;
    if h > 0 {
        format!("{h:02}:{m:02}:{s:02}")
    } else {
        format!("{m:02}:{s:02}")
    }
}

pub fn resume_active_session(mut st: DeckState) {
    let Some(sess) = st.session.read().clone() else {
        return;
    };
    let pid = sess.pid.unwrap_or(0);
    let dir = sess.install_dir.clone().unwrap_or_default();
    st.sfx("launch");
    if *st.is_fullscreen.read() {
        st.toggle_fullscreen();
    }
    let win = dioxus::desktop::window();
    win.set_minimized(true);
    spawn(async move {
        let _ = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir)).await;
    });
}

#[component]
pub fn DockedNowPlayingBar(tick: u64) -> Element {
    let _ = tick;
    let mut state = use_context::<DeckState>();
    let Some(active_sess) = state.session.read().clone() else {
        return rsx! {};
    };
    if *state.show_now_playing_overlay.read() {
        return rsx! {};
    }

    let elapsed = format_elapsed(active_sess.started_at.elapsed().as_secs());

    rsx! {
        div {
            style: "position:relative;z-index:16;padding:8px 26px;background:rgba(13,16,23,0.94);border-top:1px solid rgba(16,185,129,0.4);display:flex;align-items:center;justify-content:space-between;gap:12px;",
            div {
                style: "display:flex;align-items:center;gap:10px;cursor:pointer;",
                onclick: move |_| state.show_now_playing_overlay.set(true),
                span { class: "live-dot" }
                span { style: "font-size:13px;font-weight:600;color:var(--ink);", "Playing: {active_sess.game_title}" }
                span { class: "tabular", style: "font-size:12px;color:var(--mute);", "{elapsed}" }
            }
            div { style: "display:flex;align-items:center;gap:8px;",
                button {
                    class: "btn-primary emerald btn-sm",
                    onclick: move |_| resume_active_session(state),
                    IconPlay { size: 12 }
                    span { "Resume" }
                }
                button {
                    class: "btn-danger btn-sm",
                    onclick: move |_| {
                        let sess = state.session.read().clone();
                        if let Some(s) = sess {
                            let pid = s.pid.unwrap_or(0);
                            let dir = s.install_dir.unwrap_or_default();
                            state.end_active_session();
                            state.sfx("back");
                            state.notify("Game session ended");
                            spawn(async move {
                                let _ = tokio::task::spawn_blocking(move || kill_game(pid, &dir)).await;
                            });
                        }
                    },
                    IconStop { size: 12 }
                    span { "End session" }
                }
            }
        }
    }
}

#[component]
pub fn FullscreenSessionOverlays(tick: u64) -> Element {
    let _ = tick;
    let mut state = use_context::<DeckState>();
    let active_session = state.session.read().clone();
    let show_np_overlay = *state.show_now_playing_overlay.read();
    let launching = state.launching.read().clone();

    rsx! {
        // Fullscreen Now Playing Overlay
        if show_np_overlay {
            if let Some(ref active_sess) = active_session {
                {
                    let sess_game = state
                        .games
                        .read()
                        .iter()
                        .find(|g| g.id == active_sess.game_id)
                        .cloned();
                    let cover = sess_game.as_ref().and_then(|g| g.cover_url.clone());
                    let elapsed = format_elapsed(active_sess.started_at.elapsed().as_secs());
                    let gid = active_sess.game_id.clone();
                    rsx! {
                        div { class: "launch-overlay", style: "z-index:65;",
                            if let Some(ref cov) = cover {
                                img { class: "launch-cover", src: "{cov}", alt: "{active_sess.game_title}" }
                            }
                            div { style: "display:inline-flex;align-items:center;gap:8px;padding:4px 12px;border-radius:99px;background:rgba(16,185,129,0.16);border:1px solid rgba(16,185,129,0.45);color:#6ee7b7;font-size:12px;font-weight:700;",
                                span { class: "live-dot" }
                                span { "NOW PLAYING" }
                                span { class: "tabular", "· {elapsed}" }
                            }
                            h2 { style: "font-size:30px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);",
                                "{active_sess.game_title}"
                            }
                            div { style: "display:flex;align-items:center;gap:10px;margin-top:6px;flex-wrap:wrap;justify-content:center;",
                                button {
                                    class: "btn-primary emerald",
                                    onclick: move |_| resume_active_session(state),
                                    ControllerGlyph { button: "A" }
                                    IconPlay { size: 14 }
                                    span { "Resume game" }
                                }
                                button {
                                    class: "btn-secondary",
                                    onclick: move |_| {
                                        state.sfx("back");
                                        state.show_now_playing_overlay.set(false);
                                    },
                                    ControllerGlyph { button: "B" }
                                    span { "Browse library" }
                                }
                                button {
                                    class: "btn-secondary",
                                    onclick: move |_| {
                                        state.sfx("drawer");
                                        state.show_now_playing_overlay.set(false);
                                        state.detail_game_id.set(Some(gid.clone()));
                                        state.detail_tab.set("overview".to_string());
                                        state.overlay.set(ActiveOverlay::Details);
                                    },
                                    ControllerGlyph { button: "X" }
                                    span { "Game details" }
                                }
                                button {
                                    class: "btn-danger",
                                    onclick: move |_| {
                                        let sess = state.session.read().clone();
                                        if let Some(s) = sess {
                                            let pid = s.pid.unwrap_or(0);
                                            let dir = s.install_dir.unwrap_or_default();
                                            state.end_active_session();
                                            state.sfx("back");
                                            state.notify("Game session ended");
                                            spawn(async move {
                                                let _ = tokio::task::spawn_blocking(move || kill_game(pid, &dir)).await;
                                            });
                                        }
                                    },
                                    IconStop { size: 14 }
                                    span { "End session" }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Fullscreen Launch Handoff Overlay
        if let Some(ref launch) = launching {
            {
                let l_bg = launch.game.hero_url.clone().or_else(|| launch.game.cover_url.clone());
                rsx! {
                    div { class: "launch-overlay",
                        if let Some(ref bg) = l_bg {
                            img { class: "launch-bg", src: "{bg}", alt: "" }
                        }
                        div { class: "launch-card-stack",
                            if let Some(ref cov) = launch.game.cover_url {
                                img { class: "launch-cover", src: "{cov}", alt: "{launch.game.title}" }
                            }
                            h2 { style: "font-size:28px;font-weight:700;letter-spacing:-0.02em;color:var(--ink);text-shadow:0 4px 20px rgba(0,0,0,0.85);",
                                "{launch.game.title}"
                            }
                            div { style: "font-size:13px;color:var(--body);", "{launch.status}" }
                            div { class: "launch-bar-track",
                                div { class: "launch-bar-fill" }
                            }
                        }
                    }
                }
            }
        }
    }
}
