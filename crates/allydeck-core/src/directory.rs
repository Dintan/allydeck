use crate::{DirectoryInfo, SystemDrive};
use std::path::{Path, PathBuf};

#[cfg(windows)]
pub fn get_mounted_drives() -> Vec<SystemDrive> {
    use windows::core::PCWSTR;
    use windows::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    };

    const DRIVE_REMOVABLE: u32 = 2;
    const DRIVE_FIXED: u32 = 3;
    const DRIVE_REMOTE: u32 = 4;

    let mut drives = Vec::new();
    let mask = unsafe { GetLogicalDrives() };
    for i in 0..26u32 {
        if (mask & (1 << i)) == 0 {
            continue;
        }
        let letter = (b'A' + i as u8) as char;
        // Skip legacy floppy letters A/B
        if letter == 'A' || letter == 'B' {
            continue;
        }
        let root = format!("{letter}:\\");
        let wide: Vec<u16> = root.encode_utf16().chain(std::iter::once(0)).collect();

        // Skip empty optical / unknown / RAM drives so Windows never pops up "Insert Disk"
        let dtype = unsafe { GetDriveTypeW(PCWSTR(wide.as_ptr())) };
        if !matches!(dtype, DRIVE_FIXED | DRIVE_REMOVABLE | DRIVE_REMOTE) {
            continue;
        }
        if !Path::new(&root).exists() {
            continue;
        }

        let mut free_avail = 0u64;
        let mut total = 0u64;
        let mut total_free = 0u64;
        let ok = unsafe {
            GetDiskFreeSpaceExW(
                PCWSTR(wide.as_ptr()),
                Some(&mut free_avail),
                Some(&mut total),
                Some(&mut total_free),
            )
            .is_ok()
        };
        if !ok || total == 0 {
            // Unmounted card reader slot (removable drive with no SD card inserted)
            if dtype == DRIVE_REMOVABLE {
                continue;
            }
        }
        let (free_gb, used_gb) = if ok && total > 0 {
            let gb = 1024.0 * 1024.0 * 1024.0;
            let free = ((total_free as f64 / gb) * 10.0).round() / 10.0;
            let used = (((total.saturating_sub(total_free)) as f64 / gb) * 10.0).round() / 10.0;
            (Some(free), Some(used))
        } else {
            (None, None)
        };
        drives.push(SystemDrive {
            root,
            drive_letter: letter.to_string(),
            free_gb,
            used_gb,
        });
    }
    drives
}

#[cfg(not(windows))]
pub fn get_mounted_drives() -> Vec<SystemDrive> {
    vec![SystemDrive {
        root: "/".to_string(),
        drive_letter: "/".to_string(),
        free_gb: None,
        used_gb: None,
    }]
}

fn is_drive_root(p: &Path) -> bool {
    p.parent().is_none()
}

pub fn list_subdirectories(target_path: Option<&str>) -> DirectoryInfo {
    let mut resolved = match target_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p.trim()),
        _ => PathBuf::from("C:\\"),
    };

    if !resolved.exists() {
        resolved = resolved
            .ancestors()
            .find(|a| a.exists())
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("C:\\"));
    }

    if let Ok(meta) = std::fs::metadata(&resolved) {
        if !meta.is_dir() {
            if let Some(parent) = resolved.parent() {
                resolved = parent.to_path_buf();
            }
        }
    } else {
        resolved = PathBuf::from("C:\\");
    }

    let parent_path = if is_drive_root(&resolved) {
        None
    } else {
        resolved.parent().map(|p| p.to_string_lossy().to_string())
    };

    let mut directories = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&resolved) {
        for entry in entries.flatten() {
            let Ok(ft) = entry.file_type() else {
                continue;
            };
            if ft.is_dir() || ft.is_symlink() {
                let name = entry.file_name().to_string_lossy().to_string();
                if name.starts_with('$')
                    || name.starts_with('.')
                    || name == "System Volume Information"
                    || name == "Recovery"
                {
                    continue;
                }
                directories.push(entry.path().to_string_lossy().to_string());
            }
        }
    }

    directories.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));

    DirectoryInfo {
        current_path: resolved.to_string_lossy().to_string(),
        parent_path,
        directories,
    }
}
