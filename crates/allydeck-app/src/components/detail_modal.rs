use crate::components::hero_stage::launch_game_action;
use crate::components::icons::{ControllerGlyph, IconClock, IconPlay, IconUpload, IconX};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::dialogs::{pick_executable, pick_image};
use allydeck_core::metadata::{
    fetch_hltb_metadata, search_hltb_candidates, search_store_artwork, HltbResult,
    MetadataSearchOptions, StoreArtworkResult,
};
use allydeck_core::profiles::{get_game_profile, set_game_profile};
use allydeck_core::storage::import_custom_artwork_file;
use allydeck_core::HltbData;
use dioxus::prelude::*;

#[component]
pub fn DetailModal() -> Element {
    let mut state = use_context::<DeckState>();
    let Some(game_id) = state.detail_game_id.read().clone() else {
        return rsx! {};
    };
    let Some(game) = state.games.read().iter().find(|g| g.id == game_id).cloned() else {
        return rsx! {};
    };

    let mut art_slot = use_signal(|| "cover".to_string());
    let mut search_title = use_signal(|| game.title.clone());
    let mut custom_url = use_signal(String::new);
    let mut art_loading = use_signal(|| false);
    let mut art_results = use_signal(|| Option::<StoreArtworkResult>::None);

    let mut hltb_query = use_signal(|| game.title.clone());
    let mut hltb_loading = use_signal(|| false);
    let mut hltb_results = use_signal(Vec::<HltbResult>::new);
    let mut hltb_status = use_signal(|| Option::<String>::None);
    let mut hltb_auto_tried = use_signal(|| false);
    let mut edit_hltb_main = use_signal(|| {
        game.hltb
            .as_ref()
            .map(|h| h.main.to_string())
            .unwrap_or_default()
    });
    let mut edit_hltb_extra = use_signal(|| {
        game.hltb
            .as_ref()
            .map(|h| h.extra.to_string())
            .unwrap_or_default()
    });
    let mut edit_hltb_comp = use_signal(|| {
        game.hltb
            .as_ref()
            .map(|h| h.completionist.to_string())
            .unwrap_or_default()
    });

    // Editable metadata & launch fields
    let mut edit_title = use_signal(|| game.title.clone());
    let mut edit_dev = use_signal(|| game.developer.clone().unwrap_or_default());
    let mut edit_pub = use_signal(|| game.publisher.clone().unwrap_or_default());
    let mut edit_release = use_signal(|| game.release_date.clone().unwrap_or_default());
    let mut edit_genres = use_signal(|| {
        game.genres
            .as_ref()
            .map(|g| g.join(", "))
            .unwrap_or_default()
    });
    let mut edit_summary = use_signal(|| game.summary.clone().unwrap_or_default());
    let mut edit_exe = use_signal(|| game.executable_path.clone().unwrap_or_default());
    let mut edit_uri = use_signal(|| game.launch_uri.clone());
    let mut perf_profile = use_signal(|| get_game_profile(&game.id));

    // Shared gamepad-accessible confirm dialog & action sequence
    let mut last_detail_seq = use_signal(|| state.detail_action.read().0);

    let cur_tab = state.detail_tab.read().clone();
    let cur_slot = art_slot.read().clone();
    let art_idx = *state.detail_art_idx.read();

    // Auto-fetch HLTB on modal open if missing (no click needed)
    {
        let g_auto = game.clone();
        use_effect(move || {
            if g_auto.hltb.is_none() && !*hltb_auto_tried.read() {
                hltb_auto_tried.set(true);
                hltb_loading.set(true);
                let g_clone = g_auto.clone();
                let mut st = state;
                spawn(async move {
                    if let Some(h) = fetch_hltb_metadata(&g_clone.title).await {
                        let mut updated = g_clone.clone();
                        updated.hltb = Some(HltbData {
                            main: h.main,
                            extra: h.extra,
                            completionist: h.completionist,
                            hltb_id: h.hltb_id,
                            game_name: h.game_name,
                        });
                        st.update_game(updated);
                    }
                    hltb_loading.set(false);
                });
            }
        });
    }

    // Auto-scroll focused artwork tile into view when navigating with gamepad
    use_effect(move || {
        let idx = *state.detail_art_idx.read();
        let js = format!(
            "document.querySelector('[data-art-idx=\"{idx}\"]')?.scrollIntoView({{block:'nearest',behavior:'smooth'}});"
        );
        let _ = document::eval(&js);
    });

    let run_art_search = {
        let st = state;
        let dev_hint = game.developer.clone();
        let pub_hint = game.publisher.clone();
        move || {
            let query = search_title.read().trim().to_string();
            if query.is_empty() {
                return;
            }
            art_loading.set(true);
            let meta_cfg = st.settings.read().metadata.clone();
            let opts = MetadataSearchOptions {
                steam_grid_db_key: (!meta_cfg.steam_grid_db_api_key.is_empty())
                    .then_some(meta_cfg.steam_grid_db_api_key),
                rawg_key: (!meta_cfg.rawg_api_key.is_empty()).then_some(meta_cfg.rawg_api_key),
                igdb_client_id: (!meta_cfg.igdb_client_id.is_empty())
                    .then_some(meta_cfg.igdb_client_id),
                igdb_client_secret: (!meta_cfg.igdb_client_secret.is_empty())
                    .then_some(meta_cfg.igdb_client_secret),
                the_games_db_key: (!meta_cfg.the_games_db_key.is_empty())
                    .then_some(meta_cfg.the_games_db_key),
                developer: dev_hint.clone(),
                publisher: pub_hint.clone(),
            };
            spawn(async move {
                let res = search_store_artwork(&query, &opts).await;
                art_results.set(Some(res));
                art_loading.set(false);
            });
        }
    };

    // Auto-search artwork & metadata when switching to those tabs (mouse OR controller LB/RB)
    {
        let mut run_on_tab = run_art_search.clone();
        use_effect(move || {
            let tab = state.detail_tab.read().clone();
            if (tab == "artwork" || tab == "metadata")
                && art_results.read().is_none()
                && !*art_loading.read()
            {
                run_on_tab();
            }
        });
    }

    let apply_art = {
        let mut st = state;
        let g = game.clone();
        move |slot: &str, url: Option<String>| {
            let mut updated = g.clone();
            match slot {
                "square" => updated.square_cover_url = url,
                "hero" => updated.hero_url = url,
                "logo" => updated.logo_url = url,
                _ => updated.cover_url = url,
            }
            st.update_game(updated);
            st.sfx("success");
            st.notify("Artwork updated");
        }
    };

    let current_slot_url = match cur_slot.as_str() {
        "square" => game.square_cover_url.clone(),
        "hero" => game.hero_url.clone(),
        "logo" => game.logo_url.clone(),
        _ => game.cover_url.clone(),
    };

    // React to gamepad Confirm (A) on Artwork grid or Confirm Remove dialog
    {
        let g_act = game.clone();
        use_effect(move || {
            let (seq, act) = *state.detail_action.read();
            if seq == 0 || seq == *last_detail_seq.read() {
                return;
            }
            last_detail_seq.set(seq);
            match act {
                "apply_art" => {
                    let slot = art_slot.read().clone();
                    let idx = *state.detail_art_idx.read();
                    let chosen_url = art_results.read().as_ref().and_then(|res| {
                        let items = match slot.as_str() {
                            "square" => &res.square_covers,
                            "hero" => &res.heroes,
                            "logo" => &res.logos,
                            _ => &res.covers,
                        };
                        items.get(idx).map(|i| i.url.clone())
                    });
                    if let Some(u) = chosen_url {
                        let mut updated = g_act.clone();
                        match slot.as_str() {
                            "square" => updated.square_cover_url = Some(u),
                            "hero" => updated.hero_url = Some(u),
                            "logo" => updated.logo_url = Some(u),
                            _ => updated.cover_url = Some(u),
                        }
                        state.update_game(updated);
                        state.sfx("success");
                        state.notify("Artwork updated");
                    }
                }
                "confirm_remove" => {
                    state.detail_confirm_open.set(false);
                    let is_m = g_act.id.starts_with("manual_");
                    state.hide_or_remove_game(&g_act.id);
                    state.overlay.set(ActiveOverlay::None);
                    state.notify(if is_m { "Removed from library" } else { "Hidden from library" });
                }
                _ => {}
            }
        });
    }

    let bg_url = game.hero_url.clone().or_else(|| game.cover_url.clone());
    let g_play = game.clone();
    let g_id_hide = game.id.clone();
    let is_manual = game.id.starts_with("manual_");

    rsx! {
        div {
            class: "detail-stage",

            // Subtle dimmed game backdrop inside the fullscreen detail stage
            if let Some(ref bg) = bg_url {
                img {
                    src: "{bg}",
                    style: "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0.16;filter:blur(24px) saturate(1.1);pointer-events:none;",
                    alt: ""
                }
            }

            // Stage Header
            div { class: "panel-header", style: "position:relative;z-index:2;padding:16px 28px;background:rgba(8,9,12,0.82);",
                div { style: "display:flex;align-items:center;gap:14px;min-width:0;",
                    if let Some(ref cov) = game.cover_url {
                        img {
                            src: "{cov}",
                            style: "width:42px;height:56px;border-radius:6px;object-fit:cover;border:1px solid var(--hairline-strong);flex-shrink:0;",
                            alt: ""
                        }
                    }
                    div { style: "min-width:0;",
                        div { class: "panel-title", style: "font-size:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;",
                            "{game.title}"
                        }
                        div { class: "panel-sub",
                            "{game.developer.clone().unwrap_or_else(|| game.source.clone())}"
                            if let Some(ref rel) = game.release_date {
                                " · {rel}"
                            }
                        }
                    }
                }
                div { style: "display:flex;align-items:center;gap:10px;flex-shrink:0;",
                    button {
                        class: "btn-primary btn-sm",
                        onclick: move |_| {
                            state.overlay.set(ActiveOverlay::None);
                            launch_game_action(state, g_play.clone());
                        },
                        IconPlay { size: 13 }
                        span { "Play" }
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
            }

            // Tab Strip with LB/RB Indicators
            div { style: "position:relative;z-index:2;padding:12px 28px 0;flex-shrink:0;display:flex;align-items:center;gap:10px;",
                ControllerGlyph { button: "LB" }
                div { class: "seg-rail cols-4", style: "flex:1;",
                    for (id, label) in [
                        ("overview", "Overview & HLTB"),
                        ("artwork", "Artwork"),
                        ("metadata", "Metadata"),
                        ("launch", "Launch & Files"),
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
                                        state.detail_tab.set(tid.clone());
                                        state.detail_art_idx.set(0);
                                    },
                                    "{label}"
                                }
                            }
                        }
                    }
                }
                ControllerGlyph { button: "RB" }
            }

            // Scrollable Stage Body
            div { class: "panel-body", style: "position:relative;z-index:2;padding:16px 28px 24px;max-width:1160px;width:100%;margin:0 auto;",
                // ── TAB 1: OVERVIEW & HLTB ────────────────────────────────────
                if cur_tab == "overview" {
                    if let Some(ref s) = game.summary {
                        div { class: "console-section",
                            span { style: "font-size:12px;font-weight:700;color:var(--mute);text-transform:uppercase;letter-spacing:0.05em;", "About" }
                            p { style: "font-size:14px;line-height:1.6;color:var(--body);", "{s}" }
                        }
                    }

                    if let Some(ref genres) = game.genres {
                        if !genres.is_empty() {
                            div { style: "display:flex;flex-wrap:wrap;gap:6px;",
                                for g in genres {
                                    span { class: "meta-chip", "{g}" }
                                }
                            }
                        }
                    }

                    div { class: "console-section",
                        div { class: "row-between",
                            span { style: "display:inline-flex;align-items:center;gap:7px;font-size:13px;font-weight:600;",
                                IconClock { size: 14 }
                                "HowLongToBeat"
                            }
                            if game.hltb.is_some() {
                                button {
                                    class: "btn-secondary btn-sm",
                                    onclick: {
                                        let g_clr = game.clone();
                                        move |_| {
                                            let mut updated = g_clr.clone();
                                            updated.hltb = None;
                                            state.update_game(updated);
                                            state.sfx("back");
                                            state.notify("Cleared HowLongToBeat");
                                        }
                                    },
                                    "Clear HLTB"
                                }
                            }
                        }

                        if let Some(ref h) = game.hltb {
                            div { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:10px;text-align:center;", class: "tabular",
                                div { style: "padding:12px;border-radius:8px;background:rgba(0,0,0,0.36);border:1px solid var(--hairline);",
                                    div { style: "font-size:11.5px;color:var(--mute);", "Main story" }
                                    div { style: "font-size:20px;font-weight:700;margin-top:3px;", "{h.main}h" }
                                }
                                div { style: "padding:12px;border-radius:8px;background:rgba(0,0,0,0.36);border:1px solid var(--hairline);",
                                    div { style: "font-size:11.5px;color:var(--mute);", "Main + Extra" }
                                    div { style: "font-size:20px;font-weight:700;margin-top:3px;", "{h.extra}h" }
                                }
                                div { style: "padding:12px;border-radius:8px;background:rgba(0,0,0,0.36);border:1px solid var(--hairline);",
                                    div { style: "font-size:11.5px;color:var(--mute);", "Completionist" }
                                    div { style: "font-size:20px;font-weight:700;margin-top:3px;", "{h.completionist}h" }
                                }
                            }
                        } else if *hltb_loading.read() {
                            div { style: "font-size:12.5px;color:var(--mute);padding:8px 0;",
                                "Fetching HowLongToBeat times automatically..."
                            }
                        }

                        // Manual HLTB Search Input (supports title, HLTB URL, or numeric ID)
                        div { style: "display:flex;gap:8px;margin-top:4px;",
                            input {
                                class: "text-input",
                                placeholder: "Search HowLongToBeat by title, URL, or game ID...",
                                value: "{hltb_query}",
                                oninput: move |ev| hltb_query.set(ev.value()),
                                onkeydown: move |ev| {
                                    if ev.key() == Key::Enter && !*hltb_loading.read() {
                                        let q = hltb_query.read().trim().to_string();
                                        if q.is_empty() {
                                            return;
                                        }
                                        state.sfx("select");
                                        hltb_loading.set(true);
                                        hltb_status.set(None);
                                        spawn(async move {
                                            let res = search_hltb_candidates(&q).await;
                                            if res.is_empty() {
                                                hltb_status.set(Some(format!("No HowLongToBeat matches found for \"{q}\". You can also paste an HLTB URL or game ID.")));
                                            } else {
                                                hltb_status.set(Some(format!("Found {} match(es) — click one to apply.", res.len())));
                                            }
                                            hltb_results.set(res);
                                            hltb_loading.set(false);
                                        });
                                    }
                                },
                            }
                            button {
                                class: "btn-secondary btn-sm",
                                disabled: *hltb_loading.read(),
                                onclick: move |_| {
                                    let q = hltb_query.read().trim().to_string();
                                    if q.is_empty() {
                                        return;
                                    }
                                    state.sfx("select");
                                    hltb_loading.set(true);
                                    hltb_status.set(None);
                                    spawn(async move {
                                        let res = search_hltb_candidates(&q).await;
                                        if res.is_empty() {
                                            hltb_status.set(Some(format!("No HowLongToBeat matches found for \"{q}\". You can also paste an HLTB URL or game ID.")));
                                        } else {
                                            hltb_status.set(Some(format!("Found {} match(es) — click one to apply.", res.len())));
                                        }
                                        hltb_results.set(res);
                                        hltb_loading.set(false);
                                    });
                                },
                                if *hltb_loading.read() { "Searching..." } else { "Search HLTB" }
                            }
                        }

                        if let Some(ref msg) = *hltb_status.read() {
                            div { style: "font-size:12px;color:var(--mute);margin-top:2px;", "{msg}" }
                        }

                        // Manual HLTB Hours Entry (useful whenever HLTB is gated by anti-bot challenge)
                        div { style: "display:grid;grid-template-columns:repeat(3,1fr) auto;gap:8px;align-items:end;margin-top:4px;",
                            div { style: "display:flex;flex-direction:column;gap:4px;",
                                span { style: "font-size:11px;color:var(--mute);", "Main (hrs)" }
                                input {
                                    class: "text-input tabular",
                                    r#type: "number",
                                    min: "0",
                                    placeholder: "0",
                                    value: "{edit_hltb_main}",
                                    oninput: move |ev| edit_hltb_main.set(ev.value()),
                                }
                            }
                            div { style: "display:flex;flex-direction:column;gap:4px;",
                                span { style: "font-size:11px;color:var(--mute);", "Extra (hrs)" }
                                input {
                                    class: "text-input tabular",
                                    r#type: "number",
                                    min: "0",
                                    placeholder: "0",
                                    value: "{edit_hltb_extra}",
                                    oninput: move |ev| edit_hltb_extra.set(ev.value()),
                                }
                            }
                            div { style: "display:flex;flex-direction:column;gap:4px;",
                                span { style: "font-size:11px;color:var(--mute);", "100% (hrs)" }
                                input {
                                    class: "text-input tabular",
                                    r#type: "number",
                                    min: "0",
                                    placeholder: "0",
                                    value: "{edit_hltb_comp}",
                                    oninput: move |ev| edit_hltb_comp.set(ev.value()),
                                }
                            }
                            button {
                                class: "btn-primary btn-sm",
                                onclick: {
                                    let g_manual = game.clone();
                                    move |_| {
                                        let m = edit_hltb_main.read().trim().parse::<u32>().unwrap_or(0);
                                        let e = edit_hltb_extra.read().trim().parse::<u32>().unwrap_or(0);
                                        let c = edit_hltb_comp.read().trim().parse::<u32>().unwrap_or(0);
                                        let mut updated = g_manual.clone();
                                        updated.hltb = Some(HltbData {
                                            main: m,
                                            extra: e,
                                            completionist: c,
                                            hltb_id: updated.hltb.as_ref().and_then(|h| h.hltb_id),
                                            game_name: Some(updated.title.clone()),
                                        });
                                        state.update_game(updated);
                                        hltb_status.set(None);
                                        state.sfx("success");
                                        state.notify("HowLongToBeat hours saved");
                                    }
                                },
                                "Save hours"
                            }
                        }

                        for cand in hltb_results.read().clone() {
                            {
                                let g_clone = game.clone();
                                let c = cand.clone();
                                let cname = c.game_name.clone().unwrap_or_else(|| "Match".to_string());
                                rsx! {
                                    div {
                                        class: "row-item",
                                        onclick: move |_| {
                                            let mut updated = g_clone.clone();
                                            updated.hltb = Some(HltbData {
                                                main: c.main,
                                                extra: c.extra,
                                                completionist: c.completionist,
                                                hltb_id: c.hltb_id,
                                                game_name: c.game_name.clone(),
                                            });
                                            state.update_game(updated);
                                            hltb_results.set(vec![]);
                                            state.sfx("success");
                                            state.notify("HowLongToBeat updated");
                                        },
                                        span { style: "font-size:13px;font-weight:500;", "{cname}" }
                                        span { class: "tabular", style: "font-size:12px;color:var(--mute);",
                                            "Main {c.main}h · Extra {c.extra}h · 100% {c.completionist}h"
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // ── TAB 2: ARTWORK ────────────────────────────────────────────
                if cur_tab == "artwork" {
                    div { class: "console-section",
                        div { style: "display:flex;gap:8px;flex-wrap:wrap;",
                            input {
                                class: "text-input",
                                style: "flex:1;min-width:220px;",
                                placeholder: "Search Steam, GOG, Epic & SteamGridDB...",
                                value: "{search_title}",
                                oninput: move |ev| search_title.set(ev.value()),
                            }
                            button {
                                class: "btn-primary btn-sm",
                                disabled: *art_loading.read(),
                                onclick: {
                                    let mut run = run_art_search.clone();
                                    move |_| {
                                        state.sfx("select");
                                        run();
                                    }
                                },
                                if *art_loading.read() { "Searching..." } else { "Search artwork" }
                            }
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: {
                                    let gid = game.id.clone();
                                    let slot = cur_slot.clone();
                                    let apply = apply_art.clone();
                                    let hwnd = *state.main_hwnd.read();
                                    move |_| {
                                        state.sfx("select");
                                        let gid = gid.clone();
                                        let slot = slot.clone();
                                        let mut apply = apply.clone();
                                        spawn(async move {
                                            let picked = tokio::task::spawn_blocking(move || pick_image(hwnd))
                                                .await
                                                .ok()
                                                .flatten();
                                            if let Some(src) = picked {
                                                if let Some(url) = import_custom_artwork_file(&src, &gid, &slot) {
                                                    apply(&slot, Some(url));
                                                }
                                            }
                                        });
                                    }
                                },
                                IconUpload { size: 13 }
                                span { "Upload file" }
                            }
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: {
                                    let slot = cur_slot.clone();
                                    let mut apply = apply_art.clone();
                                    move |_| apply(&slot, None)
                                },
                                "Clear"
                            }
                        }

                        div { class: "seg-rail cols-4",
                            for (s, lbl) in [
                                ("cover", "Vertical cover"),
                                ("square", "Square tile"),
                                ("hero", "Hero banner"),
                                ("logo", "Logo"),
                            ] {
                                {
                                    let sv = s.to_string();
                                    let active = cur_slot == s;
                                    rsx! {
                                        button {
                                            key: "{s}",
                                            class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                            onclick: move |_| {
                                                state.sfx("nav");
                                                art_slot.set(sv.clone());
                                                state.detail_art_idx.set(0);
                                            },
                                            "{lbl}"
                                        }
                                    }
                                }
                            }
                        }

                        // Current-Slot Preview Bar + Direct URL Input
                        div { style: "display:flex;align-items:center;gap:12px;",
                            if let Some(ref cur_u) = current_slot_url {
                                img {
                                    src: "{cur_u}",
                                    style: "height:44px;width:72px;object-fit:contain;border-radius:6px;background:rgba(0,0,0,0.45);border:1px solid var(--hairline-strong);flex-shrink:0;",
                                    alt: "Current artwork"
                                }
                            }
                            input {
                                class: "text-input",
                                style: "flex:1;",
                                placeholder: "Or paste direct image URL...",
                                value: "{custom_url}",
                                oninput: move |ev| custom_url.set(ev.value()),
                            }
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: {
                                    let slot = cur_slot.clone();
                                    let mut apply = apply_art.clone();
                                    move |_| {
                                        let u = custom_url.read().trim().to_string();
                                        if !u.is_empty() {
                                            apply(&slot, Some(u));
                                            custom_url.set(String::new());
                                        }
                                    }
                                },
                                "Apply URL"
                            }
                        }
                    }

                    if let Some(ref res) = *art_results.read() {
                        {
                            let items = match cur_slot.as_str() {
                                "square" => &res.square_covers,
                                "hero" => &res.heroes,
                                "logo" => &res.logos,
                                _ => &res.covers,
                            };
                            let wide = cur_slot == "hero" || cur_slot == "logo";
                            rsx! {
                                if items.is_empty() {
                                    div { style: "text-align:center;padding:24px;color:var(--mute);font-size:13px;",
                                        "No results for this slot. Try another search term or upload an image."
                                    }
                                } else {
                                    div { class: "art-grid",
                                        for (idx, item) in items.iter().take(24).enumerate() {
                                            {
                                                let u = item.url.clone();
                                                let thumb = item.thumb.clone();
                                                let src = item.source.clone();
                                                let slot = cur_slot.clone();
                                                let mut apply = apply_art.clone();
                                                let focused = art_idx == idx;
                                                let cls = match (wide, focused) {
                                                    (true, true) => "art-thumb wide ctrl-focus",
                                                    (true, false) => "art-thumb wide",
                                                    (false, true) => "art-thumb ctrl-focus",
                                                    (false, false) => "art-thumb",
                                                };
                                                rsx! {
                                                    div {
                                                        key: "{item.id}",
                                                        class: "{cls}",
                                                        "data-art-idx": "{idx}",
                                                        onclick: move |_| {
                                                            state.detail_art_idx.set(idx);
                                                            apply(&slot, Some(u.clone()));
                                                        },
                                                        img { src: "{thumb}", loading: "lazy" }
                                                        div { class: "art-thumb-label", "{src}" }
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

                // ── TAB 3: METADATA ───────────────────────────────────────────
                if cur_tab == "metadata" {
                    if let Some(ref res) = *art_results.read() {
                        if !res.candidates.is_empty() {
                            div { class: "console-section",
                                span { style: "font-size:13px;font-weight:600;", "Matched store metadata (click to apply)" }
                                for cand in res.candidates.iter().take(4) {
                                    {
                                        let c = cand.clone();
                                        let g = game.clone();
                                        let sub = format!(
                                            "{} — {}",
                                            c.provider,
                                            c.developer.clone().unwrap_or_else(|| "Unknown studio".to_string())
                                        );
                                        rsx! {
                                            div {
                                                class: "row-item",
                                                onclick: move |_| {
                                                    let mut updated = g.clone();
                                                    updated.title = c.title.clone();
                                                    if c.developer.is_some() { updated.developer = c.developer.clone(); }
                                                    if c.publisher.is_some() { updated.publisher = c.publisher.clone(); }
                                                    if c.summary.is_some() { updated.summary = c.summary.clone(); }
                                                    if c.release_date.is_some() { updated.release_date = c.release_date.clone(); }
                                                    if c.rating.is_some() { updated.rating = c.rating; updated.rating_desc = c.rating_desc.clone(); }
                                                    if c.genres.is_some() { updated.genres = c.genres.clone(); }
                                                    if updated.cover_url.is_none() { updated.cover_url = c.cover_url.clone(); }
                                                    if updated.hero_url.is_none() { updated.hero_url = c.hero_url.clone(); }
                                                    if updated.logo_url.is_none() { updated.logo_url = c.logo_url.clone(); }
                                                    edit_title.set(updated.title.clone());
                                                    edit_dev.set(updated.developer.clone().unwrap_or_default());
                                                    edit_pub.set(updated.publisher.clone().unwrap_or_default());
                                                    edit_release.set(updated.release_date.clone().unwrap_or_default());
                                                    edit_genres.set(updated.genres.as_ref().map(|v| v.join(", ")).unwrap_or_default());
                                                    edit_summary.set(updated.summary.clone().unwrap_or_default());
                                                    state.update_game(updated);
                                                    state.sfx("success");
                                                    state.notify(format!("Applied {} metadata", c.provider));
                                                },
                                                div {
                                                    div { style: "font-size:13px;font-weight:600;", "{c.title}" }
                                                    div { style: "font-size:11.5px;color:var(--mute);", "{sub}" }
                                                }
                                                span { style: "font-size:12px;color:var(--crimson-hover);font-weight:600;", "Apply" }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    div { class: "console-section",
                        span { style: "font-size:12px;color:var(--mute);", "Title" }
                        input { class: "text-input", value: "{edit_title}", oninput: move |ev| edit_title.set(ev.value()) }

                        div { style: "display:grid;grid-template-columns:1fr 1fr;gap:10px;",
                            div { style: "display:flex;flex-direction:column;gap:5px;",
                                span { style: "font-size:12px;color:var(--mute);", "Developer" }
                                input { class: "text-input", value: "{edit_dev}", oninput: move |ev| edit_dev.set(ev.value()) }
                            }
                            div { style: "display:flex;flex-direction:column;gap:5px;",
                                div { class: "row-between",
                                    span { style: "font-size:12px;color:var(--mute);", "Publisher" }
                                    button {
                                        class: "rail-btn",
                                        style: "height:22px;padding:0 8px;font-size:11px;",
                                        onclick: move |_| {
                                            let dev = edit_dev.read().clone();
                                            edit_pub.set(dev);
                                            state.sfx("select");
                                        },
                                        "Copy developer"
                                    }
                                }
                                input { class: "text-input", value: "{edit_pub}", oninput: move |ev| edit_pub.set(ev.value()) }
                            }
                        }

                        div { style: "display:grid;grid-template-columns:1fr 1fr;gap:10px;",
                            div { style: "display:flex;flex-direction:column;gap:5px;",
                                span { style: "font-size:12px;color:var(--mute);", "Release date" }
                                input { class: "text-input", placeholder: "e.g. 2024", value: "{edit_release}", oninput: move |ev| edit_release.set(ev.value()) }
                            }
                            div { style: "display:flex;flex-direction:column;gap:5px;",
                                span { style: "font-size:12px;color:var(--mute);", "Genres (comma separated)" }
                                input { class: "text-input", placeholder: "Action, RPG", value: "{edit_genres}", oninput: move |ev| edit_genres.set(ev.value()) }
                            }
                        }

                        span { style: "font-size:12px;color:var(--mute);", "Summary" }
                        textarea {
                            class: "text-area",
                            rows: "4",
                            value: "{edit_summary}",
                            oninput: move |ev| edit_summary.set(ev.value()),
                        }
                        button {
                            class: "btn-primary btn-sm",
                            style: "align-self:flex-start;",
                            onclick: {
                                let g = game.clone();
                                move |_| {
                                    let mut updated = g.clone();
                                    let t = edit_title.read().trim().to_string();
                                    if !t.is_empty() {
                                        updated.title = t;
                                    }
                                    let d = edit_dev.read().trim().to_string();
                                    updated.developer = if d.is_empty() { None } else { Some(d) };
                                    let p = edit_pub.read().trim().to_string();
                                    updated.publisher = if p.is_empty() { None } else { Some(p) };
                                    let r = edit_release.read().trim().to_string();
                                    updated.release_date = if r.is_empty() { None } else { Some(r) };
                                    let gs: Vec<String> = edit_genres
                                        .read()
                                        .split(',')
                                        .map(|s| s.trim().to_string())
                                        .filter(|s| !s.is_empty())
                                        .collect();
                                    updated.genres = if gs.is_empty() { None } else { Some(gs) };
                                    let s = edit_summary.read().trim().to_string();
                                    updated.summary = if s.is_empty() { None } else { Some(s) };
                                    state.update_game(updated);
                                    state.sfx("success");
                                    state.notify("Metadata saved");
                                }
                            },
                            "Save metadata"
                        }
                    }
                }

                // ── TAB 4: LAUNCH & FILES ─────────────────────────────────────
                if cur_tab == "launch" {
                    // Per-Game Performance Profile (auto-applied on launch, restored on exit)
                    {
                        let prof = perf_profile.read().clone();
                        let gid_prof = game.id.clone();
                        let gid_hz = game.id.clone();
                        let supports_tdp = state.telemetry.read().supports_tdp;
                        rsx! {
                            div { class: "console-section",
                                div { class: "row-between",
                                    span { style: "font-size:13px;font-weight:600;", "Per-game performance profile" }
                                    span { style: "font-size:11.5px;color:var(--mute);", "Auto-applied on launch & restored on exit" }
                                }
                                if supports_tdp {
                                    div { style: "display:flex;flex-direction:column;gap:5px;",
                                        span { style: "font-size:11.5px;color:var(--mute);", "APU TDP limit" }
                                        div { class: "seg-rail", style: "grid-template-columns:repeat(6,1fr);",
                                            for (val, lbl) in [
                                                (None, "Global"),
                                                (Some(10), "10W"),
                                                (Some(15), "15W"),
                                                (Some(20), "20W"),
                                                (Some(25), "25W"),
                                                (Some(30), "30W"),
                                            ] {
                                                {
                                                    let active = prof.tdp_watts == val;
                                                    let gid = gid_prof.clone();
                                                    rsx! {
                                                        button {
                                                            key: "{lbl}",
                                                            class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                                            onclick: move |_| {
                                                                let mut next = perf_profile.read().clone();
                                                                next.tdp_watts = val;
                                                                set_game_profile(&gid, next.clone());
                                                                perf_profile.set(next);
                                                                state.sfx("select");
                                                                state.notify(format!("Game TDP profile: {lbl}"));
                                                            },
                                                            "{lbl}"
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                div { style: "display:flex;flex-direction:column;gap:5px;",
                                    span { style: "font-size:11.5px;color:var(--mute);", "Display refresh rate" }
                                    div { class: "seg-rail cols-3",
                                        for (val, lbl) in [(None, "Global"), (Some(60), "60 Hz"), (Some(120), "120 Hz")] {
                                            {
                                                let active = prof.refresh_rate == val;
                                                let gid = gid_hz.clone();
                                                rsx! {
                                                    button {
                                                        key: "{lbl}",
                                                        class: if active { "seg-btn active-crimson" } else { "seg-btn" },
                                                        onclick: move |_| {
                                                            let mut next = perf_profile.read().clone();
                                                            next.refresh_rate = val;
                                                            set_game_profile(&gid, next.clone());
                                                            perf_profile.set(next);
                                                            state.sfx("select");
                                                            state.notify(format!("Game refresh profile: {lbl}"));
                                                        },
                                                        "{lbl}"
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    div { class: "console-section",
                        span { style: "font-size:12px;color:var(--mute);", "Executable path" }
                        div { style: "display:flex;gap:8px;",
                            input { class: "text-input", value: "{edit_exe}", oninput: move |ev| edit_exe.set(ev.value()) }
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: move |_| {
                                    state.sfx("select");
                                    let hwnd = *state.main_hwnd.read();
                                    spawn(async move {
                                        let picked = tokio::task::spawn_blocking(move || pick_executable(hwnd))
                                            .await
                                            .ok()
                                            .flatten();
                                        if let Some(p) = picked {
                                            edit_exe.set(p.clone());
                                            edit_uri.set(format!("file:///{}", p.replace('\\', "/")));
                                        }
                                    });
                                },
                                "Browse"
                            }
                        }
                        span { style: "font-size:12px;color:var(--mute);", "Launch URI" }
                        input { class: "text-input", value: "{edit_uri}", oninput: move |ev| edit_uri.set(ev.value()) }
                        if let Some(ref dir) = game.install_dir {
                            div { style: "font-size:12px;color:var(--mute);", "Install folder: {dir}" }
                        }
                        div { class: "row-between", style: "margin-top:6px;",
                            button {
                                class: "btn-primary btn-sm",
                                onclick: {
                                    let g = game.clone();
                                    move |_| {
                                        let mut updated = g.clone();
                                        let exe = edit_exe.read().trim().to_string();
                                        updated.executable_path = if exe.is_empty() { None } else { Some(exe) };
                                        let uri = edit_uri.read().trim().to_string();
                                        if !uri.is_empty() {
                                            updated.launch_uri = uri;
                                        }
                                        state.update_game(updated);
                                        state.sfx("success");
                                        state.notify("Launch target saved");
                                    }
                                },
                                "Save launch target"
                            }
                            button {
                                class: "btn-danger btn-sm",
                                onclick: move |_| {
                                    state.sfx("select");
                                    state.detail_confirm_open.set(true);
                                },
                                if is_manual { "Remove game" } else { "Hide from library" }
                            }
                        }
                    }
                }
            }

            // Fullscreen Stage Bottom Controller Legend
            footer { class: "footer-rail", style: "position:relative;z-index:2;",
                div { class: "hint-group",
                    span { class: "hint-item", ControllerGlyph { button: "LB" } ControllerGlyph { button: "RB" } "Switch tab" }
                    span { class: "hint-item", ControllerGlyph { button: "A" } "Select" }
                }
                span { class: "hint-item", ControllerGlyph { button: "B" } "Back to library" }
            }

            // In-App Confirm Dialog (never instant deletion; gamepad A confirms / B cancels)
            if *state.detail_confirm_open.read() {
                div {
                    class: "overlay-backdrop center",
                    style: "z-index:70;",
                    onclick: move |_| state.detail_confirm_open.set(false),
                    div {
                        class: "modal-sheet",
                        style: "width:420px;padding:22px;gap:14px;",
                        onclick: move |ev| ev.stop_propagation(),
                        div { class: "panel-title",
                            if is_manual { "Remove game from AllyDeck?" } else { "Hide game from library?" }
                        }
                        p { style: "font-size:13px;color:var(--body);line-height:1.5;",
                            if is_manual {
                                "This removes \"{game.title}\" from AllyDeck. Your game files on disk will not be deleted."
                            } else {
                                "This hides \"{game.title}\" from your library. You can restore hidden games anytime in Settings → Audio."
                            }
                        }
                        div { style: "display:flex;justify-content:flex-end;gap:10px;margin-top:6px;",
                            button {
                                class: "btn-secondary btn-sm",
                                onclick: move |_| {
                                    state.sfx("back");
                                    state.detail_confirm_open.set(false);
                                },
                                ControllerGlyph { button: "B" }
                                span { "Cancel" }
                            }
                            button {
                                class: "btn-danger btn-sm",
                                onclick: move |_| {
                                    state.detail_confirm_open.set(false);
                                    state.hide_or_remove_game(&g_id_hide);
                                    state.overlay.set(ActiveOverlay::None);
                                    state.notify(if is_manual { "Removed from library" } else { "Hidden from library" });
                                },
                                ControllerGlyph { button: "A" }
                                span { if is_manual { "Remove" } else { "Hide" } }
                            }
                        }
                    }
                }
            }
        }
    }
}
