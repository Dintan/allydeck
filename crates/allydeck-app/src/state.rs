use crate::sound::play_sound;
use allydeck_core::hardware::process::apply_dark_dwm_borderless;
use allydeck_core::hardware::HardwareManager;
use allydeck_core::metadata::{
    fetch_hltb_metadata, resolve_multi_source_metadata, search_store_artwork,
    MetadataSearchOptions,
};
use allydeck_core::storage::{load_games, load_settings, save_games, save_settings, AppSettings};
use allydeck_core::{Game, HardwareTelemetry, HltbData, SystemDrive};
use dioxus::desktop::LogicalSize;
use dioxus::prelude::*;
use std::collections::HashSet;
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

pub const APP_VERSION: &str = "3.3.2";

#[derive(Debug, Clone, PartialEq)]
pub struct ActiveSession {
    pub game_id: String,
    pub game_title: String,
    pub source: String,
    pub app_id: Option<String>,
    pub pid: Option<u32>,
    pub install_dir: Option<String>,
    pub started_at: Instant,
    pub miss_count: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LaunchingState {
    pub game: Game,
    pub status: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ActiveOverlay {
    None,
    Qam,
    Settings,
    Details,
    FolderPicker,
    Keyboard,
}

#[derive(Clone, Copy)]
pub struct DeckState {
    pub hw: Signal<Arc<HardwareManager>>,
    pub games: Signal<Vec<Game>>,
    pub settings: Signal<AppSettings>,
    pub telemetry: Signal<HardwareTelemetry>,
    pub drives: Signal<Vec<SystemDrive>>,
    pub filter: Signal<String>,
    pub sort_order: Signal<String>,
    pub search_query: Signal<String>,
    pub focused_index: Signal<usize>,
    pub overlay: Signal<ActiveOverlay>,
    pub detail_game_id: Signal<Option<String>>,
    pub session: Signal<Option<ActiveSession>>,
    pub show_now_playing_overlay: Signal<bool>,
    pub launching: Signal<Option<LaunchingState>>,
    pub is_scanning: Signal<bool>,
    pub scan_status: Signal<String>,
    pub toast: Signal<Option<String>>,
    pub toast_seq: Signal<u64>,
    pub tdp_profile: Signal<String>,
    pub tdp_watts: Signal<u32>,
    pub prev_tdp_before_game: Signal<Option<(String, u32)>>,
    pub prev_hz_before_game: Signal<Option<u32>>,
    pub main_hwnd: Signal<Option<isize>>,
    pub is_fullscreen: Signal<bool>,
    // Full 2D Controller navigation cursors across every drawer & modal
    pub qam_row: Signal<usize>,
    pub qam_power_col: Signal<usize>,
    pub settings_tab: Signal<String>,
    pub settings_row: Signal<usize>,
    pub detail_tab: Signal<String>,
    pub detail_art_idx: Signal<usize>,
    pub detail_confirm_open: Signal<bool>,
    pub detail_action: Signal<(u64, &'static str)>,
    pub folder_row: Signal<usize>,
    pub folder_action: Signal<(u64, &'static str)>,
    pub kbd_pos: Signal<(usize, usize)>,
    // Track which game IDs have already been auto-enriched this session
    pub enriched_ids: Signal<HashSet<String>>,
}

impl DeckState {
    pub fn init(hw: Arc<HardwareManager>, main_hwnd: Option<isize>) -> Self {
        let initial_telemetry = hw.get_telemetry();
        let initial_games = load_games();
        let initial_settings = load_settings();
        let initial_drives = allydeck_core::directory::get_mounted_drives();
        let initial_fs = true;

        Self {
            hw: Signal::new(hw),
            games: Signal::new(initial_games),
            settings: Signal::new(initial_settings),
            telemetry: Signal::new(initial_telemetry),
            drives: Signal::new(initial_drives),
            filter: Signal::new("all".to_string()),
            sort_order: Signal::new("recent".to_string()),
            search_query: Signal::new(String::new()),
            focused_index: Signal::new(0),
            overlay: Signal::new(ActiveOverlay::None),
            detail_game_id: Signal::new(None),
            session: Signal::new(None),
            show_now_playing_overlay: Signal::new(false),
            launching: Signal::new(None),
            is_scanning: Signal::new(false),
            scan_status: Signal::new(String::new()),
            toast: Signal::new(None),
            toast_seq: Signal::new(0),
            tdp_profile: Signal::new("performance".to_string()),
            tdp_watts: Signal::new(15),
            prev_tdp_before_game: Signal::new(None),
            prev_hz_before_game: Signal::new(None),
            main_hwnd: Signal::new(main_hwnd),
            is_fullscreen: Signal::new(initial_fs),
            qam_row: Signal::new(0),
            qam_power_col: Signal::new(0),
            settings_tab: Signal::new("display".to_string()),
            settings_row: Signal::new(0),
            detail_tab: Signal::new("overview".to_string()),
            detail_art_idx: Signal::new(0),
            detail_confirm_open: Signal::new(false),
            detail_action: Signal::new((0, "")),
            folder_row: Signal::new(0),
            folder_action: Signal::new((0, "")),
            kbd_pos: Signal::new((1, 0)),
            enriched_ids: Signal::new(HashSet::new()),
        }
    }

    pub fn hw(&self) -> Arc<HardwareManager> {
        self.hw.read().clone()
    }

    pub fn sfx(&self, kind: &str) {
        let enabled = self.settings.read().sound_enabled;
        play_sound(enabled, kind);
    }

    pub fn toggle_fullscreen(&mut self) {
        let win = dioxus::desktop::window();
        let target = !*self.is_fullscreen.read();
        if target {
            win.set_maximized(false);
            win.set_decorations(false);
            #[cfg(windows)]
            {
                use dioxus::desktop::tao::platform::windows::WindowExtWindows;
                win.window.set_undecorated_shadow(false);
            }
            win.set_fullscreen(true);
            if let Some(hwnd) = *self.main_hwnd.read() {
                apply_dark_dwm_borderless(hwnd);
                spawn(async move {
                    tokio::time::sleep(std::time::Duration::from_millis(80)).await;
                    apply_dark_dwm_borderless(hwnd);
                });
            }
        } else {
            win.set_fullscreen(false);
            win.set_maximized(false);
            win.set_decorations(true);
            win.set_inner_size(LogicalSize::new(1280.0, 720.0));
        }
        self.is_fullscreen.set(target);
        self.sfx("select");
    }

    pub fn persist_settings(&self) {
        save_settings(&self.settings.read());
    }

    pub fn notify(&mut self, msg: impl Into<String>) {
        let text = msg.into();
        let next_seq = self.toast_seq.read().wrapping_add(1);
        self.toast_seq.set(next_seq);
        self.toast.set(Some(text));
    }

    pub fn filtered_games(&self) -> Vec<Game> {
        let all = self.games.read();
        let filter = self.filter.read().clone();
        let q = self.search_query.read().trim().to_lowercase();
        let sort = self.sort_order.read().clone();

        let mut list: Vec<Game> = all
            .iter()
            .filter(|g| !g.is_hidden)
            .filter(|g| match filter.as_str() {
                "all" => true,
                "favorites" => g.is_favorite,
                src => g.source.eq_ignore_ascii_case(src),
            })
            .filter(|g| q.is_empty() || g.title.to_lowercase().contains(&q))
            .cloned()
            .collect();

        match sort.as_str() {
            "playtime" => list.sort_by(|a, b| b.play_time_minutes.cmp(&a.play_time_minutes)),
            "alphabetical" => list.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase())),
            "added" => list.sort_by(|a, b| b.id.cmp(&a.id)),
            _ => list.sort_by(|a, b| {
                b.last_played
                    .unwrap_or(0)
                    .cmp(&a.last_played.unwrap_or(0))
                    .then_with(|| a.title.to_lowercase().cmp(&b.title.to_lowercase()))
            }),
        }
        list
    }

    pub fn grid_columns(&self) -> usize {
        let layout = self.settings.read().layout.clone();
        if layout.mode != "grid" {
            return 1;
        }
        if !layout.columns_auto {
            return layout.manual_columns.clamp(3, 10) as usize;
        }
        match (layout.card_shape.as_str(), layout.card_size.as_str()) {
            ("square", "S") => 7,
            ("square", "L") => 4,
            ("square", _) => 5,
            (_, "S") => 8,
            (_, "L") => 4,
            _ => 6,
        }
    }

    pub fn update_game(&mut self, updated: Game) {
        let mut games = self.games.write();
        if let Some(slot) = games.iter_mut().find(|g| g.id == updated.id) {
            *slot = updated;
        }
        save_games(&games);
    }

    pub fn toggle_favorite(&mut self, game_id: &str) {
        {
            let mut games = self.games.write();
            if let Some(g) = games.iter_mut().find(|g| g.id == game_id) {
                g.is_favorite = !g.is_favorite;
            }
            save_games(&games);
        }
        self.sfx("select");
    }

    pub fn hide_or_remove_game(&mut self, game_id: &str) {
        {
            let mut games = self.games.write();
            if game_id.starts_with("manual_") {
                games.retain(|g| g.id != game_id);
            } else if let Some(g) = games.iter_mut().find(|g| g.id == game_id) {
                g.is_hidden = true;
            }
            save_games(&games);
        }
        self.sfx("back");
    }

    pub fn restore_hidden_games(&mut self) -> usize {
        let mut count = 0usize;
        {
            let mut games = self.games.write();
            for g in games.iter_mut() {
                if g.is_hidden {
                    g.is_hidden = false;
                    count += 1;
                }
            }
            if count > 0 {
                save_games(&games);
            }
        }
        count
    }

    pub fn record_launch(&mut self, game: &Game, pid: Option<u32>) {
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        {
            let mut games = self.games.write();
            if let Some(g) = games.iter_mut().find(|g| g.id == game.id) {
                g.last_played = Some(now_ms);
            }
            save_games(&games);
        }
        self.session.set(Some(ActiveSession {
            game_id: game.id.clone(),
            game_title: game.title.clone(),
            source: game.source.clone(),
            app_id: game.app_id.clone(),
            pid,
            install_dir: game.install_dir.clone(),
            started_at: Instant::now(),
            miss_count: 0,
        }));
        self.show_now_playing_overlay.set(true);
    }

    pub fn end_active_session(&mut self) {
        self.show_now_playing_overlay.set(false);
        let active = self.session.write().take();
        if let Some(sess) = active {
            let mins = (sess.started_at.elapsed().as_secs() / 60) as u32;
            if mins > 0 {
                let mut games = self.games.write();
                if let Some(g) = games.iter_mut().find(|g| g.id == sess.game_id) {
                    g.play_time_minutes = g.play_time_minutes.saturating_add(mins);
                }
                save_games(&games);
            }
        }
        // Restore global TDP & Refresh Rate if a per-game performance profile was applied
        let prev_tdp = self.prev_tdp_before_game.write().take();
        if let Some((prof, watts)) = prev_tdp {
            self.tdp_profile.set(prof.clone());
            self.tdp_watts.set(watts);
            let hw = self.hw();
            spawn(async move {
                let _ = tokio::task::spawn_blocking(move || hw.set_tdp(&prof, watts)).await;
            });
        }
        let prev_hz = self.prev_hz_before_game.write().take();
        if let Some(hz) = prev_hz {
            self.telemetry.write().refresh_rate = hz;
            let hw = self.hw();
            spawn(async move {
                let _ = tokio::task::spawn_blocking(move || hw.set_refresh_rate(hz)).await;
            });
        }
    }

    /// Automatically fetches missing metadata, artwork (vertical, square, hero, logo) & HLTB
    /// in the background for a game without requiring any manual click, and persists to library.json.
    pub fn ensure_game_enriched(&mut self, game: Game) {
        let dev_missing = game
            .developer
            .as_deref()
            .map(|d| d.trim().is_empty() || d.eq_ignore_ascii_case("Unknown"))
            .unwrap_or(true);
        let pub_missing = game
            .publisher
            .as_deref()
            .map(|p| p.trim().is_empty() || p.eq_ignore_ascii_case("Unknown"))
            .unwrap_or(true);
        let needs_meta = game.summary.is_none() || dev_missing || pub_missing;
        let needs_art = game.cover_url.is_none()
            || game.square_cover_url.is_none()
            || game.hero_url.is_none()
            || game.logo_url.is_none();
        let needs_hltb = game.hltb.is_none();
        if !needs_meta && !needs_art && !needs_hltb {
            return;
        }
        {
            let mut seen = self.enriched_ids.write();
            if !seen.insert(game.id.clone()) {
                return;
            }
        }

        let mut st = *self;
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
            developer: game.developer.clone(),
            publisher: game.publisher.clone(),
        };

        spawn(async move {
            let (meta_res, art_res, hltb_res) = tokio::join!(
                async {
                    if needs_meta {
                        resolve_multi_source_metadata(&game.title, &opts).await
                    } else {
                        None
                    }
                },
                async {
                    if needs_art {
                        Some(search_store_artwork(&game.title, &opts).await)
                    } else {
                        None
                    }
                },
                async {
                    if needs_hltb {
                        fetch_hltb_metadata(&game.title).await
                    } else {
                        None
                    }
                }
            );

            if meta_res.is_none() && art_res.is_none() && hltb_res.is_none() {
                return;
            }

            let mut changed = false;
            {
                let mut list = st.games.write();
                if let Some(target) = list.iter_mut().find(|g| g.id == game.id) {
                    if let Some(m) = meta_res {
                        if target.summary.is_none() && m.summary.is_some() {
                            target.summary = m.summary;
                            changed = true;
                        }
                        if target
                            .developer
                            .as_deref()
                            .map(|d| d.trim().is_empty() || d.eq_ignore_ascii_case("Unknown"))
                            .unwrap_or(true)
                            && m.developer.is_some()
                        {
                            target.developer = m.developer.clone();
                            changed = true;
                        }
                        if target
                            .publisher
                            .as_deref()
                            .map(|p| p.trim().is_empty() || p.eq_ignore_ascii_case("Unknown"))
                            .unwrap_or(true)
                        {
                            let best_pub = m.publisher.or(m.developer);
                            if best_pub.is_some() {
                                target.publisher = best_pub;
                                changed = true;
                            }
                        }
                        if target.release_date.is_none() && m.release_date.is_some() {
                            target.release_date = m.release_date;
                            changed = true;
                        }
                        if target.genres.is_none() && m.genres.is_some() {
                            target.genres = m.genres;
                            changed = true;
                        }
                        if target.rating.is_none() && m.rating.is_some() {
                            target.rating = m.rating;
                            target.rating_desc = m.rating_desc;
                            changed = true;
                        }
                        if target.cover_url.is_none() && m.cover_url.is_some() {
                            target.cover_url = m.cover_url;
                            changed = true;
                        }
                        if target.hero_url.is_none() && m.hero_url.is_some() {
                            target.hero_url = m.hero_url;
                            changed = true;
                        }
                        if target.logo_url.is_none() && m.logo_url.is_some() {
                            target.logo_url = m.logo_url;
                            changed = true;
                        }
                    }
                    if let Some(art) = art_res {
                        if target.cover_url.is_none() {
                            if let Some(first) = art.covers.first() {
                                target.cover_url = Some(first.url.clone());
                                changed = true;
                            }
                        }
                        if target.square_cover_url.is_none() {
                            if let Some(first) = art.square_covers.first() {
                                target.square_cover_url = Some(first.url.clone());
                                changed = true;
                            }
                        }
                        if target.hero_url.is_none() {
                            if let Some(first) = art.heroes.first() {
                                target.hero_url = Some(first.url.clone());
                                changed = true;
                            }
                        }
                        if target.logo_url.is_none() {
                            if let Some(first) = art.logos.first() {
                                target.logo_url = Some(first.url.clone());
                                changed = true;
                            }
                        }
                    }
                    if let Some(h) = hltb_res {
                        if target.hltb.is_none() {
                            target.hltb = Some(HltbData {
                                main: h.main,
                                extra: h.extra,
                                completionist: h.completionist,
                                hltb_id: h.hltb_id,
                                game_name: h.game_name,
                            });
                            changed = true;
                        }
                    }
                }
                if changed {
                    save_games(&list);
                }
            }
        });
    }
}
