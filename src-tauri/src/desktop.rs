//! The Windows side: tray icon, mini player window, media keys.

use std::sync::Arc;

use serde_json::Value;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::hub::Hub;

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

fn send(app: &AppHandle, what: &'static str) {
    let hub = app.state::<Arc<Hub>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let _ = hub.control(what).await;
    });
}

pub fn setup(app: &App) -> tauri::Result<()> {
    let item = |id: &str, t: &str| MenuItem::with_id(app, id, t, true, None::<&str>);
    let menu = Menu::with_items(
        app,
        &[
            &item("playpause", "Play or pause")?,
            &item("next", "Next")?,
            &item("previous", "Previous")?,
            &PredefinedMenuItem::separator(app)?,
            &item("show", "Open hum.")?,
            &item("quit", "Quit")?,
        ],
    )?;
    let mut tray = TrayIconBuilder::with_id("tray").tooltip("hum.").menu(&menu).show_menu_on_left_click(false);
    if let Some(i) = app.default_window_icon() {
        tray = tray.icon(i.clone());
    }
    tray.on_menu_event(|app, e| match e.id.as_ref() {
        "playpause" => send(app, "playpause"),
        "next" => send(app, "next"),
        "previous" => send(app, "previous"),
        "show" => show(app),
        "quit" => app.exit(0),
        _ => {}
    })
    .on_tray_icon_event(|t, e| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
            show(t.app_handle());
        }
    })
    .build(app)?;

    #[cfg(windows)]
    media::setup(app.handle());

    if !std::env::args().any(|a| a == "--minimized") {
        show(app.handle());
    }
    Ok(())
}

pub fn window_event(w: &Window, e: &WindowEvent) {
    // Closing the mini player brings the big window back, rather than leaving nothing on screen.
    if matches!(e, WindowEvent::CloseRequested { .. }) && w.label() == "mini" {
        show(w.app_handle());
    }
    if let WindowEvent::CloseRequested { api, .. } = e
        && w.label() == "main"
    {
        let app = w.app_handle();
        if app.state::<Arc<Hub>>().setting("tray") == true {
            api.prevent_close();
            let _ = w.hide();
        } else {
            app.exit(0);
        }
    }
}

/// Swaps between the main window and the mini player. Async, because making a window from a
/// command that holds up the main thread hangs on Windows.
#[tauri::command]
pub async fn mini(app: AppHandle, on: bool) -> Result<(), String> {
    if !on {
        show(&app);
        if let Some(w) = app.get_webview_window("mini") {
            let _ = w.close();
        }
        return Ok(());
    }
    if app.get_webview_window("mini").is_none() {
        WebviewWindowBuilder::new(&app, "mini", WebviewUrl::App("index.html?mini".into()))
            .title("hum. mini player")
            .inner_size(400.0, 132.0)
            .min_inner_size(320.0, 132.0)
            .max_inner_size(700.0, 132.0)
            .decorations(false)
            .always_on_top(app.state::<Arc<Hub>>().setting("mini.top") != false)
            .maximizable(false)
            .background_color(tauri::window::Color(21, 23, 28, 255))
            .build()
            .map_err(|e| e.to_string())?;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    Ok(())
}

/// Whether Roon Bridge, or Roon itself, is installed here: either makes this PC a room to play in.
#[tauri::command]
pub fn bridge_installed() -> Option<&'static str> {
    let base = std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?);
    [("RoonBridge", "Roon Bridge"), ("RoonServer", "Roon Server"), ("Roon", "Roon")]
        .into_iter()
        .find(|(dir, _)| base.join(dir).join("Application").is_dir())
        .map(|(_, name)| name)
}

/// Sees every event on its way to the screens.
#[allow(unused_variables)]
pub fn heard(app: &AppHandle, name: &str, v: &Value) {
    if name != "zones" && name != "seek" && name != "queue" {
        return;
    }
    if name == "zones" {
        let tip = app.try_state::<Arc<Hub>>().and_then(|h| h.current()).and_then(|z| {
            z["now_playing"]["two_line"]["line1"].as_str().map(|t| {
                let by = z["now_playing"]["two_line"]["line2"].as_str().unwrap_or("");
                // Windows cuts tooltips at 127 characters.
                format!("{t}\n{by}").chars().take(120).collect::<String>()
            })
        });
        if let Some(t) = app.tray_by_id("tray") {
            let _ = t.set_tooltip(Some(tip.unwrap_or("hum.".into())));
        }
    }
    #[cfg(windows)]
    media::update(app);
}

/// Windows' own media controls: the keys on a keyboard, and the panel by the volume slider.
#[cfg(windows)]
mod media {
    use std::cell::RefCell;
    use std::time::Duration;

    use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig, SeekDirection};

    use super::*;

    thread_local! {
        // Only ever touched on the main thread, where Windows wants it.
        static CONTROLS: RefCell<Option<MediaControls>> = const { RefCell::new(None) };
        static LAST: RefCell<String> = const { RefCell::new(String::new()) };
    }

    pub fn setup(app: &AppHandle) {
        let Some(hwnd) = app.get_webview_window("main").and_then(|w| w.hwnd().ok()) else { return };
        let config = PlatformConfig { dbus_name: "hum", display_name: "Hum", hwnd: Some(hwnd.0 as _) };
        let Ok(mut c) = MediaControls::new(config) else { return };
        let a = app.clone();
        let ok = c.attach(move |e| {
            let hub = a.state::<Arc<Hub>>().inner().clone();
            match e {
                MediaControlEvent::Play => send(&a, "play"),
                MediaControlEvent::Pause => send(&a, "pause"),
                MediaControlEvent::Toggle => send(&a, "playpause"),
                MediaControlEvent::Next => send(&a, "next"),
                MediaControlEvent::Previous => send(&a, "previous"),
                MediaControlEvent::Stop => send(&a, "stop"),
                MediaControlEvent::SetPosition(MediaPosition(p)) => {
                    tauri::async_runtime::spawn(async move { drop(hub.seek_to(p.as_secs_f64()).await) });
                }
                MediaControlEvent::Seek(d) | MediaControlEvent::SeekBy(d, _) => {
                    let by = if matches!(d, SeekDirection::Forward) { 15.0 } else { -15.0 };
                    let pos = hub.current().and_then(|z| z["now_playing"]["seek_position"].as_f64()).unwrap_or(0.0);
                    tauri::async_runtime::spawn(async move { drop(hub.seek_to((pos + by).max(0.0)).await) });
                }
                MediaControlEvent::Raise => show(&a),
                _ => {}
            }
        });
        if ok.is_ok() {
            CONTROLS.with(|x| *x.borrow_mut() = Some(c));
        }
    }

    pub fn update(app: &AppHandle) {
        let a = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(hub) = a.try_state::<Arc<Hub>>() else { return };
            let zone = hub.current().unwrap_or(Value::Null);
            let n = &zone["now_playing"];
            let at = n["seek_position"].as_f64().filter(|s| *s >= 0.0).unwrap_or(0.0);
            let line = |k: &str| crate::browse::clean(n["three_line"][k].as_str().unwrap_or(""));
            let (title, artist, album) = (line("line1"), line("line2"), line("line3"));
            let len = n["length"].as_f64().filter(|l| *l > 0.0);
            let cover = n["image_key"].as_str().zip(hub.http()).map(|(k, b)| format!("{b}/api/image/{k}?scale=fit&width=512&height=512&format=image/jpeg"));
            CONTROLS.with(|c| {
                let mut c = c.borrow_mut();
                let Some(c) = c.as_mut() else { return };
                let what = format!("{title}|{artist}|{album}|{len:?}");
                let changed = LAST.with(|l| l.replace(what.clone()) != what);
                if changed && n.is_object() {
                    let _ = c.set_metadata(MediaMetadata {
                        title: Some(&title),
                        artist: Some(&artist),
                        album: Some(&album),
                        cover_url: cover.as_deref(),
                        duration: len.map(Duration::from_secs_f64),
                    });
                }
                let progress = Some(MediaPosition(Duration::from_secs_f64(at)));
                let _ = c.set_playback(match zone["state"].as_str() {
                    Some("playing" | "loading") => MediaPlayback::Playing { progress },
                    Some("paused") => MediaPlayback::Paused { progress },
                    _ => MediaPlayback::Stopped,
                });
            });
        });
    }
}

/// Seconds since anyone last used the mouse or keyboard, in any program.
#[tauri::command]
pub fn idle() -> u32 {
    #[cfg(windows)]
    {
        #[repr(C)]
        struct LastInput {
            size: u32,
            time: u32,
        }
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetLastInputInfo(info: *mut LastInput) -> i32;
        }
        #[link(name = "kernel32")]
        unsafe extern "system" {
            fn GetTickCount() -> u32;
        }
        let mut last = LastInput { size: size_of::<LastInput>() as u32, time: 0 };
        // Both count milliseconds since Windows started, and start over together after 49 days.
        if unsafe { GetLastInputInfo(&mut last) } != 0 {
            return unsafe { GetTickCount() }.wrapping_sub(last.time) / 1000;
        }
    }
    0
}
