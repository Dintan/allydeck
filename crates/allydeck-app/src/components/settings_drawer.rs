use crate::components::game_dock::trigger_library_scan;
use crate::components::icons::{
    ControllerGlyph, IconCheck, IconDrive, IconMaximize, IconMinus, IconPlus, IconX,
};
use crate::state::{ActiveOverlay, DeckState, APP_VERSION};
use allydeck_core::hardware::dialogs::{pick_executable, pick_folder};
use allydeck_core::hardware::fse::manage_fse_home;
use allydeck_core::hardware::ubisoft::save_ubisoft_password;
use allydeck_core::storage::{create_manual_game, save_games};
use dioxus::prelude::*;

const KNOWN_EXTENSIONS: [&str; 8] = [".exe", ".iso", ".chd", ".nsp", ".xci", ".bin", ".zip", ".rvz"];

#[component]
pub fn SettingsDrawer() -> Element {
    let mut state = use_context::<DeckState>();
    let mut ubi_pwd = use_signal(String::new);
    let mut fse_busy = use_signal(|| false);
    let mut fse_msg = use_signal(|| Option::<String>::None);

    let settings = state.settings.read().clone();
    let telemetry = state.telemetry.read().clone();
    let drives = state.drives.read().clone();
    let is_scanning = *state.is_scanning.read();
    let scan_status = state.scan_status.read().clone();
    let is_fs = *state.is_fullscreen.read();
    let hidden_count = state.games.read().iter().filter(|g| g.is_hidden).count();

    let cur_tab = state.settings_tab.read().clone();
    let cur_row = *state.settings_row.read();

    // Auto-scroll focused settings row into view on controller navigation
    use_effect(move || {
        let row = *state.settings_row.read();
        let _tab = state.settings_tab.read().clone();
        let js = format!(
            "document.querySelector('[data-settings-row=\"{row}\"]')?.scrollIntoView({{block:'nearest',behavior:'smooth'}});"
        );
        let _ = document::eval(&js);
    });

    let sec_cls = |idx: usize| -> &'static str {
        if cur_row == idx {
            "console-section ctrl-focus"
        } else {
            "console-section"
        }
    };

    let row_cls = |idx: usize| -> &'static str {
        if cur_row == idx {
            "row-item ctrl-focus"
        } else {
            "row-item"
        }
    };

    rsx! {
        div {
            class: "overlay-backdrop left",
            onclick: move |_| {
                state.sfx("back");
                state.overlay.set(ActiveOverlay::None);
            },
            div {
                class: "drawer-panel left",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { style: "display:flex;align-items:center;gap:8px;",
                            span { class: "panel-title", "System settings" }
                            span { class: "brand-pill tabular", "v{APP_VERSION}" }
                        }
                        div { class: "panel-sub", "Display, storage, stores, FSE, metadata & audio" }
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

                // 3x2 Category Matrix (DESIGN.md Section 5)
                div { style: "padding:12px 20px 0;flex-shrink:0;",
                    div { class: "seg-rail cols-3",
                        for (id, label) in [
                            ("display", "Display"),
                            ("storage", "Storage"),
                            ("stores", "Stores"),
                            ("system", "System"),
                            ("metadata", "Metadata"),
                            ("audio", "Audio"),
                        ] {
                            {
                                let tid = id.to_string();
                                let active = cur_tab == id;
                                rsx! {
                                    button {
                                        key: "{id}",
                                        class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                        onclick: move |_| {
                                            state.sfx("nav");
                                            state.settings_tab.set(tid.clone());
                                            state.settings_row.set(0);
                                        },
                                        "{label}"
                                    }
                                }
                            }
                        }
                    }
                }

                div { class: "panel-body",
                    // ── TAB 1: DISPLAY ────────────────────────────────────────
                    if cur_tab == "display" {
                        div {
                            class: "{sec_cls(0)}",
                            "data-settings-row": "0",
                            onclick: move |_| state.settings_row.set(0),
                            span { style: "font-size:13px;font-weight:600;", "Library layout" }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.mode == "carousel" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.mode = "carousel".to_string();
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Carousel"
                                }
                                button {
                                    class: if settings.layout.mode == "grid" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.mode = "grid".to_string();
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Grid"
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(1)}",
                            "data-settings-row": "1",
                            onclick: move |_| state.settings_row.set(1),
                            span { style: "font-size:13px;font-weight:600;", "Card shape" }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.card_shape == "vertical" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.card_shape = "vertical".to_string();
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Vertical poster"
                                }
                                button {
                                    class: if settings.layout.card_shape == "square" { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.card_shape = "square".to_string();
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Square tile"
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(2)}",
                            "data-settings-row": "2",
                            onclick: move |_| state.settings_row.set(2),
                            span { style: "font-size:13px;font-weight:600;", "Card size" }
                            div { class: "seg-rail cols-3",
                                for sz in ["S", "M", "L"] {
                                    {
                                        let s = sz.to_string();
                                        let active = settings.layout.card_size == sz;
                                        rsx! {
                                            button {
                                                key: "{sz}",
                                                class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                                onclick: move |_| {
                                                    state.settings.write().layout.card_size = s.clone();
                                                    state.persist_settings();
                                                    state.sfx("select");
                                                },
                                                "{sz}"
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Row 3: Grid Columns (Auto / Manual 3-10)
                        div {
                            class: "{sec_cls(3)}",
                            "data-settings-row": "3",
                            onclick: move |_| state.settings_row.set(3),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Grid columns" }
                                span { class: "tabular", style: "font-size:12px;color:var(--mute);",
                                    if settings.layout.columns_auto {
                                        "Auto ({state.grid_columns()})"
                                    } else {
                                        "{settings.layout.manual_columns} columns"
                                    }
                                }
                            }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.columns_auto { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.columns_auto = true;
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Auto"
                                }
                                button {
                                    class: if !settings.layout.columns_auto { "seg-btn active-crimson" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.columns_auto = false;
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    "Manual"
                                }
                            }
                            if !settings.layout.columns_auto {
                                div { class: "row-between", style: "margin-top:2px;",
                                    button {
                                        class: "icon-btn",
                                        onclick: move |_| {
                                            let cur = state.settings.read().layout.manual_columns;
                                            state.settings.write().layout.manual_columns = cur.saturating_sub(1).max(3);
                                            state.persist_settings();
                                            state.sfx("nav");
                                        },
                                        IconMinus { size: 13 }
                                    }
                                    span { class: "tabular", style: "font-size:14px;font-weight:700;",
                                        "{settings.layout.manual_columns} per row"
                                    }
                                    button {
                                        class: "icon-btn",
                                        onclick: move |_| {
                                            let cur = state.settings.read().layout.manual_columns;
                                            state.settings.write().layout.manual_columns = (cur + 1).min(10);
                                            state.persist_settings();
                                            state.sfx("nav");
                                        },
                                        IconPlus { size: 13 }
                                    }
                                }
                            }
                        }

                        // Row 4: Hero Banner
                        div {
                            class: "{sec_cls(4)}",
                            "data-settings-row": "4",
                            onclick: move |_| state.settings_row.set(4),
                            span { style: "font-size:13px;font-weight:600;", "Hero banner" }
                            div { class: "seg-rail cols-3",
                                for (m, lbl) in [("on", "Full"), ("compact", "Compact"), ("off", "Off")] {
                                    {
                                        let mode = m.to_string();
                                        let active = settings.layout.hero_mode == m;
                                        rsx! {
                                            button {
                                                key: "{m}",
                                                class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                                onclick: move |_| {
                                                    state.settings.write().layout.hero_mode = mode.clone();
                                                    state.persist_settings();
                                                    state.sfx("select");
                                                },
                                                "{lbl}"
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Row 5: Header & Footer Bar Visibility
                        div {
                            class: "{sec_cls(5)}",
                            "data-settings-row": "5",
                            onclick: move |_| state.settings_row.set(5),
                            span { style: "font-size:13px;font-weight:600;", "Interface bars" }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.show_header { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        let cur = state.settings.read().layout.show_header;
                                        state.settings.write().layout.show_header = !cur;
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    if settings.layout.show_header { "Header: On" } else { "Header: Off" }
                                }
                                button {
                                    class: if settings.layout.show_footer { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        let cur = state.settings.read().layout.show_footer;
                                        state.settings.write().layout.show_footer = !cur;
                                        state.persist_settings();
                                        state.sfx("select");
                                    },
                                    if settings.layout.show_footer { "Footer: On" } else { "Footer: Off" }
                                }
                            }
                        }
                    }

                    // ── TAB 2: STORAGE ────────────────────────────────────────
                    if cur_tab == "storage" {
                        div {
                            class: "{sec_cls(0)}",
                            "data-settings-row": "0",
                            onclick: move |_| state.settings_row.set(0),
                            div { class: "row-between",
                                div {
                                    div { style: "font-size:13px;font-weight:600;", "Library scanner" }
                                    div { style: "font-size:12px;color:var(--mute);",
                                        if scan_status.is_empty() {
                                            "Scan all mounted drives and stores"
                                        } else {
                                            "{scan_status}"
                                        }
                                    }
                                }
                                button {
                                    class: "btn-primary btn-sm",
                                    disabled: is_scanning,
                                    onclick: move |_| {
                                        state.sfx("select");
                                        trigger_library_scan(state);
                                    },
                                    if is_scanning { "Scanning..." } else { "Scan now" }
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(1)}",
                            "data-settings-row": "1",
                            onclick: move |_| state.settings_row.set(1),
                            span { style: "font-size:13px;font-weight:600;", "Mounted drives" }
                            for d in drives {
                                {
                                    let root = d.root.clone();
                                    let root_click = d.root.clone();
                                    let selected = settings.scanner.drives_to_scan.contains(&root);
                                    let free_str = d.free_gb.map(|g| format!("{g} GB free")).unwrap_or_default();
                                    rsx! {
                                        div {
                                            key: "{root}",
                                            class: "row-item",
                                            onclick: move |_| {
                                                {
                                                    let mut s = state.settings.write();
                                                    if let Some(pos) = s.scanner.drives_to_scan.iter().position(|x| x == &root_click) {
                                                        s.scanner.drives_to_scan.remove(pos);
                                                    } else {
                                                        s.scanner.drives_to_scan.push(root_click.clone());
                                                    }
                                                }
                                                state.persist_settings();
                                                state.sfx("select");
                                            },
                                            div { style: "display:flex;align-items:center;gap:8px;",
                                                span { style: "color:var(--mute);display:inline-flex;", IconDrive { size: 14 } }
                                                span { class: "tabular", style: "font-weight:600;font-size:13px;", "Drive {root}" }
                                                span { class: "tabular", style: "font-size:11.5px;color:var(--mute);", "{free_str}" }
                                            }
                                            span { style: if selected { "color:var(--emerald);font-weight:700;display:inline-flex;align-items:center;gap:4px;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                                if selected {
                                                    IconCheck { size: 13 }
                                                    "Scan"
                                                } else {
                                                    "Off"
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(2)}",
                            "data-settings-row": "2",
                            onclick: move |_| state.settings_row.set(2),
                            span { style: "font-size:13px;font-weight:600;", "Custom game & ROM folders" }
                            div { style: "display:flex;gap:8px;",
                                button {
                                    class: "btn-secondary btn-sm",
                                    style: "flex:1;",
                                    onclick: move |_| {
                                        state.sfx("drawer");
                                        state.folder_row.set(0);
                                        state.overlay.set(ActiveOverlay::FolderPicker);
                                    },
                                    "In-app picker"
                                }
                                button {
                                    class: "btn-secondary btn-sm",
                                    style: "flex:1;",
                                    onclick: move |_| {
                                        state.sfx("select");
                                        let hwnd = *state.main_hwnd.read();
                                        let mut st = state;
                                        spawn(async move {
                                            let picked = tokio::task::spawn_blocking(move || pick_folder(hwnd))
                                                .await
                                                .ok()
                                                .flatten();
                                            if let Some(path) = picked {
                                                {
                                                    let mut s = st.settings.write();
                                                    if !s.scanner.custom_folders_to_scan.contains(&path) {
                                                        s.scanner.custom_folders_to_scan.push(path.clone());
                                                    }
                                                }
                                                st.persist_settings();
                                                st.sfx("success");
                                                st.notify(format!("Added folder {path}"));
                                            }
                                        });
                                    },
                                    "System dialog"
                                }
                            }
                            for folder in settings.scanner.custom_folders_to_scan.clone() {
                                {
                                    let f_rem = folder.clone();
                                    rsx! {
                                        div {
                                            key: "{folder}",
                                            class: "row-between",
                                            style: "padding:7px 10px;border-radius:8px;background:rgba(0,0,0,0.34);border:1px solid var(--hairline);font-size:12px;",
                                            span { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", "{folder}" }
                                            button {
                                                class: "icon-btn",
                                                style: "width:26px;height:26px;",
                                                onclick: move |_| {
                                                    state.settings.write().scanner.custom_folders_to_scan.retain(|x| x != &f_rem);
                                                    state.persist_settings();
                                                    state.sfx("back");
                                                },
                                                IconX { size: 13 }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Row 3: File Extensions Filter Chips
                        div {
                            class: "{sec_cls(3)}",
                            "data-settings-row": "3",
                            onclick: move |_| state.settings_row.set(3),
                            span { style: "font-size:13px;font-weight:600;", "ROM & executable extensions" }
                            div { style: "display:flex;flex-wrap:wrap;gap:6px;",
                                for ext in KNOWN_EXTENSIONS {
                                    {
                                        let ext_s = ext.to_string();
                                        let enabled = settings.scanner.custom_extensions.iter().any(|e| e.eq_ignore_ascii_case(ext));
                                        rsx! {
                                            button {
                                                key: "{ext}",
                                                class: if enabled { "seg-btn active-crimson" } else { "seg-btn" },
                                                style: "padding:5px 10px;border:1px solid var(--hairline-strong);",
                                                onclick: move |_| {
                                                    {
                                                        let mut s = state.settings.write();
                                                        if let Some(pos) = s.scanner.custom_extensions.iter().position(|x| x.eq_ignore_ascii_case(&ext_s)) {
                                                            s.scanner.custom_extensions.remove(pos);
                                                        } else {
                                                            s.scanner.custom_extensions.push(ext_s.clone());
                                                        }
                                                    }
                                                    state.persist_settings();
                                                    state.sfx("select");
                                                },
                                                "{ext}"
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Row 4: Import Standalone Executable
                        div {
                            class: "{sec_cls(4)}",
                            "data-settings-row": "4",
                            onclick: move |_| state.settings_row.set(4),
                            button {
                                class: "btn-secondary btn-sm",
                                style: "width:100%;",
                                onclick: move |_| {
                                    state.sfx("select");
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
                                            {
                                                let mut list = st.games.write();
                                                list.push(g);
                                                save_games(&list);
                                            }
                                            st.detail_game_id.set(Some(gid));
                                            st.detail_tab.set("overview".to_string());
                                            st.overlay.set(ActiveOverlay::Details);
                                            st.sfx("success");
                                            st.notify(format!("Added {title}"));
                                        }
                                    });
                                },
                                IconPlus { size: 13 }
                                span { "Import standalone executable" }
                            }
                        }
                    }

                    // ── TAB 3: STORES & UBISOFT VAULT ─────────────────────────
                    if cur_tab == "stores" {
                        for (idx, (key, label, enabled)) in [
                            ("steam", "Steam", settings.scanner.steam_enabled),
                            ("epic", "Epic Games", settings.scanner.epic_enabled),
                            ("gog", "GOG Galaxy", settings.scanner.gog_enabled),
                            ("xbox", "Xbox / Game Pass", settings.scanner.xbox_enabled),
                        ].into_iter().enumerate() {
                            {
                                let k = key;
                                rsx! {
                                    div {
                                        key: "{key}",
                                        class: "{row_cls(idx)}",
                                        "data-settings-row": "{idx}",
                                        onclick: move |_| {
                                            state.settings_row.set(idx);
                                            {
                                                let mut s = state.settings.write();
                                                match k {
                                                    "steam" => s.scanner.steam_enabled = !s.scanner.steam_enabled,
                                                    "epic" => s.scanner.epic_enabled = !s.scanner.epic_enabled,
                                                    "gog" => s.scanner.gog_enabled = !s.scanner.gog_enabled,
                                                    "xbox" => s.scanner.xbox_enabled = !s.scanner.xbox_enabled,
                                                    _ => {}
                                                }
                                            }
                                            state.persist_settings();
                                            state.sfx("select");
                                        },
                                        span { style: "font-size:13px;font-weight:500;", "{label}" }
                                        span { style: if enabled { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                            if enabled { "Enabled" } else { "Disabled" }
                                        }
                                    }
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(4)}",
                            "data-settings-row": "4",
                            onclick: move |_| state.settings_row.set(4),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Ubisoft Connect auto-login vault" }
                                if telemetry.ubisoft_vault_configured {
                                    span { style: "font-size:11.5px;color:var(--emerald);font-weight:600;", "DPAPI Encrypted" }
                                }
                            }
                            p { style: "font-size:12px;color:var(--mute);line-height:1.45;",
                                "Encrypted per-user via Windows DPAPI. Automatically fills legacy Ubisoft Connect password popups when launching games."
                            }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "Ubisoft Connect password",
                                value: "{ubi_pwd}",
                                oninput: move |ev| ubi_pwd.set(ev.value()),
                            }
                            div { style: "display:flex;gap:8px;",
                                button {
                                    class: "btn-primary btn-sm",
                                    style: "flex:1;",
                                    onclick: move |_| {
                                        let p = ubi_pwd.read().clone();
                                        if save_ubisoft_password(&p) {
                                            ubi_pwd.set(String::new());
                                            state.telemetry.write().ubisoft_vault_configured = !p.trim().is_empty();
                                            state.sfx("success");
                                            state.notify(if p.trim().is_empty() { "Ubisoft vault cleared" } else { "Ubisoft password encrypted with DPAPI" });
                                        }
                                    },
                                    "Save vault"
                                }
                                if telemetry.ubisoft_vault_configured {
                                    button {
                                        class: "btn-danger btn-sm",
                                        onclick: move |_| {
                                            if save_ubisoft_password("") {
                                                ubi_pwd.set(String::new());
                                                state.telemetry.write().ubisoft_vault_configured = false;
                                                state.sfx("back");
                                                state.notify("Ubisoft vault cleared");
                                            }
                                        },
                                        "Clear"
                                    }
                                }
                            }
                        }
                    }

                    // ── TAB 4: SYSTEM / WINDOWS 11 FSE ────────────────────────
                    if cur_tab == "system" {
                        // Row 0: Register FSE Home Shell
                        div {
                            class: "{sec_cls(0)}",
                            "data-settings-row": "0",
                            onclick: move |_| state.settings_row.set(0),
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Windows 11 FSE Home Shell" }
                                span { style: if telemetry.fse_home_registered { "font-size:11.5px;color:var(--emerald);font-weight:700;" } else { "font-size:11.5px;color:var(--mute);" },
                                    if telemetry.fse_home_registered { "Registered" } else { "Not registered" }
                                }
                            }
                            p { style: "font-size:12px;color:var(--mute);line-height:1.45;",
                                "Registers AllyDeck as a native Windows 11 Gaming Full Screen Experience Home Shell alongside Xbox."
                            }
                            button {
                                class: "btn-primary btn-sm",
                                disabled: *fse_busy.read(),
                                onclick: move |_| {
                                    state.sfx("select");
                                    fse_busy.set(true);
                                    let mut st = state;
                                    spawn(async move {
                                        let dir = std::env::current_exe()
                                            .ok()
                                            .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
                                            .unwrap_or_else(|| ".".to_string());
                                        let res = tokio::task::spawn_blocking(move || manage_fse_home("register", &dir))
                                            .await
                                            .unwrap_or_else(|_| serde_json::json!({ "success": false, "error": "Failed" }));
                                        let ok = res.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
                                        let msg = if ok {
                                            "Registered as Windows 11 FSE Home Shell".to_string()
                                        } else {
                                            res.get("error").and_then(|v| v.as_str()).unwrap_or("Registration failed").to_string()
                                        };
                                        fse_msg.set(Some(msg.clone()));
                                        st.notify(msg);
                                        fse_busy.set(false);
                                    });
                                },
                                "Register FSE Home Shell"
                            }
                            if let Some(ref m) = *fse_msg.read() {
                                div { style: "font-size:12px;color:var(--body);", "{m}" }
                            }
                        }

                        // Row 1: Toggle Windows 11 FSE Active Mode
                        div {
                            class: "{row_cls(1)}",
                            "data-settings-row": "1",
                            onclick: move |_| {
                                state.settings_row.set(1);
                                let next = !state.telemetry.read().fse_active;
                                state.hw().set_fse(next);
                                state.telemetry.write().fse_active = next;
                                state.sfx("select");
                                state.notify(if next { "Windows 11 FSE active" } else { "Exited Windows 11 FSE" });
                            },
                            div {
                                div { style: "font-size:13px;font-weight:600;", "Windows 11 FSE Mode" }
                                div { style: "font-size:11.5px;color:var(--mute);", "Toggle native Gaming Full Screen Experience" }
                            }
                            span { style: if telemetry.fse_active { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                if telemetry.fse_active { "Active" } else { "Off" }
                            }
                        }

                        // Row 2: Minimize launcher when game starts
                        div {
                            class: "{row_cls(2)}",
                            "data-settings-row": "2",
                            onclick: move |_| {
                                state.settings_row.set(2);
                                let cur = state.settings.read().fse.suspend_launcher_on_game;
                                state.settings.write().fse.suspend_launcher_on_game = !cur;
                                state.persist_settings();
                                state.sfx("select");
                            },
                            span { style: "font-size:12.5px;", "Minimize launcher when game starts" }
                            span { style: if settings.fse.suspend_launcher_on_game { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                if settings.fse.suspend_launcher_on_game { "On" } else { "Off" }
                            }
                        }

                        // Row 3: Restore AllyDeck when game exits
                        div {
                            class: "{row_cls(3)}",
                            "data-settings-row": "3",
                            onclick: move |_| {
                                state.settings_row.set(3);
                                let cur = state.settings.read().fse.restore_on_exit;
                                state.settings.write().fse.restore_on_exit = !cur;
                                state.persist_settings();
                                state.sfx("select");
                            },
                            span { style: "font-size:12.5px;", "Restore AllyDeck when game exits" }
                            span { style: if settings.fse.restore_on_exit { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                if settings.fse.restore_on_exit { "On" } else { "Off" }
                            }
                        }

                        // Row 4: Fullscreen Mode
                        div {
                            class: "{row_cls(4)}",
                            "data-settings-row": "4",
                            onclick: move |_| {
                                state.settings_row.set(4);
                                state.toggle_fullscreen();
                            },
                            span { style: "display:inline-flex;align-items:center;gap:8px;font-size:12.5px;font-weight:500;",
                                IconMaximize { size: 14 }
                                "Borderless full screen"
                            }
                            span { style: if is_fs { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                if is_fs { "On" } else { "Windowed" }
                            }
                        }

                        // Row 5: Unregister FSE Home Shell
                        div {
                            class: "{sec_cls(5)}",
                            "data-settings-row": "5",
                            onclick: move |_| state.settings_row.set(5),
                            button {
                                class: "btn-danger btn-sm",
                                style: "width:100%;",
                                disabled: *fse_busy.read(),
                                onclick: move |_| {
                                    state.sfx("back");
                                    fse_busy.set(true);
                                    let mut st = state;
                                    spawn(async move {
                                        let dir = std::env::current_exe()
                                            .ok()
                                            .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
                                            .unwrap_or_else(|| ".".to_string());
                                        let res = tokio::task::spawn_blocking(move || manage_fse_home("unregister", &dir))
                                            .await
                                            .unwrap_or_else(|_| serde_json::json!({ "success": false }));
                                        let ok = res.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
                                        let msg = if ok {
                                            "Restored default Windows FSE Home Shell".to_string()
                                        } else {
                                            "Unregister completed".to_string()
                                        };
                                        fse_msg.set(Some(msg.clone()));
                                        st.notify(msg);
                                        fse_busy.set(false);
                                    });
                                },
                                "Unregister / Restore default Windows Home"
                            }
                        }
                    }

                    // ── TAB 5: METADATA PROVIDERS ─────────────────────────────
                    if cur_tab == "metadata" {
                        div {
                            class: "{sec_cls(0)}",
                            "data-settings-row": "0",
                            onclick: move |_| state.settings_row.set(0),
                            span { style: "font-size:13px;font-weight:600;", "SteamGridDB API key" }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "Optional SteamGridDB API key",
                                value: "{settings.metadata.steam_grid_db_api_key}",
                                oninput: move |ev| {
                                    state.settings.write().metadata.steam_grid_db_api_key = ev.value();
                                    state.persist_settings();
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(1)}",
                            "data-settings-row": "1",
                            onclick: move |_| state.settings_row.set(1),
                            span { style: "font-size:13px;font-weight:600;", "RAWG API key" }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "Optional RAWG API key",
                                value: "{settings.metadata.rawg_api_key}",
                                oninput: move |ev| {
                                    state.settings.write().metadata.rawg_api_key = ev.value();
                                    state.persist_settings();
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(2)}",
                            "data-settings-row": "2",
                            onclick: move |_| state.settings_row.set(2),
                            span { style: "font-size:13px;font-weight:600;", "IGDB (Twitch) credentials" }
                            input {
                                class: "text-input",
                                placeholder: "IGDB Client ID",
                                value: "{settings.metadata.igdb_client_id}",
                                oninput: move |ev| {
                                    state.settings.write().metadata.igdb_client_id = ev.value();
                                    state.persist_settings();
                                }
                            }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "IGDB Client Secret",
                                value: "{settings.metadata.igdb_client_secret}",
                                oninput: move |ev| {
                                    state.settings.write().metadata.igdb_client_secret = ev.value();
                                    state.persist_settings();
                                }
                            }
                        }

                        div {
                            class: "{sec_cls(3)}",
                            "data-settings-row": "3",
                            onclick: move |_| state.settings_row.set(3),
                            span { style: "font-size:13px;font-weight:600;", "TheGamesDB API key" }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "Optional TheGamesDB key",
                                value: "{settings.metadata.the_games_db_key}",
                                oninput: move |ev| {
                                    state.settings.write().metadata.the_games_db_key = ev.value();
                                    state.persist_settings();
                                }
                            }
                            p { style: "font-size:12px;color:var(--mute);line-height:1.45;",
                                "Steam, GOG, Epic Games Store, and HowLongToBeat artwork and metadata fetch automatically with zero API keys required."
                            }
                        }
                    }

                    // ── TAB 6: AUDIO & LIBRARY MAINTENANCE ────────────────────
                    if cur_tab == "audio" {
                        div {
                            class: "{row_cls(0)}",
                            "data-settings-row": "0",
                            onclick: move |_| {
                                state.settings_row.set(0);
                                let next = !state.settings.read().sound_enabled;
                                state.settings.write().sound_enabled = next;
                                state.persist_settings();
                                if next {
                                    state.sfx("success");
                                }
                            },
                            div {
                                div { style: "font-size:13px;font-weight:600;", "Interface audio" }
                                div { style: "font-size:11.5px;color:var(--mute);", "Subtle console navigation chimes" }
                            }
                            span { style: if settings.sound_enabled { "color:var(--emerald);font-weight:700;font-size:12px;" } else { "color:var(--mute);font-size:12px;" },
                                if settings.sound_enabled { "On" } else { "Off" }
                            }
                        }

                        div {
                            class: "{sec_cls(1)}",
                            "data-settings-row": "1",
                            onclick: move |_| state.settings_row.set(1),
                            div { class: "row-between",
                                div {
                                    div { style: "font-size:13px;font-weight:600;", "Hidden games" }
                                    div { class: "tabular", style: "font-size:12px;color:var(--mute);",
                                        "{hidden_count} hidden from library"
                                    }
                                }
                                button {
                                    class: "btn-secondary btn-sm",
                                    disabled: hidden_count == 0,
                                    onclick: move |_| {
                                        let restored = state.restore_hidden_games();
                                        state.sfx("success");
                                        state.notify(format!("Restored {restored} hidden games"));
                                    },
                                    "Restore all"
                                }
                            }
                        }
                    }
                }

                // Drawer Footer Controller Legend
                div { class: "footer-rail", style: "padding:0 18px;height:36px;",
                    div { class: "hint-group", style: "gap:12px;",
                        span { class: "hint-item", ControllerGlyph { button: "LB" } ControllerGlyph { button: "RB" } "Tab" }
                        span { class: "hint-item", ControllerGlyph { button: "A" } "Toggle" }
                    }
                    span { class: "hint-item", ControllerGlyph { button: "B" } "Close" }
                }
            }
        }
    }
}
