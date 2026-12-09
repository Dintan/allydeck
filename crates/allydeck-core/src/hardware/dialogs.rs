use crate::directory::get_mounted_drives;
use std::path::Path;

#[cfg(windows)]
mod imp {
    use super::*;
    use windows::core::{PCWSTR, PWSTR};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoTaskMemFree, CoUninitialize, CLSCTX_INPROC_SERVER,
        COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::Common::COMDLG_FILTERSPEC;
    use windows::Win32::UI::Shell::{
        FileOpenDialog, IFileOpenDialog, IShellItem, SHCreateItemFromParsingName,
        FOS_DONTADDTORECENT, FOS_FILEMUSTEXIST, FOS_FORCEFILESYSTEM, FOS_PATHMUSTEXIST,
        FOS_PICKFOLDERS, SIGDN_FILESYSPATH,
    };

    fn to_wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn preferred_start_dir() -> Option<String> {
        let drives = get_mounted_drives();
        drives
            .iter()
            .find(|d| !d.drive_letter.eq_ignore_ascii_case("C"))
            .or_else(|| drives.first())
            .map(|d| d.root.clone())
    }

    fn run_sta_dialog(
        parent_hwnd: Option<isize>,
        title: String,
        pick_folder: bool,
        filters: Vec<(String, String)>,
    ) -> Option<String> {
        // Spawn a dedicated fresh STA thread — required for Windows IFileOpenDialog COM!
        std::thread::Builder::new()
            .name("allydeck-file-dialog".to_string())
            .spawn(move || unsafe {
                let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);

                let result = (|| -> Option<String> {
                    let dialog: IFileOpenDialog =
                        CoCreateInstance(&FileOpenDialog, None, CLSCTX_INPROC_SERVER).ok()?;

                    let title_w = to_wide(&title);
                    let _ = dialog.SetTitle(PCWSTR(title_w.as_ptr()));

                    let mut opts = dialog.GetOptions().unwrap_or_default();
                    opts |= FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_DONTADDTORECENT;
                    if pick_folder {
                        opts |= FOS_PICKFOLDERS;
                    } else {
                        opts |= FOS_FILEMUSTEXIST;
                    }
                    let _ = dialog.SetOptions(opts);

                    let wide_filters: Vec<(Vec<u16>, Vec<u16>)> = filters
                        .iter()
                        .map(|(n, s)| (to_wide(n), to_wide(s)))
                        .collect();
                    if !pick_folder && !wide_filters.is_empty() {
                        let specs: Vec<COMDLG_FILTERSPEC> = wide_filters
                            .iter()
                            .map(|(n, s)| COMDLG_FILTERSPEC {
                                pszName: PCWSTR(n.as_ptr()),
                                pszSpec: PCWSTR(s.as_ptr()),
                            })
                            .collect();
                        let _ = dialog.SetFileTypes(&specs);
                        let _ = dialog.SetFileTypeIndex(1);
                    }

                    if let Some(dir) = preferred_start_dir() {
                        if Path::new(&dir).exists() {
                            let dir_w = to_wide(&dir);
                            if let Ok(item) = SHCreateItemFromParsingName::<_, _, IShellItem>(
                                PCWSTR(dir_w.as_ptr()),
                                None,
                            ) {
                                let _ = dialog.SetDefaultFolder(&item);
                            }
                        }
                    }

                    let owner = HWND(parent_hwnd.unwrap_or(0) as *mut _);

                    if dialog.Show(owner).is_err() {
                        return None;
                    }

                    let item = dialog.GetResult().ok()?;
                    let pwstr: PWSTR = item.GetDisplayName(SIGDN_FILESYSPATH).ok()?;
                    if pwstr.0.is_null() {
                        return None;
                    }
                    let mut len = 0usize;
                    while *pwstr.0.add(len) != 0 {
                        len += 1;
                    }
                    let path = String::from_utf16_lossy(std::slice::from_raw_parts(pwstr.0, len));
                    CoTaskMemFree(Some(pwstr.0 as *const _));
                    Some(path)
                })();

                CoUninitialize();
                result
            })
            .ok()?
            .join()
            .ok()
            .flatten()
    }

    pub fn pick_folder(parent_hwnd: Option<isize>) -> Option<String> {
        run_sta_dialog(
            parent_hwnd,
            "Select Game or ROM Folder".to_string(),
            true,
            vec![],
        )
    }

    pub fn pick_executable(parent_hwnd: Option<isize>) -> Option<String> {
        run_sta_dialog(
            parent_hwnd,
            "Select Game Executable".to_string(),
            false,
            vec![
                (
                    "Game Executables (*.exe;*.lnk;*.bat;*.cmd;*.iso)".to_string(),
                    "*.exe;*.lnk;*.bat;*.cmd;*.iso".to_string(),
                ),
                ("All Files (*.*)".to_string(), "*.*".to_string()),
            ],
        )
    }

    pub fn pick_image(parent_hwnd: Option<isize>) -> Option<String> {
        run_sta_dialog(
            parent_hwnd,
            "Select Artwork Image".to_string(),
            false,
            vec![
                (
                    "Image Files (*.png;*.jpg;*.jpeg;*.webp;*.gif;*.svg)".to_string(),
                    "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.svg".to_string(),
                ),
                ("All Files (*.*)".to_string(), "*.*".to_string()),
            ],
        )
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn pick_folder(_parent_hwnd: Option<isize>) -> Option<String> {
        None
    }
    pub fn pick_executable(_parent_hwnd: Option<isize>) -> Option<String> {
        None
    }
    pub fn pick_image(_parent_hwnd: Option<isize>) -> Option<String> {
        None
    }
}

pub use imp::{pick_executable, pick_folder, pick_image};
