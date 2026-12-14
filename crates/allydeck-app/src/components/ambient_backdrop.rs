use allydeck_core::artwork_color::{
    extract_hero_colors, get_cached_hero_colors, HeroAmbientColors,
};
use dioxus::prelude::*;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

fn build_wash_gradient(colors: HeroAmbientColors) -> String {
    let [r1, g1, b1] = colors.primary;
    let [r2, g2, b2] = colors.secondary;
    format!(
        "background:\
        radial-gradient(ellipse 80% 68% at 72% 16%, rgba({r1},{g1},{b1},0.36) 0%, rgba({r1},{g1},{b1},0.14) 44%, transparent 76%),\
        radial-gradient(ellipse 68% 58% at 18% 82%, rgba({r2},{g2},{b2},0.24) 0%, rgba({r2},{g2},{b2},0.08) 46%, transparent 74%),\
        linear-gradient(180deg, rgba({r1},{g1},{b1},0.10) 0%, rgba(8,9,12,0.72) 56%, #08090c 100%);"
    )
}

/// Two-layer smooth crossfade ambient color wash derived from the focused game's
/// predominant hero artwork color (no raw hero image behind the viewport).
#[component]
pub fn AmbientBackdrop(art_url: Option<String>, prefetch_urls: Vec<String>) -> Element {
    let mut layer_a = use_signal(HeroAmbientColors::default);
    let mut layer_b = use_signal(HeroAmbientColors::default);
    let mut active_a = use_signal(|| true);
    // Use a non-reactive AtomicU64 for cancellation so use_effect NEVER subscribes to it
    let req_seq = use_hook(|| Arc::new(AtomicU64::new(0)));

    let mut apply_colors = move |next: HeroAmbientColors| {
        // Strictly use .peek() so calling apply_colors inside use_effect never creates a reactive loop
        let is_a = *active_a.peek();
        let current = if is_a { *layer_a.peek() } else { *layer_b.peek() };
        if next != current {
            if is_a {
                layer_b.set(next);
                active_a.set(false);
            } else {
                layer_a.set(next);
                active_a.set(true);
            }
        }
    };

    let seq_for_effect = Arc::clone(&req_seq);
    use_effect(use_reactive((&art_url,), move |(url_opt,)| {
        let seq = seq_for_effect.fetch_add(1, Ordering::SeqCst) + 1;

        let Some(url) = url_opt else {
            apply_colors(HeroAmbientColors::default());
            return;
        };

        // Instantaneous 0ms path if already cached in memory / disk
        if let Some(cached) = get_cached_hero_colors(&url) {
            apply_colors(cached);
            return;
        }

        let seq_check = Arc::clone(&seq_for_effect);
        spawn(async move {
            let colors = extract_hero_colors(&url).await;
            if seq_check.load(Ordering::SeqCst) == seq {
                apply_colors(colors);
            }
        });
    }));

    // Quietly pre-warm neighbor games' hero colors so scrolling feels 0ms instant
    use_effect(use_reactive((&prefetch_urls,), move |(urls,)| {
        let missing: Vec<String> = urls
            .into_iter()
            .filter(|u| !u.is_empty() && get_cached_hero_colors(u).is_none())
            .collect();
        if missing.is_empty() {
            return;
        }
        spawn(async move {
            for u in missing {
                let _ = extract_hero_colors(&u).await;
            }
        });
    }));

    let a_colors = *layer_a.read();
    let b_colors = *layer_b.read();
    let is_a = *active_a.read();

    let style_a = format!(
        "{}opacity:{};",
        build_wash_gradient(a_colors),
        if is_a { "1" } else { "0" }
    );
    let style_b = format!(
        "{}opacity:{};",
        build_wash_gradient(b_colors),
        if !is_a { "1" } else { "0" }
    );

    rsx! {
        div { class: "backdrop-layer",
            div { class: "backdrop-wash", style: "{style_a}" }
            div { class: "backdrop-wash", style: "{style_b}" }
            div { class: "backdrop-scrim" }
        }
    }
}
