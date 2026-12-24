//! The monitors, and which one the window is on. Windows numbers them anew when one is unplugged, so
//! what's remembered for a monitor goes by its device path: that names the model and where it's plugged in.

use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, Window, WindowEvent};

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Screen {
    pub id: String,
    pub name: String,
    /// Whether the window is on it.
    pub here: bool,
    /// The height of the strip beside a Mac's camera, for the one the window is on.
    pub notch: f64,
}

/// The number Windows or macOS has for a monitor right now, its path, and the name its maker gave it.
type Found = (String, String, String);

/// Names people can tell apart, also when two are the same model or say nothing about themselves.
fn named(found: Vec<Found>, on: Option<&str>) -> Vec<Screen> {
    let name = |i: usize| {
        let own = found[i].2.trim();
        if own.is_empty() {
            return format!("Screen {}", i + 1);
        }
        let same = |f: &&Found| f.2.trim() == own;
        match found.iter().filter(same).count() {
            1 => own.to_string(),
            _ => format!("{own} ({})", found[..=i].iter().filter(same).count()),
        }
    };
    (0..found.len()).map(|i| Screen { id: found[i].1.clone(), name: name(i), here: Some(found[i].0.as_str()) == on, notch: 0.0 }).collect()
}

#[cfg(windows)]
fn find() -> Vec<Found> {
    use std::ptr::{null_mut, from_mut};
    use windows_sys::Win32::Devices::Display::*;

    let text = |s: &[u16]| String::from_utf16_lossy(&s[..s.iter().position(|c| *c == 0).unwrap_or(s.len())]);
    let (mut paths, mut modes) = (0, 0);
    // SAFETY: the lists are as long as Windows is told they are, and each question carries its own size.
    unsafe {
        if GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &mut paths, &mut modes) != 0 {
            return vec![];
        }
        let mut path = vec![DISPLAYCONFIG_PATH_INFO::default(); paths as usize];
        let mut mode = vec![DISPLAYCONFIG_MODE_INFO::default(); modes as usize];
        if QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &mut paths, path.as_mut_ptr(), &mut modes, mode.as_mut_ptr(), null_mut()) != 0 {
            return vec![];
        }
        path.truncate(paths as usize);
        path.iter()
            .filter_map(|p| {
                let mut from = DISPLAYCONFIG_SOURCE_DEVICE_NAME::default();
                from.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_SOURCE_NAME;
                from.header.size = size_of_val(&from) as u32;
                from.header.adapterId = p.sourceInfo.adapterId;
                from.header.id = p.sourceInfo.id;
                let mut to = DISPLAYCONFIG_TARGET_DEVICE_NAME::default();
                to.header.r#type = DISPLAYCONFIG_DEVICE_INFO_GET_TARGET_NAME;
                to.header.size = size_of_val(&to) as u32;
                to.header.adapterId = p.targetInfo.adapterId;
                to.header.id = p.targetInfo.id;
                let ok = DisplayConfigGetDeviceInfo(from_mut(&mut from).cast()) == 0 && DisplayConfigGetDeviceInfo(from_mut(&mut to).cast()) == 0;
                let id = text(&to.monitorDevicePath);
                (ok && !id.is_empty()).then(|| (text(&from.viewGdiDeviceName), id, text(&to.monitorFriendlyDeviceName)))
            })
            .collect()
    }
}
#[cfg(target_os = "macos")]
fn find() -> Vec<Found> {
    crate::mac::screens()
}
#[cfg(not(any(windows, target_os = "macos")))]
fn find() -> Vec<Found> {
    vec![]
}

/// The number of the monitor under a window.
macro_rules! under {
    ($w:expr) => {{
        #[cfg(target_os = "macos")]
        let on = $w.ns_window().ok().and_then(crate::mac::screen_of);
        #[cfg(not(target_os = "macos"))]
        let on = $w.current_monitor().ok().flatten().and_then(|m| m.name().cloned());
        on
    }};
}

/// Every monitor in use. Not async, because macOS only answers on the main thread. Empty when nobody says, and then one choice goes for all of them.
#[tauri::command]
pub fn screens(app: AppHandle) -> Vec<Screen> {
    let on = app.get_webview_window("main").and_then(|w| under!(w));
    #[allow(unused_mut)]
    let mut all = named(find(), on.as_deref());
    #[cfg(target_os = "macos")]
    if let (Some(s), Some(Ok(w))) = (all.iter_mut().find(|s| s.here), app.get_webview_window("main").map(|w| w.ns_window())) {
        s.notch = crate::mac::notch(w);
    }
    all
}

/// Tells the page when the window has gone to another monitor. Moving reports every step of the way, so
/// it only looks further once the monitor under the window is another one.
pub fn window_event(w: &Window, e: &WindowEvent) {
    static LAST: Mutex<Option<String>> = Mutex::new(None);
    if w.label() != "main" || !matches!(e, WindowEvent::Moved(_) | WindowEvent::Resized(_) | WindowEvent::Focused(true)) {
        return;
    }
    let on = under!(w);
    let same = std::mem::replace(&mut *LAST.lock().unwrap(), on.clone()) == on;
    // One may have been plugged in or out while something else was in front.
    if !same || matches!(e, WindowEvent::Focused(true)) {
        let _ = w.app_handle().emit("screens", screens(w.app_handle().clone()));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_monitors_apart() {
        let f = |a: &str, b: &str, c: &str| (a.to_string(), b.to_string(), c.to_string());
        let s = named(vec![f("1", "x", "LG"), f("2", "y", "Dell"), f("3", "z", "Dell"), f("4", "w", "")], Some("3"));
        assert_eq!(s.iter().map(|s| s.name.as_str()).collect::<Vec<_>>(), ["LG", "Dell (1)", "Dell (2)", "Screen 4"]);
        assert_eq!(s.iter().filter(|s| s.here).map(|s| s.id.as_str()).collect::<Vec<_>>(), ["z"]);
    }
}
