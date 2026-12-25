//! What only macOS can say or do: who has the screen, how long nobody was there, what a program
//! takes, and the few things about the windows that Tauri leaves out. The Windows side of each is in
//! the file that uses it.

use std::cell::RefCell;
use std::ffi::{CStr, c_void};
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

use objc2::MainThreadMarker;
use objc2::rc::{Retained, autoreleasepool};
use objc2::runtime::{AnyClass, AnyObject, NSObjectProtocol, ProtocolObject};
use objc2_app_kit::{NSAnimatablePropertyContainer, NSApplication, NSApplicationPresentationOptions, NSColor, NSScreen, NSWindow, NSWindowButton};
use objc2_foundation::{NSActivityOptions, NSArray, NSBundle, NSDictionary, NSNumber, NSProcessInfo, NSString};

#[repr(C)]
#[derive(Clone, Copy, PartialEq, Debug, Default)]
struct Rect {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(state: i32, event: u32) -> f64;
    fn CGWindowListCopyWindowInfo(option: u32, relative: u32) -> *mut c_void;
    fn CGGetActiveDisplayList(most: u32, l: *mut u32, n: *mut u32) -> i32;
    fn CGDisplayBounds(display: u32) -> Rect;
}
#[link(name = "ColorSync", kind = "framework")]
unsafe extern "C" {
    fn CGDisplayCreateUUIDFromDisplayID(display: u32) -> *const c_void;
}
#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFUUIDCreateString(allocator: *const c_void, id: *const c_void) -> *mut c_void;
    fn CFRelease(what: *const c_void);
}

/// Seconds since the mouse or the keyboard was last used, in any program.
pub fn idle() -> u32 {
    // The state of the whole session, and an event of any kind.
    unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }.max(0.0) as u32
}

/// macOS slows down programs whose windows can't be seen. The list that keeps playing, the sleep
/// timer and the history go on then too, so hum asks to be left alone. The Mac may still sleep.
pub fn stay_awake() {
    let why = NSString::from_str("Following what Roon plays");
    let doing = NSProcessInfo::processInfo().beginActivityWithOptions_reason(NSActivityOptions::UserInitiatedAllowingIdleSystemSleep, &why);
    // For as long as hum runs.
    std::mem::forget(doing);
}

/// Keeps the screen on, or no longer does. On the main thread.
pub fn keep_on(on: bool) {
    thread_local!(static DOING: RefCell<Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>> = const { RefCell::new(None) });
    let info = NSProcessInfo::processInfo();
    let new = on.then(|| info.beginActivityWithOptions_reason(NSActivityOptions::UserInitiated | NSActivityOptions::IdleDisplaySleepDisabled, &NSString::from_str("Showing what plays")));
    if let Some(old) = DOING.replace(new) {
        // SAFETY: it's what macOS gave for the last one, and is only ended here.
        unsafe { info.endActivity(&old) };
    }
}

// ---- The screens ----

/// Each screen's number for now, the identity it keeps, and its name.
pub fn screens() -> Vec<(String, String, String)> {
    let Some(main) = MainThreadMarker::new() else { return vec![] };
    NSScreen::screens(main)
        .iter()
        .filter_map(|s| {
            let n = number(&s)?;
            Some((n.to_string(), identity(n).unwrap_or_else(|| n.to_string()), s.localizedName().to_string()))
        })
        .collect()
}
fn number(s: &NSScreen) -> Option<u32> {
    let n = s.deviceDescription().objectForKey(&NSString::from_str("NSScreenNumber"))?;
    n.downcast_ref::<NSNumber>().map(|n| n.unsignedIntValue())
}
fn identity(display: u32) -> Option<String> {
    unsafe {
        let id = CGDisplayCreateUUIDFromDisplayID(display);
        if id.is_null() {
            return None;
        }
        let s = CFUUIDCreateString(std::ptr::null(), id);
        CFRelease(id);
        Retained::from_raw(s.cast::<NSString>()).map(|s| s.to_string())
    }
}
/// The number of the screen a window is on.
pub fn screen_of(window: *mut c_void) -> Option<String> {
    MainThreadMarker::new()?;
    let w = unsafe { window.cast::<NSWindow>().as_ref() }?;
    number(&*w.screen()?).map(|n| n.to_string())
}
/// The height of the strip beside the camera, on the screen a window is on.
pub fn notch(window: *mut c_void) -> f64 {
    let (Some(_), Some(w)) = (MainThreadMarker::new(), unsafe { window.cast::<NSWindow>().as_ref() }) else { return 0.0 };
    w.screen().map_or(0.0, |s| s.safeAreaInsets().top)
}

// ---- The windows ----

/// Hides or shows the three round buttons.
pub fn lights(window: *mut c_void, on: bool) {
    let (Some(_), Some(w)) = (MainThreadMarker::new(), unsafe { window.cast::<NSWindow>().as_ref() }) else { return };
    for b in [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton] {
        if let Some(b) = w.standardWindowButton(b) {
            if on && b.isHidden() {
                b.setAlphaValue(0.0);
                b.animator().setAlphaValue(1.0);
            }
            b.setHidden(!on);
        }
    }
}
/// Where the pointer is, if that's in the corner with those buttons (as large as in src/look.ts).
pub fn by_lights(window: *mut c_void) -> Option<(f64, f64)> {
    MainThreadMarker::new()?;
    let w = unsafe { window.cast::<NSWindow>().as_ref() }?;
    let at = w.mouseLocationOutsideOfEventStream();
    let down = w.frame().size.height - at.y;
    (w.isVisible() && !w.isMiniaturized() && (0.0..92.0).contains(&at.x) && (0.0..44.0).contains(&down)).then_some((at.x, at.y))
}

static COVERS: AtomicBool = AtomicBool::new(false);
/// Puts a window that covers the screen above the Dock too, which otherwise stays where it is.
pub fn above(window: *mut c_void, on: bool) {
    COVERS.store(on, Ordering::Relaxed);
    in_front(window, true);
    let Some(main) = MainThreadMarker::new() else { return };
    // What was there before is put back along with the window's size.
    if on {
        NSApplication::sharedApplication(main).setPresentationOptions(NSApplicationPresentationOptions::HideDock | NSApplicationPresentationOptions::HideMenuBar);
    }
}

/// It's only up there while it's in use, or it would lie over whatever somebody switches to.
pub fn in_front(window: *mut c_void, yes: bool) {
    /// One above the Dock, and that of ordinary windows.
    const OVER_DOCK: isize = 21;
    const PLAIN: isize = 0;
    let (Some(_), Some(w)) = (MainThreadMarker::new(), unsafe { window.cast::<NSWindow>().as_ref() }) else { return };
    w.setLevel(if yes && COVERS.load(Ordering::Relaxed) { OVER_DOCK } else { PLAIN });
}

/// Windows without a title bar have square corners here, unlike every other window.
pub fn round(window: *mut c_void) {
    let (Some(_), Some(w)) = (MainThreadMarker::new(), unsafe { window.cast::<NSWindow>().as_ref() }) else { return };
    w.setOpaque(false);
    w.setBackgroundColor(Some(&NSColor::clearColor()));
    w.setHasShadow(true);
    if let Some(v) = w.contentView() {
        v.setWantsLayer(true);
        if let Some(l) = v.layer() {
            l.setCornerRadius(12.0);
            l.setMasksToBounds(true);
        }
    }
    w.invalidateShadow();
}

/// The library behind the media controls reads a field of Apple's by its name, and would take hum
/// down with it if a later macOS had no such field. Then there's no moving through the song from there.
pub fn mind_the_seeking() {
    let there = AnyClass::get(c"MPChangePlaybackPositionCommandEvent").is_some_and(|c| c.instance_variable(c"_positionTime").is_some());
    if there {
        return;
    }
    if let Some(c) = AnyClass::get(c"MPRemoteCommandCenter") {
        unsafe {
            let center: *mut AnyObject = objc2::msg_send![c, sharedCommandCenter];
            let seek: *mut AnyObject = objc2::msg_send![center, changePlaybackPositionCommand];
            let _: () = objc2::msg_send![seek, setEnabled: false];
        }
    }
}

// ---- Other programs ----

/// Where a program that still runs lies.
pub fn path(pid: u32) -> Option<String> {
    let mut b = vec![0u8; libc::PROC_PIDPATHINFO_MAXSIZE as usize];
    let n = unsafe { libc::proc_pidpath(pid as i32, b.as_mut_ptr().cast(), b.len() as u32) };
    (n > 0).then(|| String::from_utf8_lossy(&b[..n as usize]).into_owned())
}

/// The programs that draw hum's windows. macOS starts them itself, so hum isn't their parent, but it
/// notes who they work for: that's what puts them under hum in Activity Monitor.
pub fn helpers() -> Vec<u32> {
    type Whose = unsafe extern "C" fn(i32) -> i32;
    let ask = unsafe { libc::dlsym(libc::RTLD_DEFAULT, c"responsibility_get_pid_responsible_for_pid".as_ptr()) };
    if ask.is_null() {
        return vec![];
    }
    let whose: Whose = unsafe { std::mem::transmute(ask) };
    let mut l = vec![0i32; 8192];
    let n = unsafe { libc::proc_listallpids(l.as_mut_ptr().cast(), (l.len() * size_of::<i32>()) as i32) };
    l.truncate(n.max(0) as usize);
    let me = std::process::id() as i32;
    l.into_iter()
        .filter(|p| *p > 0 && *p != me && unsafe { whose(*p) } == me)
        .map(|p| p as u32)
        .filter(|p| path(*p).is_some_and(|p| p.contains("/WebKit.framework/")))
        .collect()
}

/// The file of the model that's running.
pub static MODEL: Mutex<Option<PathBuf>> = Mutex::new(None);

/// How much of a file is in memory, whoever brought it there. Asked at a thousand places in it, since
/// going through every page of a large one takes a while.
fn in_memory(file: &Path) -> Option<u64> {
    let f = std::fs::File::open(file).ok()?;
    let size = f.metadata().ok()?.len();
    let page = unsafe { libc::sysconf(libc::_SC_PAGESIZE) } as u64;
    let pages = size.div_ceil(page);
    if pages == 0 {
        return Some(0);
    }
    // SAFETY: only asks about the pages, and never reads what's in them.
    unsafe {
        let at = libc::mmap(std::ptr::null_mut(), size as usize, libc::PROT_READ, libc::MAP_SHARED, f.as_raw_fd(), 0);
        if at == libc::MAP_FAILED {
            return None;
        }
        let looks = pages.min(1000);
        let mut there = 0;
        for i in 0..looks {
            let mut is: libc::c_char = 0;
            if libc::mincore(at.byte_add((i * pages / looks * page) as usize), page as usize, &mut is) == 0 && is & 1 != 0 {
                there += 1;
            }
        }
        libc::munmap(at, size as usize);
        Some((size as f64 * there as f64 / looks as f64) as u64)
    }
}

/// Memory as Activity Monitor counts it, and processor time in seconds.
pub fn process(pid: u32) -> Option<(u64, f64)> {
    let mut u: libc::rusage_info_v4 = unsafe { std::mem::zeroed() };
    if unsafe { libc::proc_pid_rusage(pid as i32, libc::RUSAGE_INFO_V4, (&raw mut u).cast()) } != 0 {
        return None;
    }
    // The model's file is mapped into memory, where the graphics chip reads it. macOS counts that for
    // no program at all, so what of it is in memory is added here.
    let model = path(pid).is_some_and(|p| p.ends_with("/llama-server"));
    let memory = u.ri_phys_footprint + if model { MODEL.lock().unwrap().as_deref().and_then(in_memory).unwrap_or(0) } else { 0 };
    // Counted in the clock's own ticks, which aren't nanoseconds on Apple's processors.
    let (top, bottom) = ticks();
    Some((memory, (u.ri_user_time + u.ri_system_time) as f64 * top as f64 / bottom as f64 / 1e9))
}
fn ticks() -> (u32, u32) {
    #[repr(C)]
    struct Base {
        top: u32,
        bottom: u32,
    }
    unsafe extern "C" {
        fn mach_timebase_info(info: *mut Base) -> i32;
    }
    let mut b = Base { top: 0, bottom: 0 };
    unsafe { mach_timebase_info(&mut b) };
    if b.bottom == 0 { (1, 1) } else { (b.top, b.bottom) }
}

/// The program in front, unless that's hum.
pub struct Front {
    pub pid: u32,
    pub name: String,
    /// Its window has a screen to itself, without the menu bar.
    pub full: bool,
}
pub fn front() -> Option<Front> {
    /// Level of ordinary windows, and of the menu bar.
    const PLAIN: i64 = 0;
    const MENU_BAR: i64 = 24;
    autoreleasepool(|_| {
        // Only what's on screen, without the desktop.
        let l = unsafe { Retained::from_raw(CGWindowListCopyWindowInfo(1 | 16, 0).cast::<NSArray<NSDictionary<NSString, AnyObject>>>()) }?;
        let l: Vec<Seen> = l.iter().filter_map(|w| seen(&w)).collect();
        let w = l.iter().find(|w| w.level == PLAIN && w.at.w > 50.0 && w.at.h > 50.0)?;
        if w.pid == std::process::id() {
            return None;
        }
        let on = displays().into_iter().find(|d| fills(&w.at, d));
        let barred = |d: &Rect| l.iter().any(|m| m.level == MENU_BAR && m.at.h < 100.0 && m.at.w >= d.w && (m.at.x - d.x).abs() < 1.0 && (m.at.y - d.y).abs() < 1.0);
        Some(Front { pid: w.pid, name: w.name.clone(), full: on.is_some_and(|d| !barred(&d)) })
    })
}
/// Beside a camera at the top of the screen, a full screen window starts below it.
fn fills(w: &Rect, d: &Rect) -> bool {
    let near = |a: f64, b: f64| (a - b).abs() < 1.5;
    near(w.x, d.x) && near(w.w, d.w) && near(w.y + w.h, d.y + d.h) && w.h >= d.h * 0.94
}
struct Seen {
    pid: u32,
    level: i64,
    name: String,
    at: Rect,
}
fn seen(w: &NSDictionary<NSString, AnyObject>) -> Option<Seen> {
    let get = |k: &str| w.objectForKey(&NSString::from_str(k));
    let n = |k: &str| get(k).and_then(|v| v.downcast_ref::<NSNumber>().map(|n| n.as_i64()));
    let at = get("kCGWindowBounds")?;
    // SAFETY: Apple's own list, whose keys are always strings.
    let at = unsafe { &*(at.downcast_ref::<NSDictionary>()? as *const NSDictionary).cast::<NSDictionary<NSString, AnyObject>>() };
    let side = |k: &str| at.objectForKey(&NSString::from_str(k)).and_then(|v| v.downcast_ref::<NSNumber>().map(|n| n.as_f64())).unwrap_or(0.0);
    Some(Seen {
        pid: n("kCGWindowOwnerPID")? as u32,
        level: n("kCGWindowLayer")?,
        name: get("kCGWindowOwnerName").and_then(|v| v.downcast_ref::<NSString>().map(|s| s.to_string())).unwrap_or_default(),
        at: Rect { x: side("X"), y: side("Y"), w: side("Width"), h: side("Height") },
    })
}
fn displays() -> Vec<Rect> {
    let (mut l, mut n) = ([0u32; 16], 0);
    if unsafe { CGGetActiveDisplayList(16, l.as_mut_ptr(), &mut n) } != 0 {
        return vec![];
    }
    l[..n as usize].iter().map(|d| unsafe { CGDisplayBounds(*d) }).collect()
}

/// Whether the app a program belongs to calls itself a game.
pub fn says_game(path: &str) -> bool {
    let Some(end) = path.find(".app/") else { return false };
    autoreleasepool(|_| {
        let b = NSBundle::bundleWithPath(&NSString::from_str(&path[..end + 4]));
        let kind = b.and_then(|b| b.objectForInfoDictionaryKey(&NSString::from_str("LSApplicationCategoryType")));
        // "public.app-category.games", and one for each kind of game.
        kind.and_then(|k| k.downcast_ref::<NSString>().map(|s| s.to_string())).is_some_and(|k| k.contains("games"))
    })
}

/// The name of this Mac's chip, for the log.
pub fn chip() -> String {
    let (mut b, mut n) = ([0u8; 128], 128);
    let ok = unsafe { libc::sysctlbyname(c"machdep.cpu.brand_string".as_ptr(), b.as_mut_ptr().cast(), &mut n, std::ptr::null_mut(), 0) } == 0;
    if ok { CStr::from_bytes_until_nul(&b).map(|s| s.to_string_lossy().into_owned()).unwrap_or_default() } else { String::new() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_that_fills_the_screen() {
        let mac = Rect { x: 0.0, y: 0.0, w: 1728.0, h: 1117.0 };
        assert!(fills(&mac, &mac));
        // Below the camera.
        assert!(fills(&Rect { y: 38.0, h: 1079.0, ..mac }, &mac));
        assert!(!fills(&Rect { y: 38.0, h: 980.0, ..mac }, &mac));
        assert!(!fills(&Rect { w: 1500.0, ..mac }, &mac));
    }

    #[test]
    fn macos_answers() {
        assert!(idle() < 86400 * 30);
        assert!(path(std::process::id()).is_some_and(|p| p.contains("hum")));
        let (memory, cpu) = process(std::process::id()).unwrap();
        assert!(memory > 100_000 && cpu > 0.0 && cpu < 3600.0, "{memory} {cpu}");
        assert_eq!(process(u32::MAX >> 1), None);
        // What was just written is still in memory.
        let file = std::env::temp_dir().join(format!("hum-{}", uuid::Uuid::new_v4()));
        std::fs::write(&file, vec![7u8; 40 << 20]).unwrap();
        let there = in_memory(&file).unwrap();
        std::fs::remove_file(&file).unwrap();
        assert!(there > 30 << 20 && there <= 40 << 20, "{there}");
        println!("{} displays, in front: {:?}, helpers {:?}, on {}", displays().len(), front().map(|f| (f.name, f.full)), helpers(), chip());
        assert!(identity(1).is_none_or(|i| i.len() == 36));
        assert!(!says_game("/System/Applications/Calculator.app/Contents/MacOS/Calculator"));
    }
}
