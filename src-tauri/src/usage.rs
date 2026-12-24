//! What hum takes from this computer, for its Usage page and for the graphs there (see `past.rs`).
//! Whatever the system doesn't say is left out rather than guessed. A Mac doesn't say what one program
//! takes from its graphics chip, and has no memory of its own for that.

use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

/// One part of hum: bytes, and shares of the whole processor and graphics card in percent.
#[derive(Serialize, Default, Clone, PartialEq, Debug)]
pub struct Usage {
    pub memory: Option<u64>,
    pub cpu: Option<f64>,
    pub card: Option<u64>,
    pub load: Option<f64>,
}

#[derive(Default)]
struct Before {
    at: Option<Instant>,
    /// Processor time of each process, in seconds.
    cpu: HashMap<u32, f64>,
    card: Option<os::Card>,
}
pub struct Meter {
    before: Mutex<Before>,
    /// Looks further apart than this don't belong together.
    apart: Duration,
}

impl Meter {
    pub fn new(apart: u64) -> Meter {
        Meter { before: Mutex::default(), apart: Duration::from_secs(apart) }
    }

    /// Shares need two looks, so the first time there are none.
    pub fn read(&self, parts: &[Vec<u32>]) -> Vec<Usage> {
        let mut b = self.before.lock().unwrap();
        // The page was closed in between: an average since then would say little.
        if b.at.is_none_or(|t| t.elapsed() > self.apart) {
            *b = Before { card: os::Card::new(), ..Before::default() };
        }
        let since = b.at.map(|t| t.elapsed().as_secs_f64()).filter(|s| *s > 0.2);
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f64;
        let card = b.card.as_mut().map(|c| c.read()).unwrap_or_default();
        let mut now = HashMap::new();
        let l = parts
            .iter()
            .map(|pids| {
                let mut u = Usage::default();
                let mut spent = None;
                for p in pids {
                    let Some((memory, cpu)) = os::process(*p) else { continue };
                    *u.memory.get_or_insert(0) += memory;
                    now.insert(*p, cpu);
                    if let Some(was) = b.cpu.get(p) {
                        *spent.get_or_insert(0.0) += (cpu - was).max(0.0);
                    }
                }
                u.cpu = spent.zip(since).map(|(s, t)| (s / t / cores * 100.0).min(100.0));
                u.card = card.memory.as_ref().map(|m| pids.iter().filter_map(|p| m.get(p)).sum());
                u.load = card.load.as_ref().filter(|_| since.is_some()).map(|l| busiest(l, pids));
                u
            })
            .collect();
        (b.at, b.cpu) = (Some(Instant::now()), now);
        l
    }
}

/// A graphics card has several engines side by side. Like Task Manager, this goes by the busiest.
fn busiest(l: &[(u32, String, f64)], pids: &[u32]) -> f64 {
    let mut by: HashMap<&str, f64> = HashMap::new();
    for (_, engine, v) in l.iter().filter(|x| pids.contains(&x.0)) {
        *by.entry(engine).or_default() += v;
    }
    by.into_values().fold(0.0, f64::max).min(100.0)
}

/// What the counters for the graphics card said, by process.
#[derive(Default)]
struct Cards {
    memory: Option<HashMap<u32, u64>>,
    load: Option<Vec<(u32, String, f64)>>,
}

/// "pid_1234_luid_0x0_0xC1_phys_0_eng_3_engtype_3D" is process 1234 and the engine after it.
#[cfg_attr(not(windows), allow(dead_code))]
fn named(s: &str) -> Option<(u32, String)> {
    let (pid, rest) = s.strip_prefix("pid_")?.split_once('_')?;
    Some((pid.parse().ok()?, rest.to_string()))
}

/// Every process of hum but the model's: itself, and the ones that draw its windows.
pub fn own() -> Vec<u32> {
    let me = std::process::id();
    #[cfg(target_os = "macos")]
    return std::iter::once(me).chain(crate::mac::helpers()).collect();
    #[cfg(not(target_os = "macos"))]
    own_by_parents(me)
}
#[cfg(not(target_os = "macos"))]
fn own_by_parents(me: u32) -> Vec<u32> {
    let all = os::processes();
    let mut l = vec![me];
    let mut i = 0;
    while i < l.len() {
        for (p, up, name) in &all {
            // Numbers get used again, so a stranger could seem to belong here.
            if *up == l[i] && !l.contains(p) && name.eq_ignore_ascii_case("msedgewebview2.exe") {
                l.push(*p);
            }
        }
        i += 1;
    }
    l
}

/// The bytes of everything in a folder.
pub fn size(p: &Path) -> u64 {
    let Ok(l) = std::fs::read_dir(p) else { return std::fs::metadata(p).map_or(0, |m| m.len()) };
    l.flatten().map(|e| if e.file_type().is_ok_and(|t| t.is_dir()) { size(&e.path()) } else { e.metadata().map_or(0, |m| m.len()) }).sum()
}

/// What the web view keeps to draw the windows. On a Mac that's outside hum's own folder.
pub fn view(dir: &Path) -> u64 {
    if !cfg!(target_os = "macos") {
        return size(&dir.join("EBWebView"));
    }
    let Some((library, id)) = dir.parent().and_then(|d| d.parent()).zip(dir.file_name()) else { return 0 };
    ["WebKit", "Caches"].iter().map(|k| library.join(k).join(id)).filter(|p| p.is_dir()).map(|p| size(&p)).sum()
}

/// Whether something fills the whole screen, other than hum: most likely a game.
pub fn full_screen() -> bool {
    stand_in().map_or_else(os::full_screen, |f| f.is_some())
}
/// Tests name a file instead of looking at the screen. It's there while something fills the screen,
/// and has a game's name in it if it's one.
fn stand_in() -> Option<Option<String>> {
    let file = if cfg!(debug_assertions) { std::env::var_os("HUM_GAME") } else { None };
    file.map(|f| std::fs::read_to_string(f).ok())
}

/// A game somebody is playing.
#[derive(Clone, PartialEq, Debug)]
pub struct Game {
    pub pid: u32,
    pub name: String,
    path: String,
}
/// The game in front, in a window or on the whole screen. hum only looks at the window in front,
/// so what merely runs in the background isn't taken for one.
pub fn game() -> Option<Game> {
    match stand_in() {
        Some(f) => f.filter(|n| !n.is_empty()).map(|name| Game { pid: 1, name, path: String::new() }),
        None => os::game(),
    }
}
impl Game {
    /// It stays until it's closed, also behind other windows.
    pub fn runs(&self) -> bool {
        if stand_in().is_some() { game().as_ref() == Some(self) } else { os::runs(self) }
    }
}

/// Whether a program lies where the shops put their games. Those that only come along don't count.
#[cfg_attr(not(any(windows, target_os = "macos")), allow(dead_code))]
fn in_shop(path: &str) -> bool {
    let p = path.to_lowercase().replace('/', "\\");
    const SHOPS: [&str; 9] =
        ["\\steamapps\\common\\", "\\epic games\\", "\\gog galaxy\\games\\", "\\gog games\\", "\\xboxgames\\", "\\riot games\\", "\\ea games\\", "\\ubisoft game launcher\\games\\", "\\rockstar games\\"];
    const NOT: [&str; 11] =
        ["launcher", "riot client", "crash", "wallpaper_engine", "steamworks shared", "steamvr", "soundpad", "lossless scaling", "obs studio", "blender", "borderless"];
    SHOPS.iter().any(|s| p.contains(s)) && !NOT.iter().any(|n| p.contains(n))
}

#[cfg(windows)]
mod os {
    use std::collections::HashMap;
    use std::ptr::{null, null_mut};

    use windows_sys::Win32::Foundation::{CloseHandle, FILETIME, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW, TH32CS_SNAPPROCESS};
    use windows_sys::Win32::System::Performance::{
        PDH_CSTATUS_NEW_DATA, PDH_CSTATUS_VALID_DATA, PDH_FMT, PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE, PDH_FMT_LARGE, PDH_HCOUNTER, PDH_HQUERY, PDH_MORE_DATA, PdhAddEnglishCounterW,
        PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
    };
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS_EX2};
    use windows_sys::Win32::System::Registry::{HKEY, HKEY_CURRENT_USER, KEY_READ, RRF_RT_REG_SZ, RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW};
    use windows_sys::Win32::System::Threading::{GetExitCodeProcess, GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
    use windows_sys::w;

    use super::{Cards, Game, in_shop, named};

    /// Number, parent and program of everything that runs.
    pub fn processes() -> Vec<(u32, u32, String)> {
        let mut l = Vec::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == INVALID_HANDLE_VALUE {
                return l;
            }
            let mut e = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut more = Process32FirstW(snap, &mut e);
            while more != 0 {
                let n = e.szExeFile.iter().position(|c| *c == 0).unwrap_or(e.szExeFile.len());
                l.push((e.th32ProcessID, e.th32ParentProcessID, String::from_utf16_lossy(&e.szExeFile[..n])));
                more = Process32NextW(snap, &mut e);
            }
            CloseHandle(snap);
        }
        l
    }

    /// The memory only this process has, as Task Manager counts it, and its processor time.
    pub fn process(pid: u32) -> Option<(u64, f64)> {
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let mut m: PROCESS_MEMORY_COUNTERS_EX2 = std::mem::zeroed();
            m.cb = size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32;
            let mut t: [FILETIME; 4] = std::mem::zeroed();
            let [made, ended, kernel, user] = &mut t;
            let ok = K32GetProcessMemoryInfo(h, (&raw mut m).cast(), m.cb) != 0 && GetProcessTimes(h, made, ended, kernel, user) != 0;
            CloseHandle(h);
            let s = |f: &FILETIME| ((u64::from(f.dwHighDateTime) << 32) | u64::from(f.dwLowDateTime)) as f64 / 1e7;
            ok.then(|| (m.PrivateWorkingSetSize as u64, s(&t[2]) + s(&t[3])))
        }
    }

    /// The counters behind Task Manager's columns for the graphics card.
    pub struct Card {
        query: PDH_HQUERY,
        memory: Option<PDH_HCOUNTER>,
        load: Option<PDH_HCOUNTER>,
    }
    // Used by one thread at a time, behind a lock.
    unsafe impl Send for Card {}
    impl Card {
        pub fn new() -> Option<Card> {
            unsafe {
                let mut query = null_mut();
                if PdhOpenQueryW(null(), 0, &mut query) != 0 {
                    return None;
                }
                let add = |path| {
                    let mut c = null_mut();
                    (PdhAddEnglishCounterW(query, path, 0, &mut c) == 0).then_some(c)
                };
                let memory = add(w!("\\GPU Process Memory(*)\\Dedicated Usage"));
                let load = add(w!("\\GPU Engine(*)\\Utilization Percentage"));
                Some(Card { query, memory, load })
            }
        }

        pub fn read(&mut self) -> Cards {
            if unsafe { PdhCollectQueryData(self.query) } != 0 {
                return Cards::default();
            }
            Cards {
                memory: self.memory.and_then(|c| values(c, PDH_FMT_LARGE)).map(|l| {
                    let mut by: HashMap<u32, u64> = HashMap::new();
                    for (n, v) in l {
                        if let Some((pid, _)) = named(&n) {
                            *by.entry(pid).or_default() += unsafe { v.largeValue }.max(0) as u64;
                        }
                    }
                    by
                }),
                load: self.load.and_then(|c| values(c, PDH_FMT_DOUBLE)).map(|l| l.into_iter().filter_map(|(n, v)| named(&n).map(|(p, e)| (p, e, unsafe { v.doubleValue }))).collect()),
            }
        }
    }
    impl Drop for Card {
        fn drop(&mut self) {
            unsafe { PdhCloseQuery(self.query) };
        }
    }

    type Values = Vec<(String, windows_sys::Win32::System::Performance::PDH_FMT_COUNTERVALUE_0)>;
    fn values(c: PDH_HCOUNTER, fmt: PDH_FMT) -> Option<Values> {
        unsafe {
            let (mut bytes, mut n) = (0, 0);
            if PdhGetFormattedCounterArrayW(c, fmt, &mut bytes, &mut n, null_mut()) != PDH_MORE_DATA {
                return None;
            }
            // The names come behind the items, in the same room.
            let mut room: Vec<PDH_FMT_COUNTERVALUE_ITEM_W> = vec![Default::default(); (bytes as usize).div_ceil(size_of::<PDH_FMT_COUNTERVALUE_ITEM_W>())];
            if PdhGetFormattedCounterArrayW(c, fmt, &mut bytes, &mut n, room.as_mut_ptr()) != 0 {
                return None;
            }
            Some(
                room.iter()
                    .take(n as usize)
                    .filter(|i| matches!(i.FmtValue.CStatus, PDH_CSTATUS_VALID_DATA | PDH_CSTATUS_NEW_DATA) && !i.szName.is_null())
                    .map(|i| {
                        let len = (0..).take_while(|k| *i.szName.add(*k) != 0).count();
                        (String::from_utf16_lossy(std::slice::from_raw_parts(i.szName, len)), i.FmtValue.Anonymous)
                    })
                    .collect(),
            )
        }
    }

    #[link(name = "shell32")]
    unsafe extern "system" {
        fn SHQueryUserNotificationState(state: *mut i32) -> i32;
    }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetForegroundWindow() -> isize;
        fn GetWindowThreadProcessId(window: isize, pid: *mut u32) -> u32;
        fn GetWindowTextW(window: isize, text: *mut u16, most: i32) -> i32;
    }
    const BUSY: i32 = 2;
    const D3D_FULL_SCREEN: i32 = 3;
    fn state() -> i32 {
        let mut s = 0;
        if unsafe { SHQueryUserNotificationState(&mut s) } == 0 { s } else { 0 }
    }
    /// The window in front and whose it is, unless that's hum: it fills the screen itself while its passive view is on.
    fn front() -> Option<(isize, u32)> {
        let mut pid = 0;
        let w = unsafe { GetForegroundWindow() };
        unsafe { GetWindowThreadProcessId(w, &mut pid) };
        (pid != 0 && pid != std::process::id()).then_some((w, pid))
    }
    pub fn full_screen() -> bool {
        matches!(state(), BUSY | D3D_FULL_SCREEN) && front().is_some()
    }

    /// Where a program that still runs lies. Some games don't let anybody ask.
    fn path(pid: u32) -> Option<String> {
        const STILL_ACTIVE: u32 = 259;
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return None;
            }
            let (mut b, mut n, mut code) = ([0u16; 1024], 1024, 0);
            let ok = GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE && QueryFullProcessImageNameW(h, 0, b.as_mut_ptr(), &mut n) != 0;
            CloseHandle(h);
            ok.then(|| String::from_utf16_lossy(&b[..n as usize]))
        }
    }
    /// Whether Windows itself keeps it as a game, for its game bar.
    fn known_game(path: &str) -> bool {
        let mut found = false;
        unsafe {
            let mut all: HKEY = null_mut();
            if RegOpenKeyExW(HKEY_CURRENT_USER, w!("System\\GameConfigStore\\Children"), 0, KEY_READ, &mut all) != 0 {
                return false;
            }
            for i in 0.. {
                let (mut name, mut n) = ([0u16; 256], 256);
                if found || RegEnumKeyExW(all, i, name.as_mut_ptr(), &mut n, null(), null_mut(), null_mut(), null_mut()) != 0 {
                    break;
                }
                let (mut b, mut size) = ([0u16; 1024], 2048);
                if RegGetValueW(all, name.as_ptr(), w!("MatchedExeFullPath"), RRF_RT_REG_SZ, null_mut(), b.as_mut_ptr().cast(), &mut size) == 0 {
                    let end = b.iter().position(|c| *c == 0).unwrap_or(b.len());
                    found = String::from_utf16_lossy(&b[..end]).eq_ignore_ascii_case(path);
                }
            }
            RegCloseKey(all);
        }
        found
    }
    pub fn game() -> Option<Game> {
        /// The program that was in front the last time, and whether it's a game: that takes a while to find out.
        static LAST: std::sync::Mutex<(String, bool)> = std::sync::Mutex::new((String::new(), false));
        let (window, pid) = front()?;
        let path = path(pid).unwrap_or_default();
        let known = !path.is_empty() && {
            let mut last = LAST.lock().unwrap();
            if last.0 != path {
                *last = (path.clone(), in_shop(&path) || known_game(&path));
            }
            last.1
        };
        // Films don't take the whole screen for themselves like that.
        if !known && state() != D3D_FULL_SCREEN {
            return None;
        }
        let mut b = [0u16; 128];
        let n = unsafe { GetWindowTextW(window, b.as_mut_ptr(), b.len() as i32) }.max(0) as usize;
        let title = String::from_utf16_lossy(&b[..n]).trim().to_string();
        let file = path.rsplit('\\').next().unwrap_or_default().trim_end_matches(".exe");
        Some(Game { pid, name: if title.is_empty() { file.into() } else { title }, path })
    }
    pub fn runs(g: &Game) -> bool {
        match path(g.pid) {
            Some(p) => g.path.is_empty() || p == g.path,
            None => g.path.is_empty() && processes().iter().any(|p| p.0 == g.pid),
        }
    }
}

#[cfg(target_os = "macos")]
mod os {
    use super::{Cards, Game, in_shop};
    use crate::mac;
    pub use crate::mac::process;

    pub struct Card;
    impl Card {
        pub fn new() -> Option<Card> {
            None
        }
        pub fn read(&mut self) -> Cards {
            Cards::default()
        }
    }
    pub fn full_screen() -> bool {
        mac::front().is_some_and(|f| f.full)
    }
    /// Shops call themselves games too, and so does Apple's own app for them.
    fn plays(path: &str) -> bool {
        const NOT: [&str; 6] = ["/system/", "/steam.app/", "/steam.appbundle/", "/epic games launcher.app/", "/gog galaxy.app/", "/battle.net.app/"];
        let p = path.to_lowercase();
        !NOT.iter().any(|n| p.contains(n)) && (in_shop(path) || mac::says_game(path))
    }
    pub fn game() -> Option<Game> {
        /// The program that was in front the last time, and whether it's a game: that takes a while to find out.
        static LAST: std::sync::Mutex<(String, bool)> = std::sync::Mutex::new((String::new(), false));
        let f = mac::front()?;
        let path = mac::path(f.pid)?;
        let mut last = LAST.lock().unwrap();
        if last.0 != path {
            *last = (path.clone(), plays(&path));
        }
        last.1.then_some(Game { pid: f.pid, name: f.name, path })
    }
    pub fn runs(g: &Game) -> bool {
        mac::path(g.pid).is_some_and(|p| p == g.path)
    }
}

/// For development and tests on Linux.
#[cfg(not(any(windows, target_os = "macos")))]
mod os {
    use super::{Cards, Game};

    pub fn processes() -> Vec<(u32, u32, String)> {
        vec![]
    }
    pub fn process(pid: u32) -> Option<(u64, f64)> {
        let s = std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?;
        let kb: u64 = s.lines().find_map(|l| l.strip_prefix("RssAnon:"))?.trim().trim_end_matches(" kB").parse().ok()?;
        let s = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
        let f: Vec<&str> = s.rsplit_once(')')?.1.split_whitespace().collect();
        Some((kb * 1024, (f.get(11)?.parse::<f64>().ok()? + f.get(12)?.parse::<f64>().ok()?) / 100.0))
    }
    pub struct Card;
    impl Card {
        pub fn new() -> Option<Card> {
            None
        }
        pub fn read(&mut self) -> Cards {
            Cards::default()
        }
    }
    pub fn full_screen() -> bool {
        false
    }
    pub fn game() -> Option<Game> {
        None
    }
    pub fn runs(_: &Game) -> bool {
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn games_by_where_they_are() {
        assert!(in_shop(r"D:\SteamLibrary\steamapps\common\Cyberpunk 2077\bin\x64\Cyberpunk2077.exe"));
        assert!(in_shop(r"C:\Program Files\Epic Games\Fortnite\FortniteGame\Binaries\Win64\FortniteClient-Win64-Shipping.exe"));
        assert!(!in_shop(r"C:\Program Files (x86)\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe"));
        assert!(!in_shop(r"C:\Program Files (x86)\Steam\steamapps\common\wallpaper_engine\wallpaper64.exe"));
        assert!(in_shop("/Users/me/Library/Application Support/Steam/steamapps/common/Hades II/Hades2.app/Contents/MacOS/Hades2"));
        assert!(!in_shop(r"C:\Program Files\Google\Chrome\Application\chrome.exe"));
    }

    #[test]
    fn the_busiest_engine_counts() {
        let (pid, eng) = named("pid_1234_luid_0x00000000_0x0000C1D2_phys_0_eng_3_engtype_3D").unwrap();
        assert_eq!((pid, eng.as_str()), (1234, "luid_0x00000000_0x0000C1D2_phys_0_eng_3_engtype_3D"));
        assert_eq!(named("_Total"), None);
        let l = [(1, "a".into(), 20.0), (2, "a".into(), 15.0), (1, "b".into(), 30.0), (3, "a".into(), 60.0)];
        assert_eq!(busiest(&l, &[1, 2]), 35.0);
        assert_eq!(busiest(&l, &[9]), 0.0);
    }

    /// Runs on Windows and a Mac with every release, where the counters are.
    #[test]
    fn it_measures_itself() {
        let m = Meter::new(10);
        let me = own();
        assert!(me.contains(&std::process::id()));
        let first = m.read(&[me.clone(), vec![]]);
        assert!(first[0].memory.unwrap() > 100_000 && first[0].cpu.is_none(), "{first:?}");
        assert_eq!(first[1].memory, None);
        let t = Instant::now();
        while t.elapsed() < Duration::from_millis(400) {}
        let second = m.read(&[me]);
        assert!(second[0].cpu.unwrap() > 0.0, "{second:?}");
        // The graphs look like this every 5 seconds, so it may not take long.
        let m = Meter::new(120);
        let took: Vec<f64> = (0..5)
            .map(|_| {
                let t = Instant::now();
                m.read(&[own(), vec![]]);
                t.elapsed().as_secs_f64() * 1000.0
            })
            .collect();
        println!("each look took {took:.1?} ms");
        println!("{second:?}, something full-screen: {}", full_screen());
    }
}
