//! Keeps a secret on this PC, locked by Windows to the account that's signed in (DPAPI, which is
//! also what guards Windows' own saved passwords). Copied to another PC or account it's useless.
//! Where there's no Windows, nothing is written at all, and the secret is gone when the app closes.

use std::path::Path;

#[cfg(windows)]
mod lock {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData};

    /// Takes what Windows made, and gives its memory back.
    unsafe fn take(out: CRYPT_INTEGER_BLOB) -> Vec<u8> {
        unsafe {
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            LocalFree(out.pbData as _);
            v
        }
    }

    pub fn shut(data: &[u8]) -> Option<Vec<u8>> {
        let from = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut to = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        unsafe {
            let ok = CryptProtectData(&from, std::ptr::null(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut to);
            (ok != 0).then(|| take(to))
        }
    }

    pub fn open(data: &[u8]) -> Option<Vec<u8>> {
        let from = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut to = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        unsafe {
            let ok = CryptUnprotectData(&from, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), CRYPTPROTECT_UI_FORBIDDEN, &mut to);
            (ok != 0).then(|| take(to))
        }
    }
}
#[cfg(not(windows))]
mod lock {
    pub fn shut(_: &[u8]) -> Option<Vec<u8>> {
        None
    }
    pub fn open(_: &[u8]) -> Option<Vec<u8>> {
        None
    }
}

pub fn read(path: &Path) -> Option<String> {
    String::from_utf8(lock::open(&std::fs::read(path).ok()?)?).ok()
}

/// Whether it will still be there after a restart.
pub fn write(path: &Path, secret: &str) -> bool {
    let part = path.with_extension("part");
    lock::shut(secret.as_bytes()).is_some_and(|b| std::fs::write(&part, b).is_ok() && std::fs::rename(&part, path).is_ok())
}

#[cfg(all(test, windows))]
mod tests {
    #[test]
    fn comes_back_and_is_not_readable() {
        let f = std::env::temp_dir().join(format!("hum-vault-{}", std::process::id()));
        let secret = "s".repeat(4000);
        assert!(super::write(&f, &secret));
        assert!(!std::fs::read(&f).unwrap().windows(8).any(|w| w == b"ssssssss"));
        assert_eq!(super::read(&f).as_deref(), Some(secret.as_str()));
        let _ = std::fs::remove_file(f);
    }
}
