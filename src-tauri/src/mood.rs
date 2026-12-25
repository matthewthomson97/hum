//! The language model behind mood playlists. It's optional: Settings fetches it, and can throw it
//! away again. It runs on this PC as a program of its own (llama.cpp's server, open to nobody but
//! hum), and it's only ever given the names of albums, artists, genres and songs as Roon lists
//! them. Nothing from TIDAL's own API may go in here: its terms don't allow that with AI.
//!
//! Every answer is held to a grammar, so it can only be numbers that stand for real things.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::process::{Child, Command};
use tokio::time::Instant;

/// Exactly these files: anything else that arrives is thrown away.
struct File {
    url: &'static str,
    /// Where to get the pass that goes with it, for a server that wants one.
    token: Option<&'static str>,
    size: u64,
    sha256: &'static str,
}
#[cfg(not(target_os = "macos"))]
const ENGINE: File = File {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b13636/llama-b13636-bin-win-vulkan-x64.zip",
    token: None,
    size: 31_155_240,
    sha256: "53b2798a10f5a336992037d8801986596dfb0050c068c7cfff16e9ee789596eb",
};
/// The same version for Apple's processors. It works on the graphics part of the chip.
#[cfg(target_os = "macos")]
const ENGINE: File = File {
    url: "https://github.com/ggml-org/llama.cpp/releases/download/b13636/llama-b13636-bin-macos-arm64.tar.gz",
    token: None,
    size: 17_904_741,
    sha256: "a594ef242938f86ce41a4bab8c958d1a3256e3db94d207e63050c40370c064b4",
};
const SERVER: &str = if cfg!(target_os = "macos") { "llama-server" } else { "llama-server.exe" };
/// Gemma 4 26B, by Google, in the 4-bit form it was trained for. Only a part of it works on each
/// word, so it's quick even where some of it doesn't fit on the graphics card.
const MODEL: File = File {
    url: "https://registry-1.docker.io/v2/ai/gemma4/blobs/sha256:a7c5bc715f5ff8e99a3e8901ce7d2b42b402c669bf24f7c5250747633d0f5891",
    token: Some("https://auth.docker.io/token?service=registry.docker.io&scope=repository:ai/gemma4:pull"),
    size: 14_249_047_104,
    sha256: "a7c5bc715f5ff8e99a3e8901ce7d2b42b402c669bf24f7c5250747633d0f5891",
};
/// What it's called on the disk, and what the 12B was called that came before it. Whoever has
/// that one keeps using it until they fetch this one.
const FILE: &str = "gemma-4-26b.gguf";
const OLD: &str = "model.gguf";
/// The model takes up most of the graphics card's memory, or over half of a Mac's, so it doesn't stay when it isn't used:
/// only for as long as somebody is likely to ask for another list.
const IDLE: Duration = Duration::from_secs(30);

#[derive(Clone, Default, PartialEq, Debug)]
pub enum Stage {
    #[default]
    Missing,
    /// So many bytes are here.
    Getting(u64),
    Checking,
    Ready,
}

struct Server {
    child: Child,
    url: String,
    key: String,
    used: Instant,
    _pid: Pid,
    #[cfg(windows)]
    _job: job::Job,
    #[cfg(unix)]
    _guard: guard::Guard,
}

/// Its number for as long as it runs.
struct Pid(Arc<AtomicU32>);
impl Drop for Pid {
    fn drop(&mut self) {
        self.0.store(0, Ordering::SeqCst);
    }
}

pub struct Mood {
    dir: PathBuf,
    web: reqwest::Client,
    here: reqwest::Client,
    stage: Mutex<Stage>,
    /// Goes up to call off whatever is being fetched.
    turn: AtomicU64,
    /// Held while a file is being written: one that's called off takes a moment to notice.
    files: tokio::sync::Mutex<()>,
    server: tokio::sync::Mutex<Option<Server>>,
    pid: Arc<AtomicU32>,
    /// Breaks off the question it's on.
    cut: tokio::sync::Notify,
}

const CALLED_OFF: &str = "Called off.";

impl Mood {
    pub fn new(dir: &Path) -> Mood {
        let dir = dir.join("mood");
        let http = || reqwest::Client::builder().user_agent(concat!("hum-player/", env!("CARGO_PKG_VERSION"))).connect_timeout(Duration::from_secs(20));
        let m = Mood {
            web: http().read_timeout(Duration::from_secs(60)).build().unwrap_or_default(),
            here: http().no_proxy().timeout(Duration::from_secs(900)).build().unwrap_or_default(),
            dir,
            stage: Mutex::default(),
            turn: AtomicU64::new(0),
            files: Default::default(),
            server: Default::default(),
            pid: Default::default(),
            cut: Default::default(),
        };
        let at = m.at_rest();
        *m.stage.lock().unwrap() = at;
        m
    }

    fn model(&self) -> PathBuf {
        let new = self.dir.join(FILE);
        if self.old() { self.dir.join(OLD) } else { new }
    }
    /// There's only the model from before.
    pub fn old(&self) -> bool {
        !self.dir.join(FILE).is_file() && self.dir.join(OLD).is_file()
    }
    /// How things stand when nothing is being fetched.
    fn at_rest(&self) -> Stage {
        if self.exe().is_file() && self.model().is_file() { Stage::Ready } else { Stage::Missing }
    }
    /// Development and tests bring their own, since the one that's fetched isn't for Linux.
    fn exe(&self) -> PathBuf {
        std::env::var_os("HUM_LLAMA").map_or_else(|| self.dir.join("engine").join(SERVER), PathBuf::from)
    }

    pub fn stage(&self) -> Stage {
        self.stage.lock().unwrap().clone()
    }
    pub fn ready(&self) -> bool {
        self.stage() == Stage::Ready
    }
    /// The program that runs the model, while there is one.
    pub fn pid(&self) -> Option<u32> {
        Some(self.pid.load(Ordering::SeqCst)).filter(|p| *p > 0)
    }
    pub fn size() -> u64 {
        MODEL.size + ENGINE.size
    }

    // ---- Fetching and removing ----

    /// Fetches what's missing. What was already here of a file stays, so it carries on from there.
    pub async fn get(&self, tell: impl Fn() + Sync) -> Result<(), String> {
        {
            let mut s = self.stage.lock().unwrap();
            if matches!(*s, Stage::Getting(_) | Stage::Checking) || (*s == Stage::Ready && !self.old()) {
                return Ok(());
            }
            *s = Stage::Getting(0);
        }
        let me = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
        tell();
        let r = {
            let _one = self.files.lock().await;
            if self.turn.load(Ordering::SeqCst) == me { self.get_all(me, &tell).await } else { Err(CALLED_OFF.into()) }
        };
        // Somebody else's turn by now: what they say goes.
        if self.turn.load(Ordering::SeqCst) == me {
            *self.stage.lock().unwrap() = self.at_rest();
        }
        tell();
        match r {
            Err(e) if e == CALLED_OFF => Ok(()),
            r => r,
        }
    }

    async fn get_all(&self, me: u64, tell: &(impl Fn() + Sync)) -> Result<(), String> {
        std::fs::create_dir_all(&self.dir).map_err(disk)?;
        let zip = self.dir.join("engine.zip");
        if !self.exe().is_file() {
            self.fetch(&ENGINE, &zip, 0, me, tell).await?;
            let (dir, from) = (self.dir.clone(), zip.clone());
            blocking(move || unpack(&from, &dir)).await?;
            let _ = std::fs::remove_file(&zip);
        }
        let new = self.dir.join(FILE);
        if !new.is_file() {
            self.fetch(&MODEL, &new, ENGINE.size, me, tell).await?;
        }
        // The one from before has done its work.
        self.quit().await;
        let _ = std::fs::remove_file(self.dir.join(OLD));
        let _ = std::fs::remove_file(self.dir.join("model.part"));
        Ok(())
    }

    async fn fetch(&self, f: &File, to: &Path, before: u64, me: u64, tell: &(impl Fn() + Sync)) -> Result<(), String> {
        let part = to.with_extension("part");
        let size = || std::fs::metadata(&part).map_or(0, |m| m.len());
        let mut fails = 0;
        loop {
            let had = size();
            match self.fetch_on(f, &part, before, me, tell).await {
                Ok(()) => break,
                // A long download breaks off now and then.
                Err((true, _)) if fails < 5 || size() > had => {
                    fails = if size() > had { 1 } else { fails + 1 };
                    tokio::time::sleep(Duration::from_secs(2 * fails)).await;
                }
                Err((_, e)) => return Err(e),
            }
        }
        if self.turn.load(Ordering::SeqCst) != me {
            return Err(CALLED_OFF.into());
        }
        *self.stage.lock().unwrap() = Stage::Checking;
        tell();
        let p = part.clone();
        let sum = blocking(move || digest(&p)).await?;
        if self.turn.load(Ordering::SeqCst) != me {
            return Err(CALLED_OFF.into());
        }
        if sum != f.sha256 {
            let _ = std::fs::remove_file(&part);
            return Err("The download was damaged on the way. Try it again.".into());
        }
        std::fs::rename(&part, to).map_err(disk)
    }

    /// What went wrong comes with whether it's worth trying again.
    async fn fetch_on(&self, f: &File, part: &Path, before: u64, me: u64, tell: &(impl Fn() + Sync)) -> Result<(), (bool, String)> {
        let no = |e| (false, disk(e));
        let mut have = std::fs::metadata(part).map_or(0, |m| m.len());
        if have > f.size {
            let _ = std::fs::remove_file(part);
            have = 0;
        }
        if have == f.size {
            return Ok(());
        }
        let mut ask = self.web.get(f.url);
        // It's only good for a few minutes, so each try gets a new one.
        if let Some(url) = f.token {
            let bad = |e| (true, offline(e));
            let t = self.web.get(url).send().await.map_err(bad)?.bytes().await.map_err(bad)?;
            let t: Value = serde_json::from_slice(&t).unwrap_or_default();
            ask = ask.bearer_auth(t["token"].as_str().unwrap_or_default());
        }
        if have > 0 {
            ask = ask.header("Range", format!("bytes={have}-"));
        }
        let mut r = ask.send().await.map_err(|e| (true, offline(e)))?;
        if !r.status().is_success() {
            let code = r.status().as_u16();
            return Err((code >= 500, format!("The download was refused ({code}). Try again later.")));
        }
        // Asked for the rest and given all of it: start over.
        if r.status().as_u16() != 206 {
            have = 0;
        }
        let mut out = std::fs::OpenOptions::new().create(true).append(have > 0).write(true).truncate(have == 0).open(part).map_err(no)?;
        let mut said = Instant::now() - Duration::from_secs(1);
        while let Some(b) = r.chunk().await.map_err(|e| (true, offline(e)))? {
            if self.turn.load(Ordering::SeqCst) != me {
                return Err((false, CALLED_OFF.into()));
            }
            have += b.len() as u64;
            if have > f.size {
                break;
            }
            out.write_all(&b).map_err(no)?;
            if said.elapsed() > Duration::from_millis(400) {
                said = Instant::now();
                *self.stage.lock().unwrap() = Stage::Getting(before + have);
                tell();
            }
        }
        out.flush().map_err(no)?;
        if have == f.size { Ok(()) } else { Err((true, "The download broke off. Try again to carry on from there.".into())) }
    }

    /// Stops fetching. What's here so far is kept.
    pub fn stop_getting(&self) {
        self.turn.fetch_add(1, Ordering::SeqCst);
        let mut s = self.stage.lock().unwrap();
        if *s != Stage::Ready {
            *s = self.at_rest();
        }
    }

    pub async fn remove(&self) -> Result<(), String> {
        self.turn.fetch_add(1, Ordering::SeqCst);
        *self.stage.lock().unwrap() = Stage::Missing;
        let _files = self.files.lock().await;
        let mut s = self.server.lock().await;
        stop(&mut s).await;
        // Windows can hold on to a program's files for a moment after it ends.
        for wait in [0, 300, 1500] {
            tokio::time::sleep(Duration::from_millis(wait)).await;
            if !self.dir.exists() || std::fs::remove_dir_all(&self.dir).is_ok() {
                return Ok(());
            }
        }
        Err("Some of the model's files are still in use. Restart hum and remove it again.".into())
    }

    // ---- Running ----

    async fn start(&self) -> Result<Server, String> {
        let port = std::net::TcpListener::bind("127.0.0.1:0").and_then(|l| l.local_addr()).map_err(|e| e.to_string())?.port();
        let key = uuid::Uuid::new_v4().to_string();
        let log = std::fs::File::create(self.dir.join("engine.log")).map_err(disk)?;
        let half = std::thread::available_parallelism().map_or(4, |n| n.get().div_ceil(2)).min(12);
        let mut c = Command::new(self.exe());
        c.arg("--model").arg(self.model());
        #[cfg(target_os = "macos")]
        crate::mac::MODEL.lock().unwrap().replace(self.model());
        c.args(["--host", "127.0.0.1", "--port", &port.to_string(), "--ctx-size", "8192", "--parallel", "1", "--threads", &half.to_string()]);
        // By itself it keeps every question it has read, in up to 8 GB of memory. None comes back here.
        c.args(["--cache-ram", "0"]);
        // Not on the command line, where every program could read it.
        c.env("LLAMA_API_KEY", &key);
        c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(log).kill_on_drop(true);
        // Behind everything else, above all the Roon Server that may be on this PC: BELOW_NORMAL_PRIORITY_CLASS, CREATE_NO_WINDOW.
        #[cfg(windows)]
        c.creation_flags(0x4000 | 0x0800_0000);
        // The same on a Mac, by the number `nice` uses.
        #[cfg(unix)]
        unsafe {
            c.pre_exec(|| {
                unsafe extern "C" {
                    fn nice(by: i32) -> i32;
                }
                nice(10);
                Ok(())
            });
        }
        let child = c.spawn().map_err(|e| format!("The model couldn't start: {e}"))?;
        self.pid.store(child.id().unwrap_or(0), Ordering::SeqCst);
        let mut s = Server {
            #[cfg(windows)]
            _job: job::Job::around(&child),
            #[cfg(unix)]
            _guard: guard::Guard::over(&child),
            child,
            url: format!("http://127.0.0.1:{port}"),
            key,
            used: Instant::now(),
            _pid: Pid(self.pid.clone()),
        };
        let by = Instant::now() + Duration::from_secs(240);
        loop {
            tokio::time::sleep(Duration::from_millis(250)).await;
            if let Ok(Some(_)) = s.child.try_wait() {
                return Err(if cfg!(target_os = "macos") { "The model couldn't start. Close other programs that take a lot of memory, then try again." } else { "The model couldn't start. Close other programs that use the graphics card, then try again." }.into());
            }
            if self.here.get(format!("{}/health", s.url)).timeout(Duration::from_secs(2)).send().await.is_ok_and(|r| r.status().is_success()) {
                return Ok(s);
            }
            if Instant::now() > by {
                return Err("The model took too long to start.".into());
            }
        }
    }

    /// One question, with the only shape the answer can have.
    pub async fn ask(&self, text: &str, grammar: &str, most: u32) -> Result<String, String> {
        let mut held = self.server.lock().await;
        if !self.ready() {
            return Err("The model isn't there. Get it in Settings, under Mood playlists.".into());
        }
        if held.as_mut().is_some_and(|s| !matches!(s.child.try_wait(), Ok(None))) {
            *held = None;
        }
        if held.is_none() {
            *held = tokio::select! {
                s = self.start() => Some(s?),
                _ = self.cut.notified() => return Err(CALLED_OFF.into()),
            };
        }
        let s = held.as_mut().unwrap();
        let body = json!({
            "messages": [{ "role": "user", "content": text }], "grammar": grammar, "temperature": 0.2, "max_tokens": most,
            "chat_template_kwargs": { "enable_thinking": false }, "cache_prompt": true,
        });
        let answer = self.here.post(format!("{}/v1/chat/completions", s.url)).bearer_auth(&s.key).header("Content-Type", "application/json").body(body.to_string()).send();
        let r = tokio::select! {
            r = answer => r,
            _ = self.cut.notified() => {
                stop(&mut held).await;
                return Err(CALLED_OFF.into());
            }
        };
        s.used = Instant::now();
        let gone = "The model stopped in the middle of an answer. Try again.";
        let r = match r {
            Ok(r) => r.bytes().await.ok().and_then(|b| serde_json::from_slice::<Value>(&b).ok()),
            Err(_) => None,
        };
        match r.as_ref().and_then(|v| v["choices"][0]["message"]["content"].as_str()) {
            Some(t) => Ok(t.to_string()),
            None => {
                stop(&mut held).await;
                Err(gone.into())
            }
        }
    }

    /// Gives the memory back once nobody has asked anything for a while. Says whether it did.
    pub async fn rest(&self) -> bool {
        let Ok(mut s) = self.server.try_lock() else { return false };
        let idle = s.as_ref().is_some_and(|s| s.used.elapsed() > IDLE);
        if idle {
            stop(&mut s).await;
        }
        idle
    }
    /// Gives it back now, even in the middle of a question.
    pub async fn quit(&self) {
        self.cut.notify_waiters();
        stop(&mut *self.server.lock().await).await;
    }
}

async fn stop(s: &mut Option<Server>) {
    if let Some(mut s) = s.take() {
        let _ = s.child.kill().await;
    }
}

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(f).await.map_err(|e| e.to_string())?
}
fn disk(e: std::io::Error) -> String {
    if e.kind() == std::io::ErrorKind::StorageFull { "The disk is full. The model needs 15 GB.".into() } else { format!("Couldn't save the download: {e}") }
}
fn offline(_: reqwest::Error) -> String {
    "The download stopped. Check the internet connection and try again.".into()
}

fn digest(p: &Path) -> Result<String, String> {
    let mut f = std::fs::File::open(p).map_err(disk)?;
    let (mut h, mut b) = (Sha256::new(), vec![0; 1 << 20]);
    loop {
        match f.read(&mut b).map_err(disk)? {
            0 => return Ok(h.finalize().iter().map(|x| format!("{x:02x}")).collect()),
            n => h.update(&b[..n]),
        }
    }
}

/// Unpacks beside where it goes and moves it there whole.
#[cfg(target_os = "macos")]
fn unpack(from: &Path, dir: &Path) -> Result<(), String> {
    let (part, to) = (dir.join("engine.part"), dir.join("engine"));
    let _ = std::fs::remove_dir_all(&part);
    std::fs::create_dir_all(&part).map_err(disk)?;
    // Everything in it is in one folder, named after the version.
    let o = std::process::Command::new("/usr/bin/tar").arg("-xzf").arg(from).arg("-C").arg(&part).args(["--strip-components", "1"]).output().map_err(disk)?;
    if !o.status.success() {
        return Err(format!("Couldn't unpack the download: {}", String::from_utf8_lossy(&o.stderr).trim()));
    }
    let _ = std::fs::remove_dir_all(&to);
    std::fs::rename(&part, &to).map_err(disk)
}
#[cfg(not(target_os = "macos"))]
fn unpack(from: &Path, dir: &Path) -> Result<(), String> {
    let (part, to) = (dir.join("engine.part"), dir.join("engine"));
    let _ = std::fs::remove_dir_all(&part);
    let bad = |e: zip::result::ZipError| format!("Couldn't unpack the download: {e}");
    zip::ZipArchive::new(std::fs::File::open(from).map_err(disk)?).map_err(bad)?.extract(&part).map_err(bad)?;
    let _ = std::fs::remove_dir_all(&to);
    std::fs::rename(&part, &to).map_err(disk)
}

/// Windows ends everything in a job with the program that made it, even if that one crashes, so
/// the model never stays behind in memory.
#[cfg(windows)]
mod job {
    use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
    use windows_sys::Win32::System::JobObjects::{
        AssignProcessToJobObject, CreateJobObjectW, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JobObjectExtendedLimitInformation, SetInformationJobObject,
    };

    pub struct Job(HANDLE);
    // A handle belongs to the process, not to a thread.
    unsafe impl Send for Job {}
    impl Job {
        pub fn around(child: &tokio::process::Child) -> Job {
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                let mut l: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                l.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const l).cast(), size_of_val(&l) as u32);
                if let Some(h) = child.raw_handle() {
                    AssignProcessToJobObject(job, h as HANDLE);
                }
                Job(job)
            }
        }
    }
    impl Drop for Job {
        fn drop(&mut self) {
            unsafe { CloseHandle(self.0) };
        }
    }
}

/// The same elsewhere: a small shell waits for its input to end, which happens when hum does, however
/// that comes about, and then ends the model.
#[cfg(unix)]
mod guard {
    use std::io::Write;
    use std::process::{Child, ChildStdin, Command, Stdio};

    pub struct Guard(Option<(Child, ChildStdin)>);
    impl Guard {
        pub fn over(child: &tokio::process::Child) -> Guard {
            let Some(pid) = child.id() else { return Guard(None) };
            let c = Command::new("/bin/sh").args(["-c", "read -r _ || kill -9 \"$0\"", &pid.to_string()]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
            Guard(c.ok().and_then(|mut c| c.stdin.take().map(|i| (c, i))))
        }
    }
    #[cfg(test)]
    impl Guard {
        pub fn take(mut self) -> (Child, ChildStdin) {
            self.0.take().unwrap()
        }
    }
    impl Drop for Guard {
        /// hum ends the model itself, so its number may belong to something else by now.
        fn drop(&mut self) {
            if let Some((mut c, mut i)) = self.0.take() {
                let _ = i.write_all(b"\n");
                drop(i);
                let _ = c.wait();
            }
        }
    }
}

// ---- What's asked, and what the answers mean ----

/// How an album sounds, each from 0 to 9, and how well the model says it knows it.
#[derive(Clone, Copy, PartialEq, Debug, serde::Serialize, serde::Deserialize)]
pub struct Feel(pub u8, pub u8, pub u8, pub u8);

const SCALES: &str = "energy: 0 still and quiet, 9 intense and driving\nbrightness: 0 bleak and dark, 9 joyful and sunny\nroughness: 0 soft and smooth, 9 harsh and abrasive";

/// A name as one line, without the odd endless one.
pub fn line(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(90).collect()
}

/// `albums` are "Title by Artist (genres)".
pub fn feel_question(albums: &[String]) -> (String, String) {
    let list: String = albums.iter().enumerate().map(|(i, a)| format!("{}. {a}\n", i + 1)).collect();
    let rows = (1..=albums.len()).map(|i| format!("\"{i}: \" n \",\" n \",\" n \",\" n")).collect::<Vec<_>>().join(" \"\\n\" ");
    (
        format!("Rate how each album sounds, from 0 to 9:\n{SCALES}\nknown: 0 you have never heard of it and go by its genre, 9 you know it well\nJudge the sound of that very album, not its genre. Answer with one line per album, as number: energy,brightness,roughness,known.\n\n{list}"),
        format!("root ::= {rows}\nn ::= [0-9]"),
    )
}
pub fn feels(answer: &str, n: usize) -> Option<Vec<Feel>> {
    let l: Vec<Feel> = answer
        .lines()
        .filter_map(|x| {
            let v: Vec<u8> = x.split_once(": ")?.1.split(',').filter_map(|d| d.trim().parse().ok()).collect();
            (v.len() == 4).then(|| Feel(v[0], v[1], v[2], v[3]))
        })
        .collect();
    (l.len() == n).then_some(l)
}

/// Which way a playlist goes.
#[derive(Clone, Copy, PartialEq, Debug, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    Up,
    Down,
    Even,
}
/// What a request comes down to: how it should sound, which way it goes, and its genres.
#[derive(Clone, PartialEq, Debug)]
pub struct Want {
    pub feel: [u8; 3],
    pub way: Way,
    /// Singing and rap get in the way.
    pub quiet: bool,
    /// The request names these genres, so nothing else will do. Otherwise they only suit it best.
    pub only: bool,
    pub genres: Vec<usize>,
}
pub fn want_question(q: &str, need: &str, genres: &[String]) -> (String, String) {
    let list = genres.iter().enumerate().map(|(i, g)| format!("{}. {g}", i + 1)).collect::<Vec<_>>().join("\n");
    let ask = format!(
        "Someone wants a playlist for this: \"{}\"\nWhat it needs: {need}\n\nGenres in their music collection:\n{list}\n\nHow music can sound, from 0 to 9:\n{SCALES}\n\nAnswer with four parts:\nThe energy of its first song and of its last. A party builds, bedtime winds down, most others stay level.\nIts brightness and its roughness.\n\"no voices\" if singing or rap gets in the way, otherwise \"voices fine\".\n\"only\" and the numbers of the genres if the request names a kind of music or an instrument; otherwise \"best\" and the numbers of those that serve the moment best.\n\nWrite it as first,last,brightness,roughness voices genres, like 3,3,6,2 voices fine best 4,12.",
        line(q)
    );
    let g = if genres.is_empty() { "\"best none\"".into() } else { format!("(\"only \" | \"best \") g (\",\" g){{0,6}}\ng ::= {}", numbers(genres.len())) };
    (ask, format!("root ::= n \",\" n \",\" n \",\" n (\" no voices \" | \" voices fine \") w\nn ::= [0-9]\nw ::= {g}"))
}
pub fn want(answer: &str) -> Option<Want> {
    let l: Vec<&str> = answer.split_whitespace().collect();
    let [f, v, _, only, g] = l[..] else { return None };
    let f: Vec<u8> = f.split(',').filter_map(|x| x.parse().ok()).collect();
    let [first, last, bright, rough] = f[..] else { return None };
    let way = match i16::from(last) - i16::from(first) {
        2.. => Way::Up,
        ..=-2 => Way::Down,
        _ => Way::Even,
    };
    Some(Want { feel: [(first + last).div_ceil(2), bright, rough], way, quiet: v == "no", only: only == "only", genres: places(g) })
}

/// What the songs must be like, in the model's own words. Only the model reads the answer: it
/// makes it think of what a moment needs before it judges any song.
pub fn need_question(q: &str) -> (String, String) {
    (
        format!("Someone wants a playlist for this: \"{}\"\n\nIn at most 60 words, say what its songs must be like: how energetic, how loud, how bright, and whether singing or rap gets in the way. End with what would spoil it. Name no songs or artists.", line(q)),
        "root ::= [^\\n<>]{20,600}".into(),
    )
}

/// Songs from outside the library. It can make some up, so each has to be found in Roon after.
pub fn new_question(q: &str, need: &str, n: usize) -> (String, String) {
    (
        format!("Someone wants music for this: \"{}\"\nWhat it needs: {need}\n\nName {n} real songs that suit it, by {n} different artists: half of them known, half off the beaten track. Only songs you are sure exist. One per line, as title | artist.", line(q)),
        format!("root ::= l{{{n}}}\nl ::= [^|\\n]{{1,70}} \" | \" [^|\\n]{{1,50}} \"\\n\""),
    )
}
pub fn new_songs(answer: &str) -> Vec<(String, String)> {
    answer.lines().filter_map(|l| l.split_once(" | ")).map(|(t, a)| (t.trim().to_string(), a.trim().to_string())).filter(|(t, a)| !t.is_empty() && !a.is_empty()).collect()
}

pub fn pick_question(q: &str, albums: &[String], n: usize) -> (String, String) {
    let list: String = albums.iter().enumerate().map(|(i, a)| format!("{}. {a}\n", i + 1)).collect();
    (
        format!("Someone wants music for this: \"{}\"\n\nThese albums are in their collection:\n{list}\nPick the {n} that suit it best, the best one first, each only once. Answer with their numbers.", line(q)),
        format!("root ::= n {}\nn ::= {}", "\",\" n ".repeat(n - 1), numbers(albums.len())),
    )
}
/// How energetic a song is, whether there's a voice on it, and how well it suits.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Fit {
    pub energy: u8,
    pub voice: bool,
    pub fit: u8,
}
/// How well each song suits it. An album's mood says little about a single song on it, and asked
/// for a song's energy first, the model lets far fewer in that don't belong.
pub fn fit_question(q: &str, need: &str, songs: &[String]) -> (String, String) {
    let list: String = songs.iter().enumerate().map(|(i, s)| format!("{}. {s}\n", i + 1)).collect();
    let rows = (1..=songs.len()).map(|i| format!("\"{i}: \" r")).collect::<Vec<_>>().join(" \"\\n\" ");
    (
        format!("Someone wants music for this: \"{}\"\nWhat it needs: {need}\n\nThese songs could go in:\n{list}\nFor each song give\nenergy: how the song itself sounds, 0 still and quiet, 9 intense and driving.\nvoice: v if someone sings or raps on it, i if it is instrumental.\nfit: 0 to 2 would spoil the playlist, 3 to 5 doesn't really belong, 6 or 7 fits, 8 or 9 is exactly right. A song with the wrong energy doesn't fit, however good or famous it is. Most songs in a collection don't belong.\nAnswer with one line per song, as number: energy,voice,fit.", line(q)),
        format!("root ::= {rows}\nr ::= n \",\" (\"v\" | \"i\") \",\" n\nn ::= [0-9]"),
    )
}
pub fn fits(answer: &str) -> Vec<Fit> {
    let one = |l: &str| {
        let v: Vec<&str> = l.split_once(": ")?.1.trim().split(',').collect();
        let [e, v, f] = v[..] else { return None };
        Some(Fit { energy: e.parse().ok()?, voice: v == "v", fit: f.parse().ok()? })
    };
    answer.lines().filter_map(one).collect()
}

/// The places picked, counted from 0, each once.
pub fn places(answer: &str) -> Vec<usize> {
    let mut l = Vec::new();
    for n in answer.split(',').filter_map(|x| x.trim().parse::<usize>().ok()?.checked_sub(1)) {
        if !l.contains(&n) {
            l.push(n);
        }
    }
    l
}
fn numbers(n: usize) -> String {
    (1..=n).map(|i| format!("\"{i}\"")).collect::<Vec<_>>().join(" | ")
}

/// How far an album is from what's wanted; less is better.
pub fn far(f: Feel, w: &Want, in_genre: bool) -> f64 {
    let d = |a: u8, b: u8| (f64::from(a) - f64::from(b)).abs();
    let genre = if w.genres.is_empty() || in_genre { 0.0 } else if w.only { 5.0 } else { 2.0 };
    // One that's only guessed at comes a little after one that's known.
    d(f.0, w.feel[0]) * 1.2 + d(f.1, w.feel[1]) + d(f.2, w.feel[2]) * 0.8 + genre + f64::from(9 - f.3.min(9)) * 0.15
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_are_read_back() {
        assert_eq!(feels("1: 3,4,1,9\n2: 9,2,8,0", 2), Some(vec![Feel(3, 4, 1, 9), Feel(9, 2, 8, 0)]));
        assert_eq!(feels("1: 3,4,1,9\n2: 9,2", 2), None);
        assert_eq!(want("3,3,5,1 no voices best none"), Some(Want { feel: [3, 5, 1], way: Way::Even, quiet: true, only: false, genres: vec![] }));
        assert_eq!(want("6,9,5,1 voices fine only 2,7"), Some(Want { feel: [8, 5, 1], way: Way::Up, quiet: false, only: true, genres: vec![1, 6] }));
        assert_eq!(want("3,0,5,1 voices fine only 2").unwrap().way, Way::Down);
        assert_eq!(new_songs("Says | Nils Frahm\nnothing\n | x"), [("Says".to_string(), "Nils Frahm".to_string())]);
        assert_eq!(want("3,5"), None);
        assert_eq!(places("4,2,4,0,1"), [3, 1, 0]);
        assert_eq!(fits("1: 8,v,9\n2: 0,i,3"), [Fit { energy: 8, voice: true, fit: 9 }, Fit { energy: 0, voice: false, fit: 3 }]);
    }

    #[test]
    fn what_fits_comes_first() {
        let calm = Want { feel: [2, 4, 1], way: Way::Even, quiet: false, only: false, genres: vec![] };
        assert!(far(Feel(2, 4, 1, 9), &calm, false) < far(Feel(3, 5, 1, 9), &calm, false));
        assert!(far(Feel(2, 4, 1, 9), &calm, false) < far(Feel(2, 4, 1, 1), &calm, false));
        let jazz = Want { only: true, genres: vec![0], ..calm };
        assert!(far(Feel(3, 5, 2, 9), &jazz, true) < far(Feel(2, 4, 1, 9), &jazz, false));
    }

    #[test]
    fn a_damaged_file_is_noticed() {
        let f = std::env::temp_dir().join(format!("hum-sum-{}", std::process::id()));
        std::fs::write(&f, "abc").unwrap();
        assert_eq!(digest(&f).unwrap(), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
        let _ = std::fs::remove_file(f);
    }

    /// If hum is gone, so is the model. If hum ended the model itself, nothing else is touched.
    #[cfg(unix)]
    #[tokio::test]
    async fn the_model_goes_with_hum() {
        let start = || Command::new("sleep").arg("30").kill_on_drop(true).spawn().unwrap();
        let mut c = start();
        let g = guard::Guard::over(&c);
        // As when hum is killed: the pipe closes without a word.
        let (mut shell, pipe) = g.take();
        drop(pipe);
        tokio::time::timeout(Duration::from_secs(5), c.wait()).await.expect("it was left running").unwrap();
        let _ = shell.wait();
        let mut c = start();
        drop(guard::Guard::over(&c));
        tokio::time::sleep(Duration::from_millis(200)).await;
        assert!(matches!(c.try_wait(), Ok(None)));
    }

    /// The real download, on Windows and a Mac: `cargo test --lib the_real_engine -- --ignored`.
    #[tokio::test]
    #[ignore = "fetches 31 MB"]
    async fn the_real_engine() {
        let dir = std::env::temp_dir().join(format!("hum-engine-{}", std::process::id()));
        let m = Mood::new(&dir);
        std::fs::create_dir_all(&m.dir).unwrap();
        let zip = m.dir.join("engine.zip");
        m.fetch(&ENGINE, &zip, 0, 0, &|| {}).await.unwrap();
        unpack(&zip, &m.dir).unwrap();
        let exe = m.dir.join("engine").join(SERVER);
        assert!(exe.is_file());
        if cfg!(any(windows, all(target_os = "macos", target_arch = "aarch64"))) {
            let o = std::process::Command::new(exe).arg("--version").output().unwrap();
            assert!(o.status.success(), "{o:?}");
        }
        let _ = std::fs::remove_dir_all(dir);
    }
}
