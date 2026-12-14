//! Per-game hardware performance profiles (TDP wattage & display refresh rate).
//! Stored atomically in `%USERPROFILE%\.allydeck\game_profiles.json` and automatically
//! applied on game launch, then restored to the user's global settings on game exit.

use crate::allydeck_user_dir;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GamePerformanceProfile {
    /// Optional per-game APU wattage (7–35W). `None` inherits global TDP.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tdp_watts: Option<u32>,
    /// Optional per-game refresh rate (60 or 120 Hz). `None` inherits global refresh rate.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub refresh_rate: Option<u32>,
}

impl GamePerformanceProfile {
    pub fn is_empty(&self) -> bool {
        self.tdp_watts.is_none() && self.refresh_rate.is_none()
    }
}

fn profiles_path() -> PathBuf {
    allydeck_user_dir().join("game_profiles.json")
}

pub fn load_game_profiles() -> HashMap<String, GamePerformanceProfile> {
    let Ok(raw) = std::fs::read_to_string(profiles_path()) else {
        return HashMap::new();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_game_profiles(map: &HashMap<String, GamePerformanceProfile>) {
    if let Ok(json) = serde_json::to_string_pretty(map) {
        let path = profiles_path();
        let tmp = path.with_extension("json.tmp");
        if std::fs::write(&tmp, &json).is_ok() {
            let _ = std::fs::rename(&tmp, &path);
        } else {
            let _ = std::fs::write(&path, &json);
        }
    }
}

pub fn get_game_profile(game_id: &str) -> GamePerformanceProfile {
    load_game_profiles()
        .remove(game_id)
        .unwrap_or_default()
}

pub fn set_game_profile(game_id: &str, profile: GamePerformanceProfile) {
    let mut map = load_game_profiles();
    if profile.is_empty() {
        map.remove(game_id);
    } else {
        map.insert(game_id.to_string(), profile);
    }
    save_game_profiles(&map);
}
