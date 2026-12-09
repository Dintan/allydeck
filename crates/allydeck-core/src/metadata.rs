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
        .replace("&nbsp;", " ")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn matches_studio_hint(actual: Option<&str>, hint: Option<&str>) -> bool {
    let (Some(a), Some(h)) = (actual, hint) else {
        return false;
    };
    let clean_a: String = a
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    let clean_h: String = h
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect();
    if clean_a.is_empty()
        || clean_h.is_empty()
        || clean_h == "unknown"
        || clean_h == "notspecified"
    {
        return false;
    }
    clean_a.contains(&clean_h) || clean_h.contains(&clean_a)
}

fn dedupe_and_sort_art(items: Vec<StoreArtItem>) -> Vec<StoreArtItem> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for item in items {
        let norm = item.url.trim().to_lowercase();
        if !norm.is_empty() && seen.insert(norm) {
            out.push(item);
        }
    }
    out.sort_by(|a, b| b.score.cmp(&a.score));
    out
}

fn slugify(s: &str) -> String {
    static NON_ALNUM: Lazy<Regex> = Lazy::new(|| Regex::new(r"[^a-z0-9]+").unwrap());
    let low = s.to_lowercase();
    NON_ALNUM
        .replace_all(&low, "-")
        .trim_matches('-')
        .to_string()
}

fn is_addon_title(name: &str) -> bool {
    static ADDON_RE: Lazy<Regex> = Lazy::new(|| {
        Regex::new(r"(?i)\b(dlc|soundtrack|ost|demo|artbook|skin|bundle|pack|season pass|cosmetic|upgrade|bonus)\b").unwrap()
    });
    ADDON_RE.is_match(name)
}

fn join_str_array(val: Option<&serde_json::Value>) -> Option<String> {
    let arr = val?.as_array()?;
    let parts: Vec<&str> = arr
        .iter()
        .filter_map(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(", "))
    }
}

pub async fn fetch_steam_metadata(title: &str) -> Option<UnifiedGameMetadata> {
    let variants = search_query_variants(title);
    let mut by_id: HashMap<u64, serde_json::Value> = HashMap::new();
    for term in variants.iter().take(2) {
        let url = format!(
            "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
            urlencoding::encode(term)
        );
        if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
            if let Ok(json) = resp.json::<serde_json::Value>().await {
                if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
                    for it in items {
                        if let Some(id) = it.get("id").and_then(|v| v.as_u64()) {
                            by_id.entry(id).or_insert_with(|| it.clone());
                        }
                    }
                }
            }
        }
    }
    let items: Vec<serde_json::Value> = by_id.into_values().collect();
    let best = pick_best_title_match(
        title,
        &items,
        |it| it.get("name").and_then(|v| v.as_str()).unwrap_or(""),
        150,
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
    let d = details_json.get(app_id.to_string())?.get("data")?;
    let name = d
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(&fallback_name)
        .to_string();
    let summary = d
        .get("short_description")
        .or_else(|| d.get("about_the_game"))
        .and_then(|v| v.as_str())
        .map(strip_html)
        .filter(|s| !s.is_empty());
    let developer = join_str_array(d.get("developers"));
    let publisher = join_str_array(d.get("publishers")).or_else(|| developer.clone());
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
        "https://catalog.gog.com/v1/catalog?query={}&limit=6",
        urlencoding::encode(title)
    );
    let data: serde_json::Value = HTTP_CLIENT.get(&url).send().await.ok()?.json().await.ok()?;
    let products = data.get("products")?.as_array()?;
    let best = pick_best_title_match(
        title,
        products,
        |p| p.get("title").and_then(|v| v.as_str()).unwrap_or(""),
        180,
    )?;
    let name = best.get("title")?.as_str()?.to_string();
    let developer = join_str_array(best.get("developers"));
    let publisher = join_str_array(best.get("publishers")).or_else(|| developer.clone());
    let release_date = best
        .get("releaseDate")
        .and_then(|v| v.as_str())
        .map(|s| s.replace('.', "-"));
    let genres = best
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|g| {
                    g.get("name")
                        .or_else(|| g.get("slug"))
                        .and_then(|v| v.as_str())
                        .or_else(|| g.as_str())
                        .map(|s| s.to_string())
                })
                .collect::<Vec<_>>()
        })
        .filter(|g| !g.is_empty());
    let rating = best
        .get("reviewsRating")
        .and_then(|v| v.as_f64())
        .map(|r| (r * 2.0).round() as u32)
        .filter(|&r| r > 0);
    let cover_url = best
        .get("coverVertical")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let hero_url = best
        .get("galaxyBackgroundImage")
        .or_else(|| best.get("coverHorizontal"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let logo_url = best
        .get("logo")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let mut summary = None;
    if let Some(pid) = best.get("id").and_then(|v| v.as_str()) {
        if let Ok(resp) = HTTP_CLIENT
            .get(format!("https://api.gog.com/products/{pid}?expand=description"))
            .send()
            .await
        {
            if let Ok(dj) = resp.json::<serde_json::Value>().await {
                let lead = dj
                    .pointer("/description/lead")
                    .and_then(|v| v.as_str())
                    .map(strip_html)
                    .unwrap_or_default();
                let full = dj
                    .pointer("/description/full")
                    .and_then(|v| v.as_str())
                    .map(strip_html)
                    .unwrap_or_default();
                let chosen = if lead.len() > 50 { lead } else { full };
                if !chosen.is_empty() {
                    summary = Some(if chosen.len() > 800 {
                        format!("{}...", chosen.chars().take(800).collect::<String>().trim())
                    } else {
                        chosen
                    });
                }
            }
        }
    }

    Some(UnifiedGameMetadata {
        title: name,
        summary,
        developer,
        publisher,
        release_date,
        rating,
        rating_desc: rating.map(|_| "GOG Rating".to_string()),
        genres,
        cover_url,
        hero_url,
        logo_url,
        source_provider: Some("GOG".to_string()),
    })
}

pub async fn fetch_epic_metadata(title: &str) -> Option<UnifiedGameMetadata> {
    let s1 = slugify(title);
    let s2 = slugify(title.split(':').next().unwrap_or(title));
    let mut tried = HashSet::new();
    for slug in [s1, s2] {
        if slug.is_empty() || !tried.insert(slug.clone()) {
            continue;
        }
        let url = format!(
            "https://store-content-ipv4.ak.epicgames.com/api/en-US/content/products/{}",
            urlencoding::encode(&slug)
        );
        let Ok(resp) = HTTP_CLIENT.get(&url).send().await else {
            continue;
        };
        if !resp.status().is_success() {
            continue;
        }
        let Ok(json) = resp.json::<serde_json::Value>().await else {
            continue;
        };
        let Some(page) = json.pointer("/pages/0/data") else {
            continue;
        };
        let about = page.get("about");
        let hero = page.get("hero");
        let epic_title = about
            .and_then(|a| a.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or(title)
            .to_string();
        let dev = about
            .and_then(|a| a.get("developerAttribution"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty());
        let pub_ = about
            .and_then(|a| a.get("publisherAttribution"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| dev.clone());
        let summary = about
            .and_then(|a| a.get("shortDescription").or_else(|| a.get("description")))
            .and_then(|v| v.as_str())
            .map(strip_html)
            .filter(|s| !s.is_empty());

        return Some(UnifiedGameMetadata {
            title: epic_title,
            summary,
            developer: dev,
            publisher: pub_,
            release_date: None,
            rating: None,
            rating_desc: None,
            genres: None,
            cover_url: hero
                .and_then(|h| h.get("portraitBackgroundImageUrl"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            hero_url: hero
                .and_then(|h| h.get("backgroundImageUrl"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            logo_url: hero
                .and_then(|h| h.pointer("/logoImage/src"))
                .and_then(|v| v.as_str())
                .map(|s| s.to_string()),
            source_provider: Some("Epic".to_string()),
        });
    }
    None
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
        180,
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
    let name = d
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or(title)
        .to_string();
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
        .map(|s| s.to_string())
        .or_else(|| developer.clone());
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

pub async fn fetch_igdb_metadata(
    title: &str,
    client_id: &str,
    client_secret: &str,
) -> Option<UnifiedGameMetadata> {
    if client_id.trim().is_empty() || client_secret.trim().is_empty() {
        return None;
    }
    let clean = title.trim();
    if clean.is_empty() {
        return None;
    }
    // 1. Acquire Twitch OAuth2 app access token
    let token_url = format!(
        "https://id.twitch.tv/oauth2/token?client_id={}&client_secret={}&grant_type=client_credentials",
        urlencoding::encode(client_id.trim()),
        urlencoding::encode(client_secret.trim())
    );
    let token_json: serde_json::Value = HTTP_CLIENT
        .post(&token_url)
        .timeout(Duration::from_secs(7))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let access_token = token_json.get("access_token")?.as_str()?;

    // 2. Query IGDB v4 /games
    let escaped = clean.replace('"', "");
    let body = format!(
        "search \"{escaped}\"; fields name,summary,first_release_date,total_rating,genres.name,cover.image_id,artworks.image_id,involved_companies.developer,involved_companies.publisher,involved_companies.company.name; limit 5;"
    );
    let resp = HTTP_CLIENT
        .post("https://api.igdb.com/v4/games")
        .header("Client-ID", client_id.trim())
        .header("Authorization", format!("Bearer {access_token}"))
        .header("Accept", "application/json")
        .body(body)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let games: Vec<serde_json::Value> = resp.json().await.ok()?;
    let best = games.into_iter().max_by_key(|g| {
        let name = g.get("name").and_then(|v| v.as_str()).unwrap_or("");
        score_title_match(title, name)
    })?;
    let matched_name = best.get("name").and_then(|v| v.as_str()).unwrap_or("");
    if score_title_match(title, matched_name) < 40 {
        return None;
    }

    let mut developer = None;
    let mut publisher = None;
    if let Some(companies) = best.get("involved_companies").and_then(|v| v.as_array()) {
        for ic in companies {
            let cname = ic
                .pointer("/company/name")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            if ic.get("developer").and_then(|v| v.as_bool()).unwrap_or(false) && developer.is_none() {
                developer = cname.clone();
            }
            if ic.get("publisher").and_then(|v| v.as_bool()).unwrap_or(false) && publisher.is_none() {
                publisher = cname;
            }
        }
    }

    let cover_url = best
        .pointer("/cover/image_id")
        .and_then(|v| v.as_str())
        .map(|id| format!("https://images.igdb.com/igdb/image/upload/t_cover_big/{id}.jpg"));
    let hero_url = best
        .pointer("/artworks/0/image_id")
        .and_then(|v| v.as_str())
        .map(|id| format!("https://images.igdb.com/igdb/image/upload/t_1080p/{id}.jpg"));
    let genres = best
        .get("genres")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|g| g.get("name").and_then(|n| n.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .filter(|v| !v.is_empty());
    let rating = best
        .get("total_rating")
        .and_then(|v| v.as_f64())
        .map(|r| r.round().clamp(0.0, 100.0) as u32);
    let release_date = best
        .get("first_release_date")
        .and_then(|v| v.as_i64())
        .map(|ts| {
            let year = 1970 + (ts / 31_557_600);
            format!("{year}")
        });

    Some(UnifiedGameMetadata {
        title: matched_name.to_string(),
        summary: best
            .get("summary")
            .and_then(|v| v.as_str())
            .map(strip_html)
            .filter(|s| !s.is_empty()),
        developer,
        publisher,
        release_date,
        rating,
        rating_desc: rating.map(|_| "IGDB".to_string()),
        genres,
        cover_url,
        hero_url,
        logo_url: None,
        source_provider: Some("IGDB".to_string()),
    })
}

pub async fn fetch_thegamesdb_metadata(
    title: &str,
    api_key: &str,
) -> Option<UnifiedGameMetadata> {
    if api_key.trim().is_empty() {
        return None;
    }
    let clean = title.trim();
    if clean.is_empty() {
        return None;
    }
    let url = format!(
        "https://api.thegamesdb.net/v1.1/Games/ByGameName?apikey={}&name={}&fields=overview,publishers,developers&include=boxart",
        urlencoding::encode(api_key.trim()),
        urlencoding::encode(clean)
    );
    let data: serde_json::Value = HTTP_CLIENT
        .get(&url)
        .timeout(Duration::from_secs(8))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let games = data.pointer("/data/games")?.as_array()?;
    let best = games.iter().max_by_key(|g| {
        let name = g.get("game_title").and_then(|v| v.as_str()).unwrap_or("");
        score_title_match(title, name)
    })?;
    let matched_name = best.get("game_title").and_then(|v| v.as_str()).unwrap_or("");
    if score_title_match(title, matched_name) < 40 {
        return None;
    }

    let game_id = best.get("id").and_then(|v| v.as_u64()).map(|i| i.to_string());
    let base_img = data
        .pointer("/include/boxart/base_url/large")
        .or_else(|| data.pointer("/include/boxart/base_url/original"))
        .and_then(|v| v.as_str())
        .unwrap_or("https://cdn.thegamesdb.net/images/large/");
    let mut cover_url = None;
    let mut hero_url = None;
    if let Some(ref gid) = game_id {
        if let Some(arts) = data
            .pointer(&format!("/include/boxart/data/{gid}"))
            .and_then(|v| v.as_array())
        {
            for art in arts {
                let kind = art.get("type").and_then(|v| v.as_str()).unwrap_or("");
                let side = art.get("side").and_then(|v| v.as_str()).unwrap_or("");
                let fname = art.get("filename").and_then(|v| v.as_str()).unwrap_or("");
                if fname.is_empty() {
                    continue;
                }
                if kind == "boxart" && side == "front" && cover_url.is_none() {
                    cover_url = Some(format!("{base_img}{fname}"));
                } else if (kind == "fanart" || kind == "banner") && hero_url.is_none() {
                    hero_url = Some(format!("{base_img}{fname}"));
                }
            }
        }
    }

    Some(UnifiedGameMetadata {
        title: matched_name.to_string(),
        summary: best
            .get("overview")
            .and_then(|v| v.as_str())
            .map(strip_html)
            .filter(|s| !s.is_empty()),
        developer: None,
        publisher: None,
        release_date: best
            .get("release_date")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string()),
        rating: None,
        rating_desc: None,
        genres: None,
        cover_url,
        hero_url,
        logo_url: None,
        source_provider: Some("TheGamesDB".to_string()),
    })
}

pub async fn resolve_multi_source_metadata(
    title: &str,
    opts: &MetadataSearchOptions,
) -> Option<UnifiedGameMetadata> {
    let (steam, gog, epic, rawg, igdb, tgdb) = tokio::join!(
        fetch_steam_metadata(title),
        fetch_gog_metadata(title),
        fetch_epic_metadata(title),
        async {
            if let Some(ref k) = opts.rawg_key {
                fetch_rawg_metadata(title, k).await
            } else {
                None
            }
        },
        async {
            match (&opts.igdb_client_id, &opts.igdb_client_secret) {
                (Some(id), Some(sec)) => fetch_igdb_metadata(title, id, sec).await,
                _ => None,
            }
        },
        async {
            if let Some(ref k) = opts.the_games_db_key {
                fetch_thegamesdb_metadata(title, k).await
            } else {
                None
            }
        }
    );

    let sources = [steam, gog, epic, igdb, rawg, tgdb];
    let mut merged: Option<UnifiedGameMetadata> = None;
    for src in sources.into_iter().flatten() {
        match &mut merged {
            None => merged = Some(src),
            Some(m) => {
                if m.summary.is_none() {
                    m.summary = src.summary;
                }
                if m.developer.is_none() {
                    m.developer = src.developer;
                }
                if m.publisher.is_none() {
                    m.publisher = src.publisher;
                }
                if m.release_date.is_none() {
                    m.release_date = src.release_date;
                }
                if m.rating.is_none() {
                    m.rating = src.rating;
                    m.rating_desc = src.rating_desc;
                }
                if m.genres.as_ref().map(|g| g.is_empty()).unwrap_or(true) {
                    m.genres = src.genres;
                }
                if m.cover_url.is_none() {
                    m.cover_url = src.cover_url;
                }
                if m.hero_url.is_none() {
                    m.hero_url = src.hero_url;
                }
                if m.logo_url.is_none() {
                    m.logo_url = src.logo_url;
                }
            }
        }
    }
    merged
}

pub async fn search_store_artwork(
    title: &str,
    opts: &MetadataSearchOptions,
) -> StoreArtworkResult {
    let clean_title = title.trim();
    if clean_title.is_empty() {
        return StoreArtworkResult::default();
    }

    let base_variants = search_query_variants(clean_title);
    let dev_hint = opts.developer.as_deref().map(|s| s.trim()).unwrap_or("");
    let pub_hint = opts.publisher.as_deref().map(|s| s.trim()).unwrap_or("");

    let mut variants: Vec<String> = base_variants.into_iter().take(3).collect();
    if !dev_hint.is_empty()
        && !dev_hint.eq_ignore_ascii_case("unknown")
        && !dev_hint.eq_ignore_ascii_case("not specified")
    {
        let term = format!("{clean_title} {dev_hint}");
        if !variants.contains(&term) {
            variants.push(term);
        }
    }
    if !pub_hint.is_empty()
        && !pub_hint.eq_ignore_ascii_case(dev_hint)
        && !pub_hint.eq_ignore_ascii_case("unknown")
        && !pub_hint.eq_ignore_ascii_case("not specified")
    {
        let term = format!("{clean_title} {pub_hint}");
        if !variants.contains(&term) {
            variants.push(term);
        }
    }

    let dev_opt = if dev_hint.is_empty() { None } else { Some(dev_hint) };
    let pub_opt = if pub_hint.is_empty() { None } else { Some(pub_hint) };
    let query_has_addon = is_addon_title(clean_title);

    // 1. Steam Store Search + Full App Details (wallpapers, backdrops, 15 screenshots, capsules, logos)
    let steam_fut = async {
        let mut by_id: HashMap<u64, serde_json::Value> = HashMap::new();
        for term in variants.iter().take(4) {
            let url = format!(
                "https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US",
                urlencoding::encode(term)
            );
            if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(items) = json.get("items").and_then(|v| v.as_array()) {
                        for it in items {
                            if let Some(id) = it.get("id").and_then(|v| v.as_u64()) {
                                by_id.entry(id).or_insert_with(|| it.clone());
                            }
                        }
                    }
                }
            }
        }
        let mut ranked: Vec<serde_json::Value> = by_id.into_values().collect();
        ranked.sort_by(|a, b| {
            let sa = score_title_match(clean_title, a.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            let sb = score_title_match(clean_title, b.get("name").and_then(|v| v.as_str()).unwrap_or(""));
            sb.cmp(&sa)
        });

        let best = pick_best_title_match(
            clean_title,
            &ranked,
            |it| it.get("name").and_then(|v| v.as_str()).unwrap_or(""),
            150,
        )
        .cloned()
        .or_else(|| ranked.first().cloned());

        let mut details: Option<serde_json::Value> = None;
        let mut top_app_id: Option<u64> = None;
        if let Some(ref b) = best {
            let to_inspect: Vec<&serde_json::Value> = if dev_opt.is_some() || pub_opt.is_some() {
                ranked.iter().take(2).collect()
            } else {
                vec![b]
            };
            for cand in to_inspect {
                let Some(cid) = cand.get("id").and_then(|v| v.as_u64()) else {
                    continue;
                };
                let d_url = format!(
                    "https://store.steampowered.com/api/appdetails?appids={cid}&l=english"
                );
                if let Ok(resp) = HTTP_CLIENT.get(&d_url).send().await {
                    if let Ok(dj) = resp.json::<serde_json::Value>().await {
                        if let Some(d) = dj.get(cid.to_string()).and_then(|e| e.get("data")) {
                            if details.is_none() {
                                details = Some(d.clone());
                                top_app_id = Some(cid);
                            }
                            let c_dev = join_str_array(d.get("developers"));
                            let c_pub = join_str_array(d.get("publishers"));
                            if matches_studio_hint(c_dev.as_deref(), dev_opt)
                                || matches_studio_hint(c_pub.as_deref(), pub_opt)
                                || matches_studio_hint(c_dev.as_deref(), pub_opt)
                            {
                                details = Some(d.clone());
                                top_app_id = Some(cid);
                                break;
                            }
                        }
                    }
                }
            }
        }

        (ranked, details, top_app_id)
    };

    // 2. GOG Catalog Search (exact query= param, galaxyBackgroundImage, 10 HD screenshots, logo, synopsis)
    let gog_fut = async {
        let mut by_id: HashMap<String, serde_json::Value> = HashMap::new();
        for term in variants.iter().take(4) {
            let url = format!(
                "https://catalog.gog.com/v1/catalog?query={}&limit=6",
                urlencoding::encode(term)
            );
            if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(prods) = json.get("products").and_then(|v| v.as_array()) {
                        for p in prods {
                            if let Some(id) = p.get("id").and_then(|v| v.as_str()) {
                                by_id.entry(id.to_string()).or_insert_with(|| p.clone());
                            }
                        }
                    }
                }
            }
        }
        let mut products: Vec<serde_json::Value> = by_id.into_values().collect();
        products.sort_by(|a, b| {
            let a_dev = join_str_array(a.get("developers"));
            let a_pub = join_str_array(a.get("publishers"));
            let b_dev = join_str_array(b.get("developers"));
            let b_pub = join_str_array(b.get("publishers"));
            let a_bonus = if matches_studio_hint(a_dev.as_deref(), dev_opt) { 140 } else { 0 }
                + if matches_studio_hint(a_pub.as_deref(), pub_opt) { 120 } else { 0 };
            let b_bonus = if matches_studio_hint(b_dev.as_deref(), dev_opt) { 140 } else { 0 }
                + if matches_studio_hint(b_pub.as_deref(), pub_opt) { 120 } else { 0 };
            let sa = score_title_match(clean_title, a.get("title").and_then(|v| v.as_str()).unwrap_or("")) + a_bonus;
            let sb = score_title_match(clean_title, b.get("title").and_then(|v| v.as_str()).unwrap_or("")) + b_bonus;
            sb.cmp(&sa)
        });

        let mut descs: HashMap<String, String> = HashMap::new();
        for p in products.iter().take(2) {
            if let Some(pid) = p.get("id").and_then(|v| v.as_str()) {
                if let Ok(resp) = HTTP_CLIENT
                    .get(format!("https://api.gog.com/products/{pid}?expand=description"))
                    .send()
                    .await
                {
                    if let Ok(dj) = resp.json::<serde_json::Value>().await {
                        let lead = dj
                            .pointer("/description/lead")
                            .and_then(|v| v.as_str())
                            .map(strip_html)
                            .unwrap_or_default();
                        let full = dj
                            .pointer("/description/full")
                            .and_then(|v| v.as_str())
                            .map(strip_html)
                            .unwrap_or_default();
                        let chosen = if lead.len() > 50 { lead } else { full };
                        if !chosen.is_empty() {
                            let capped = if chosen.len() > 800 {
                                format!("{}...", chosen.chars().take(800).collect::<String>().trim())
                            } else {
                                chosen
                            };
                            descs.insert(pid.to_string(), capped);
                        }
                    }
                }
            }
        }
        (products, descs)
    };

    // 3. Epic Games Store Free Public CDN Search (smart slug variants)
    let epic_fut = async {
        let mut pages: Vec<serde_json::Value> = Vec::new();
        let mut tried: HashSet<String> = HashSet::new();
        for term in variants.iter().take(3) {
            let s1 = slugify(term);
            let s2 = slugify(term.split(':').next().unwrap_or(term));
            let s3 = s1
                .strip_suffix("-5").map(|x| format!("{x}-v"))
                .or_else(|| s1.strip_suffix("-4").map(|x| format!("{x}-iv")))
                .or_else(|| s1.strip_suffix("-3").map(|x| format!("{x}-iii")))
                .or_else(|| s1.strip_suffix("-2").map(|x| format!("{x}-ii")))
                .unwrap_or_else(|| s1.clone());
            let s4 = s1.strip_prefix("the-").unwrap_or(&s1).to_string();
            for slug in [s1, s2, s3, s4] {
                if slug.is_empty() || !tried.insert(slug.clone()) {
                    continue;
                }
                let url = format!(
                    "https://store-content-ipv4.ak.epicgames.com/api/en-US/content/products/{}",
                    urlencoding::encode(&slug)
                );
                if let Ok(resp) = HTTP_CLIENT.get(&url).send().await {
                    if resp.status().is_success() {
                        if let Ok(json) = resp.json::<serde_json::Value>().await {
                            if let Some(page) = json.pointer("/pages/0/data") {
                                pages.push(page.clone());
                                break;
                            }
                        }
                    }
                }
            }
        }
        pages
    };

    // 4. SteamGridDB (if API key provided: grids 600x900/342x482/660x930, square grids, heroes, logos, icons)
    let sgdb_fut = async {
        let Some(ref key) = opts.steam_grid_db_key else {
            return None;
        };
        if key.trim().is_empty() {
            return None;
        }
        let auth = format!("Bearer {}", key.trim());
        let mut by_id: HashMap<u64, serde_json::Value> = HashMap::new();
        for term in variants.iter().take(2) {
            let url = format!(
                "https://www.steamgriddb.com/api/v2/search/autocomplete/{}",
                urlencoding::encode(term)
            );
            if let Ok(resp) = HTTP_CLIENT.get(&url).header("Authorization", &auth).send().await {
                if let Ok(json) = resp.json::<serde_json::Value>().await {
                    if let Some(arr) = json.get("data").and_then(|v| v.as_array()) {
                        for g in arr {
                            if let Some(id) = g.get("id").and_then(|v| v.as_u64()) {
                                by_id.entry(id).or_insert_with(|| g.clone());
                            }
                        }
                    }
                }
            }
        }
        let games: Vec<serde_json::Value> = by_id.into_values().collect();
        let best = pick_best_title_match(
            clean_title,
            &games,
            |g| g.get("name").and_then(|v| v.as_str()).unwrap_or(""),
            180,
        )
        .or_else(|| games.first())?;
        let gid = best.get("id")?.as_u64()?;
        let gname = best
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(clean_title)
            .to_string();

        let fetch_arr = |url: String| {
            let auth = auth.clone();
            async move {
                let resp = HTTP_CLIENT.get(&url).header("Authorization", &auth).send().await.ok()?;
                if !resp.status().is_success() {
                    return None;
                }
                let j: serde_json::Value = resp.json().await.ok()?;
                j.get("data").and_then(|v| v.as_array()).cloned()
            }
        };

        let (grids, sq_grids, heroes, logos, icons) = tokio::join!(
            fetch_arr(format!("https://www.steamgriddb.com/api/v2/grids/game/{gid}?dimensions=600x900,342x482,660x930")),
            fetch_arr(format!("https://www.steamgriddb.com/api/v2/grids/game/{gid}?dimensions=512x512,1024x1024")),
            fetch_arr(format!("https://www.steamgriddb.com/api/v2/heroes/game/{gid}")),
            fetch_arr(format!("https://www.steamgriddb.com/api/v2/logos/game/{gid}")),
            fetch_arr(format!("https://www.steamgriddb.com/api/v2/icons/game/{gid}")),
        );

        Some((gname, grids, sq_grids, heroes, logos, icons))
    };

    let ((steam_ranked, steam_details, steam_top_id), (gog_products, gog_descs), epic_pages, sgdb_res) =
        tokio::join!(steam_fut, gog_fut, epic_fut, sgdb_fut);

    let mut result = StoreArtworkResult::default();

    // Process Steam results
    if let (Some(details), Some(top_app_id)) = (steam_details, steam_top_id) {
        let steam_title = details
            .get("name")
            .and_then(|v| v.as_str())
            .unwrap_or(clean_title)
            .to_string();
        let summary = details
            .get("short_description")
            .or_else(|| details.get("about_the_game"))
            .and_then(|v| v.as_str())
            .map(strip_html)
            .filter(|s| !s.is_empty());
        let dev = join_str_array(details.get("developers"));
        let pub_ = join_str_array(details.get("publishers")).or_else(|| dev.clone());
        let release_date = details
            .pointer("/release_date/date")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty());
        let rating = details
            .pointer("/metacritic/score")
            .and_then(|v| v.as_u64())
            .map(|n| n as u32);
        let genres = details.get("genres").and_then(|v| v.as_array()).map(|a| {
            a.iter()
                .filter_map(|g| g.get("description").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        });
        let base = format!("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{top_app_id}");
        let cover_url = format!("{base}/library_600x900_2x.jpg");
        let hero_url = format!("{base}/library_hero.jpg");
        let logo_url = format!("{base}/logo.png");

        if is_close_title_match(clean_title, &steam_title, 180) {
            result.metadata = Some(UnifiedGameMetadata {
                title: steam_title.clone(),
                summary: summary.clone(),
                developer: dev.clone(),
                publisher: pub_.clone(),
                release_date: release_date.clone(),
                rating,
                rating_desc: rating.map(|_| "Metacritic".to_string()),
                genres: genres.clone(),
                cover_url: Some(cover_url.clone()),
                hero_url: Some(hero_url.clone()),
                logo_url: Some(logo_url.clone()),
                source_provider: Some("Steam".to_string()),
            });
        }
        result.candidates.push(MetadataCandidate {
            provider: "Steam".to_string(),
            title: steam_title.clone(),
            developer: dev,
            publisher: pub_,
            release_date,
            rating,
            rating_desc: rating.map(|_| "Metacritic".to_string()),
            genres,
            summary,
            cover_url: Some(cover_url),
            hero_url: Some(hero_url.clone()),
            logo_url: Some(logo_url.clone()),
        });

        result.heroes.push(StoreArtItem {
            id: format!("steam-{top_app_id}-hero"),
            url: hero_url.clone(),
            thumb: hero_url,
            score: 130,
            style: "hero".to_string(),
            source: "Steam Hero".to_string(),
            name: Some(steam_title.clone()),
        });
        result.heroes.push(StoreArtItem {
            id: format!("steam-{top_app_id}-header"),
            url: format!("{base}/header.jpg"),
            thumb: format!("{base}/header.jpg"),
            score: 100,
            style: "header".to_string(),
            source: "Steam Header".to_string(),
            name: Some(steam_title.clone()),
        });
        if let Some(bg_raw) = details.get("background_raw").and_then(|v| v.as_str()) {
            result.heroes.push(StoreArtItem {
                id: format!("steam-{top_app_id}-bg-raw"),
                url: bg_raw.to_string(),
                thumb: bg_raw.to_string(),
                score: 115,
                style: "hero".to_string(),
                source: "Steam Wallpaper".to_string(),
                name: Some(steam_title.clone()),
            });
        }
        if let Some(bg) = details.get("background").and_then(|v| v.as_str()) {
            result.heroes.push(StoreArtItem {
                id: format!("steam-{top_app_id}-bg"),
                url: bg.to_string(),
                thumb: bg.to_string(),
                score: 105,
                style: "hero".to_string(),
                source: "Steam Backdrop".to_string(),
                name: Some(steam_title.clone()),
            });
        }
        if let Some(shots) = details.get("screenshots").and_then(|v| v.as_array()) {
            for (idx, s) in shots.iter().take(15).enumerate() {
                if let Some(full) = s.get("path_full").and_then(|v| v.as_str()) {
                    let thumb = s.get("path_thumbnail").and_then(|v| v.as_str()).unwrap_or(full);
                    result.heroes.push(StoreArtItem {
                        id: format!("steam-{top_app_id}-ss-{idx}"),
                        url: full.to_string(),
                        thumb: thumb.to_string(),
                        score: 95 - idx as i32,
                        style: "screenshot".to_string(),
                        source: format!("Steam Screenshot {}", idx + 1),
                        name: Some(steam_title.clone()),
                    });
                }
            }
        }
        result.logos.push(StoreArtItem {
            id: format!("steam-{top_app_id}-logo"),
            url: logo_url.clone(),
            thumb: logo_url,
            score: 130,
            style: "logo".to_string(),
            source: "Steam Logo".to_string(),
            name: Some(steam_title),
        });
    }

    for item in steam_ranked.iter().take(6) {
        let Some(app_id) = item.get("id").and_then(|v| v.as_u64()) else {
            continue;
        };
        let item_name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
        if !query_has_addon && Some(app_id) != steam_top_id && is_addon_title(item_name) {
            continue;
        }
        let sc = score_title_match(clean_title, item_name);
        if Some(app_id) != steam_top_id && sc < 120 {
            continue;
        }
        let base = format!("https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app_id}");
        result.covers.push(StoreArtItem {
            id: format!("steam-{app_id}-vertical"),
            url: format!("{base}/library_600x900_2x.jpg"),
            thumb: format!("{base}/library_600x900.jpg"),
            score: sc,
            style: "vertical".to_string(),
            source: "Steam Store".to_string(),
            name: Some(item_name.to_string()),
        });
        result.covers.push(StoreArtItem {
            id: format!("steam-{app_id}-capsule"),
            url: format!("{base}/capsule_616x353.jpg"),
            thumb: format!("{base}/capsule_231x87.jpg"),
            score: (sc - 25).max(0),
            style: "capsule".to_string(),
            source: "Steam Capsule".to_string(),
            name: Some(item_name.to_string()),
        });
        result.heroes.push(StoreArtItem {
            id: format!("steam-{app_id}-hero-alt"),
            url: format!("{base}/library_hero.jpg"),
            thumb: format!("{base}/library_hero.jpg"),
            score: sc,
            style: "hero".to_string(),
            source: "Steam Hero".to_string(),
            name: Some(item_name.to_string()),
        });
        result.logos.push(StoreArtItem {
            id: format!("steam-{app_id}-logo-alt"),
            url: format!("{base}/logo.png"),
            thumb: format!("{base}/logo.png"),
            score: sc,
            style: "logo".to_string(),
            source: "Steam Logo".to_string(),
            name: Some(item_name.to_string()),
        });
    }

    // Process GOG results
    for p in &gog_products {
        let p_title = p.get("title").and_then(|v| v.as_str()).unwrap_or("");
        if p_title.is_empty() {
            continue;
        }
        let pid = p.get("id").and_then(|v| v.as_str()).unwrap_or("0");
        let sc = score_title_match(clean_title, p_title);
        if sc < 100 {
            continue;
        }
        let dev = join_str_array(p.get("developers"));
        let pub_ = join_str_array(p.get("publishers")).or_else(|| dev.clone());
        let desc = gog_descs.get(pid).cloned();
        let rel = p
            .get("releaseDate")
            .and_then(|v| v.as_str())
            .map(|s| s.replace('.', "-"));
        let rating = p
            .get("reviewsRating")
            .and_then(|v| v.as_f64())
            .map(|r| (r * 2.0).round() as u32)
            .filter(|&r| r > 0);
        let genres = p.get("genres").and_then(|v| v.as_array()).map(|a| {
            a.iter()
                .filter_map(|g| {
                    g.get("name")
                        .or_else(|| g.get("slug"))
                        .and_then(|v| v.as_str())
                        .or_else(|| g.as_str())
                        .map(|s| s.to_string())
                })
                .collect::<Vec<_>>()
        });
        let cover_v = p.get("coverVertical").and_then(|v| v.as_str()).map(|s| s.to_string());
        let galaxy_bg = p
            .get("galaxyBackgroundImage")
            .or_else(|| p.get("coverHorizontal"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let logo = p.get("logo").and_then(|v| v.as_str()).map(|s| s.to_string());

        if result.metadata.is_none() && is_close_title_match(clean_title, p_title, 180) {
            result.metadata = Some(UnifiedGameMetadata {
                title: p_title.to_string(),
                summary: desc.clone(),
                developer: dev.clone(),
                publisher: pub_.clone(),
                release_date: rel.clone(),
                rating,
                rating_desc: rating.map(|_| "GOG Rating".to_string()),
                genres: genres.clone(),
                cover_url: cover_v.clone(),
                hero_url: galaxy_bg.clone(),
                logo_url: logo.clone(),
                source_provider: Some("GOG".to_string()),
            });
        } else if let Some(ref mut m) = result.metadata {
            if m.developer.is_none() {
                m.developer = dev.clone();
            }
            if m.publisher.is_none() {
                m.publisher = pub_.clone();
            }
            if m.release_date.is_none() {
                m.release_date = rel.clone();
            }
            if m.summary.is_none() {
                m.summary = desc.clone();
            }
            if m.rating.is_none() && rating.is_some() {
                m.rating = rating;
                m.rating_desc = Some("GOG Rating".to_string());
            }
        }

        if !result.candidates.iter().any(|c| c.provider == "GOG") {
            result.candidates.push(MetadataCandidate {
                provider: "GOG".to_string(),
                title: p_title.to_string(),
                developer: dev,
                publisher: pub_,
                release_date: rel,
                rating,
                rating_desc: rating.map(|_| "GOG User Score".to_string()),
                genres,
                summary: desc,
                cover_url: cover_v.clone(),
                hero_url: galaxy_bg.clone(),
                logo_url: logo.clone(),
            });
        }

        if let Some(ref c) = cover_v {
            result.covers.push(StoreArtItem {
                id: format!("gog-{pid}-cover"),
                url: c.clone(),
                thumb: c.clone(),
                score: sc + 10,
                style: "vertical".to_string(),
                source: "GOG Store".to_string(),
                name: Some(p_title.to_string()),
            });
        }
        if let Some(ref h) = galaxy_bg {
            result.heroes.push(StoreArtItem {
                id: format!("gog-{pid}-galaxy-bg"),
                url: h.clone(),
                thumb: h.clone(),
                score: sc + 15,
                style: "hero".to_string(),
                source: "GOG Hero".to_string(),
                name: Some(p_title.to_string()),
            });
        }
        if let Some(shots) = p.get("screenshots").and_then(|v| v.as_array()) {
            for (idx, s) in shots.iter().take(10).enumerate() {
                if let Some(tpl) = s.as_str() {
                    result.heroes.push(StoreArtItem {
                        id: format!("gog-{pid}-ss-{idx}"),
                        url: tpl.replace("{formatter}", "1920"),
                        thumb: tpl.replace("{formatter}", "640"),
                        score: sc - idx as i32,
                        style: "screenshot".to_string(),
                        source: format!("GOG Wallpaper {}", idx + 1),
                        name: Some(p_title.to_string()),
                    });
                }
            }
        }
        if let Some(ref l) = logo {
            result.logos.push(StoreArtItem {
                id: format!("gog-{pid}-logo"),
                url: l.clone(),
                thumb: l.clone(),
                score: sc + 20,
                style: "logo".to_string(),
                source: "GOG Logo".to_string(),
                name: Some(p_title.to_string()),
            });
        }
    }

    // Process Epic Games Store results
    for (idx, page) in epic_pages.iter().enumerate() {
        let about = page.get("about");
        let hero = page.get("hero");
        let epic_title = about
            .and_then(|a| a.get("title"))
            .and_then(|v| v.as_str())
            .unwrap_or(clean_title);
        let sc = score_title_match(clean_title, epic_title);
        let dev = about
            .and_then(|a| a.get("developerAttribution"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty());
        let pub_ = about
            .and_then(|a| a.get("publisherAttribution"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .filter(|s| !s.is_empty())
            .or_else(|| dev.clone());
        let summary = about
            .and_then(|a| a.get("shortDescription").or_else(|| a.get("description")))
            .and_then(|v| v.as_str())
            .map(strip_html)
            .filter(|s| !s.is_empty());
        let cover_u = hero
            .and_then(|h| h.get("portraitBackgroundImageUrl"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let hero_u = hero
            .and_then(|h| h.get("backgroundImageUrl"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        let logo_u = hero
            .and_then(|h| h.pointer("/logoImage/src"))
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());

        if result.metadata.is_none() && is_close_title_match(clean_title, epic_title, 180) {
            result.metadata = Some(UnifiedGameMetadata {
                title: epic_title.to_string(),
                summary: summary.clone(),
                developer: dev.clone(),
                publisher: pub_.clone(),
                release_date: None,
                rating: None,
                rating_desc: None,
                genres: None,
                cover_url: cover_u.clone(),
                hero_url: hero_u.clone(),
                logo_url: logo_u.clone(),
                source_provider: Some("Epic".to_string()),
            });
        }
        if !result.candidates.iter().any(|c| c.provider == "Epic") {
            result.candidates.push(MetadataCandidate {
                provider: "Epic".to_string(),
                title: epic_title.to_string(),
                developer: dev,
                publisher: pub_,
                release_date: None,
                rating: None,
                rating_desc: None,
                genres: None,
                summary,
                cover_url: cover_u.clone(),
                hero_url: hero_u.clone(),
                logo_url: logo_u.clone(),
            });
        }
        if let Some(ref c) = cover_u {
            result.covers.push(StoreArtItem {
                id: format!("epic-{idx}-cover"),
                url: c.clone(),
                thumb: c.clone(),
                score: sc + 12,
                style: "vertical".to_string(),
                source: "Epic Games".to_string(),
                name: Some(epic_title.to_string()),
            });
        }
        if let Some(ref h) = hero_u {
            result.heroes.push(StoreArtItem {
                id: format!("epic-{idx}-hero"),
                url: h.clone(),
                thumb: h.clone(),
                score: sc + 12,
                style: "hero".to_string(),
                source: "Epic Hero".to_string(),
                name: Some(epic_title.to_string()),
            });
        }
        if let Some(ref l) = logo_u {
            result.logos.push(StoreArtItem {
                id: format!("epic-{idx}-logo"),
                url: l.clone(),
                thumb: l.clone(),
                score: sc + 15,
                style: "logo".to_string(),
                source: "Epic Logo".to_string(),
                name: Some(epic_title.to_string()),
            });
        }
    }

    // Process SteamGridDB results
    if let Some((gname, grids, sq_grids, heroes, logos, icons)) = sgdb_res {
        let map_sgdb = |arr: Option<Vec<serde_json::Value>>, prefix: &str, default_style: &str, bonus: i32| -> Vec<StoreArtItem> {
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
                        .map(|n| format!("{prefix}-{n}"))
                        .unwrap_or_else(|| format!("{prefix}-0"));
                    let score = it.get("score").and_then(|v| v.as_i64()).unwrap_or(0) as i32 + bonus;
                    let style = it
                        .get("style")
                        .and_then(|v| v.as_str())
                        .unwrap_or(default_style)
                        .to_string();
                    Some(StoreArtItem {
                        id,
                        url,
                        thumb,
                        score,
                        style,
                        source: "SteamGridDB".to_string(),
                        name: Some(gname.clone()),
                    })
                })
                .collect()
        };

        result.covers.extend(map_sgdb(grids, "sgdb-grid", "alternate", 180));
        result.square_covers.extend(map_sgdb(sq_grids, "sgdb-sq", "alternate", 180));
        result.square_covers.extend(map_sgdb(icons, "sgdb-icon", "icon", 100));
        result.heroes.extend(map_sgdb(heroes, "sgdb-hero", "alternate", 180));
        result.logos.extend(map_sgdb(logos, "sgdb-logo", "white", 180));
    }

    // Ensure primary metadata artwork is represented at the top
    if let Some(ref meta) = result.metadata {
        let prov = meta.source_provider.as_deref().unwrap_or("Official");
        if let Some(ref c) = meta.cover_url {
            result.covers.push(StoreArtItem {
                id: "meta-primary-cover".to_string(),
                url: c.clone(),
                thumb: c.clone(),
                score: 250,
                style: "vertical".to_string(),
                source: format!("{prov} Cover"),
                name: Some(meta.title.clone()),
            });
        }
        if let Some(ref h) = meta.hero_url {
            result.heroes.push(StoreArtItem {
                id: "meta-primary-hero".to_string(),
                url: h.clone(),
                thumb: h.clone(),
                score: 250,
                style: "hero".to_string(),
                source: format!("{prov} Hero"),
                name: Some(meta.title.clone()),
            });
        }
        if let Some(ref l) = meta.logo_url {
            result.logos.push(StoreArtItem {
                id: "meta-primary-logo".to_string(),
                url: l.clone(),
                thumb: l.clone(),
                score: 250,
                style: "logo".to_string(),
                source: format!("{prov} Logo"),
                name: Some(meta.title.clone()),
            });
        }
    }

    result.covers = dedupe_and_sort_art(result.covers);
    result.square_covers = dedupe_and_sort_art(result.square_covers);
    result.heroes = dedupe_and_sort_art(result.heroes);
    result.logos = dedupe_and_sort_art(result.logos);

    result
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

fn extract_hltb_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    static URL_RE: Lazy<Regex> =
        Lazy::new(|| Regex::new(r"(?i)howlongtobeat\.com/game/(\d+)").unwrap());
    if let Some(c) = URL_RE.captures(trimmed) {
        return Some(c[1].to_string());
    }
    static ID_RE: Lazy<Regex> = Lazy::new(|| Regex::new(r"^(?i)(?:id:|#)?(\d{2,8})$").unwrap());
    ID_RE.captures(trimmed).map(|c| c[1].to_string())
}

async fn fetch_hltb_by_id(id: &str) -> Option<HltbResult> {
    let url = format!("https://howlongtobeat.com/game/{id}");
    let resp = HTTP_CLIENT
        .get(&url)
        .header("Referer", "https://howlongtobeat.com/")
        .send()
        .await
        .ok()?;
    if !resp.status().is_success() {
        return None;
    }
    let html = resp.text().await.ok()?;
    static NEXT_RE: Lazy<Regex> = Lazy::new(|| {
        Regex::new(r#"(?s)<script\s+id="__NEXT_DATA__"[^>]*>(.*?)</script>"#).unwrap()
    });
    let json_str = NEXT_RE.captures(&html)?.get(1)?.as_str();
    let data: serde_json::Value = serde_json::from_str(json_str).ok()?;
    let game = data
        .pointer("/props/pageProps/game/data/game/0")
        .or_else(|| data.pointer("/props/pageProps/game/data/game"))?;
    Some(map_hltb_item(game))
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
            for cap in script_re.captures_iter(&html).take(20) {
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

    "/api/finder".to_string()
}

async fn fetch_hltb_auth_for_endpoint(
    endpoint: &str,
) -> Option<(String, Option<String>, Option<String>)> {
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
    let token = data
        .get("token")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if token.is_empty() {
        return None;
    }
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
    Some((token, hp_key, hp_val))
}

async fn get_hltb_endpoint_and_auth() -> Option<(String, String, Option<String>, Option<String>)> {
    let primary = get_hltb_search_endpoint().await;
    {
        let c = HLTB_CACHE.lock();
        if let Some((ref tok, ref k, ref v, exp)) = c.auth {
            if Instant::now() < exp && !tok.is_empty() {
                return Some((primary, tok.clone(), k.clone(), v.clone()));
            }
        }
    }

    // Try discovered endpoint first, then fallback to known HLTB API paths
    let mut candidates = vec![primary.clone()];
    for fb in ["/api/finder", "/api/search/site", "/api/locate"] {
        if !candidates.iter().any(|c| c == fb) {
            candidates.push(fb.to_string());
        }
    }

    for ep in candidates {
        if let Some((token, hp_key, hp_val)) = fetch_hltb_auth_for_endpoint(&ep).await {
            let mut c = HLTB_CACHE.lock();
            c.endpoint = Some((ep.clone(), Instant::now() + Duration::from_secs(12 * 3600)));
            c.auth = Some((
                token.clone(),
                hp_key.clone(),
                hp_val.clone(),
                Instant::now() + Duration::from_secs(15 * 60),
            ));
            return Some((ep, token, hp_key, hp_val));
        }
    }
    None
}

async fn execute_hltb_search(terms: &[String], size: u32) -> Vec<serde_json::Value> {
    if terms.is_empty() {
        return vec![];
    }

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

    for attempt in 0..2 {
        let Some((endpoint, token, hp_key, hp_val)) = get_hltb_endpoint_and_auth().await else {
            return vec![];
        };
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
        if (resp.status().as_u16() == 401 || resp.status().as_u16() == 403) && attempt == 0 {
            HLTB_CACHE.lock().auth = None;
            continue;
        }
        if !resp.status().is_success() {
            return vec![];
        }
        let Ok(json) = resp.json::<serde_json::Value>().await else {
            return vec![];
        };
        return json
            .get("data")
            .and_then(|v| v.as_array())
            .cloned()
            .unwrap_or_default();
    }
    vec![]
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
    if let Some(id) = extract_hltb_id(query) {
        if let Some(direct) = fetch_hltb_by_id(&id).await {
            return vec![direct];
        }
    }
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
