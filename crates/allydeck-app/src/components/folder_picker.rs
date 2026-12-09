use crate::components::icons::{IconArrowUp, IconChevronRight, IconDrive, IconFolder, IconX};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::directory::list_subdirectories;
use dioxus::prelude::*;

#[component]
pub fn FolderPickerModal() -> Element {
    let mut state = use_context::<DeckState>();
    let drives = state.drives.read().clone();
    let initial_root = drives
        .iter()
        .find(|d| !d.drive_letter.eq_ignore_ascii_case("C"))
        .or_else(|| drives.first())
        .map(|d| d.root.clone())
        .unwrap_or_else(|| "C:\\".to_string());

    let mut dir_info = use_signal(|| list_subdirectories(Some(&initial_root)));
    let info = dir_info.read().clone();

    rsx! {
        div {
            class: "overlay-backdrop center",
            onclick: move |_| state.overlay.set(ActiveOverlay::Settings),
            div {
                class: "modal-sheet",
                style: "width:680px;max-height:78vh;",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { class: "panel-title", "Select game or ROM folder" }
                        div { class: "panel-sub", "{info.current_path}" }
                    }
                    button {
                        class: "icon-btn",
                        onclick: move |_| state.overlay.set(ActiveOverlay::Settings),
                        IconX { size: 15 }
                    }
                }

                div { style: "padding:10px 20px;display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid var(--hairline);",
                    for d in drives {
                        {
                            let r = d.root.clone();
                            let r_click = r.clone();
                            rsx! {
                                button {
                                    key: "{r}",
                                    class: "pill-btn",
                                    onclick: move |_| dir_info.set(list_subdirectories(Some(&r_click))),
                                    IconDrive { size: 13 }
                                    span { "Drive {r}" }
                                }
                            }
                        }
                    }
                    if let Some(parent) = info.parent_path.clone() {
                        button {
                            class: "pill-btn",
                            onclick: move |_| dir_info.set(list_subdirectories(Some(&parent))),
                            IconArrowUp { size: 13 }
                            span { "Up" }
                        }
                    }
                    button {
                        class: "btn-primary btn-sm",
                        style: "margin-left:auto;",
                        onclick: move |_| {
                            let chosen = dir_info.read().current_path.clone();
                            {
                                let mut s = state.settings.write();
                                if !s.scanner.custom_folders_to_scan.contains(&chosen) {
                                    s.scanner.custom_folders_to_scan.push(chosen.clone());
                                }
                            }
                            state.persist_settings();
                            state.notify(format!("Added folder {chosen}"));
                            state.overlay.set(ActiveOverlay::Settings);
                        },
                        "Select this folder"
                    }
                }

                div { class: "panel-body",
                    if info.directories.is_empty() {
                        div { style: "text-align:center;padding:24px;color:var(--muted);font-size:13px;",
                            "No subfolders here. Select this folder to add this path."
                        }
                    } else {
                        for dir in info.directories {
                            {
                                let d = dir.clone();
                                let name = std::path::Path::new(&dir)
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or(&dir)
                                    .to_string();
                                rsx! {
                                    div {
                                        key: "{dir}",
                                        class: "row-between",
                                        style: "padding:10px 12px;border-radius:8px;background:rgba(0,0,0,0.28);border:1px solid var(--hairline);cursor:pointer;",
                                        onclick: move |_| dir_info.set(list_subdirectories(Some(&d))),
                                        span { style: "font-size:13px;display:inline-flex;align-items:center;gap:8px;",
                                            span { style: "color:var(--cobalt);display:inline-flex;", IconFolder { size: 15 } }
                                            "{name}"
                                        }
                                        span { style: "color:var(--muted);display:inline-flex;", IconChevronRight { size: 15 } }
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
