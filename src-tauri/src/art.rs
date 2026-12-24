//! Covers. The Roon Server draws them at the size asked for; they're kept on disk so the library
//! shows at once next time.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use tokio::sync::Semaphore;

const KEEP_BYTES: u64 = 500 * 1024 * 1024;

pub struct Art {
    dir: PathBuf,
    http: reqwest::Client,
    few: Semaphore,
}

impl Art {
    pub fn new(dir: &Path) -> Art {
        let dir = dir.join("art");
        let _ = std::fs::create_dir_all(&dir);
        let d = dir.clone();
        std::thread::spawn(move || prune(&d));
        // The Roon Server is on the local network: never through a proxy.
        let http = reqwest::Client::builder().no_proxy().timeout(std::time::Duration::from_secs(20)).build().unwrap_or_default();
        Art { dir, http, few: Semaphore::new(8) }
    }

    /// `base` is the server ("http://host:port"), or None while there's no connection.
    pub async fn get(&self, base: Option<String>, key: &str, size: u32) -> Option<(Vec<u8>, String)> {
        if key.is_empty() || key.len() > 128 || !key.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
            return None;
        }
        let size = size.clamp(16, 1600);
        let file = self.dir.join(format!("{key}_{size}"));
        // One that isn't a picture was kept by an earlier version, and is asked for again.
        if let Ok(b) = tokio::fs::read(&file).await
            && let t = kind(&b)
            && t.starts_with("image/")
        {
            return Some((b, t));
        }
        let _slot = self.few.acquire().await.ok()?;
        let url = format!("{}/api/image/{key}?scale=fit&width={size}&height={size}&format=image/jpeg", base?);
        let r = self.http.get(url).send().await.ok()?;
        if !r.status().is_success() {
            return None;
        }
        let b = r.bytes().await.ok()?.to_vec();
        let t = kind(&b);
        // Roon can say it's fine and send nothing.
        if !t.starts_with("image/") {
            return None;
        }
        let part = self.dir.join(format!("{key}_{size}.{}", uuid::Uuid::new_v4()));
        if tokio::fs::write(&part, &b).await.is_ok() {
            let _ = tokio::fs::rename(&part, &file).await;
        }
        Some((b, t))
    }
}

pub fn kind(b: &[u8]) -> String {
    match b {
        [0xff, 0xd8, ..] => "image/jpeg",
        [0x89, b'P', ..] => "image/png",
        [b'R', b'I', b'F', b'F', ..] => "image/webp",
        [b'<', b's', b'v', b'g', ..] | [b'<', b'?', b'x', b'm', b'l', ..] => "image/svg+xml",
        _ => "application/octet-stream",
    }
    .into()
}

/// Drops the oldest covers once there are too many.
fn prune(dir: &Path) {
    let mut files: Vec<(SystemTime, u64, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.metadata().ok().map(|m| (m.modified().unwrap_or(SystemTime::UNIX_EPOCH), m.len(), e.path())))
        .collect();
    let mut total: u64 = files.iter().map(|f| f.1).sum();
    files.sort();
    for (_, len, path) in files {
        if total <= KEEP_BYTES {
            break;
        }
        if std::fs::remove_file(path).is_ok() {
            total -= len;
        }
    }
}
