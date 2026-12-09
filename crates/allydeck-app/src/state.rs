use allydeck_core::hardware::HardwareManager;
use allydeck_core::storage::{load_games, load_settings, save_games, save_settings, AppSettings};
use allydeck_core::{Game, HardwareTelemetry, SystemDrive};
use dioxus::prelude::*;
use std::sync::Arc;
use std::time::{Instant, SystemTime, UNIX_EPOCH};

pub const APP_VERSION: &str = "3.1.0";

#[derive(Debug, Clone, PartialEq)]
pub struct ActiveSession {
    pub game_id: String,
    pub game_title: String,
    pub pid: Option<u32>,
    pub install_dir: Option<String>,
    pub started_at: Instant,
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
    pub is_scanning: Signal<bool>,
    pub scan_status: Signal<String>,
    pub toast: Signal<Option<String>>,
    pub tdp_profile: Signal<String>,
    pub tdp_watts: Signal<u32>,
    pub main_hwnd: Signal<Option<isize>>,
    pub qam_row: Signal<usize>,
    pub settings_tab: Signal<String>,
    pub detail_tab: Signal<String>,
    pub kbd_pos: Signal<(usize, usize)>,
}

impl DeckState {
    pub fn init(hw: Arc<HardwareManager>, main_hwnd: Option<isize>) -> Self {
        let initial_telemetry = hw.get_telemetry();
        let initial_games = load_games();
        let initial_settings = load_settings();
        let initial_drives = allydeck_core::directory::get_mounted_drives();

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
            is_scanning: Signal::new(false),
            scan_status: Signal::new(String::new()),
            toast: Signal::new(None),
            tdp_profile: Signal::new("performance".to_string()),
            tdp_watts: Signal::new(15),
            main_hwnd: Signal::new(main_hwnd),
            qam_row: Signal::new(0),
            settings_tab: Signal::new("display".to_string()),
            detail_tab: Signal::new("overview".to_string()),
            kbd_pos: Signal::new((1, 0)),
        }
    }

    pub fn hw(&self) -> Arc<HardwareManager> {
        self.hw.read().clone()
    }

    pub fn persist_settings(&self) {
        save_settings(&self.settings.read());
    }

    pub fn notify(&mut self, msg: impl Into<String>) {
        let text = msg.into();
        self.toast.set(Some(text.clone()));
        let mut toast_sig = self.toast;
        spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            if toast_sig.read().as_deref() == Some(text.as_str()) {
                toast_sig.set(None);
            }
        });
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

    pub fn update_game(&mut self, updated: Game) {
        let mut games = self.games.write();
        if let Some(slot) = games.iter_mut().find(|g| g.id == updated.id) {
            *slot = updated;
        }
        save_games(&games);
    }

    pub fn toggle_favorite(&mut self, game_id: &str) {
        let mut games = self.games.write();
        if let Some(g) = games.iter_mut().find(|g| g.id == game_id) {
            g.is_favorite = !g.is_favorite;
        }
        save_games(&games);
    }

    pub fn hide_or_remove_game(&mut self, game_id: &str) {
        let mut games = self.games.write();
        if game_id.starts_with("manual_") {
            games.retain(|g| g.id != game_id);
        } else if let Some(g) = games.iter_mut().find(|g| g.id == game_id) {
            g.is_hidden = true;
        }
        save_games(&games);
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
            pid,
            install_dir: game.install_dir.clone(),
            started_at: Instant::now(),
        }));
    }

    pub fn end_active_session(&mut self) {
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
    }
}
