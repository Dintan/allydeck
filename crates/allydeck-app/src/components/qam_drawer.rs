use crate::components::icons::{ControllerGlyph, IconMaximize, IconMinus, IconPlus, IconX};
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
    let power_col = *state.qam_power_col.read();
    let is_fs = *state.is_fullscreen.read();

    // Auto-scroll focused QAM row into view when navigating with gamepad
    use_effect(move || {
        let row = *state.qam_row.read();
        let js = format!(
            "document.querySelector('[data-qam-row=\"{row}\"]')?.scrollIntoView({{block:'nearest',behavior:'smooth'}});"
        );
        let _ = document::eval(&js);
    });

    let mut apply_tdp = move |prof: &'static str, watts: u32| {
        state.tdp_profile.set(prof.to_string());
        state.tdp_watts.set(watts);
        state.sfx("select");
        let hw = state.hw();
        spawn(async move {
            let _ = tokio::task::spawn_blocking(move || hw.set_tdp(prof, watts)).await;
        });
    };

    let section_cls = |idx: usize| -> &'static str {
        if qam_row == idx {
            "console-section ctrl-focus"
        } else {
            "console-section"
        }
    };

    let bat_cls = if telemetry.is_charging {
        "bat-charging"
    } else if telemetry.battery_percent <= 15 {
        "bat-low"
    } else {
        ""
    };

    rsx! {
        div {
            class: "overlay-backdrop right",
            onclick: move |_| {
                state.sfx("back");
                state.overlay.set(ActiveOverlay::None);
            },
            div {
                class: "drawer-panel",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { class: "panel-title", "{telemetry.device_name}" }
                        div { class: "panel-sub",
                            if telemetry.supports_tdp {
                                "Performance, display & power"
                            } else {
                                "Display, audio & power"
                            }
                        }
                    }
                    button {
                        class: "icon-btn",
                        onclick: move |_| {
                            state.sfx("back");
                            state.overlay.set(ActiveOverlay::None);
                        },
                        IconX { size: 15 }
                    }
                }

                div { class: "panel-body",
                    // Live Hardware Telemetry Readout
                    div { class: "console-section tabular",
                        div { class: "row-between",
                            span { style: "font-size:12px;color:var(--mute);font-weight:600;letter-spacing:0.04em;text-transform:uppercase;",
                                "Live telemetry"
                            }
                            if telemetry.acpi_active && telemetry.supports_tdp {
                                span { style: "font-size:11.5px;color:var(--emerald);font-weight:600;display:inline-flex;align-items:center;gap:6px;",
                                    span { class: "live-dot" }
                                    "Direct ACPI"
                                }
                            }
                        }
                        div { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;",
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.34);border:1px solid var(--hairline);",
                                div { style: "font-size:11px;color:var(--mute);", "CPU" }
                                div {
                                    class: if telemetry.cpu_temp_c >= 82 { "temp-warn" } else { "" },
                                    style: "font-size:16px;font-weight:700;margin-top:2px;",
                                    "{telemetry.cpu_temp_c}°C"
                                }
                            }
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.34);border:1px solid var(--hairline);",
                                div { style: "font-size:11px;color:var(--mute);", "GPU" }
                                div {
                                    class: if telemetry.gpu_temp_c >= 82 { "temp-warn" } else { "" },
                                    style: "font-size:16px;font-weight:700;margin-top:2px;",
                                    "{telemetry.gpu_temp_c}°C"
                                }
                            }
                            div { style: "padding:8px;border-radius:8px;background:rgba(0,0,0,0.34);border:1px solid var(--hairline);",
                                div { style: "font-size:11px;color:var(--mute);", "Battery" }
                                div {
                                    class: "{bat_cls}",
                                    style: "font-size:16px;font-weight:700;margin-top:2px;",
                                    "{telemetry.battery_percent}%"
                                }
                            }
                        }
                    }

                    // Row 0: Operating Mode Presets
                    if telemetry.supports_tdp {
                        div {
                            class: "{section_cls(0)}",
                            "data-qam-row": "0",
                            onclick: move |_| state.qam_row.set(0),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Operating mode" }
                                span { class: "tabular", style: "font-size:12.5px;font-weight:700;color:var(--ink);", "{active_watts}W" }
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
                                    class: if active_prof == "turbo" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("turbo", 25),
                                    span { "Turbo" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.85;", "25W" }
                                }
                                button {
                                    class: if active_prof == "ultra" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| apply_tdp("ultra", 35),
                                    span { "Max" }
                                    span { class: "tabular", style: "font-size:10.5px;opacity:0.85;", "35W" }
                                }
                            }
                        }

                        // Row 1: Custom APU Wattage Slider
                        div {
                            class: "{section_cls(1)}",
                            "data-qam-row": "1",
                            onclick: move |_| state.qam_row.set(1),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Custom APU wattage" }
                                span { class: "tabular", style: "font-size:12.5px;font-weight:700;color:var(--crimson-hover);", "{active_watts}W" }
                            }
                            div { style: "display:flex;align-items:center;gap:8px;",
                                button {
                                    class: "icon-btn",
                                    onclick: move |_| {
                                        let next = active_watts.saturating_sub(1).max(telemetry.min_tdp);
                                        apply_tdp("custom", next);
                                    },
                                    IconMinus { size: 13 }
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
                                button {
                                    class: "icon-btn",
                                    onclick: move |_| {
                                        let next = (active_watts + 1).min(telemetry.max_tdp);
                                        apply_tdp("custom", next);
                                    },
                                    IconPlus { size: 13 }
                                }
                            }
                        }
                    }

                    // Row 2: Refresh Rate
                    div {
                        class: "{section_cls(2)}",
                        "data-qam-row": "2",
                        onclick: move |_| state.qam_row.set(2),
                        div { class: "row-between",
                            span { style: "font-size:13px;font-weight:600;", "Refresh rate" }
                            span { class: "tabular", style: "font-size:12px;color:var(--mute);", "{telemetry.refresh_rate} Hz" }
                        }
                        div { class: "seg-rail cols-2",
                            button {
                                class: if telemetry.refresh_rate <= 65 { "seg-btn active" } else { "seg-btn" },
                                onclick: move |_| {
                                    state.sfx("select");
                                    let hw = state.hw();
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(60)).await;
                                    });
                                    state.telemetry.write().refresh_rate = 60;
                                },
                                "60 Hz"
                            }
                            button {
                                class: if telemetry.refresh_rate > 65 { "seg-btn active-crimson" } else { "seg-btn" },
                                onclick: move |_| {
                                    state.sfx("select");
                                    let hw = state.hw();
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(120)).await;
                                    });
                                    state.telemetry.write().refresh_rate = 120;
                                },
                                "120 Hz"
                            }
                        }
                    }

                    // Row 3: Brightness
                    if telemetry.supports_brightness {
                        div {
                            class: "{section_cls(3)}",
                            "data-qam-row": "3",
                            onclick: move |_| state.qam_row.set(3),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Brightness" }
                                span { class: "tabular", style: "font-size:12px;color:var(--mute);", "{telemetry.brightness}%" }
                            }
                            div { style: "display:flex;align-items:center;gap:8px;",
                                button {
                                    class: "icon-btn",
                                    onclick: move |_| {
                                        let next = telemetry.brightness.saturating_sub(5).max(5);
                                        state.hw().set_brightness(next);
                                        state.telemetry.write().brightness = next;
                                        state.sfx("nav");
                                    },
                                    IconMinus { size: 13 }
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
                                button {
                                    class: "icon-btn",
                                    onclick: move |_| {
                                        let next = (telemetry.brightness + 5).min(100);
                                        state.hw().set_brightness(next);
                                        state.telemetry.write().brightness = next;
                                        state.sfx("nav");
                                    },
                                    IconPlus { size: 13 }
                                }
                            }
                        }
                    }

                    // Row 4: Volume
                    div {
                        class: "{section_cls(4)}",
                        "data-qam-row": "4",
                        onclick: move |_| state.qam_row.set(4),
                        div { class: "row-between",
                            span { style: "font-size:13px;font-weight:600;", "Volume" }
                            span { class: "tabular", style: "font-size:12px;color:var(--mute);", "{telemetry.volume}%" }
                        }
                        div { style: "display:flex;align-items:center;gap:8px;",
                            button {
                                class: "icon-btn",
                                onclick: move |_| {
                                    let next = telemetry.volume.saturating_sub(5);
                                    state.hw().set_volume(next as f32);
                                    state.telemetry.write().volume = next;
                                    state.sfx("nav");
                                },
                                IconMinus { size: 13 }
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
                            button {
                                class: "icon-btn",
                                onclick: move |_| {
                                    let next = (telemetry.volume + 5).min(100);
                                    state.hw().set_volume(next as f32);
                                    state.telemetry.write().volume = next;
                                    state.sfx("nav");
                                },
                                IconPlus { size: 13 }
                            }
                        }
                    }

                    // Row 5: Console Power Strip (2D Left/Right navigable via qam_power_col)
                    div {
                        class: "{section_cls(5)}",
                        "data-qam-row": "5",
                        onclick: move |_| state.qam_row.set(5),
                        div { class: "row-between",
                            span { style: "font-size:13px;font-weight:600;", "Power" }
                            if qam_row == 5 {
                                span { style: "font-size:11px;color:var(--mute);", "Press A to activate" }
                            }
                        }
                        div { class: "seg-rail cols-4",
                            button {
                                class: if qam_row == 5 && power_col == 0 { "seg-btn ctrl-focus" } else { "seg-btn" },
                                onclick: move |_| {
                                    state.sfx("select");
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("sleep")).await;
                                    });
                                },
                                "Sleep"
                            }
                            button {
                                class: if qam_row == 5 && power_col == 1 { "seg-btn ctrl-focus" } else { "seg-btn" },
                                onclick: move |_| {
                                    state.sfx("select");
                                    state.hw().set_fse(false);
                                    if *state.is_fullscreen.read() {
                                        state.toggle_fullscreen();
                                    }
                                    let win = dioxus::desktop::window();
                                    win.set_minimized(true);
                                    state.overlay.set(ActiveOverlay::None);
                                },
                                "Desktop"
                            }
                            button {
                                class: if qam_row == 5 && power_col == 2 { "seg-btn ctrl-focus" } else { "seg-btn" },
                                onclick: move |_| {
                                    state.sfx("select");
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("restart")).await;
                                    });
                                },
                                "Restart"
                            }
                            button {
                                class: if qam_row == 5 && power_col == 3 { "seg-btn ctrl-focus" } else { "seg-btn" },
                                style: "color:#fca5a5;",
                                onclick: move |_| {
                                    state.sfx("select");
                                    spawn(async move {
                                        let _ = tokio::task::spawn_blocking(|| system_power("shutdown")).await;
                                    });
                                },
                                "Shut down"
                            }
                        }
                    }

                    // Row 6: Fullscreen Toggle
                    div {
                        class: "{section_cls(6)}",
                        "data-qam-row": "6",
                        style: "cursor:pointer;",
                        onclick: move |_| {
                            state.qam_row.set(6);
                            state.toggle_fullscreen();
                        },
                        div { class: "row-between",
                            span { style: "display:inline-flex;align-items:center;gap:8px;font-size:13px;font-weight:600;",
                                IconMaximize { size: 14 }
                                if is_fs { "Exit full screen" } else { "Enter full screen" }
                            }
                            span { style: "font-size:11.5px;color:var(--mute);", "F11" }
                        }
                    }
                }

                // Drawer Footer Controller Legend
                div { class: "footer-rail", style: "padding:0 18px;height:36px;",
                    div { class: "hint-group", style: "gap:12px;",
                        span { class: "hint-item", ControllerGlyph { button: "D-Pad" } "Adjust" }
                        span { class: "hint-item", ControllerGlyph { button: "A" } "Select" }
                    }
                    span { class: "hint-item", ControllerGlyph { button: "B" } "Close" }
                }
            }
        }
    }
}
