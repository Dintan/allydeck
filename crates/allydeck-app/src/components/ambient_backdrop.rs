use allydeck_core::artwork_color::{
    extract_hero_colors, get_cached_hero_colors, HeroAmbientColors,
};
use dioxus::prelude::*;

fn build_wash_gradient(colors: HeroAmbientColors) -> String {
    let [r1, g1, b1] = colors.primary;
    let [r2, g2, b2] = colors.secondary;
    format!(
        "background:\
        radial-gradient(ellipse 80% 68% at 72% 16%, rgba({r1},{g1},{b1},0.34) 0%, rgba({r1},{g1},{b1},0.13) 44%, transparent 76%),\
        radial-gradient(ellipse 68% 58% at 18% 82%, rgba({r2},{g2},{b2},0.22) 0%, rgba({r2},{g2},{b2},0.07) 46%, transparent 74%),\
        linear-gradient(180deg, rgba({r1},{g1},{b1},0.09) 0%, rgba(8,9,12,0.72) 56%, #08090c 100%);"
    )
}

/// Two-layer smooth crossfade ambient color wash derived from the focused game's
/// predominant hero artwork color (no raw hero image behind the viewport).
#[component]
pub fn AmbientBackdrop(art_url: Option<String>) -> Element {
    let mut layer_a = use_signal(HeroAmbientColors::default);
    let mut layer_b = use_signal(HeroAmbientColors::default);
    let mut active_a = use_signal(|| true);
    let mut req_seq = use_signal(|| 0u64);

    let mut apply_colors = move |next: HeroAmbientColors| {
        let is_a = *active_a.read();
        let current = if is_a { *layer_a.read() } else { *layer_b.read() };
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

    use_effect(use_reactive((&art_url,), move |(url_opt,)| {
        let seq = *req_seq.read() + 1;
        req_seq.set(seq);

        let Some(url) = url_opt else {
            apply_colors(HeroAmbientColors::default());
            return;
        };

        // Instantaneous 0ms path if already cached in memory / disk
        if let Some(cached) = get_cached_hero_colors(&url) {
            apply_colors(cached);
            return;
        }

        // Extract asynchronously and ignore if the user already scrolled away
        spawn(async move {
            let colors = extract_hero_colors(&url).await;
            if *req_seq.read() == seq {
                apply_colors(colors);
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
