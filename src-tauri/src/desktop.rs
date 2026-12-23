//! The Windows side: tray icon, mini player window, media keys.

use std::sync::Arc;

use serde_json::Value;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{App, AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};

use crate::hub::Hub;

/// The windows nobody can see: minimised, or hidden with their page kept ready.
#[tauri::command]
pub fn asleep(app: AppHandle) -> Vec<String> {
    let gone = |w: &tauri::WebviewWindow| !w.is_visible().unwrap_or(true) || w.is_minimized().unwrap_or(false);
    let all = app.webview_windows();
    let (n, l) = (all.len(), all.into_iter().filter(|(_, w)| gone(w)).map(|(l, _)| l).collect::<Vec<_>>());
    if let Some(hub) = app.try_state::<Arc<Hub>>() {
        hub.past.set("hidden", l.len() == n);
    }
    l
}

/// Tells the pages, so that what can't be seen isn't drawn either. Hiding a window reports nothing by
/// itself, and minimising says so a moment early, so it looks twice.
fn rest(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        for ms in [0, 250] {
            tokio::time::sleep(std::time::Duration::from_millis(ms)).await;
            let _ = app.emit("asleep", asleep(app.clone()));
        }
    });
}

pub fn show(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        rest(app);
    }
}

fn send(app: &AppHandle, what: &'static str) {
    let hub = app.state::<Arc<Hub>>().inner().clone();
    tauri::async_runtime::spawn(async move {
        let _ = hub.control(what).await;
    });
}

/// Pausing the album ratings, from the menu by the clock.
struct Rating {
    menu: Menu<tauri::Wry>,
    item: MenuItem<tauri::Wry>,
    says: std::sync::Mutex<&'static str>,
}
fn rating(app: &AppHandle, m: &Value) {
    let left = m["on"] == true && m["stage"] == "ready" && m["rated"].as_u64() < m["albums"].as_u64();
    let says = if !left { "" } else if m["paused"] == "you" { "Carry on rating albums" } else { "Pause rating albums" };
    let Some(r) = app.try_state::<Rating>() else { return };
    let was = std::mem::replace(&mut *r.says.lock().unwrap(), says);
    if was == says {
        return;
    }
    let a = app.clone();
    let _ = app.run_on_main_thread(move || {
        let r = a.state::<Rating>();
        if says.is_empty() {
            let _ = r.menu.remove(&r.item);
            return;
        }
        let _ = r.item.set_text(says);
        if was.is_empty() {
            // Under the ones for the music.
            let _ = r.menu.insert(&r.item, 4);
        }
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
            &item("show", "Open hum")?,
            &item("quit", "Quit")?,
        ],
    )?;
    // Only in the menu while there are albums to rate.
    app.manage(Rating { menu: menu.clone(), item: item("rating", "")?, says: Default::default() });
    let mut tray = TrayIconBuilder::with_id("tray").tooltip("hum").menu(&menu).show_menu_on_left_click(false);
    if let Some(i) = app.default_window_icon() {
        tray = tray.icon(i.clone());
    }
    tray.on_menu_event(|app, e| match e.id.as_ref() {
        "playpause" => send(app, "playpause"),
        "next" => send(app, "next"),
        "previous" => send(app, "previous"),
        "rating" => {
            let hub = app.state::<Arc<Hub>>().inner().clone();
            tauri::async_runtime::spawn(async move {
                let pause = hub.setting("mood.pause") != true;
                let _ = hub.call("set", serde_json::json!({ "key": "mood.pause", "value": pause })).await;
            });
        }
        "show" => show(app),
        "quit" => app.exit(0),
        _ => {}
    })
    .on_tray_icon_event(|t, e| {
        let app = t.app_handle();
        match e {
            // Made as the mouse arrives, so it's there by the time of the click.
            TrayIconEvent::Enter { .. } => popout::prepare(app),
            TrayIconEvent::Click { button: MouseButton::Left, button_state, rect, .. } => popout::click(app, button_state, rect),
            TrayIconEvent::DoubleClick { button: MouseButton::Left, .. } => {
                popout::skip();
                show(app);
            }
            _ => {}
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

/// A small window beside the clock. It's kept once made, and hidden when anything else is clicked.
mod popout {
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};

    use tauri::{LogicalSize, PhysicalPosition, Rect, WebviewWindow};

    use super::*;

    const SIZE: (f64, f64) = (360.0, 324.0);
    const GAP: f64 = 12.0;

    static MAKING: Mutex<()> = Mutex::new(());
    static ICON: Mutex<Option<Rect>> = Mutex::new(None);
    static HIDDEN: Mutex<Option<Instant>> = Mutex::new(None);
    /// The button going up belongs to a press that closed it.
    static SKIP: AtomicBool = AtomicBool::new(false);

    fn window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
        let _one = MAKING.lock().unwrap();
        if let Some(w) = app.get_webview_window("popout") {
            return Ok(w);
        }
        WebviewWindowBuilder::new(app, "popout", WebviewUrl::App("index.html?popout".into()))
            .title("hum by the clock")
            .inner_size(SIZE.0, SIZE.1)
            .decorations(false)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .visible(false)
            .background_color(tauri::window::Color(21, 23, 28, 255))
            .build()
    }

    /// Never on the main thread: making a window there hangs on Windows.
    pub fn prepare(app: &AppHandle) {
        if app.get_webview_window("popout").is_none() {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { drop(window(&app)) });
        }
    }

    pub fn skip() {
        SKIP.store(true, Ordering::Relaxed);
    }

    pub fn click(app: &AppHandle, state: MouseButtonState, icon: Rect) {
        *ICON.lock().unwrap() = Some(icon);
        if state == MouseButtonState::Down {
            // Pressing the icon takes the focus away, which may have hidden it a moment ago.
            let just = HIDDEN.lock().unwrap().is_some_and(|t| t.elapsed() < Duration::from_millis(300));
            let open = app.get_webview_window("popout").is_some_and(|w| w.is_visible().unwrap_or(false));
            if open {
                hide(app);
            }
            SKIP.store(open || just, Ordering::Relaxed);
        } else if !SKIP.swap(false, Ordering::Relaxed) {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { drop(open(&app)) });
        }
    }

    pub fn hide(app: &AppHandle) {
        if let Some(w) = app.get_webview_window("popout")
            && w.is_visible().unwrap_or(false)
        {
            *HIDDEN.lock().unwrap() = Some(Instant::now());
            let _ = w.hide();
            super::rest(app);
        }
    }

    /// Puts it away once something else comes to the front. The page inside also reports losing the
    /// focus while the window is still opening, so the events can't be trusted with this.
    async fn watch(app: AppHandle, w: WebviewWindow) {
        let mut was = false;
        loop {
            tokio::time::sleep(Duration::from_millis(120)).await;
            if !w.is_visible().unwrap_or(false) {
                return;
            }
            let front = in_front(&w);
            if was && !front {
                return hide(&app);
            }
            was = front;
        }
    }

    #[cfg(windows)]
    fn in_front(w: &WebviewWindow) -> bool {
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetForegroundWindow() -> isize;
        }
        w.hwnd().is_ok_and(|h| h.0 as isize == unsafe { GetForegroundWindow() })
    }
    #[cfg(not(windows))]
    fn in_front(w: &WebviewWindow) -> bool {
        w.is_focused().unwrap_or(false)
    }

    /// Where it goes on a screen: centred on the icon, and inside `area` (x, y, width, height).
    pub fn place(icon: Option<(f64, f64)>, area: (f64, f64, f64, f64), size: (f64, f64), gap: f64) -> (f64, f64) {
        let (x, y, w, h) = area;
        let (right, bottom) = (x + w - size.0 - gap, y + h - size.1 - gap);
        let Some((ix, iy)) = icon else { return (right, bottom) };
        let left = (ix - size.0 / 2.0).min(right).max(x + gap);
        (left, if iy < y + h / 2.0 { y + gap } else { bottom })
    }

    pub fn open(app: &AppHandle) -> tauri::Result<()> {
        let w = window(app)?;
        let icon = ICON.lock().unwrap().map(|r| {
            let (p, s) = (r.position.to_physical::<f64>(1.0), r.size.to_physical::<f64>(1.0));
            (p.x + s.width / 2.0, p.y + s.height / 2.0)
        });
        let on = icon.and_then(|(x, y)| app.monitor_from_point(x, y).ok().flatten());
        if let Some(m) = on.or(app.primary_monitor()?) {
            let (a, k) = (m.work_area(), m.scale_factor());
            let area = (a.position.x as f64, a.position.y as f64, a.size.width as f64, a.size.height as f64);
            let (x, y) = place(icon, area, (SIZE.0 * k, SIZE.1 * k), GAP * k);
            w.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32))?;
            // Again after the move, because the screen may have another scale.
            w.set_size(LogicalSize::new(SIZE.0, SIZE.1))?;
        }
        w.show()?;
        super::rest(app);
        w.set_focus()?;
        tauri::async_runtime::spawn(watch(app.clone(), w));
        Ok(())
    }

    #[cfg(test)]
    mod tests {
        use super::place;

        #[test]
        fn stays_on_the_screen_beside_the_icon() {
            let (size, screen) = ((360.0, 324.0), (0.0, 0.0, 3440.0, 1392.0));
            assert_eq!(place(Some((3000.0, 1416.0)), screen, size, 12.0), (2820.0, 1056.0));
            assert_eq!(place(Some((3430.0, 1416.0)), screen, size, 12.0), (3068.0, 1056.0));
            // No icon seen yet, a taskbar at the top, and a screen to the left of the main one.
            assert_eq!(place(None, screen, size, 12.0), (3068.0, 1056.0));
            assert_eq!(place(Some((1000.0, 10.0)), (0.0, 48.0, 1920.0, 1032.0), size, 12.0), (820.0, 60.0));
            assert_eq!(place(Some((-1910.0, 1070.0)), (-1920.0, 0.0, 1920.0, 1032.0), size, 12.0), (-1908.0, 696.0));
        }
    }
}

/// Opens or closes the popout. Async for the same reason as `mini`.
#[tauri::command]
pub async fn popout(app: AppHandle, on: bool) -> Result<(), String> {
    if on {
        return popout::open(&app).map_err(|e| e.to_string());
    }
    popout::hide(&app);
    Ok(())
}

pub fn window_event(w: &Window, e: &WindowEvent) {
    // Minimised or brought back, by whatever means.
    if matches!(e, WindowEvent::Focused(_)) {
        rest(w.app_handle());
    }
    if w.label() == "popout" {
        if let WindowEvent::CloseRequested { api, .. } = e {
            api.prevent_close();
            popout::hide(w.app_handle());
        }
        return;
    }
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
            rest(app);
        } else {
            app.exit(0);
        }
    }
}

/// Swaps between the main window and the small ones. Async, because making a window from a
/// command that holds up the main thread hangs on Windows.
#[tauri::command]
pub async fn mini(app: AppHandle, on: bool) -> Result<(), String> {
    if !on {
        show(&app);
        popout::hide(&app);
        if let Some(w) = app.get_webview_window("mini") {
            let _ = w.close();
        }
        return Ok(());
    }
    if app.get_webview_window("mini").is_none() {
        WebviewWindowBuilder::new(&app, "mini", WebviewUrl::App("index.html?mini".into()))
            .title("hum mini player")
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
    rest(&app);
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
    if name == "mood" {
        rating(app, v);
    }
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
            let _ = t.set_tooltip(Some(tip.unwrap_or("hum".into())));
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
