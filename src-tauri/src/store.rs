//! Small JSON files in the app's data folder.

use std::path::{Path, PathBuf};

use serde::{Serialize, de::DeserializeOwned};

pub fn read<T: DeserializeOwned + Default>(path: &Path) -> T {
    let Ok(b) = std::fs::read(path) else { return T::default() };
    serde_json::from_slice(&b).unwrap_or_else(|_| {
        // Damaged: keep it aside rather than write over it.
        let _ = std::fs::rename(path, path.with_extension("damaged"));
        T::default()
    })
}

/// Written beside, then moved into place, so a crash can't leave half a file.
pub fn write<T: Serialize>(path: &Path, v: &T) {
    let part: PathBuf = path.with_extension(format!("{}.part", uuid::Uuid::new_v4()));
    let Ok(b) = serde_json::to_vec(v) else { return };
    if std::fs::write(&part, b).is_ok() && std::fs::rename(&part, path).is_err() {
        let _ = std::fs::remove_file(&part);
    }
}
