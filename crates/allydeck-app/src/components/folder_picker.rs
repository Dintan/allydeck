use crate::components::icons::{
    ControllerGlyph, IconArrowUp, IconChevronRight, IconDrive, IconFolder, IconX,
};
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
    let mut last_action_seq = use_signal(|| state.folder_action.read().0);
    let info = dir_info.read().clone();
    let focused_row = *state.folder_row.read();

    // Handle gamepad A (Open), X (Select), Y (Up), LB/RB (Drive switch)
    {
        let drives_for_nav = drives.clone();
        use_effect(move || {
            let (seq, act) = *state.folder_action.read();
            if seq == 0 || seq == *last_action_seq.read() {
                return;
            }
            last_action_seq.set(seq);
            let cur = dir_info.read().clone();
            match act {
                "open" => {
                    let idx = *state.folder_row.read();
                    if let Some(target) = cur.directories.get(idx).cloned() {
                        state.sfx("nav");
                        state.folder_row.set(0);
                        dir_info.set(list_subdirectories(Some(&target)));
                    }
                }
                "select" => {
                    let chosen = cur.current_path;
                    {
                        let mut s = state.settings.write();
                        if !s.scanner.custom_folders_to_scan.contains(&chosen) {
                            s.scanner.custom_folders_to_scan.push(chosen.clone());
                        }
                    }
                    state.persist_settings();
                    state.sfx("success");
                    state.notify(format!("Added folder {chosen}"));
                    state.overlay.set(ActiveOverlay::Settings);
                }
                "up" => {
                    if let Some(parent) = cur.parent_path {
                        state.sfx("nav");
                        state.folder_row.set(0);
                        dir_info.set(list_subdirectories(Some(&parent)));
                    }
                }
                "prev_drive" | "next_drive" if !drives_for_nav.is_empty() => {
                    let cur_pos = drives_for_nav
                        .iter()
                        .position(|d| cur.current_path.to_uppercase().starts_with(&d.root.to_uppercase()))
                        .unwrap_or(0);
                    let next_pos = if act == "next_drive" {
                        (cur_pos + 1) % drives_for_nav.len()
                    } else if cur_pos == 0 {
                        drives_for_nav.len() - 1
                    } else {
                        cur_pos - 1
                    };
                    let root = drives_for_nav[next_pos].root.clone();
                    state.sfx("nav");
                    state.folder_row.set(0);
                    dir_info.set(list_subdirectories(Some(&root)));
                }
                _ => {}
            }
        });
    }

    // Auto-scroll focused directory row into view
    use_effect(move || {
        let row = *state.folder_row.read();
        let js = format!(
            "document.querySelector('[data-folder-row=\"{row}\"]')?.scrollIntoView({{block:'nearest',behavior:'smooth'}});"
        );
        let _ = document::eval(&js);
    });

    rsx! {
        div {
            class: "overlay-backdrop center",
            onclick: move |_| {
                state.sfx("back");
                state.overlay.set(ActiveOverlay::Settings);
            },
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
                        onclick: move |_| {
                            state.sfx("back");
                            state.overlay.set(ActiveOverlay::Settings);
                        },
                        IconX { size: 15 }
                    }
                }

                div { style: "padding:10px 20px;display:flex;gap:6px;flex-wrap:wrap;align-items:center;border-bottom:1px solid var(--hairline);",
                    for d in drives {
                        {
                            let r = d.root.clone();
                            let r_click = r.clone();
                            rsx! {
                                button {
                                    key: "{r}",
                                    class: "rail-btn",
                                    onclick: move |_| {
                                        state.sfx("nav");
                                        state.folder_row.set(0);
                                        dir_info.set(list_subdirectories(Some(&r_click)));
                                    },
                                    IconDrive { size: 13 }
                                    span { "Drive {r}" }
                                }
                            }
                        }
                    }
                    if let Some(parent) = info.parent_path.clone() {
                        button {
                            class: "rail-btn",
                            onclick: move |_| {
                                state.sfx("nav");
                                state.folder_row.set(0);
                                dir_info.set(list_subdirectories(Some(&parent)));
                            },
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
                            state.sfx("success");
                            state.notify(format!("Added folder {chosen}"));
                            state.overlay.set(ActiveOverlay::Settings);
                        },
                        "Select this folder"
                    }
                }

                div { class: "panel-body",
                    if info.directories.is_empty() {
                        div { style: "text-align:center;padding:24px;color:var(--mute);font-size:13px;",
                            "No subfolders here. Select this folder to add this path."
                        }
                    } else {
                        for (idx, dir) in info.directories.iter().enumerate() {
                            {
                                let d = dir.clone();
                                let name = std::path::Path::new(dir)
                                    .file_name()
                                    .and_then(|s| s.to_str())
                                    .unwrap_or(dir)
                                    .to_string();
                                let focused = focused_row == idx;
                                rsx! {
                                    div {
                                        key: "{dir}",
                                        class: if focused { "row-item ctrl-focus" } else { "row-item" },
                                        "data-folder-row": "{idx}",
                                        onclick: move |_| {
                                            state.sfx("nav");
                                            state.folder_row.set(0);
                                            dir_info.set(list_subdirectories(Some(&d)));
                                        },
                                        span { style: "font-size:13px;display:inline-flex;align-items:center;gap:8px;",
                                            span { style: "color:var(--crimson-hover);display:inline-flex;", IconFolder { size: 15 } }
                                            "{name}"
                                        }
                                        span { style: "color:var(--mute);display:inline-flex;", IconChevronRight { size: 15 } }
                                    }
                                }
                            }
                        }
                    }
                }

                div { class: "footer-rail", style: "padding:0 18px;height:36px;",
                    div { class: "hint-group", style: "gap:12px;",
                        span { class: "hint-item", ControllerGlyph { button: "A" } "Open" }
                        span { class: "hint-item", ControllerGlyph { button: "X" } "Select folder" }
                        span { class: "hint-item", ControllerGlyph { button: "Y" } "Up" }
                    }
                    span { class: "hint-item", ControllerGlyph { button: "B" } "Back" }
                }
            }
        }
    }
}
