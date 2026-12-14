use crate::allydeck_user_dir;
use base64::Engine;
use image::GenericImageView;
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;
use std::time::Duration;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct HeroAmbientColors {
    pub primary: [u8; 3],
    pub secondary: [u8; 3],
}

impl Default for HeroAmbientColors {
    fn default() -> Self {
        // Subtle obsidian-slate / crimson hint when no artwork is available
        Self {
            primary: [54, 62, 82],
            secondary: [92, 24, 42],
        }
    }
}

static COLOR_CACHE: Lazy<Mutex<HashMap<String, HeroAmbientColors>>> =
    Lazy::new(|| Mutex::new(load_color_cache()));

static HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(4))
        .pool_max_idle_per_host(6)
        .user_agent("AllyDeck/3.3")
        .build()
        .unwrap_or_else(|_| reqwest::Client::new())
});

fn cache_path() -> std::path::PathBuf {
    allydeck_user_dir().join("hero_colors.json")
}

fn load_color_cache() -> HashMap<String, HeroAmbientColors> {
    std::fs::read_to_string(cache_path())
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_color_cache(map: &HashMap<String, HeroAmbientColors>) {
    if let Ok(json) = serde_json::to_string(map) {
        let tmp = cache_path().with_extension("json.tmp");
        if std::fs::write(&tmp, json).is_ok() {
            let _ = std::fs::rename(&tmp, cache_path());
        }
    }
}

/// Instant in-memory cache lookup (0 ms) for already-extracted artwork URLs.
pub fn get_cached_hero_colors(url: &str) -> Option<HeroAmbientColors> {
    COLOR_CACHE.lock().get(url).copied()
}

/// Extracts (or retrieves cached) predominant & secondary ambient colors from
/// a hero/cover artwork URL, local file path, or data URI.
pub async fn extract_hero_colors(url: &str) -> HeroAmbientColors {
    let key = url.trim().to_string();
    if key.is_empty() {
        return HeroAmbientColors::default();
    }
    if let Some(hit) = COLOR_CACHE.lock().get(&key).copied() {
        return hit;
    }

    let Some(bytes) = load_image_bytes(&key).await else {
        return HeroAmbientColors::default();
    };
    let colors = tokio::task::spawn_blocking(move || compute_predominant_colors(&bytes))
        .await
        .ok()
        .flatten();
    let Some(colors) = colors else {
        return HeroAmbientColors::default();
    };

    let mut guard = COLOR_CACHE.lock();
    guard.insert(key, colors);
    save_color_cache(&guard);
    colors
}

async fn load_image_bytes(url: &str) -> Option<Vec<u8>> {
    // 0. Custom local artwork served by AllyDeck's allydeck-art:// protocol
    if url.starts_with("allydeck-art://") || url.contains("allydeck-art.localhost/") {
        if let Some(fname) = url.rsplit('/').next() {
            let clean = fname.split('?').next().unwrap_or(fname);
            if let Ok(decoded) = urlencoding::decode(clean) {
                let safe = Path::new(decoded.as_ref())
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("");
                if !safe.is_empty() {
                    let full = crate::storage::custom_artwork_dir().join(safe);
                    if let Ok(bytes) = tokio::fs::read(&full).await {
                        return Some(bytes);
                    }
                }
            }
        }
    }

    // 1. Local image proxy URL from AllyDeck's embedded server -> read disk directly
    if let Some(idx) = url.find("/api/local-image?path=") {
        let encoded = &url[idx + "/api/local-image?path=".len()..];
        let encoded = encoded.split('&').next().unwrap_or(encoded);
        if let Ok(decoded) = urlencoding::decode(encoded) {
            if let Ok(bytes) = tokio::fs::read(decoded.as_ref()).await {
                return Some(bytes);
            }
        }
    }

    // 2. Base64 data URI
    if let Some(rest) = url.strip_prefix("data:") {
        if let Some((_, b64)) = rest.split_once(";base64,") {
            return base64::engine::general_purpose::STANDARD.decode(b64).ok();
        }
    }

    // 3. Direct local filesystem path
    if !url.starts_with("http://") && !url.starts_with("https://") {
        let p = Path::new(url);
        if p.is_file() {
            return tokio::fs::read(p).await.ok();
        }
        return None;
    }

    // 4. Remote HTTP/HTTPS artwork URL (pooled keep-alive client, zero CORS restrictions)
    let resp = HTTP_CLIENT.get(url).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.bytes().await.ok().map(|b| b.to_vec())
}

fn compute_predominant_colors(bytes: &[u8]) -> Option<HeroAmbientColors> {
    let img = image::load_from_memory(bytes).ok()?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return None;
    }

    // Sample a fast ~36x24 grid across the image
    let step_x = (w / 36).max(1);
    let step_y = (h / 24).max(1);

    // 12 hue buckets (30 degrees each) + 1 neutral fallback bucket
    #[derive(Default, Clone, Copy)]
    struct Bucket {
        weight: f64,
        r: f64,
        g: f64,
        b: f64,
    }

    let mut hue_buckets = [Bucket::default(); 12];
    let mut neutral = Bucket::default();

    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            let p = img.get_pixel(x, y);
            if p[3] >= 128 {
                let r = p[0] as f64 / 255.0;
                let g = p[1] as f64 / 255.0;
                let b = p[2] as f64 / 255.0;
                let (hue, sat, val) = rgb_to_hsv(r, g, b);

                // Ignore crushed black and blown-out white highlights
                if val > 0.10 && !(val > 0.94 && sat < 0.14) {
                    if sat >= 0.14 {
                        // Prefer characteristic mid-bright saturated tones
                        let val_boost = if (0.22..=0.88).contains(&val) { 1.25 } else { 0.7 };
                        let weight = (0.30 + sat * 1.65) * val_boost;
                        let idx = ((hue / 30.0).floor() as usize) % 12;
                        hue_buckets[idx].weight += weight;
                        hue_buckets[idx].r += r * weight;
                        hue_buckets[idx].g += g * weight;
                        hue_buckets[idx].b += b * weight;
                    } else {
                        neutral.weight += 0.5;
                        neutral.r += r * 0.5;
                        neutral.g += g * 0.5;
                        neutral.b += b * 0.5;
                    }
                }
            }
            x += step_x;
        }
        y += step_y;
    }

    // Find top hue bucket
    let mut ranked: Vec<(usize, f64)> = hue_buckets
        .iter()
        .enumerate()
        .filter(|(_, b)| b.weight > 0.0)
        .map(|(i, b)| (i, b.weight))
        .collect();
    ranked.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));

    let primary_rgb = if let Some(&(best_idx, _)) = ranked.first() {
        let b = hue_buckets[best_idx];
        tune_for_oled_backdrop(b.r / b.weight, b.g / b.weight, b.b / b.weight)
    } else if neutral.weight > 0.0 {
        tune_for_oled_backdrop(
            neutral.r / neutral.weight,
            neutral.g / neutral.weight,
            neutral.b / neutral.weight,
        )
    } else {
        return Some(HeroAmbientColors::default());
    };

    // Pick a complementary/secondary bucket at least 2 hue bins (~60 deg) away if significant
    let secondary_rgb = if let Some(&(best_idx, best_w)) = ranked.first() {
        let second = ranked.iter().skip(1).find(|&&(idx, w)| {
            let dist = idx.abs_diff(best_idx);
            let circ_dist = dist.min(12 - dist);
            circ_dist >= 2 && w >= best_w * 0.22
        });
        if let Some(&(sec_idx, _)) = second {
            let b = hue_buckets[sec_idx];
            tune_for_oled_backdrop(b.r / b.weight, b.g / b.weight, b.b / b.weight)
        } else {
            // Subtle darker shade of primary
            [
                (primary_rgb[0] as f64 * 0.72) as u8,
                (primary_rgb[1] as f64 * 0.72) as u8,
                (primary_rgb[2] as f64 * 0.78) as u8,
            ]
        }
    } else {
        primary_rgb
    };

    Some(HeroAmbientColors {
        primary: primary_rgb,
        secondary: secondary_rgb,
    })
}

/// Keeps the ambient color rich and atmospheric on an obsidian (#08090c) screen
/// without washing out white text or becoming muddy/neon.
fn tune_for_oled_backdrop(r: f64, g: f64, b: f64) -> [u8; 3] {
    let (h, s, v) = rgb_to_hsv(r, g, b);
    let s_clamped = s.clamp(0.18, 0.78);
    let v_clamped = v.clamp(0.38, 0.74);
    let (nr, ng, nb) = hsv_to_rgb(h, s_clamped, v_clamped);
    [
        (nr * 255.0).round().clamp(0.0, 255.0) as u8,
        (ng * 255.0).round().clamp(0.0, 255.0) as u8,
        (nb * 255.0).round().clamp(0.0, 255.0) as u8,
    ]
}

fn rgb_to_hsv(r: f64, g: f64, b: f64) -> (f64, f64, f64) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let delta = max - min;

    let h = if delta < 1e-6 {
        0.0
    } else if (max - r).abs() < 1e-6 {
        60.0 * (((g - b) / delta) % 6.0)
    } else if (max - g).abs() < 1e-6 {
        60.0 * (((b - r) / delta) + 2.0)
    } else {
        60.0 * (((r - g) / delta) + 4.0)
    };
    let h = if h < 0.0 { h + 360.0 } else { h };
    let s = if max < 1e-6 { 0.0 } else { delta / max };
    (h, s, max)
}

fn hsv_to_rgb(h: f64, s: f64, v: f64) -> (f64, f64, f64) {
    let c = v * s;
    let x = c * (1.0 - (((h / 60.0) % 2.0) - 1.0).abs());
    let m = v - c;
    let (r1, g1, b1) = if h < 60.0 {
        (c, x, 0.0)
    } else if h < 120.0 {
        (x, c, 0.0)
    } else if h < 180.0 {
        (0.0, c, x)
    } else if h < 240.0 {
        (0.0, x, c)
    } else if h < 300.0 {
        (x, 0.0, c)
    } else {
        (c, 0.0, x)
    };
    (r1 + m, g1 + m, b1 + m)
}
