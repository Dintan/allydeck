use crate::state::{ActiveOverlay, DeckState};
use dioxus::prelude::*;

const ROWS: &[&[&str]] = &[
    &["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"],
    &["Q", "W", "E", "R", "T", "Y", "U", "I", "O", "P"],
    &["A", "S", "D", "F", "G", "H", "J", "K", "L"],
    &["Z", "X", "C", "V", "B", "N", "M"],
];

#[component]
pub fn VirtualKeyboard() -> Element {
    let mut state = use_context::<DeckState>();
    let val = state.search_query.read().clone();

    rsx! {
        div {
            class: "overlay-backdrop bottom",
            onclick: move |_| state.overlay.set(ActiveOverlay::None),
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
                        onclick: move |_| state.overlay.set(ActiveOverlay::None),
                        "Done"
                    }
                }

                for row in ROWS {
                    div { class: "kbd-row",
                        for key in *row {
                            {
                                let k = key.to_lowercase();
                                rsx! {
                                    button {
                                        key: "{key}",
                                        class: "kbd-key",
                                        onclick: move |_| {
                                            let mut s = state.search_query.read().clone();
                                            s.push_str(&k);
                                            state.search_query.set(s);
                                            state.focused_index.set(0);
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
                        style: "min-width:120px;",
                        onclick: move |_| {
                            let mut s = state.search_query.read().clone();
                            s.push(' ');
                            state.search_query.set(s);
                        },
                        "Space"
                    }
                    button {
                        class: "kbd-key",
                        style: "min-width:100px;",
                        onclick: move |_| {
                            let mut s = state.search_query.read().clone();
                            s.pop();
                            state.search_query.set(s);
                            state.focused_index.set(0);
                        },
                        "⌫ Back"
                    }
                    button {
                        class: "kbd-key",
                        style: "min-width:90px;",
                        onclick: move |_| {
                            state.search_query.set(String::new());
                            state.focused_index.set(0);
                        },
                        "Clear"
                    }
                }
            }
        }
    }
}
