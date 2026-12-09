use crate::directory::{get_mounted_drives, list_subdirectories};
use crate::hardware::dialogs::{pick_executable, pick_folder, pick_image};
use crate::hardware::fse::manage_fse_home;
use crate::hardware::power::system_power;
use crate::hardware::process::{
    focus_game_window, is_directory_active, is_pid_alive, kill_game, sweep_store_popups,
};
use crate::hardware::ubisoft::{arm_ubisoft_auto_login, save_ubisoft_password};
use crate::hardware::HardwareManager;
use crate::launcher::launch_real_process;
use crate::metadata::{
    fetch_hltb_metadata, search_hltb_candidates, search_store_artwork, MetadataSearchOptions,
    StoreArtworkResult,
};
use crate::scanners::{
    scan_real_directory_games, scan_real_epic_games, scan_real_gog_games, scan_real_steam_games,
    scan_real_xbox_games,
};
use crate::{allydeck_user_dir, WindowController};
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, Path as AxumPath, Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine;
use parking_lot::Mutex;
use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

pub type StaticAssetResolver =
    Arc<dyn Fn(&str) -> Option<(Vec<u8>, &'static str)> + Send + Sync + 'static>;

pub struct AppState {
    pub hw: Arc<HardwareManager>,
    pub window: Arc<dyn WindowController>,
    pub custom_artwork_dir: PathBuf,
    pub cover_cache: Mutex<HashMap<String, StoreArtworkResult>>,
    pub static_resolver: Option<StaticAssetResolver>,
}

fn check_local_post(headers: &HeaderMap) -> bool {
    let origin = headers
        .get(header::ORIGIN)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("");
    if origin.is_empty() {
        return true;
    }
    origin.starts_with("http://127.0.0.1")
        || origin.starts_with("http://localhost")
        || origin.starts_with("http://tauri.localhost")
        || origin.starts_with("https://tauri.localhost")
        || origin.starts_with("tauri://")
}

fn mime_for_ext(path: &str) -> &'static str {
    let ext = Path::new(path)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    match ext.as_str() {
        "html" => "text/html; charset=UTF-8",
        "js" | "mjs" => "application/javascript; charset=UTF-8",
        "css" => "text/css; charset=UTF-8",
        "json" => "application/json; charset=UTF-8",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        _ => "application/octet-stream",
    }
}

pub async fn start_http_server(
    preferred_port: u16,
    hw: Arc<HardwareManager>,
    window: Arc<dyn WindowController>,
    static_resolver: Option<StaticAssetResolver>,
) -> std::io::Result<u16> {
    let custom_artwork_dir = allydeck_user_dir().join("custom-artwork");
    let _ = std::fs::create_dir_all(&custom_artwork_dir);

    let state = Arc::new(AppState {
        hw,
        window,
        custom_artwork_dir,
        cover_cache: Mutex::new(HashMap::new()),
        static_resolver,
    });

    let app = Router::new()
        .route("/custom-artwork/{filename}", get(serve_custom_artwork))
        .route("/api/artwork/upload", post(upload_artwork))
        .route("/api/drives", get(api_drives))
        .route("/api/explore", get(api_explore))
        .route("/api/covers/search", get(api_covers_search_get).post(api_covers_search_post))
        .route("/api/metadata/hltb", get(api_hltb_get).post(api_hltb_post))
        .route("/api/browse-folder", post(api_browse_folder))
        .route("/api/browse-file", post(api_browse_file))
        .route("/api/browse-image", post(api_browse_image))
        .route("/api/hardware/telemetry", get(api_telemetry))
        .route("/api/hardware/volume", post(api_volume))
        .route("/api/hardware/brightness", post(api_brightness))
        .route("/api/hardware/tdp", post(api_tdp))
        .route("/api/hardware/refresh-rate", post(api_refresh_rate))
        .route("/api/hardware/ally-button", get(api_ally_button))
        .route("/api/hardware/desktop", post(api_desktop))
        .route("/api/hardware/ubisoft-vault", post(api_ubisoft_vault))
        .route("/api/scan", post(api_scan))
        .route("/api/launch", post(api_launch))
        .route("/api/process/alive", get(api_process_alive))
        .route("/api/process/dir-active", get(api_process_dir_active))
        .route("/api/process/focus", post(api_process_focus))
        .route("/api/process/kill", post(api_process_kill))
        .route("/api/system/fse-mode", post(api_fse_mode))
        .route("/api/system/fse-register", post(api_fse_register))
        .route("/api/system/power", post(api_system_power))
        .route("/api/system/fullscreen", get(api_fullscreen_get).post(api_fullscreen_post))
        .route("/api/system/minimize", post(api_minimize))
        .route("/api/system/suspend", post(api_suspend))
        .route("/api/system/resume", post(api_resume))
        .route("/api/system/quit", post(api_quit))
        .fallback(serve_static_spa)
        .layer(DefaultBodyLimit::max(30 * 1024 * 1024))
        .with_state(state);

    let listener = match tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], preferred_port))).await {
        Ok(l) => l,
        Err(_) => tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], 0))).await?,
    };
    let actual_port = listener.local_addr()?.port();

    tokio::spawn(async move {
        let _ = axum::serve(listener, app).await;
    });

    Ok(actual_port)
}

async fn serve_custom_artwork(
    State(state): State<Arc<AppState>>,
    AxumPath(filename): AxumPath<String>,
) -> Response {
    let safe = Path::new(&filename)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");
    let path = state.custom_artwork_dir.join(safe);
    if let Ok(bytes) = std::fs::read(&path) {
        let mime = mime_for_ext(safe);
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .header(header::CACHE_CONTROL, "public, max-age=31536000, immutable")
            .body(Body::from(bytes))
            .unwrap();
    }
    (StatusCode::NOT_FOUND, "Artwork Not Found").into_response()
}

async fn serve_static_spa(
    State(state): State<Arc<AppState>>,
    uri: axum::http::Uri,
) -> Response {
    let Some(ref resolver) = state.static_resolver else {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    };
    let mut path = uri.path().trim_start_matches('/');
    if path.is_empty() {
        path = "index.html";
    }
    if let Some((bytes, mime)) = resolver(path) {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .body(Body::from(bytes))
            .unwrap();
    }
    if let Some((bytes, mime)) = resolver("index.html") {
        return Response::builder()
            .status(StatusCode::OK)
            .header(header::CONTENT_TYPE, mime)
            .body(Body::from(bytes))
            .unwrap();
    }
    (StatusCode::NOT_FOUND, "Not Found").into_response()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ArtworkUploadReq {
    game_id: Option<String>,
    slot: Option<String>,
    data_url: Option<String>,
}

async fn upload_artwork(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<ArtworkUploadReq>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false, "error": "Cross-origin request rejected" }))).into_response();
    }
    let Some(data_url) = body.data_url else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "success": false, "error": "Invalid image dataUrl" }))).into_response();
    };
    let Some(rest) = data_url.strip_prefix("data:image/") else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "success": false, "error": "Invalid image dataUrl" }))).into_response();
    };
    let Some((mime_sub, b64)) = rest.split_once(";base64,") else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "success": false, "error": "Malformed base64 image" }))).into_response();
    };
    let ext = match mime_sub.to_lowercase().as_str() {
        "jpeg" | "jpg" => "jpg",
        "webp" => "webp",
        "gif" => "gif",
        "svg+xml" => "svg",
        _ => "png",
    };
    let sanitize = |s: &str, max: usize| -> String {
        s.chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .take(max)
            .collect()
    };
    let safe_id = sanitize(body.game_id.as_deref().unwrap_or("game"), 64);
    let safe_slot = sanitize(body.slot.as_deref().unwrap_or("art"), 24);
    let prefix = format!("{safe_id}_{safe_slot}_");

    let _ = std::fs::create_dir_all(&state.custom_artwork_dir);
    if let Ok(entries) = std::fs::read_dir(&state.custom_artwork_dir) {
        for e in entries.flatten() {
            if e.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }

    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) else {
        return (StatusCode::BAD_REQUEST, Json(json!({ "success": false, "error": "Base64 decode failed" }))).into_response();
    };
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let filename = format!("{prefix}{ts}.{ext}");
    let full = state.custom_artwork_dir.join(&filename);
    match std::fs::write(&full, bytes) {
        Ok(_) => Json(json!({ "success": true, "url": format!("/custom-artwork/{filename}") })).into_response(),
        Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, Json(json!({ "success": false, "error": e.to_string() }))).into_response(),
    }
}

async fn api_drives() -> Json<Value> {
    Json(json!({ "success": true, "drives": get_mounted_drives() }))
}

#[derive(Deserialize)]
struct ExploreQuery {
    path: Option<String>,
}

async fn api_explore(Query(q): Query<ExploreQuery>) -> Json<Value> {
    let info = list_subdirectories(q.path.as_deref());
    Json(json!({
        "success": true,
        "currentPath": info.current_path,
        "parentPath": info.parent_path,
        "directories": info.directories
    }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CoverSearchParams {
    title: Option<String>,
    key: Option<String>,
    rawg_key: Option<String>,
    igdb_client_id: Option<String>,
    igdb_client_secret: Option<String>,
    the_games_db_key: Option<String>,
    developer: Option<String>,
    publisher: Option<String>,
}

async fn run_cover_search(state: &AppState, params: CoverSearchParams) -> Json<Value> {
    let title = params.title.unwrap_or_default().trim().to_string();
    if title.is_empty() {
        return Json(json!({ "success": true, "metadata": null, "covers": [], "squareCovers": [], "heroes": [], "logos": [], "candidates": [] }));
    }
    let cache_key = format!(
        "{}_{}_{}_{}_{}",
        title.to_lowercase(),
        params.developer.as_deref().unwrap_or("").to_lowercase(),
        params.publisher.as_deref().unwrap_or("").to_lowercase(),
        params.key.as_deref().unwrap_or(""),
        params.rawg_key.as_deref().unwrap_or(""),
    );
    if let Some(cached) = state.cover_cache.lock().get(&cache_key).cloned() {
        let mut val = serde_json::to_value(cached).unwrap_or_else(|_| json!({}));
        if let Some(obj) = val.as_object_mut() {
            obj.insert("success".to_string(), json!(true));
            obj.insert("fromCache".to_string(), json!(true));
        }
        return Json(val);
    }

    let opts = MetadataSearchOptions {
        steam_grid_db_key: params.key,
        rawg_key: params.rawg_key,
        igdb_client_id: params.igdb_client_id,
        igdb_client_secret: params.igdb_client_secret,
        the_games_db_key: params.the_games_db_key,
        developer: params.developer,
        publisher: params.publisher,
    };
    let res = search_store_artwork(&title, &opts).await;
    {
        let mut cache = state.cover_cache.lock();
        if cache.len() > 150 {
            if let Some(first) = cache.keys().next().cloned() {
                cache.remove(&first);
            }
        }
        cache.insert(cache_key, res.clone());
    }
    let mut val = serde_json::to_value(res).unwrap_or_else(|_| json!({}));
    if let Some(obj) = val.as_object_mut() {
        obj.insert("success".to_string(), json!(true));
    }
    Json(val)
}

async fn api_covers_search_get(
    State(state): State<Arc<AppState>>,
    Query(params): Query<CoverSearchParams>,
) -> Json<Value> {
    run_cover_search(&state, params).await
}

async fn api_covers_search_post(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(params): Json<CoverSearchParams>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false, "error": "Cross-origin request rejected" }))).into_response();
    }
    run_cover_search(&state, params).await.into_response()
}

#[derive(Deserialize)]
struct HltbParams {
    title: Option<String>,
    query: Option<String>,
    candidates: Option<Value>,
}

async fn run_hltb(params: HltbParams) -> Json<Value> {
    let title = params.title.unwrap_or_default().trim().to_string();
    let query = params
        .query
        .as_deref()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| title.clone());
    let wants_candidates = params.query.is_some()
        || match params.candidates {
            Some(Value::Bool(b)) => b,
            Some(Value::String(ref s)) => s == "true",
            _ => false,
        };

    if wants_candidates {
        let candidates = search_hltb_candidates(&query).await;
        return Json(json!({ "success": true, "candidates": candidates }));
    }
    if title.is_empty() {
        return Json(json!({ "success": true, "hltb": null }));
    }
    let hltb = fetch_hltb_metadata(&title).await;
    Json(json!({ "success": true, "hltb": hltb }))
}

async fn api_hltb_get(Query(params): Query<HltbParams>) -> Json<Value> {
    run_hltb(params).await
}

async fn api_hltb_post(headers: HeaderMap, Json(params): Json<HltbParams>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    run_hltb(params).await.into_response()
}

async fn api_browse_folder(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let hwnd = state.window.main_hwnd();
    let picked = tokio::task::spawn_blocking(move || pick_folder(hwnd))
        .await
        .ok()
        .flatten();
    Json(json!({ "success": true, "path": picked })).into_response()
}

async fn api_browse_file(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let hwnd = state.window.main_hwnd();
    let picked = tokio::task::spawn_blocking(move || pick_executable(hwnd))
        .await
        .ok()
        .flatten();
    Json(json!({ "success": true, "path": picked })).into_response()
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct BrowseImageReq {
    game_id: Option<String>,
    slot: Option<String>,
}

async fn api_browse_image(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Option<Json<BrowseImageReq>>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let req = body.map(|b| b.0).unwrap_or_default();
    let hwnd = state.window.main_hwnd();
    let picked = tokio::task::spawn_blocking(move || pick_image(hwnd))
        .await
        .ok()
        .flatten();
    let Some(src_path) = picked else {
        return Json(json!({ "success": true, "url": null, "path": null })).into_response();
    };
    let Ok(bytes) = std::fs::read(&src_path) else {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": "Failed to read selected image" })),
        )
            .into_response();
    };
    let ext = Path::new(&src_path)
        .extension()
        .and_then(|s| s.to_str())
        .map(|s| s.to_lowercase())
        .filter(|e| matches!(e.as_str(), "png" | "jpg" | "jpeg" | "webp" | "gif" | "svg"))
        .unwrap_or_else(|| "png".to_string());
    let sanitize = |s: &str, max: usize| -> String {
        s.chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .take(max)
            .collect()
    };
    let safe_id = sanitize(req.game_id.as_deref().unwrap_or("game"), 64);
    let safe_slot = sanitize(req.slot.as_deref().unwrap_or("art"), 24);
    let prefix = format!("{safe_id}_{safe_slot}_");

    let _ = std::fs::create_dir_all(&state.custom_artwork_dir);
    if let Ok(entries) = std::fs::read_dir(&state.custom_artwork_dir) {
        for e in entries.flatten() {
            if e.file_name().to_string_lossy().starts_with(&prefix) {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let ts = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let filename = format!("{prefix}{ts}.{ext}");
    let dest = state.custom_artwork_dir.join(&filename);
    match std::fs::write(&dest, bytes) {
        Ok(_) => Json(json!({
            "success": true,
            "url": format!("/custom-artwork/{filename}"),
            "path": src_path
        }))
        .into_response(),
        Err(e) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(json!({ "success": false, "error": e.to_string() })),
        )
            .into_response(),
    }
}

async fn api_telemetry(State(state): State<Arc<AppState>>) -> Json<Value> {
    let hw = Arc::clone(&state.hw);
    let telemetry = tokio::task::spawn_blocking(move || hw.get_telemetry())
        .await
        .ok();
    Json(json!({ "success": true, "telemetry": telemetry }))
}

async fn api_volume(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let vol = body.get("volume").and_then(|v| v.as_f64()).unwrap_or(75.0) as f32;
    state.hw.set_volume(vol);
    Json(json!({ "success": true })).into_response()
}

async fn api_brightness(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let b = body.get("brightness").and_then(|v| v.as_u64()).unwrap_or(80) as u32;
    state.hw.set_brightness(b);
    Json(json!({ "success": true })).into_response()
}

async fn api_tdp(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let prof = body
        .get("profile")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let watts = body.get("watts").and_then(|v| v.as_u64()).unwrap_or(15) as u32;
    let hw = Arc::clone(&state.hw);
    tokio::task::spawn_blocking(move || hw.set_tdp(&prof, watts));
    Json(json!({ "success": true })).into_response()
}

async fn api_refresh_rate(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let hz = body
        .get("refreshRate")
        .and_then(|v| v.as_u64())
        .unwrap_or(120) as u32;
    state.hw.set_refresh_rate(hz);
    Json(json!({ "success": true })).into_response()
}

#[derive(Deserialize)]
struct AllyButtonQuery {
    since: Option<u64>,
}

async fn api_ally_button(
    State(state): State<Arc<AppState>>,
    Query(q): Query<AllyButtonQuery>,
) -> Json<Value> {
    let ev = state.hw.consume_ally_button_event(q.since.unwrap_or(0));
    Json(json!({ "success": true, "event": ev }))
}

async fn api_desktop(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    state.hw.set_fse(false);
    state.window.set_fse_window(false);
    Json(json!({ "success": true })).into_response()
}

async fn api_ubisoft_vault(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let pwd = body
        .get("password")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let ok = save_ubisoft_password(pwd);
    Json(json!({ "success": ok })).into_response()
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ScanSettingsReq {
    steam_enabled: Option<bool>,
    epic_enabled: Option<bool>,
    gog_enabled: Option<bool>,
    xbox_enabled: Option<bool>,
    steam_custom_paths: Option<Vec<String>>,
    custom_folders_to_scan: Option<Vec<String>>,
    drives_to_scan: Option<Vec<String>>,
    scan_depth: Option<usize>,
}

async fn api_scan(headers: HeaderMap, Json(settings): Json<ScanSettingsReq>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false, "games": [] }))).into_response();
    }
    let mut games = Vec::new();
    let custom_folders = settings.custom_folders_to_scan.unwrap_or_default();
    let drives = settings.drives_to_scan.unwrap_or_default();

    if settings.steam_enabled.unwrap_or(true) {
        let mut steam_custom = settings.steam_custom_paths.unwrap_or_default();
        steam_custom.extend(custom_folders.iter().cloned());
        steam_custom.extend(drives.iter().cloned());
        games.extend(scan_real_steam_games(&steam_custom));
    }

    if settings.epic_enabled.unwrap_or(true) {
        let mut epic_custom = custom_folders.clone();
        epic_custom.extend(drives.iter().cloned());
        games.extend(scan_real_epic_games(&epic_custom).await);
    }

    if settings.gog_enabled.unwrap_or(true) {
        let mut gog_custom = custom_folders.clone();
        gog_custom.extend(drives.iter().cloned());
        games.extend(scan_real_gog_games(&gog_custom).await);
    }

    if settings.xbox_enabled.unwrap_or(true) {
        games.extend(scan_real_xbox_games().await);
    }

    let mut custom_targets = drives;
    custom_targets.extend(custom_folders);
    if !custom_targets.is_empty() {
        games.extend(scan_real_directory_games(&custom_targets, settings.scan_depth.unwrap_or(3)).await);
    }

    Json(json!({ "success": true, "games": games })).into_response()
}

async fn api_launch(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let launch_uri = body
        .get("launchUri")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    arm_ubisoft_auto_login();
    let res = launch_real_process(launch_uri).await;
    Json(res).into_response()
}

#[derive(Deserialize)]
struct PidQuery {
    pid: Option<u32>,
}

async fn api_process_alive(Query(q): Query<PidQuery>) -> Json<Value> {
    let pid = q.pid.unwrap_or(0);
    let alive = is_pid_alive(pid);
    Json(json!({ "success": true, "alive": alive, "pid": pid }))
}

#[derive(Deserialize)]
struct DirActiveQuery {
    path: Option<String>,
}

async fn api_process_dir_active(Query(q): Query<DirActiveQuery>) -> Json<Value> {
    let dir = q.path.unwrap_or_default();
    let dir_clone = dir.clone();
    let active = tokio::task::spawn_blocking(move || is_directory_active(&dir_clone))
        .await
        .unwrap_or(false);
    Json(json!({ "success": true, "active": active, "path": dir }))
}

async fn api_process_focus(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let pid = body.get("pid").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let dir = body
        .get("installDir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let focused = tokio::task::spawn_blocking(move || focus_game_window(pid, &dir))
        .await
        .unwrap_or(false);
    Json(json!({ "success": true, "focused": focused })).into_response()
}

async fn api_process_kill(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let pid = body.get("pid").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let dir = body
        .get("installDir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let killed = tokio::task::spawn_blocking(move || kill_game(pid, &dir))
        .await
        .unwrap_or(0);
    Json(json!({ "success": true, "killed": killed })).into_response()
}

async fn api_fse_mode(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let enable = body.get("enable").and_then(|v| v.as_bool()).unwrap_or(false);
    state.hw.set_fse(enable);
    state.window.set_fse_window(enable);
    Json(json!({ "success": true, "fseActive": enable })).into_response()
}

async fn api_fse_register(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let act = if body.get("action").and_then(|v| v.as_str()) == Some("unregister") {
        "unregister"
    } else {
        "register"
    };
    let install_dir = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
        .unwrap_or_else(|| ".".to_string());

    let was_full = state.window.is_fullscreen();
    if was_full {
        state.window.set_kiosk_temp(false);
    }
    let res = tokio::task::spawn_blocking(move || manage_fse_home(act, &install_dir))
        .await
        .unwrap_or_else(|e| json!({ "success": false, "error": e.to_string() }));
    if was_full {
        state.window.set_kiosk_temp(true);
    }
    Json(res).into_response()
}

async fn api_system_power(headers: HeaderMap, Json(body): Json<Value>) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    if let Some(action) = body.get("action").and_then(|v| v.as_str()) {
        if matches!(action, "sleep" | "restart" | "shutdown") {
            let act = action.to_string();
            tokio::task::spawn_blocking(move || system_power(&act));
        }
    }
    Json(json!({ "success": true })).into_response()
}

async fn api_fullscreen_get(State(state): State<Arc<AppState>>) -> Json<Value> {
    Json(json!({ "success": true, "isFullscreen": state.window.is_fullscreen() }))
}

async fn api_fullscreen_post(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    let now_full = state.window.toggle_fullscreen();
    Json(json!({ "success": true, "isFullscreen": now_full })).into_response()
}

async fn api_minimize(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    state.window.minimize();
    Json(json!({ "success": true })).into_response()
}

async fn api_suspend(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    state.window.suspend_for_game();
    let pid = body.get("pid").and_then(|v| v.as_u64()).unwrap_or(0) as u32;
    let dir = body
        .get("installDir")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    if pid > 0 || !dir.is_empty() {
        tokio::task::spawn_blocking(move || {
            let _ = focus_game_window(pid, &dir);
        });
    }
    Json(json!({ "success": true })).into_response()
}

async fn api_resume(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    sweep_store_popups();
    state.window.resume_from_game();
    let my_pid = std::process::id();
    tokio::task::spawn_blocking(move || {
        let _ = focus_game_window(my_pid, "");
    });
    Json(json!({ "success": true })).into_response()
}

async fn api_quit(State(state): State<Arc<AppState>>, headers: HeaderMap) -> Response {
    if !check_local_post(&headers) {
        return (StatusCode::FORBIDDEN, Json(json!({ "success": false }))).into_response();
    }
    state.window.quit();
    Json(json!({ "success": true })).into_response()
}
