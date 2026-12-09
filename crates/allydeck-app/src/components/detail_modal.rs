use crate::components::hero_stage::launch_game_action;
use crate::components::icons::{IconPlay, IconUpload, IconX};
use crate::state::{ActiveOverlay, DeckState};
use allydeck_core::hardware::dialogs::{pick_executable, pick_image};
use allydeck_core::metadata::{
    search_hltb_candidates, search_store_artwork, HltbResult, MetadataSearchOptions,
    StoreArtworkResult,
};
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
    let mut hltb_loading = use_signal(|| false);
    let mut hltb_results = use_signal(Vec::<HltbResult>::new);

    // Editable metadata & launch fields
    let mut edit_title = use_signal(|| game.title.clone());
    let mut edit_dev = use_signal(|| game.developer.clone().unwrap_or_default());
    let mut edit_pub = use_signal(|| game.publisher.clone().unwrap_or_default());
    let mut edit_summary = use_signal(|| game.summary.clone().unwrap_or_default());
    let mut edit_exe = use_signal(|| game.executable_path.clone().unwrap_or_default());
    let mut edit_uri = use_signal(|| game.launch_uri.clone());

    let cur_tab = state.detail_tab.read().clone();
    let cur_slot = art_slot.read().clone();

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
                steam_grid_db_key: if meta_cfg.steam_grid_db_api_key.is_empty() {
                    None
                } else {
                    Some(meta_cfg.steam_grid_db_api_key)
                },
                rawg_key: if meta_cfg.rawg_api_key.is_empty() {
                    None
                } else {
                    Some(meta_cfg.rawg_api_key)
                },
                developer: dev_hint.clone(),
                publisher: pub_hint.clone(),
                ..Default::default()
            };
            spawn(async move {
                let res = search_store_artwork(&query, &opts).await;
                art_results.set(Some(res));
                art_loading.set(false);
            });
        }
    };

    let apply_art = {
        let mut st = state.clone();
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
            st.notify("Artwork updated");
        }
    };

    let g_play = game.clone();
    let g_id_hide = game.id.clone();

    rsx! {
        div {
            class: "overlay-backdrop center",
            onclick: move |_| state.overlay.set(ActiveOverlay::None),
            div {
                class: "modal-sheet",
                onclick: move |ev| ev.stop_propagation(),

                div { class: "panel-header",
                    div {
                        div { class: "panel-title", "{game.title}" }
                        div { class: "panel-sub",
                            "{game.developer.clone().unwrap_or_else(|| game.source.clone())}"
                        }
                    }
                    div { style: "display:flex;gap:8px;",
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
                            onclick: move |_| state.overlay.set(ActiveOverlay::None),
                            IconX { size: 15 }
                        }
                    }
                }

                div { style: "padding:12px 20px 0;flex-shrink:0;",
                    div { class: "seg-rail cols-4",
                        for (id, label) in [
                            ("overview", "Overview & HLTB"),
                            ("artwork", "Artwork"),
                            ("metadata", "Metadata"),
                            ("launch", "Launch & Files"),
                        ] {
                            {
                                let tid = id.to_string();
                                let active = cur_tab == id;
                                let mut run_search_clone = run_art_search.clone();
                                rsx! {
                                    button {
                                        key: "{id}",
                                        class: if active { "seg-btn active" } else { "seg-btn" },
                                        onclick: move |_| {
                                            state.detail_tab.set(tid.clone());
                                            if (tid == "artwork" || tid == "metadata") && art_results.read().is_none() {
                                                run_search_clone();
                                            }
                                        },
                                        "{label}"
                                    }
                                }
                            }
                        }
                    }
                }

                div { class: "panel-body",
                    // TAB 1: OVERVIEW & HLTB
                    if cur_tab == "overview" {
                        if let Some(ref s) = game.summary {
                            div { class: "card-block",
                                span { style: "font-size:13px;font-weight:600;", "About" }
                                p { style: "font-size:13.5px;line-height:1.55;color:var(--body);", "{s}" }
                            }
                        }

                        div { class: "card-block",
                            div { class: "row-between",
                                span { style: "font-size:13px;font-weight:600;", "HowLongToBeat" }
                                button {
                                    class: "btn-secondary btn-sm",
                                    disabled: *hltb_loading.read(),
                                    onclick: {
                                        let q = game.title.clone();
                                        move |_| {
                                            hltb_loading.set(true);
                                            let q = q.clone();
                                            spawn(async move {
                                                let res = search_hltb_candidates(&q).await;
                                                hltb_results.set(res);
                                                hltb_loading.set(false);
                                            });
                                        }
                                    },
                                    if *hltb_loading.read() { "Searching..." } else { "Fetch HLTB" }
                                }
                            }
                            if let Some(ref h) = game.hltb {
                                div { style: "display:grid;grid-template-columns:repeat(3,1fr);gap:8px;text-align:center;", class: "tabular",
                                    div { style: "padding:10px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                        div { style: "font-size:11px;color:var(--muted);", "Main story" }
                                        div { style: "font-size:18px;font-weight:700;", "{h.main}h" }
                                    }
                                    div { style: "padding:10px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                        div { style: "font-size:11px;color:var(--muted);", "Main + Extra" }
                                        div { style: "font-size:18px;font-weight:700;", "{h.extra}h" }
                                    }
                                    div { style: "padding:10px;border-radius:8px;background:rgba(0,0,0,0.3);",
                                        div { style: "font-size:11px;color:var(--muted);", "Completionist" }
                                        div { style: "font-size:18px;font-weight:700;", "{h.completionist}h" }
                                    }
                                }
                            }
                            for cand in hltb_results.read().clone() {
                                {
                                    let g_clone = game.clone();
                                    let c = cand.clone();
                                    let cname = c.game_name.clone().unwrap_or_else(|| "Match".to_string());
                                    rsx! {
                                        div {
                                            class: "row-between",
                                            style: "padding:8px 10px;border-radius:8px;background:rgba(0,0,0,0.28);cursor:pointer;",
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
                                                state.notify("HowLongToBeat updated");
                                            },
                                            span { style: "font-size:13px;", "{cname}" }
                                            span { class: "tabular", style: "font-size:12px;color:var(--muted);",
                                                "Main {c.main}h / Extra {c.extra}h / 100% {c.completionist}h"
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // TAB 2: ARTWORK (Full Multi-Source Steam / GOG / Epic / SteamGridDB + Native STA Upload)
                    if cur_tab == "artwork" {
                        div { class: "card-block",
                            div { style: "display:flex;gap:8px;flex-wrap:wrap;",
                                input {
                                    class: "text-input",
                                    style: "flex:1;min-width:200px;",
                                    placeholder: "Search Steam, GOG, Epic & SteamGridDB...",
                                    value: "{search_title}",
                                    oninput: move |ev| search_title.set(ev.value()),
                                }
                                button {
                                    class: "btn-primary btn-sm",
                                    disabled: *art_loading.read(),
                                    onclick: {
                                        let mut run = run_art_search.clone();
                                        move |_| run()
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
                                                class: if active { "seg-btn active" } else { "seg-btn" },
                                                onclick: move |_| art_slot.set(sv.clone()),
                                                "{lbl}"
                                            }
                                        }
                                    }
                                }
                            }

                            div { style: "display:flex;gap:8px;",
                                input {
                                    class: "text-input",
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
                                        div { style: "text-align:center;padding:24px;color:var(--muted);font-size:13px;",
                                            "No results for this slot. Try another search term or upload an image."
                                        }
                                    } else {
                                        div { class: "art-grid",
                                            for item in items.iter().take(24) {
                                                {
                                                    let u = item.url.clone();
                                                    let thumb = item.thumb.clone();
                                                    let src = item.source.clone();
                                                    let slot = cur_slot.clone();
                                                    let mut apply = apply_art.clone();
                                                    rsx! {
                                                        div {
                                                            key: "{item.id}",
                                                            class: if wide { "art-thumb wide" } else { "art-thumb" },
                                                            onclick: move |_| apply(&slot, Some(u.clone())),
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

                    // TAB 3: METADATA (Multi-Source Candidates + Manual Editor)
                    if cur_tab == "metadata" {
                        if let Some(ref res) = *art_results.read() {
                            if !res.candidates.is_empty() {
                                div { class: "card-block",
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
                                                    class: "row-between",
                                                    style: "padding:9px 11px;border-radius:8px;background:rgba(0,0,0,0.3);border:1px solid var(--hairline);cursor:pointer;",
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
                                                        edit_summary.set(updated.summary.clone().unwrap_or_default());
                                                        state.update_game(updated);
                                                        state.notify(format!("Applied {} metadata", c.provider));
                                                    },
                                                    div {
                                                        div { style: "font-size:13px;font-weight:600;", "{c.title}" }
                                                        div { style: "font-size:11.5px;color:var(--muted);", "{sub}" }
                                                    }
                                                    span { style: "font-size:12px;color:var(--cobalt);font-weight:600;", "Apply" }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        div { class: "card-block",
                            span { style: "font-size:12.5px;color:var(--muted);", "Title" }
                            input { class: "text-input", value: "{edit_title}", oninput: move |ev| edit_title.set(ev.value()) }
                            span { style: "font-size:12.5px;color:var(--muted);", "Developer" }
                            input { class: "text-input", value: "{edit_dev}", oninput: move |ev| edit_dev.set(ev.value()) }
                            span { style: "font-size:12.5px;color:var(--muted);", "Publisher" }
                            input { class: "text-input", value: "{edit_pub}", oninput: move |ev| edit_pub.set(ev.value()) }
                            span { style: "font-size:12.5px;color:var(--muted);", "Summary" }
                            textarea {
                                class: "text-area",
                                rows: "4",
                                value: "{edit_summary}",
                                oninput: move |ev| edit_summary.set(ev.value()),
                            }
                            button {
                                class: "btn-primary btn-sm",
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
                                        let s = edit_summary.read().trim().to_string();
                                        updated.summary = if s.is_empty() { None } else { Some(s) };
                                        state.update_game(updated);
                                        state.notify("Metadata saved");
                                    }
                                },
                                "Save metadata"
                            }
                        }
                    }

                    // TAB 4: LAUNCH & FILES
                    if cur_tab == "launch" {
                        div { class: "card-block",
                            span { style: "font-size:12.5px;color:var(--muted);", "Executable path" }
                            div { style: "display:flex;gap:8px;",
                                input { class: "text-input", value: "{edit_exe}", oninput: move |ev| edit_exe.set(ev.value()) }
                                button {
                                    class: "btn-secondary btn-sm",
                                    onclick: move |_| {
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
                            span { style: "font-size:12.5px;color:var(--muted);", "Launch URI" }
                            input { class: "text-input", value: "{edit_uri}", oninput: move |ev| edit_uri.set(ev.value()) }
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
                                            state.notify("Launch target saved");
                                        }
                                    },
                                    "Save launch target"
                                }
                                button {
                                    class: "btn-danger btn-sm",
                                    onclick: move |_| {
                                        state.hide_or_remove_game(&g_id_hide);
                                        state.overlay.set(ActiveOverlay::None);
                                        state.notify("Removed from library");
                                    },
                                    if game.id.starts_with("manual_") { "Remove game" } else { "Hide from library" }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
