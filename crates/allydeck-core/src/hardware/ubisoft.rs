use crate::allydeck_user_dir;
use crate::hardware::process::{
    find_ubisoft_popup_window, is_window_still_visible, send_ctrl_v_and_enter,
};
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant};

static WATCHER_GEN: AtomicU64 = AtomicU64::new(0);

fn vault_path() -> PathBuf {
    allydeck_user_dir().join("ubisoft-vault-v2.dat")
}

pub fn is_vault_configured() -> bool {
    vault_path().exists()
}

#[cfg(windows)]
fn dpapi_protect(plain: &[u8]) -> Option<Vec<u8>> {
    use windows::Win32::Foundation::LocalFree;
    use windows::Win32::Security::Cryptography::{CryptProtectData, CRYPT_INTEGER_BLOB};

    unsafe {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: plain.len() as u32,
            pbData: plain.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        if CryptProtectData(&mut input, None, None, None, None, 0, &mut output).is_ok() {
            let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
            let res = slice.to_vec();
            let _ = LocalFree(windows::Win32::Foundation::HLOCAL(output.pbData as *mut _));
            return Some(res);
        }
    }
    None
}

#[cfg(windows)]
fn dpapi_unprotect(cipher: &[u8]) -> Option<Vec<u8>> {
    use windows::Win32::Foundation::LocalFree;
    use windows::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};

    unsafe {
        let mut input = CRYPT_INTEGER_BLOB {
            cbData: cipher.len() as u32,
            pbData: cipher.as_ptr() as *mut u8,
        };
        let mut output = CRYPT_INTEGER_BLOB::default();
        if CryptUnprotectData(&mut input, None, None, None, None, 0, &mut output).is_ok() {
            let slice = std::slice::from_raw_parts(output.pbData, output.cbData as usize);
            let res = slice.to_vec();
            let _ = LocalFree(windows::Win32::Foundation::HLOCAL(output.pbData as *mut _));
            return Some(res);
        }
    }
    None
}

#[cfg(not(windows))]
fn dpapi_protect(plain: &[u8]) -> Option<Vec<u8>> {
    Some(plain.to_vec())
}

#[cfg(not(windows))]
fn dpapi_unprotect(cipher: &[u8]) -> Option<Vec<u8>> {
    Some(cipher.to_vec())
}

pub fn save_ubisoft_password(plain: &str) -> bool {
    let path = vault_path();
    if plain.trim().is_empty() {
        let _ = std::fs::remove_file(&path);
        return true;
    }
    let Some(encrypted) = dpapi_protect(plain.as_bytes()) else {
        return false;
    };
    std::fs::write(&path, encrypted).is_ok()
}

pub fn get_plain_ubisoft_password() -> Option<String> {
    let bytes = std::fs::read(vault_path()).ok()?;
    if bytes.is_empty() {
        return None;
    }
    let plain = dpapi_unprotect(&bytes)?;
    String::from_utf8(plain).ok()
}

#[cfg(windows)]
fn set_clipboard_text(text: &str) -> bool {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows::Win32::System::Memory::{GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE};

    const CF_UNICODETEXT: u32 = 13;
    let wide: Vec<u16> = text.encode_utf16().chain(std::iter::once(0)).collect();
    let byte_len = wide.len() * 2;

    unsafe {
        if OpenClipboard(None).is_err() {
            return false;
        }
        let _ = EmptyClipboard();
        let Ok(hmem) = GlobalAlloc(GMEM_MOVEABLE, byte_len) else {
            let _ = CloseClipboard();
            return false;
        };
        let ptr = GlobalLock(hmem);
        if !ptr.is_null() {
            std::ptr::copy_nonoverlapping(wide.as_ptr() as *const u8, ptr as *mut u8, byte_len);
            let _ = GlobalUnlock(hmem);
            let _ = SetClipboardData(CF_UNICODETEXT, HANDLE(hmem.0));
        }
        let _ = CloseClipboard();
        true
    }
}

#[cfg(not(windows))]
fn set_clipboard_text(_text: &str) -> bool {
    false
}

/// Spawns a 90-second background watcher that detects Ubisoft Connect legacy login popups
/// via Win32 EnumWindows and automatically pastes & submits the DPAPI-encrypted password.
pub fn arm_ubisoft_auto_login() {
    let Some(plain_pwd) = get_plain_ubisoft_password() else {
        return;
    };
    if plain_pwd.is_empty() {
        return;
    }

    let my_gen = WATCHER_GEN.fetch_add(1, Ordering::SeqCst) + 1;
    thread::Builder::new()
        .name("ubisoft-autofill".to_string())
        .spawn(move || {
            let _ = set_clipboard_text(&plain_pwd);
            let mut filled_hwnds: HashSet<isize> = HashSet::new();
            let start = Instant::now();

            while start.elapsed() < Duration::from_secs(90) {
                if WATCHER_GEN.load(Ordering::SeqCst) != my_gen {
                    break;
                }
                thread::sleep(Duration::from_millis(500));

                let hwnd = find_ubisoft_popup_window();
                if hwnd != 0 && !filled_hwnds.contains(&hwnd) {
                    // Wait 1.8s for Ubisoft Connect CEF dialog to finish rendering
                    thread::sleep(Duration::from_millis(1800));
                    if !is_window_still_visible(hwnd) {
                        continue;
                    }

                    for use_tab in [false, true, true] {
                        if WATCHER_GEN.load(Ordering::SeqCst) != my_gen
                            || !is_window_still_visible(hwnd)
                        {
                            break;
                        }
                        let _ = set_clipboard_text(&plain_pwd);
                        send_ctrl_v_and_enter(hwnd, use_tab);
                        thread::sleep(Duration::from_millis(3000));
                    }

                    filled_hwnds.insert(hwnd);
                }
            }
        })
        .ok();
}
