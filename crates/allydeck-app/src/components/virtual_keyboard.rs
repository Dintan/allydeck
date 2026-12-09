use crate::components::icons::{ControllerGlyph, IconBackspace};
use crate::state::{ActiveOverlay, DeckState};
use dioxus::prelude::*;

pub const KBD_ROWS: &[&[&str]] = &[
    &["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    &["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    &["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    &["Z", "X", "C", "V", "B", "N", "M"],
];

#[component]
pub fn VirtualKeyboard() -> Element {
    let mut state = use_context::<DeckState>();
    let val = state.search_query.read().clone();
    let (cur_r, cur_c) = *state.kbd_pos.read();

    rsx! {
        div {
            class: "overlay-backdrop bottom",
            onclick: move |_| {
                state.sfx("back");
                state.overlay.set(ActiveOverlay::None);
            },
            div {
                class: "kbd-sheet",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "row-between",
                    input {
                        class: "text-input",
                        placeholder: "Type to filter library...",
                        value: "{val}",
                        oninput: move |ev| {
                            state.search_query.set(ev.value());
                            state.focused_index.set(0);
                        }
                    }
                    button {
                        class: "btn-primary btn-sm",
                        onclick: move |_| {
                            state.sfx("select");
                            state.overlay.set(ActiveOverlay::None);
                        },
                        "Done"
                    }
                }

                for (r_idx, row) in KBD_ROWS.iter().enumerate() {
                    div { class: "kbd-row",
                        for (c_idx, key) in row.iter().enumerate() {
                            {
                                let k = key.to_lowercase();
                                let focused = cur_r == r_idx && cur_c == c_idx;
                                rsx! {
                                    button {
                                        key: "{key}",
                                        class: if focused { "kbd-key ctrl-focus" } else { "kbd-key" },
                                        onclick: move |_| {
                                            let mut s = state.search_query.read().clone();
                                            s.push_str(&k);
                                            state.search_query.set(s);
                                            state.focused_index.set(0);
                                            state.sfx("select");
                                        },
                                        "{key}"
                                    }
                                }
                            }
                        }
                    }
                }

                div { class: "kbd-row",
                    button {
                        class: "kbd-key",
                        style: "min-width:128px;display:inline-flex;align-items:center;justify-content:center;gap:6px;",
                        onclick: move |_| {
                            let mut s = state.search_query.read().clone();
                            s.push(' ');
                            state.search_query.set(s);
                            state.sfx("select");
                        },
                        ControllerGlyph { button: "Y" }
                        span { "Space" }
                    }
                    button {
                        class: "kbd-key",
                        style: "min-width:120px;display:inline-flex;align-items:center;justify-content:center;gap:6px;",
                        onclick: move |_| {
                            let mut s = state.search_query.read().clone();
                            s.pop();
                            state.search_query.set(s);
                            state.focused_index.set(0);
                            state.sfx("back");
                        },
                        ControllerGlyph { button: "X" }
                        IconBackspace { size: 14 }
                        span { "Back" }
                    }
                    button {
                        class: "kbd-key",
                        style: "min-width:90px;",
                        onclick: move |_| {
                            state.search_query.set(String::new());
                            state.focused_index.set(0);
                            state.sfx("back");
                        },
                        "Clear"
                    }
                }
            }
        }
    }
}
