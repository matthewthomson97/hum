//! The desktop side: tray icon (in the menu bar on a Mac), mini player window, media keys.

use std::sync::Arc;
#[cfg(target_os = "macos")]
use std::time::Duration;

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
    // The Dock only knows one hum: while the mini player is up, that's the one it means.
    #[cfg(target_os = "macos")]
    if let Some(w) = app.get_webview_window("mini").filter(|w| w.is_minimized().unwrap_or(false)) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return;
    }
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
    // The menu bar has icons in one colour, which macOS picks to go with what's behind it.
    #[cfg(target_os = "macos")]
    {
        tray = tray.icon_templated(tauri::include_image!("icons/menubar.png"));
    }
    #[cfg(not(target_os = "macos"))]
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

    #[cfg(any(windows, target_os = "macos"))]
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
            // Over whichever desktop is in use, instead of going to the one it was made on.
            .visible_on_all_workspaces(cfg!(target_os = "macos"))
            .build()
            .inspect(super::rounded)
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

/// Windows rounds the corners of the small windows by itself. macOS has to be asked.
#[allow(unused_variables)]
fn rounded(w: &tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let win = w.clone();
        let _ = w.run_on_main_thread(move || drop(win.ns_window().map(crate::mac::round)));
    }
}

/// Keeps a Mac's screen on while Drift shows. The page does that itself on Windows.
#[allow(unused_variables)]
#[tauri::command]
pub fn keep_on(on: bool) {
    #[cfg(target_os = "macos")]
    crate::mac::keep_on(on);
}

/// Has the window cover the screen it's on, with the taskbar, or the menu bar and the Dock. Says
/// whether it did: on Windows only a maximised one does it this way. `ahead` only makes the page as
/// large there, for the window to follow once it's drawn.
#[allow(unused_variables)]
#[tauri::command]
pub fn cover_screen(window: tauri::WebviewWindow, on: bool, ahead: bool) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        window.set_simple_fullscreen(on).map_err(|e| e.to_string())?;
        let w = window.ns_window().map_err(|e| e.to_string())?;
        crate::mac::above(w, on);
        // The window gets its frame back, and with that its buttons.
        if !on && !window.is_fullscreen().unwrap_or_default() {
            crate::mac::lights(w, false);
        }
        Ok(true)
    }
    #[cfg(windows)]
    {
        let h = window.hwnd().map_err(|e| e.to_string())?;
        Ok(if ahead { crate::win::ahead(&window, h) } else { crate::win::cover(h, on) })
    }
    #[cfg(not(any(windows, target_os = "macos")))]
    Ok(false)
}

/// The cover on its way to the whole screen on a Mac, or back: see flight.rs. `to` is "up" (over
/// `place`), "there" (as large as the screen), "large" or "home" (on its way there) or "gone". Says
/// whether it did.
#[allow(unused_variables)]
#[tauri::command]
pub async fn fly(window: tauri::WebviewWindow, to: String, place: Option<serde_json::Value>, key: String, sizes: [u32; 2], ms: f64) -> Result<bool, String> {
    #[cfg(target_os = "macos")]
    {
        use std::sync::atomic::{AtomicU64, Ordering};
        static LAST: AtomicU64 = AtomicU64::new(0);
        let place = place.map(serde_json::from_value).transpose().map_err(|e| e.to_string())?;
        let mut picture = None;
        if to == "up" || to == "there" {
            let hub = window.state::<Arc<Hub>>().inner().clone();
            // The large one has mostly been fetched by now. If not, the one in the page does until it lands.
            picture = tokio::time::timeout(Duration::from_millis(250), hub.cover(&key, sizes[0])).await.ok().flatten();
            if picture.is_none() {
                picture = hub.cover(&key, sizes[1]).await;
            }
            if picture.is_none() {
                return Ok(false);
            }
        }
        let me = LAST.fetch_add(1, Ordering::Relaxed) + 1;
        let (tell, told) = tokio::sync::oneshot::channel();
        let (w, up) = (window.clone(), picture.is_some());
        window
            .run_on_main_thread(move || {
                let ok = w.ns_window().is_ok_and(|ns| match (&picture, to.as_str()) {
                    (Some((b, _)), _) => crate::flight::begin(ns, b, place),
                    (None, "large") => {
                        crate::flight::away(ms);
                        true
                    }
                    (None, "home") => {
                        crate::flight::home(ns, place, ms);
                        true
                    }
                    _ => {
                        crate::flight::end();
                        true
                    }
                });
                let _ = tell.send(ok);
            })
            .map_err(|e| e.to_string())?;
        if up {
            // It lies over everything, so it never stays if the page doesn't get round to taking it away.
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(Duration::from_secs(6)).await;
                if LAST.load(Ordering::Relaxed) == me {
                    let _ = window.run_on_main_thread(crate::flight::end);
                }
            });
        }
        return told.await.map_err(|e| e.to_string());
    }
    #[cfg(not(target_os = "macos"))]
    Ok(false)
}

/// Shows or hides the round buttons a Mac has at the top left. Windows' are drawn by the page.
#[allow(unused_variables)]
#[tauri::command]
pub fn lights(app: AppHandle, on: bool) {
    #[cfg(target_os = "macos")]
    if let Some(Ok(w)) = app.get_webview_window("main").map(|w| w.ns_window()) {
        crate::mac::lights(w, on);
    }
}

/// Shows those buttons until the pointer has left their corner, or lay still there for a minute.
#[allow(unused_variables)]
#[tauri::command]
pub async fn by_lights(window: tauri::WebviewWindow) {
    #[cfg(target_os = "macos")]
    {
        let (mut last, mut still) = (None, 0);
        while still < 500 {
            let (tell, told) = tokio::sync::oneshot::channel();
            let (w, first) = (window.clone(), last.is_none());
            let _ = window.run_on_main_thread(move || {
                let _ = tell.send(w.ns_window().ok().and_then(|w| {
                    let at = crate::mac::by_lights(w);
                    if first && at.is_some() {
                        crate::mac::lights(w, true);
                    }
                    at
                }));
            });
            let Ok(Some(at)) = told.await else { break };
            still = if last == Some(at) { still + 1 } else { 0 };
            last = Some(at);
            tokio::time::sleep(Duration::from_millis(120)).await;
        }
        if !window.is_fullscreen().unwrap_or_default() {
            let w = window.clone();
            let _ = window.run_on_main_thread(move || drop(w.ns_window().map(|w| crate::mac::lights(w, false))));
        }
    }
}

/// Closes hum and opens it again, for an update on a Mac. Tauri's own way opens the new one beside the
/// old one. The Dock then takes it for a second app, next to the icon somebody keeps there, and holds on
/// to both. So something small waits until this one is gone. tools/dock-mac.sh tries it.
#[tauri::command]
pub fn reopen(app: AppHandle) {
    #[cfg(target_os = "macos")]
    if let Some(bundle) = std::env::current_exe().ok().and_then(|p| p.ancestors().nth(3).map(|p| p.to_owned())).filter(|p| p.extension().is_some_and(|e| e == "app")) {
        use std::os::unix::process::CommandExt;
        use std::process::{Command, Stdio};
        let waits = Command::new("/bin/sh")
            .args(["-c", "while kill -0 $0 2>/dev/null; do sleep 0.1; done; exec /usr/bin/open \"$1\"", &std::process::id().to_string()])
            .arg(bundle)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            // macOS ends what an app leaves behind in its own group.
            .process_group(0)
            .spawn();
        if waits.is_ok() {
            return app.exit(0);
        }
    }
    app.request_restart();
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
    #[cfg(target_os = "macos")]
    if let (WindowEvent::Focused(yes), "main", Ok(ns)) = (e, w.label(), w.ns_window()) {
        crate::mac::in_front(ns, *yes);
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
            .inspect(rounded)
            .map_err(|e| e.to_string())?;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    rest(&app);
    Ok(())
}

/// Whether Roon Bridge, or Roon itself, is installed here: either makes this computer a room to play in.
#[tauri::command]
pub fn bridge_installed() -> Option<&'static str> {
    #[cfg(target_os = "macos")]
    return ["Roon Bridge", "Roon Server", "Roon"].into_iter().find(|name| {
        let files = [format!("{name}.app"), format!("{}.app", name.replace(' ', ""))];
        let dirs = [Some("/Applications".into()), std::env::var_os("HOME").map(|h| std::path::Path::new(&h).join("Applications"))];
        dirs.into_iter().flatten().any(|d: std::path::PathBuf| files.iter().any(|f| d.join(f).is_dir()))
    });
    #[cfg(not(target_os = "macos"))]
    bridge_on_windows()
}
#[cfg(not(target_os = "macos"))]
fn bridge_on_windows() -> Option<&'static str> {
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
    #[cfg(any(windows, target_os = "macos"))]
    media::update(app);
}

/// The system's own media controls: the keys on a keyboard, and Windows' panel by the volume slider
/// or Now Playing in a Mac's Control Centre.
#[cfg(any(windows, target_os = "macos"))]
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
        #[cfg(windows)]
        let hwnd = match app.get_webview_window("main").and_then(|w| w.hwnd().ok()) {
            Some(h) => Some(h.0 as _),
            None => return,
        };
        #[cfg(target_os = "macos")]
        let hwnd = None;
        let config = PlatformConfig { dbus_name: "hum", display_name: "Hum", hwnd };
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
            #[cfg(target_os = "macos")]
            crate::mac::mind_the_seeking();
        }
    }

    /// macOS won't fetch a cover from an address on the network without encryption, so it gets a file.
    #[cfg(target_os = "macos")]
    fn cover_file(app: &AppHandle, what: String, key: String) {
        let app = app.clone();
        tauri::async_runtime::spawn(async move {
            let hub = app.state::<Arc<Hub>>().inner().clone();
            let Some((b, _)) = hub.cover(&key, 512).await else { return };
            let to = std::env::temp_dir().join("hum-cover.jpg");
            if tokio::fs::write(&to, b).await.is_err() {
                return;
            }
            let a = app.clone();
            let _ = app.run_on_main_thread(move || {
                // Another song may have started meanwhile.
                if LAST.with(|l| *l.borrow() == what) {
                    tell(&a, Some(format!("file://{}", to.display())));
                }
            });
        });
    }

    pub fn update(app: &AppHandle) {
        let a = app.clone();
        let _ = app.run_on_main_thread(move || tell(&a, None));
    }

    /// With `file` it's the same song again, now with its cover.
    fn tell(a: &AppHandle, file: Option<String>) {
        {
            let Some(hub) = a.try_state::<Arc<Hub>>() else { return };
            let zone = hub.current().unwrap_or(Value::Null);
            let n = &zone["now_playing"];
            let at = n["seek_position"].as_f64().filter(|s| *s >= 0.0).unwrap_or(0.0);
            let line = |k: &str| crate::browse::clean(n["three_line"][k].as_str().unwrap_or(""));
            let (title, artist, album) = (line("line1"), line("line2"), line("line3"));
            let len = n["length"].as_f64().filter(|l| *l > 0.0);
            #[cfg(target_os = "macos")]
            let cover = file.clone();
            #[cfg(windows)]
            let cover = n["image_key"].as_str().zip(hub.http()).map(|(k, b)| format!("{b}/api/image/{k}?scale=fit&width=512&height=512&format=image/jpeg"));
            CONTROLS.with(|c| {
                let mut c = c.borrow_mut();
                let Some(c) = c.as_mut() else { return };
                let what = format!("{title}|{artist}|{album}|{len:?}");
                let changed = LAST.with(|l| l.replace(what.clone()) != what);
                if (changed || file.is_some()) && n.is_object() {
                    let _ = c.set_metadata(MediaMetadata {
                        title: Some(&title),
                        artist: Some(&artist),
                        album: Some(&album),
                        cover_url: cover.as_deref(),
                        duration: len.map(Duration::from_secs_f64),
                    });
                    #[cfg(target_os = "macos")]
                    if let (None, Some(key)) = (&file, n["image_key"].as_str()) {
                        cover_file(a, what, key.into());
                    }
                }
                let progress = Some(MediaPosition(Duration::from_secs_f64(at)));
                let _ = c.set_playback(match zone["state"].as_str() {
                    Some("playing" | "loading") => MediaPlayback::Playing { progress },
                    Some("paused") => MediaPlayback::Paused { progress },
                    _ => MediaPlayback::Stopped,
                });
            });
        }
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
    #[cfg(target_os = "macos")]
    return crate::mac::idle();
    #[cfg(not(target_os = "macos"))]
    0
}
