//! Keeps a secret on this PC, locked by Windows to the account that's signed in (DPAPI, which is
//! also what guards Windows' own saved passwords). Copied to another PC or account it's useless.
//! On a Mac it's locked with a key that lies in the login keychain. Apple's own `security` program puts
//! it there and fetches it: the keychain only knows an app that isn't signed with a developer account by
//! its exact build, and would ask for the Mac's password again after every update.
//! Anywhere else nothing is written at all, and the secret is gone when the app closes.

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
#[cfg(target_os = "macos")]
mod lock {
    use std::io::Write;
    use std::process::{Command, Stdio};
    use std::sync::Mutex;

    use aes_gcm::aead::{Aead, AeadCore, KeyInit, OsRng};
    use aes_gcm::{Aes256Gcm, Key, Nonce};
    use base64::{Engine, engine::general_purpose::STANDARD};

    const NAME: &str = if cfg!(test) { "hum test" } else { "hum" };
    const NONCE: usize = 12;
    /// What `security` ends with when there's no such thing in the keychain.
    const NOT_THERE: i32 = 44;

    fn security() -> Command {
        Command::new("/usr/bin/security")
    }
    /// Ok(None) if there isn't one yet. Any other trouble mustn't lead to a new one in its place.
    fn fetch() -> Result<Option<Vec<u8>>, ()> {
        let o = security().args(["find-generic-password", "-s", NAME, "-a", "key", "-w"]).stdin(Stdio::null()).output().map_err(|_| ())?;
        if o.status.code() == Some(NOT_THERE) {
            return Ok(None);
        }
        let k = o.status.success().then(|| STANDARD.decode(o.stdout.trim_ascii()).ok()).flatten();
        k.filter(|k| k.len() == 32).map(Some).ok_or(())
    }
    /// By way of its input: every program can read a command line.
    fn keep(k: &[u8]) -> Option<()> {
        let mut c = security().arg("-i").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok()?;
        let line = format!("add-generic-password -s \"{NAME}\" -a key -D \"key for what hum keeps secret\" -w {}\n", STANDARD.encode(k));
        let sent = c.stdin.take()?.write_all(line.as_bytes());
        c.wait().ok()?;
        sent.ok()
    }
    fn key(make: bool) -> Option<Aes256Gcm> {
        static KEY: Mutex<Option<Vec<u8>>> = Mutex::new(None);
        let mut held = KEY.lock().unwrap();
        if held.is_none() {
            *held = fetch().ok()?;
        }
        if held.is_none() && make {
            keep(&Aes256Gcm::generate_key(OsRng))?;
            // Only what can be fetched again is of any use.
            *held = fetch().ok()?;
        }
        held.as_ref().map(|k| Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(k)))
    }

    pub fn shut(data: &[u8]) -> Option<Vec<u8>> {
        let nonce = Aes256Gcm::generate_nonce(&mut OsRng);
        let locked = key(true)?.encrypt(&nonce, data).ok()?;
        Some([nonce.as_slice(), &locked].concat())
    }
    pub fn open(data: &[u8]) -> Option<Vec<u8>> {
        let (nonce, locked) = data.split_at_checked(NONCE)?;
        key(false)?.decrypt(Nonce::from_slice(nonce), locked).ok()
    }
}
#[cfg(not(any(windows, target_os = "macos")))]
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

#[cfg(all(test, any(windows, target_os = "macos")))]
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
