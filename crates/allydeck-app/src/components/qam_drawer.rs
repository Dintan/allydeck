use crate::components::icons::IconX;
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::power::system_power;
use dioxus::prelude::*;

#[component]
pub fn QamDrawer() -> Element {
    let mut state = use_context::<DeckState>();
    let telemetry = state.telemetry.read().clone();
    let active_prof = state.tdp_profile.read().clone();
    let active_watts = *state.tdp_watts.read();
    let qam_row = *state.qam_row.read();

    let mut apply_tdp = move |prof: &'static str, watts: u32| {
        state.tdp_profile.set(prof.to_string());
        state.tdp_watts.set(watts);
        let hw = state.hw();
        spawn(async move {
            let _ = tokio::task::spawn_blocking(move || hw.set_tdp(prof, watts)).await;
        });
    };

    let row_border = |idx: usize| -> &'static str {
        if qam_row == idx {
            "border-color: var(--cobalt); box-shadow: 0 0 0 1px var(--cobalt-glow);"
        } else {
            ""
        }
    };

    rsx! {
        div {
            class: "overlay-backdrop right",
            onclick: move |_| state.overlay.set(ActiveOverlay::None),
            div {
                class: "drawer-panel",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { class: "panel-title", "{telemetry.device_name}" }
                        div { class: "panel-sub",
                            if telemetry.supports_tdp { "Performance, display & power" } else { "Display, audio & power" }
                        }
                    }
                    button {
                        class: "icon-btn",
                        onclick: move |_| state.overlay.set(ActiveOverlay::None),
                        IconX { size: 15 }
                    }
                }

                div { class: "panel-body",
                    // Live Telemetry Card
                    div { class: "card-block tabular",
                        div { class: "row-between",
                            span { style: "font-size:12px;color:var(--muted);", "Live telemetry" }
                            if telemetry.acpi_active && telemetry.supports_tdp {
                                span { style: "font-size:11.5px;color:var(--emerald);font-weight:600;display:inline-flex;align-items:center;gap:6px;",
                                    span { class: "live-dot" }
                                    "Direct ACPI"
                                }
                            }
                        }
                        div { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;",
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                div { style: "font-size:11px;color:var(--muted);", "CPU" }
                                div { style: "font-size:16px;font-weight:700;", "{telemetry.cpu_temp_c}°C" }
                            }
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                div { style: "font-size:11px;color:var(--muted);", "GPU" }
                                div { style: "font-size:16px;font-weight:700;", "{telemetry.gpu_temp_c}°C" }
                            }
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                div { style: "font-size:11px;color:var(--muted);", "Battery" }
                                div { style: "font-size:16px;font-weight:700;", "{telemetry.battery_percent}%" }
                            }
                        }
                    }

                    // Row 0: TDP Profiles
                    if telemetry.supports_tdp {
                        div { class: "card-block", style: "{row_border(0)}",
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Operating mode" }
                                span { class: "tabular", style: "font-size:12.5px;font-weight:700;color:#93c5fd;", "{active_watts}W" }
                            }
                            div { class: "seg-rail cols-4",
                                button {
                                    class: if active_prof == "silent" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("silent", 10),
                                    span { "Silent" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.75;", "10W" }
                                }
                                button {
                                    class: if active_prof == "performance" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("performance", 15),
                                    span { "Balanced" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.75;", "15W" }
                                }
                                button {
                                    class: if active_prof == "turbo" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("turbo", 25),
                                    span { "Turbo" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.75;", "25W" }
                                }
                                button {
                                    class: if active_prof == "ultra" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("ultra", 35),
                                    span { "Max" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.75;", "35W" }
                                }
                            }
                            input {
                                class: "range-input",
                                r#type: "range",
                                min: "{telemetry.min_tdp}",
                                max: "{telemetry.max_tdp}",
                                value: "{active_watts}",
                                oninput: move |ev| {
                                    if let Ok(w) = ev.value().parse::<u32>() {
                                        apply_tdp("custom", w);
                                    }
                                }
                            }
                        }
                    }

                    // Row 1: Refresh Rate
                    div { class: "card-block", style: "{row_border(1)}",
                        div { class: "row-between",
                            span { style: "font-size:13px;font-weight:600;", "Refresh rate" }
                            span { class: "tabular", style: "font-size:12px;color:var(--muted);", "{telemetry.refresh_rate} Hz" }
                        }
                        div { class: "seg-rail cols-2",
                            button {
                                class: if telemetry.refresh_rate <= 65 { "seg-btn active" } else { "seg-btn" },
                                onclick: move |_| {
                                    let hw = state.hw();
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(60)).await;
                                    });
                                },
                                "60 Hz"
                            }
                            button {
                                class: if telemetry.refresh_rate > 65 { "seg-btn active" } else { "seg-btn" },
                                onclick: move |_| {
                                    let hw = state.hw();
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(120)).await;
                                    });
                                },
                                "120 Hz"
                            }
                        }
                    }

                    // Row 2: Volume
                    div { class: "card-block", style: "{row_border(2)}",
                        div { class: "row-between",
                            span { style: "font-size:13px;font-weight:600;", "Volume" }
                            span { class: "tabular", style: "font-size:12px;color:var(--muted);", "{telemetry.volume}%" }
                        }
                        input {
                            class: "range-input",
                            r#type: "range",
                            min: "0",
                            max: "100",
                            value: "{telemetry.volume}",
                            oninput: move |ev| {
                                if let Ok(v) = ev.value().parse::<f32>() {
                                    state.hw().set_volume(v);
                                    state.telemetry.write().volume = v as u32;
                                }
                            }
                        }
                    }

                    // Row 3: Brightness
                    if telemetry.supports_brightness {
                        div { class: "card-block", style: "{row_border(3)}",
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Brightness" }
                                span { class: "tabular", style: "font-size:12px;color:var(--muted);", "{telemetry.brightness}%" }
                            }
                            input {
                                class: "range-input",
                                r#type: "range",
                                min: "5",
                                max: "100",
                                value: "{telemetry.brightness}",
                                oninput: move |ev| {
                                    if let Ok(b) = ev.value().parse::<u32>() {
                                        state.hw().set_brightness(b);
                                        state.telemetry.write().brightness = b;
                                    }
                                }
                            }
                        }
                    }

                    // Console Power Strip
                    div { class: "card-block",
                        span { style: "font-size:13px;font-weight:600;", "Power" }
                        div { class: "seg-rail cols-4",
                            button {
                                class: "seg-btn",
                                onclick: move |_| {
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("sleep")).await;
                                    });
                                },
                                "Sleep"
                            }
                            button {
                                class: "seg-btn",
                                onclick: move |_| {
                                    state.hw().set_fse(false);
                                    let win = dioxus::desktop::window();
                                    win.set_fullscreen(false);
                                    win.set_minimized(true);
                                    state.overlay.set(ActiveOverlay::None);
                                },
                                "Desktop"
                            }
                            button {
                                class: "seg-btn",
                                onclick: move |_| {
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("restart")).await;
                                    });
                                },
                                "Restart"
                            }
                            button {
                                class: "seg-btn",
                                style: "color: #fca5a5;",
                                onclick: move |_| {
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("shutdown")).await;
                                    });
                                },
                                "Shut down"
                            }
                        }
                    }
                }
            }
        }
    }
}
