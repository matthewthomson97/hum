//! What hum takes from this PC, for its Usage page and for the graphs there (see `past.rs`).
//! Whatever Windows doesn't say is left out rather than guessed.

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

/// Whether something fills the whole screen, other than hum: most likely a game.
pub fn full_screen() -> bool {
    os::full_screen()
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
    use windows_sys::Win32::System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows_sys::w;

    use super::{Cards, named};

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

    pub fn full_screen() -> bool {
        #[link(name = "shell32")]
        unsafe extern "system" {
            fn SHQueryUserNotificationState(state: *mut i32) -> i32;
        }
        #[link(name = "user32")]
        unsafe extern "system" {
            fn GetForegroundWindow() -> isize;
            fn GetWindowThreadProcessId(window: isize, pid: *mut u32) -> u32;
        }
        const BUSY: i32 = 2;
        const D3D_FULL_SCREEN: i32 = 3;
        let (mut state, mut pid) = (0, 0);
        unsafe {
            if SHQueryUserNotificationState(&mut state) != 0 || !matches!(state, BUSY | D3D_FULL_SCREEN) {
                return false;
            }
            GetWindowThreadProcessId(GetForegroundWindow(), &mut pid);
        }
        // hum fills the screen itself while its passive view is on.
        pid != std::process::id()
    }
}

/// For development and tests, which don't run on Windows.
#[cfg(not(windows))]
mod os {
    use super::Cards;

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
        std::env::var_os("HUM_GAME").is_some_and(|f| std::path::Path::new(&f).exists())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_busiest_engine_counts() {
        let (pid, eng) = named("pid_1234_luid_0x00000000_0x0000C1D2_phys_0_eng_3_engtype_3D").unwrap();
        assert_eq!((pid, eng.as_str()), (1234, "luid_0x00000000_0x0000C1D2_phys_0_eng_3_engtype_3D"));
        assert_eq!(named("_Total"), None);
        let l = [(1, "a".into(), 20.0), (2, "a".into(), 15.0), (1, "b".into(), 30.0), (3, "a".into(), 60.0)];
        assert_eq!(busiest(&l, &[1, 2]), 35.0);
        assert_eq!(busiest(&l, &[9]), 0.0);
    }

    /// Runs on Windows with every release, where the counters are.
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
