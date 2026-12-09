use crate::components::game_dock::trigger_library_scan;
use crate::components::icons::{IconCheck, IconDrive, IconPlus, IconX};
use crate::state::{ActiveOverlay, DeckState, APP_VERSION};
use allydeck_core::hardware::dialogs::{pick_executable, pick_folder};
use allydeck_core::hardware::fse::manage_fse_home;
use allydeck_core::hardware::ubisoft::save_ubisoft_password;
use allydeck_core::storage::{create_manual_game, save_games};
use dioxus::prelude::*;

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

    let cur_tab = state.settings_tab.read().clone();

    rsx! {
        div {
            class: "overlay-backdrop left",
            onclick: move |_| state.overlay.set(ActiveOverlay::None),
            div {
                class: "drawer-panel left",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { style: "display:flex;align-items:center;gap:8px;",
                            span { class: "panel-title", "System settings" }
                            span { class: "brand-pill tabular", "v{APP_VERSION}" }
                        }
                        div { class: "panel-sub", "Display, storage, stores, FSE & metadata" }
                    }
                    button {
                        class: "icon-btn",
                        onclick: move |_| state.overlay.set(ActiveOverlay::None),
                        IconX { size: 15 }
                    }
                }

                div { style: "padding:12px 20px 0;flex-shrink:0;",
                    div { class: "seg-rail cols-5",
                        for (id, label) in [
                            ("display", "Display"),
                            ("storage", "Storage"),
                            ("stores", "Stores"),
                            ("system", "System"),
                            ("metadata", "Metadata"),
                        ] {
                            {
                                let tid = id.to_string();
                                let active = cur_tab == id;
                                rsx! {
                                    button {
                                        key: "{id}",
                                        class: if active { "seg-btn active" } else { "seg-btn" },
                                        onclick: move |_| state.settings_tab.set(tid.clone()),
                                        "{label}"
                                    }
                                }
                            }
                        }
                    }
                }

                div { class: "panel-body",
                    // TAB 1: DISPLAY
                    if cur_tab == "display" {
                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Library layout" }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.mode == "carousel" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.mode = "carousel".to_string();
                                        state.persist_settings();
                                    },
                                    "Carousel"
                                }
                                button {
                                    class: if settings.layout.mode == "grid" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.mode = "grid".to_string();
                                        state.persist_settings();
                                    },
                                    "Grid"
                                }
                            }
                        }

                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Card shape" }
                            div { class: "seg-rail cols-2",
                                button {
                                    class: if settings.layout.card_shape == "vertical" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.card_shape = "vertical".to_string();
                                        state.persist_settings();
                                    },
                                    "Vertical poster"
                                }
                                button {
                                    class: if settings.layout.card_shape == "square" { "seg-btn active" } else { "seg-btn" },
                                    onclick: move |_| {
                                        state.settings.write().layout.card_shape = "square".to_string();
                                        state.persist_settings();
                                    },
                                    "Square tile"
                                }
                            }
                        }

                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Card size" }
                            div { class: "seg-rail cols-3",
                                for sz in ["S", "M", "L"] {
                                    {
                                        let s = sz.to_string();
                                        let active = settings.layout.card_size == sz;
                                        rsx! {
                                            button {
                                                key: "{sz}",
                                                class: if active { "seg-btn active" } else { "seg-btn" },
                                                onclick: move |_| {
                                                    state.settings.write().layout.card_size = s.clone();
                                                    state.persist_settings();
                                                },
                                                "{sz}"
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Hero banner" }
                            div { class: "seg-rail cols-3",
                                for (m, lbl) in [("on", "Full"), ("compact", "Compact"), ("off", "Hidden")] {
                                    {
                                        let mode = m.to_string();
                                        let active = settings.layout.hero_mode == m;
                                        rsx! {
                                            button {
                                                key: "{m}",
                                                class: if active { "seg-btn active" } else { "seg-btn" },
                                                onclick: move |_| {
                                                    state.settings.write().layout.hero_mode = mode.clone();
                                                    state.persist_settings();
                                                },
                                                "{lbl}"
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // TAB 2: STORAGE
                    if cur_tab == "storage" {
                        div { class: "card-block",
                            div { class: "row-between",
                                div {
                                    div { style: "font-size:13px;font-weight:600;", "Library scanner" }
                                    div { style: "font-size:12px;color:var(--muted);",
                                        if scan_status.is_empty() { "Scan all mounted drives and stores" } else { "{scan_status}" }
                                    }
                                }
                                button {
                                    class: "btn-primary btn-sm",
                                    disabled: is_scanning,
                                    onclick: move |_| trigger_library_scan(state.clone()),
                                    if is_scanning { "Scanning..." } else { "Scan now" }
                                }
                            }
                        }

                        div { class: "card-block",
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
                                            class: "row-between",
                                            style: "padding:9px 11px;border-radius:8px;background:rgba(0,0,0,0.3);border:1px solid var(--hairline);cursor:pointer;",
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
                                            },
                                            div { style: "display:flex;align-items:center;gap:8px;",
                                                span { style: "color:var(--muted);display:inline-flex;", IconDrive { size: 14 } }
                                                span { class: "tabular", style: "font-weight:600;font-size:13px;", "Drive {root}" }
                                                span { class: "tabular", style: "font-size:11.5px;color:var(--muted);", "{free_str}" }
                                            }
                                            span { style: if selected { "color:var(--cobalt);font-weight:700;display:inline-flex;align-items:center;gap:4px;font-size:12px;" } else { "color:var(--muted);font-size:12px;" },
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

                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Custom game & ROM folders" }
                            div { style: "display:flex;gap:8px;",
                                button {
                                    class: "btn-secondary btn-sm",
                                    style: "flex:1;",
                                    onclick: move |_| state.overlay.set(ActiveOverlay::FolderPicker),
                                    "In-app picker"
                                }
                                button {
                                    class: "btn-secondary btn-sm",
                                    style: "flex:1;",
                                    onclick: move |_| {
                                        let hwnd = *state.main_hwnd.read();
                                        let mut st = state.clone();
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
                                            style: "padding:7px 10px;border-radius:8px;background:rgba(0,0,0,0.3);font-size:12px;",
                                            span { style: "overflow:hidden;text-overflow:ellipsis;white-space:nowrap;", "{folder}" }
                                            button {
                                                class: "icon-btn",
                                                style: "width:26px;height:26px;",
                                                onclick: move |_| {
                                                    state.settings.write().scanner.custom_folders_to_scan.retain(|x| x != &f_rem);
                                                    state.persist_settings();
                                                },
                                                IconX { size: 13 }
                                            }
                                        }
                                    }
                                }
                            }
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: move |_| {
                                    let hwnd = *state.main_hwnd.read();
                                    let mut st = state.clone();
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
                                            st.overlay.set(ActiveOverlay::Details);
                                            st.notify(format!("Added {title}"));
                                        }
                                    });
                                },
                                IconPlus { size: 13 }
                                span { "Import standalone executable" }
                            }
                        }
                    }

                    // TAB 3: STORES & UBISOFT VAULT
                    if cur_tab == "stores" {
                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Enabled store scanners" }
                            for (key, label, enabled) in [
                                ("steam", "Steam", settings.scanner.steam_enabled),
                                ("epic", "Epic Games", settings.scanner.epic_enabled),
                                ("gog", "GOG Galaxy", settings.scanner.gog_enabled),
                                ("xbox", "Xbox / Game Pass", settings.scanner.xbox_enabled),
                            ] {
                                {
                                    let k = key;
                                    rsx! {
                                        div {
                                            key: "{key}",
                                            class: "row-between",
                                            style: "padding:8px 10px;border-radius:8px;background:rgba(0,0,0,0.28);cursor:pointer;",
                                            onclick: move |_| {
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
                                            },
                                            span { style: "font-size:13px;", "{label}" }
                                            span { style: if enabled { "color:var(--emerald);font-weight:600;font-size:12px;" } else { "color:var(--muted);font-size:12px;" },
                                                if enabled { "Enabled" } else { "Disabled" }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        div { class: "card-block",
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Ubisoft Connect auto-login vault" }
                                if telemetry.ubisoft_vault_configured {
                                    span { style: "font-size:11.5px;color:var(--emerald);font-weight:600;", "DPAPI Encrypted" }
                                }
                            }
                            p { style: "font-size:12px;color:var(--muted);line-height:1.45;",
                                "Encrypted per-user via Windows DPAPI. Automatically fills legacy Ubisoft Connect password popups when launching games."
                            }
                            input {
                                class: "text-input",
                                r#type: "password",
                                placeholder: "Ubisoft Connect password (leave empty to clear)",
                                value: "{ubi_pwd}",
                                oninput: move |ev| ubi_pwd.set(ev.value()),
                            }
                            button {
                                class: "btn-primary btn-sm",
                                onclick: move |_| {
                                    let p = ubi_pwd.read().clone();
                                    let ok = save_ubisoft_password(&p);
                                    if ok {
                                        ubi_pwd.set(String::new());
                                        state.telemetry.write().ubisoft_vault_configured = !p.trim().is_empty();
                                        state.notify(if p.trim().is_empty() { "Ubisoft vault cleared" } else { "Ubisoft password saved with DPAPI" });
                                    }
                                },
                                "Save vault"
                            }
                        }
                    }

                    // TAB 4: SYSTEM / WINDOWS 11 FSE
                    if cur_tab == "system" {
                        div { class: "card-block",
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "Windows 11 Full Screen Experience" }
                                span { style: if telemetry.fse_home_registered { "font-size:11.5px;color:var(--emerald);font-weight:600;" } else { "font-size:11.5px;color:var(--muted);" },
                                    if telemetry.fse_home_registered { "Registered" } else { "Not registered" }
                                }
                            }
                            p { style: "font-size:12px;color:var(--muted);line-height:1.45;",
                                "Registers AllyDeck as a native Windows 11 Gaming Full Screen Experience Home Shell alongside Xbox."
                            }
                            div { style: "display:flex;gap:8px;",
                                button {
                                    class: "btn-primary btn-sm",
                                    style: "flex:1;",
                                    disabled: *fse_busy.read(),
                                    onclick: move |_| {
                                        fse_busy.set(true);
                                        let mut st = state.clone();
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
                                    "Register FSE Home"
                                }
                                button {
                                    class: "btn-secondary btn-sm",
                                    onclick: move |_| {
                                        let win = dioxus::desktop::window();
                                        let next = win.fullscreen().is_none();
                                        win.set_fullscreen(next);
                                    },
                                    "Toggle fullscreen"
                                }
                            }
                            if let Some(ref m) = *fse_msg.read() {
                                div { style: "font-size:12px;color:var(--body);", "{m}" }
                            }
                        }

                        div { class: "card-block",
                            span { style: "font-size:13px;font-weight:600;", "Game handoff" }
                            div {
                                class: "row-between",
                                style: "cursor:pointer;",
                                onclick: move |_| {
                                    let cur = state.settings.read().fse.suspend_launcher_on_game;
                                    state.settings.write().fse.suspend_launcher_on_game = !cur;
                                    state.persist_settings();
                                },
                                span { style: "font-size:12.5px;", "Minimize launcher when game starts" }
                                span { style: "font-size:12px;color:var(--cobalt);font-weight:600;",
                                    if settings.fse.suspend_launcher_on_game { "On" } else { "Off" }
                                }
                            }
                            div {
                                class: "row-between",
                                style: "cursor:pointer;",
                                onclick: move |_| {
                                    let cur = state.settings.read().fse.restore_on_exit;
                                    state.settings.write().fse.restore_on_exit = !cur;
                                    state.persist_settings();
                                },
                                span { style: "font-size:12.5px;", "Restore AllyDeck when game exits" }
                                span { style: "font-size:12px;color:var(--cobalt);font-weight:600;",
                                    if settings.fse.restore_on_exit { "On" } else { "Off" }
                                }
                            }
                        }
                    }

                    // TAB 5: METADATA KEYS
                    if cur_tab == "metadata" {
                        div { class: "card-block",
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
                            span { style: "font-size:13px;font-weight:600;margin-top:4px;", "RAWG API key" }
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
                            p { style: "font-size:12px;color:var(--muted);",
                                "Steam, GOG, Epic Games Store, and HowLongToBeat artwork and metadata work out of the box with no API keys required."
                            }
                        }
                    }
                }
            }
        }
    }
}
