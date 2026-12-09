use crate::title_match::{
    is_close_title_match, pick_best_title_match, score_title_match, search_query_variants,
};
use once_cell::sync::Lazy;
use parking_lot::Mutex;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const UA: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

static HTTP_CLIENT: Lazy<reqwest::Client> = Lazy::new(|| {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(12))
        .user_agent(UA)
        .build()
        .expect("reqwest client")
});

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnifiedGameMetadata {
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating_desc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hero_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_provider: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetadataSearchOptions {
    pub steam_grid_db_key: Option<String>,
    pub rawg_key: Option<String>,
    pub igdb_client_id: Option<String>,
    pub igdb_client_secret: Option<String>,
    pub the_games_db_key: Option<String>,
    pub developer: Option<String>,
    pub publisher: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreArtItem {
    pub id: String,
    pub url: String,
    pub thumb: String,
    pub score: i32,
    pub style: String,
    pub source: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetadataCandidate {
    pub provider: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub developer: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub publisher: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rating_desc: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub genres: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cover_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hero_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub logo_url: Option<String>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreArtworkResult {
    pub metadata: Option<UnifiedGameMetadata>,
    pub candidates: Vec<MetadataCandidate>,
    pub covers: Vec<StoreArtItem>,
    pub square_covers: Vec<StoreArtItem>,
    pub heroes: Vec<StoreArtItem>,
    pub logos: Vec<StoreArtItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HltbResult {
    pub main: u32,
    pub extra: u32,
    pub completionist: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hltb_id: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub game_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub release_year: Option<u32>,
}

fn strip_html(raw: &str) -> String {
    static TAG_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"<[^>]+>").unwrap());
    TAG_RE
        .replace_all(raw, " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn dedupe_art(items: Vec<StoreArtItem>) -> Vec<StoreArtItem> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let norm = item.url.trim().to_lowercase();
        if !norm.is_empty() && seen.insert(norm) {
            out.push(item);
        }
    }
    out
}

pub async fn fetch_steam_metadata(title: &str) -> Option<UnifiedGameMetadata> {
    let url = format!(
        "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
        urlencoding::encode(title)
    );
    let data: serde_json::Value = HTTP_CLIENT.get(&url).send().await.ok()?.json().await.ok()?;
    let items = data.get("items")?.as_array()?;
    let best = pick_best_title_match(
        title,
        items,
        |it| it.get("name").and_then(|v| v.as_str()).unwrap_or(""),
        200,
    )?;
    let app_id = best.get("id")?.as_u64()?;
    let fallback_name = best
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(title)
        .to_string();

    let details_url = format!(
        "https://store.steampowered.com/api/appdetails?appids={app_id}&l=english&cc=US"
    );
    let details_json: serde_json::Value = HTTP_CLIENT
        .get(&details_url)
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let app_entry = details_json.get(app_id.to_string())?;
    if !app_entry.get("success").and_then(|v| v.as_bool()).unwrap_or(false) {
        return None;
    }
    let d = app_entry.get("data")?;
    let name = d
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&fallback_name)
        .to_string();
    let summary = d
        .get("short_description")
        .and_then(|v| v.as_str())
        .map(strip_html)
        .filter(|s| !s.is_empty());
    let developer = d
        .get("developers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let publisher = d
        .get("publishers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let release_date = d
        .get("release_date")
        .and_then(|v| v.get("date"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .filter(|s| !s.is_empty());
    let genres = d
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|g| g.get("description").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .filter(|g| !g.is_empty());
    let rating = d
        .get("metacritic")
        .and_then(|v| v.get("score"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32);

    Some(UnifiedGameMetadata {
        title: name,
        summary,
        developer,
        publisher,
        release_date,
        rating,
        rating_desc: rating.map(|_| "Metacritic".to_string()),
        genres,
        cover_url: Some(format!(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_600x900_2x.jpg"
        )),
        hero_url: Some(format!(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_hero.jpg"
        )),
        logo_url: Some(format!(
            "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/logo.png"
        )),
        source_provider: Some("Steam".to_string()),
    })
}

pub async fn fetch_gog_metadata(title: &str) -> Option<UnifiedGameMetadata> {
    let url = format!(
        "https://catalog.gog.com/v1/catalog?limit=8&query=like:{}&productType=in:game,pack&locale=en-US",
        urlencoding::encode(title)
    );
    let data: serde_json::Value = HTTP_CLIENT.get(&url).send().await.ok()?.json().await.ok()?;
    let products = data.get("products")?.as_array()?;
    let best = pick_best_title_match(
        title,
        products,
        |p| p.get("title").and_then(|v| v.as_str()).unwrap_or(""),
        200,
    )?;
    let name = best.get("title")?.as_str()?.to_string();
    let developer = best
        .get("developers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let publisher = best
        .get("publishers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let release_date = best
        .get("releaseDate")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let genres = best
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|g| g.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .filter(|g| !g.is_empty());
    let cover_url = best
        .get("coverVertical")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let hero_url = best
        .get("coverHorizontal")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Some(UnifiedGameMetadata {
        title: name,
        summary: None,
        developer,
        publisher,
        release_date,
        rating: None,
        rating_desc: None,
        genres,
        cover_url,
        hero_url,
        logo_url: None,
        source_provider: Some("GOG".to_string()),
    })
}

pub async fn fetch_rawg_metadata(title: &str, rawg_key: &str) -> Option<UnifiedGameMetadata> {
    if rawg_key.trim().is_empty() {
        return None;
    }
    let url = format!(
        "https://api.rawg.io/api/games?key={}&search={}&page_size=6",
        urlencoding::encode(rawg_key),
        urlencoding::encode(title)
    );
    let data: serde_json::Value = HTTP_CLIENT.get(&url).send().await.ok()?.json().await.ok()?;
    let results = data.get("results")?.as_array()?;
    let best = pick_best_title_match(
        title,
        results,
        |g| g.get("name").and_then(|v| v.as_str()).unwrap_or(""),
        200,
    )?;
    let id = best.get("id")?.as_u64()?;
    let detail_url = format!(
        "https://api.rawg.io/api/games/{id}?key={}",
        urlencoding::encode(rawg_key)
    );
    let d: serde_json::Value = HTTP_CLIENT
        .get(&detail_url)
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let name = d.get("name").and_then(|v| v.as_str()).unwrap_or(title).to_string();
    let summary = d
        .get("description_raw")
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let developer = d
        .get("developers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let publisher = d
        .get("publishers")
        .and_then(|v| v.as_array())
        .and_then(|a| a.first())
        .and_then(|v| v.get("name"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let release_date = d
        .get("released")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let rating = d.get("metacritic").and_then(|v| v.as_u64()).map(|n| n as u32);
    let genres = d
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|g| g.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .filter(|g| !g.is_empty());
    let hero_url = d
        .get("background_image")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    Some(UnifiedGameMetadata {
        title: name,
        summary,
        developer,
        publisher,
        release_date,
        rating,
        rating_desc: rating.map(|_| "Metacritic".to_string()),
        genres,
        cover_url: hero_url.clone(),
        hero_url,
        logo_url: None,
        source_provider: Some("RAWG".to_string()),
    })
}

pub async fn resolve_multi_source_metadata(
    title: &str,
    opts: &MetadataSearchOptions,
) -> Option<UnifiedGameMetadata> {
    let (steam, gog, rawg) = tokio::join!(
        fetch_steam_metadata(title),
        fetch_gog_metadata(title),
        async {
            if let Some(ref k) = opts.rawg_key {
                fetch_rawg_metadata(title, k).await
            } else {
                None
            }
        }
    );

    let mut merged = steam.or(gog).or(rawg)?;
    if let Some(g) = fetch_gog_metadata(title).await {
        if merged.developer.is_none() {
            merged.developer = g.developer;
        }
        if merged.publisher.is_none() {
            merged.publisher = g.publisher;
        }
        if merged.release_date.is_none() {
            merged.release_date = g.release_date;
        }
        if merged.cover_url.is_none() {
            merged.cover_url = g.cover_url;
        }
        if merged.hero_url.is_none() {
            merged.hero_url = g.hero_url;
        }
    }
    Some(merged)
}

pub async fn search_store_artwork(
    title: &str,
    opts: &MetadataSearchOptions,
) -> StoreArtworkResult {
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return StoreArtworkResult::default();
    }

    let variants = search_query_variants(clean_title);
    let mut covers = Vec::new();
    let mut square_covers = Vec::new();
    let mut heroes = Vec::new();
    let mut logos = Vec::new();
    let mut candidates = Vec::new();

    // 1. Steam search
    let steam_fut = async {
        let mut s_covers = Vec::new();
        let mut s_heroes = Vec::new();
        let mut s_logos = Vec::new();
        let mut s_cands = Vec::new();
        let mut by_id: HashMap<u64, String> = HashMap::new();

        for term in variants.iter().take(3) {
            let url = format!(
                "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
                urlencoding::encode(term)
            );
            if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
                        for it in items.iter().take(6) {
                            if let (Some(id), Some(name)) = (
                                it.get("id").and_then(|v| v.as_u64()),
                                it.get("name").and_then(|v| v.as_str()),
                            ) {
                                by_id.entry(id).or_insert_with(|| name.to_string());
                            }
                        }
                    }
                }
            }
        }

        let mut ranked: Vec<(u64, String, i32)> = by_id
            .into_iter()
            .map(|(id, name)| {
                let sc = score_title_match(clean_title, &name);
                (id, name, sc)
            })
            .filter(|(_, _, sc)| *sc >= 120)
            .collect();
        ranked.sort_by(|a, b| b.2.cmp(&a.2));

        for (app_id, name, sc) in ranked.into_iter().take(4) {
            let cover = format!(
                "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_600x900_2x.jpg"
            );
            let hero = format!(
                "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/library_hero.jpg"
            );
            let logo = format!(
                "https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}/logo.png"
            );

            s_covers.push(StoreArtItem {
                id: format!("steam_cover_{app_id}"),
                url: cover.clone(),
                thumb: cover.clone(),
                score: sc,
                style: "alternate".to_string(),
                source: "Steam".to_string(),
                name: Some(name.clone()),
            });
            s_heroes.push(StoreArtItem {
                id: format!("steam_hero_{app_id}"),
                url: hero.clone(),
                thumb: hero.clone(),
                score: sc,
                style: "alternate".to_string(),
                source: "Steam".to_string(),
                name: Some(name.clone()),
            });
            s_logos.push(StoreArtItem {
                id: format!("steam_logo_{app_id}"),
                url: logo.clone(),
                thumb: logo.clone(),
                score: sc,
                style: "white".to_string(),
                source: "Steam".to_string(),
                name: Some(name.clone()),
            });

            // Fetch appdetails for top 2 matches
            if s_cands.len() < 2 {
                let d_url = format!(
                    "https://store.steampowered.com/api/appdetails?appids={app_id}&l=english&cc=US"
                );
                if let Ok(resp) = HTTP_CLIENT.get(&d_url).send().await {
                    if let Ok(dj) = resp.json::<serde_json::Value>().await {
                        if let Some(d) = dj
                            .get(app_id.to_string())
                            .and_then(|e| e.get("data"))
                        {
                            let rating = d
                                .get("metacritic")
                                .and_then(|m| m.get("score"))
                                .and_then(|v| v.as_u64())
                                .map(|n| n as u32);
                            s_cands.push(MetadataCandidate {
                                provider: "Steam".to_string(),
                                title: d
                                    .get("name")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or(&name)
                                    .to_string(),
                                developer: d
                                    .get("developers")
                                    .and_then(|v| v.as_array())
                                    .and_then(|a| a.first())
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string()),
                                publisher: d
                                    .get("publishers")
                                    .and_then(|v| v.as_array())
                                    .and_then(|a| a.first())
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string()),
                                release_date: d
                                    .get("release_date")
                                    .and_then(|v| v.get("date"))
                                    .and_then(|v| v.as_str())
                                    .map(|s| s.to_string()),
                                rating,
                                rating_desc: rating.map(|_| "Metacritic".to_string()),
                                genres: d
                                    .get("genres")
                                    .and_then(|v| v.as_array())
                                    .map(|a| {
                                        a.iter()
                                            .filter_map(|g| {
                                                g.get("description")
                                                    .and_then(|v| v.as_str())
                                                    .map(|s| s.to_string())
                                            })
                                            .collect()
                                    }),
                                summary: d
                                    .get("short_description")
                                    .and_then(|v| v.as_str())
                                    .map(strip_html),
                                cover_url: Some(cover),
                                hero_url: Some(hero),
                                logo_url: Some(logo),
                            });
                        }
                    }
                }
            }
        }
        (s_covers, s_heroes, s_logos, s_cands)
    };

    // 2. GOG search
    let gog_fut = async {
        let mut g_covers = Vec::new();
        let mut g_heroes = Vec::new();
        let mut g_cands = Vec::new();
        let url = format!(
            "https://catalog.gog.com/v1/catalog?limit=8&query=like:{}&productType=in:game,pack&locale=en-US",
            urlencoding::encode(clean_title)
        );
        if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(products) = json.get("products").and_then(|v| v.as_array()) {
                    for p in products.iter().take(4) {
                        let Some(name) = p.get("title").and_then(|v| v.as_str()) else {
                            continue;
                        };
                        let sc = score_title_match(clean_title, name);
                        if sc < 120 {
                            continue;
                        }
                        let id = p.get("id").and_then(|v| v.as_str()).unwrap_or("0");
                        let cover = p.get("coverVertical").and_then(|v| v.as_str()).map(|s| s.to_string());
                        let hero = p.get("coverHorizontal").and_then(|v| v.as_str()).map(|s| s.to_string());
                        if let Some(ref c) = cover {
                            g_covers.push(StoreArtItem {
                                id: format!("gog_cover_{id}"),
                                url: c.clone(),
                                thumb: c.clone(),
                                score: sc,
                                style: "alternate".to_string(),
                                source: "GOG".to_string(),
                                name: Some(name.to_string()),
                            });
                        }
                        if let Some(ref h) = hero {
                            g_heroes.push(StoreArtItem {
                                id: format!("gog_hero_{id}"),
                                url: h.clone(),
                                thumb: h.clone(),
                                score: sc,
                                style: "alternate".to_string(),
                                source: "GOG".to_string(),
                                name: Some(name.to_string()),
                            });
                        }
                        g_cands.push(MetadataCandidate {
                            provider: "GOG".to_string(),
                            title: name.to_string(),
                            developer: p
                                .get("developers")
                                .and_then(|v| v.as_array())
                                .and_then(|a| a.first())
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            publisher: p
                                .get("publishers")
                                .and_then(|v| v.as_array())
                                .and_then(|a| a.first())
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            release_date: p
                                .get("releaseDate")
                                .and_then(|v| v.as_str())
                                .map(|s| s.to_string()),
                            rating: None,
                            rating_desc: None,
                            genres: p.get("genres").and_then(|v| v.as_array()).map(|a| {
                                a.iter()
                                    .filter_map(|g| {
                                        g.get("name").and_then(|v| v.as_str()).map(|s| s.to_string())
                                    })
                                    .collect()
                            }),
                            summary: None,
                            cover_url: cover,
                            hero_url: hero,
                            logo_url: None,
                        });
                    }
                }
            }
        }
        (g_covers, g_heroes, g_cands)
    };

    // 3. SteamGridDB (if API key provided)
    let sgdb_fut = async {
        let mut sg_covers = Vec::new();
        let mut sg_squares = Vec::new();
        let mut sg_heroes = Vec::new();
        let mut sg_logos = Vec::new();
        let Some(ref key) = opts.steam_grid_db_key else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };
        if key.trim().is_empty() {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        }
        let auth = format!("Bearer {}", key.trim());
        let search_url = format!(
            "https://www.steamgriddb.com/api/v2/search/autocomplete/{}",
            urlencoding::encode(clean_title)
        );
        let Ok(resp) = HTTP_CLIENT
            .get(&search_url)
            .header("Authorization", &auth)
            .send()
            .await
        else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };
        let Ok(json) = resp.json::<serde_json::Value>().await else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };
        let Some(games) = json.get("data").and_then(|v| v.as_array()) else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };
        let Some(best) = pick_best_title_match(
            clean_title,
            games,
            |g| g.get("name").and_then(|v| v.as_str()).unwrap_or(""),
            150,
        ) else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };
        let Some(gid) = best.get("id").and_then(|v| v.as_u64()) else {
            return (sg_covers, sg_squares, sg_heroes, sg_logos);
        };

        let fetch_kind = |url: String| {
            let auth = auth.clone();
            async move {
                let resp = HTTP_CLIENT
                    .get(&url)
                    .header("Authorization", &auth)
                    .send()
                    .await
                    .ok()?;
                let j: serde_json::Value = resp.json().await.ok()?;
                j.get("data").and_then(|v| v.as_array()).cloned()
            }
        };

        let (v_grids, sq_grids, h_list, l_list) = tokio::join!(
            fetch_kind(format!("https://www.steamgriddb.com/api/v2/grids/game/{gid}?dimensions=600x900&limit=12")),
            fetch_kind(format!("https://www.steamgriddb.com/api/v2/grids/game/{gid}?dimensions=512x512,1024x1024&limit=8")),
            fetch_kind(format!("https://www.steamgriddb.com/api/v2/heroes/game/{gid}?limit=10")),
            fetch_kind(format!("https://www.steamgriddb.com/api/v2/logos/game/{gid}?limit=10")),
        );

        let map_items = |arr: Option<Vec<serde_json::Value>>, prefix: &str| -> Vec<StoreArtItem> {
            arr.unwrap_or_default()
                .into_iter()
                .filter_map(|it| {
                    let url = it.get("url")?.as_str()?.to_string();
                    let thumb = it
                        .get("thumb")
                        .and_then(|v| v.as_str())
                        .unwrap_or(&url)
                        .to_string();
                    let id = it
                        .get("id")
                        .and_then(|v| v.as_u64())
                        .map(|n| format!("{prefix}_{n}"))
                        .unwrap_or_else(|| format!("{prefix}_0"));
                    let score = it.get("score").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
                    let style = it
                        .get("style")
                        .and_then(|v| v.as_str())
                        .unwrap_or("alternate")
                        .to_string();
                    Some(StoreArtItem {
                        id,
                        url,
                        thumb,
                        score,
                        style,
                        source: "SteamGridDB".to_string(),
                        name: None,
                    })
                })
                .collect()
        };

        sg_covers = map_items(v_grids, "sgdb_cover");
        sg_squares = map_items(sq_grids, "sgdb_sq");
        sg_heroes = map_items(h_list, "sgdb_hero");
        sg_logos = map_items(l_list, "sgdb_logo");

        (sg_covers, sg_squares, sg_heroes, sg_logos)
    };

    let ((sc, sh, sl, scands), (gc, gh, gcands), (sgc, sgsq, sgh, sgl)) =
        tokio::join!(steam_fut, gog_fut, sgdb_fut);

    covers.extend(sgc);
    covers.extend(sc);
    covers.extend(gc);
    square_covers.extend(sgsq);
    heroes.extend(sgh);
    heroes.extend(sh);
    heroes.extend(gh);
    logos.extend(sgl);
    logos.extend(sl);
    candidates.extend(scands);
    candidates.extend(gcands);

    let metadata = candidates.first().map(|c| UnifiedGameMetadata {
        title: c.title.clone(),
        summary: c.summary.clone(),
        developer: c.developer.clone(),
        publisher: c.publisher.clone(),
        release_date: c.release_date.clone(),
        rating: c.rating,
        rating_desc: c.rating_desc.clone(),
        genres: c.genres.clone(),
        cover_url: c.cover_url.clone().or_else(|| covers.first().map(|x| x.url.clone())),
        hero_url: c.hero_url.clone().or_else(|| heroes.first().map(|x| x.url.clone())),
        logo_url: c.logo_url.clone().or_else(|| logos.first().map(|x| x.url.clone())),
        source_provider: Some(c.provider.clone()),
    });

    StoreArtworkResult {
        metadata,
        candidates,
        covers: dedupe_art(covers),
        square_covers: dedupe_art(square_covers),
        heroes: dedupe_art(heroes),
        logos: dedupe_art(logos),
    }
}

// ── HowLongToBeat (HLTB) ────────────────────────────────────────────────────

struct HltbCache {
    endpoint: Option<(String, Instant)>,
    auth: Option<(String, Option<String>, Option<String>, Instant)>,
}

static HLTB_CACHE: Lazy<Mutex<HltbCache>> = Lazy::new(|| {
    Mutex::new(HltbCache {
        endpoint: None,
        auth: None,
    })
});

fn clean_hltb_string(s: &str) -> String {
    s.replace(['®', '™', '©'], "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

async fn get_hltb_search_endpoint() -> String {
    {
        let c = HLTB_CACHE.lock();
        if let Some((ref ep, exp)) = c.endpoint {
            if Instant::now() < exp {
                return ep.clone();
            }
        }
    }

    if let Ok(resp) = HTTP_CLIENT.get("https://howlongtobeat.com/").send().await {
        if let Ok(html) = resp.text().await {
            let script_re = Regex::new(r#"src="(/_next/static/chunks/[^"]+\.js)""#).unwrap();
            let fetch_re = Regex::new(
                r#"(?i)fetch\s*\(\s*["']/api/([a-zA-Z0-9_/]+)[^"']*["']\s*,\s*\{[^}]*method:\s*["']POST["']"#,
            )
            .unwrap();
            for cap in script_re.captures_iter(&html).take(12) {
                let src = &cap[1];
                if let Ok(s_resp) = HTTP_CLIENT
                    .get(format!("https://howlongtobeat.com{src}"))
                    .send()
                    .await
                {
                    if let Ok(text) = s_resp.text().await {
                        if let Some(m) = fetch_re.captures(&text) {
                            let ep = format!("/api/{}", m[1].trim_end_matches('/'));
                            HLTB_CACHE.lock().endpoint =
                                Some((ep.clone(), Instant::now() + Duration::from_secs(12 * 3600)));
                            return ep;
                        }
                    }
                }
            }
        }
    }

    "/api/search/site".to_string()
}

async fn get_hltb_auth(endpoint: &str) -> Option<(String, Option<String>, Option<String>)> {
    {
        let c = HLTB_CACHE.lock();
        if let Some((ref tok, ref k, ref v, exp)) = c.auth {
            if Instant::now() < exp {
                return Some((tok.clone(), k.clone(), v.clone()));
            }
        }
    }

    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let url = format!("https://howlongtobeat.com{endpoint}/init?t={ts}");
    let resp = HTTP_CLIENT
        .get(&url)
        .header("Referer", "https://howlongtobeat.com/")
        .header("Origin", "https://howlongtobeat.com")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let data: serde_json::Value = resp.json().await.ok()?;
    let token = data.get("token").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let mut hp_key = None;
    let mut hp_val = None;
    if let Some(obj) = data.as_object() {
        for (k, v) in obj {
            let kl = k.to_lowercase();
            if kl.contains("key") {
                hp_key = v.as_str().map(|s| s.to_string());
            }
            if kl.contains("val") {
                hp_val = v.as_str().map(|s| s.to_string());
            }
        }
    }
    HLTB_CACHE.lock().auth = Some((
        token.clone(),
        hp_key.clone(),
        hp_val.clone(),
        Instant::now() + Duration::from_secs(15 * 60),
    ));
    Some((token, hp_key, hp_val))
}

async fn execute_hltb_search(terms: &[String], size: u32) -> Vec<serde_json::Value> {
    if terms.is_empty() {
        return vec![];
    }
    let endpoint = get_hltb_search_endpoint().await;
    let Some((token, hp_key, hp_val)) = get_hltb_auth(&endpoint).await else {
        return vec![];
    };

    let payload = serde_json::json!({
        "searchType": "games",
        "searchTerms": terms,
        "searchPage": 1,
        "size": size,
        "searchOptions": {
            "games": {
                "userId": 0,
                "platform": "",
                "sortCategory": "popular",
                "rangeCategory": "main",
                "rangeTime": { "min": 0, "max": 0 },
                "gameplay": { "perspective": "", "flow": "", "genre": "" },
                "modifier": ""
            },
            "users": { "sortCategory": "postcount" },
            "filter": "",
            "sort": 0,
            "randomizer": 0
        }
    });

    let mut req = HTTP_CLIENT
        .post(format!("https://howlongtobeat.com{endpoint}"))
        .header("Referer", "https://howlongtobeat.com/")
        .header("Origin", "https://howlongtobeat.com")
        .header("x-auth-token", &token)
        .json(&payload);
    if let (Some(k), Some(v)) = (&hp_key, &hp_val) {
        req = req.header("x-hp-key", k).header("x-hp-val", v);
    }

    let Ok(resp) = req.send().await else {
        return vec![];
    };
    if !resp.status().is_success() {
        return vec![];
    }
    let Ok(json) = resp.json::<serde_json::Value>().await else {
        return vec![];
    };
    json.get("data")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default()
}

fn map_hltb_item(it: &serde_json::Value) -> HltbResult {
    let comp_main = it.get("comp_main").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let comp_plus = it.get("comp_plus").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let comp_100 = it.get("comp_100").and_then(|v| v.as_f64()).unwrap_or(0.0);
    let img = it
        .get("game_image")
        .and_then(|v| v.as_str())
        .map(|s| format!("https://howlongtobeat.com/games/{s}"));
    HltbResult {
        main: (comp_main / 3600.0).round() as u32,
        extra: (comp_plus / 3600.0).round() as u32,
        completionist: (comp_100 / 3600.0).round() as u32,
        hltb_id: it.get("game_id").and_then(|v| v.as_u64()),
        game_name: it
            .get("game_name")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        image_url: img,
        release_year: it
            .get("release_world")
            .and_then(|v| v.as_u64())
            .map(|n| n as u32),
    }
}

pub async fn search_hltb_candidates(query: &str) -> Vec<HltbResult> {
    let cleaned = clean_hltb_string(query);
    if cleaned.is_empty() {
        return vec![];
    }
    let terms: Vec<String> = cleaned.split_whitespace().map(|s| s.to_string()).collect();
    let mut rows = execute_hltb_search(&terms, 15).await;
    if rows.is_empty() {
        let stripped: Vec<String> = cleaned
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { ' ' })
            .collect::<String>()
            .split_whitespace()
            .map(|s| s.to_string())
            .collect();
        if stripped != terms {
            rows = execute_hltb_search(&stripped, 15).await;
        }
    }
    rows.iter().map(map_hltb_item).collect()
}

pub async fn fetch_hltb_metadata(title: &str) -> Option<HltbResult> {
    let candidates = search_hltb_candidates(title).await;
    let best = pick_best_title_match(
        title,
        &candidates,
        |c| c.game_name.as_deref().unwrap_or(""),
        150,
    )?;
    if is_close_title_match(title, best.game_name.as_deref().unwrap_or(""), 120) {
        Some(best.clone())
    } else {
        None
    }
}
