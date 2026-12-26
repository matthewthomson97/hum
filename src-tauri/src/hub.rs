//! The heart of the app, with no window in sight: the connection to the Roon Server, what's
//! playing, the library, and the one `call` the screens use. `lib.rs` puts it in a Tauri app;
//! `examples/bridge.rs` serves it to a browser for development and tests.

use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Map, Value, json};
use tokio::sync::Notify;

use crate::art::Art;
use crate::lineup::{self, Change, Fail, Order, Song};
use crate::browse::{Act, Browser, Item, Page, Ref, Step};
use crate::log::{Log, SLOW, secs};
use crate::moo::{Conn, NO_ANSWER, OFFLINE};
use crate::mood::{Mood, Stage};
use crate::past::Past;
use crate::usage::{self, Meter};
use crate::outside::Outside;
use crate::tidal::{Coming, Tidal, To, Wish};
use crate::{lyrics, quality, sood, store};

mod moods;
mod onward;
mod together;
mod twice;
mod unplayable;

const TRANSPORT: &str = "com.roonlabs.transport:2";
/// No list is this long; it only keeps a broken answer from going on for ever.
const ALL: u64 = 1_000_000;
/// How much of a page is read before it's shown. The rest follows.
const FIRST: u64 = 1000;
const QUEUE_MAX: u64 = 500;
/// Years of listening: about seven at 40 songs a day.
const HISTORY_MAX: usize = 100_000;
const SKIPS_MAX: usize = 20_000;
/// Playing a sorted or filtered list means adding its songs one by one; past this it takes too long.
const MANY_MAX: usize = 500;
/// How long songs may take to show up in Roon's queue after it said yes.
const SHOWS_UP: Duration = Duration::from_secs(6);

#[derive(Default, Serialize, Deserialize)]
struct Saved {
    #[serde(default)]
    tokens: HashMap<String, String>,
    /// Where the server was last time, tried before searching the network.
    #[serde(default)]
    last: Option<(String, u16)>,
    #[serde(default)]
    settings: Map<String, Value>,
}

#[derive(Clone, Serialize, Deserialize)]
struct Play {
    t: String,
    a: String,
    al: String,
    #[serde(default)]
    k: Option<String>,
    z: String,
    /// Seconds since 1970.
    at: u64,
    /// How many seconds of it were heard. Plays from before 0.3 don't have it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    s: Option<u64>,
    /// What Roon was playing it from, such as "FLAC 96kHz 24bit 2ch", while stream quality is on.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    q: Option<String>,
    /// Whether Roon found MQA in it. Plays from before 0.8, or without stream quality, don't say.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    m: Option<bool>,
    /// How long the song is, in seconds. Only there once it's known how it ended: at its end, or
    /// because another one was put on. Plays from before 0.6 don't have it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    d: Option<u64>,
    /// How far into the song hum was when it noted this, if that's further than usual: it was
    /// opened, or went on after a pause, halfway through. See `twice.rs`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    p: Option<u64>,
}

/// The song a room is on, and how much of it has been heard so far.
struct Hearing {
    song: String,
    pos: f64,
    seen: std::time::Instant,
    heard: f64,
    /// When it was written down as played, once it was.
    logged: Option<u64>,
    /// The play as it would be written down.
    play: Play,
    len: f64,
    /// Where it was when hum first saw it, and when that was.
    from: f64,
    since: std::time::Instant,
    /// It has really been heard, for a few seconds.
    told: bool,
}
impl Hearing {
    /// Adds what was heard since the last look. A jump ahead isn't listening, so no more counts
    /// than the time that went by.
    fn look(&mut self, pos: f64, now: std::time::Instant) {
        let (on, by) = (pos - self.pos, now.duration_since(self.seen).as_secs_f64());
        if on > 0.0 {
            self.heard += on.min(by + 1.0);
        }
        (self.pos, self.seen) = (pos, now);
    }
    /// How much has to be heard before it counts as played.
    fn enough(&self) -> f64 {
        (self.len / 2.0).min(30.0)
    }
    /// Whether it counts by now. Where the song is doesn't matter: a jump ahead, or a room that was
    /// already halfway when hum first saw it, isn't listening.
    fn counts(&self) -> bool {
        self.heard >= self.enough()
    }
    /// Another song came on, or nothing did. Halfway through and then silence can be anything, so
    /// that isn't held against the song.
    fn over(mut self, next: bool) -> Self {
        if (next && self.from < 10.0) || self.heard >= self.len * 0.9 {
            self.play.d = Some(self.len.round() as u64);
        }
        self.play.s = Some(self.heard.round() as u64);
        self
    }
    /// Passed over for another before it counted as played. Clicking on quickly through a few songs
    /// says nothing about those in between, and one that ran to its end after a jump wasn't passed over.
    fn skipped(&self) -> bool {
        self.logged.is_none() && self.play.d.is_some() && self.heard >= 2.0 && self.pos < self.len - 5.0
    }
}

/// A paused song was moved to another place. Roon doesn't promise to act on that before it plays
/// again, so this keeps showing the new place, and asks once more if the music starts at the old one.
struct Placed {
    song: String,
    was: f64,
    to: f64,
    /// Asked again: how long the old place may still come by.
    asked: Option<std::time::Instant>,
}
#[derive(Debug, PartialEq)]
enum Place {
    /// Roon agrees, or it's another song by now.
    Done,
    /// Still the old place: show the new one instead.
    Show,
    /// It's playing from the old place.
    Ask,
}
impl Placed {
    fn look(&self, z: &Value, now: std::time::Instant) -> Place {
        let pos = z["now_playing"]["seek_position"].as_f64().unwrap_or(0.0);
        let old = (pos - self.was).abs() < 4.0 && (pos - self.was).abs() < (pos - self.to).abs();
        match (old && song_of(z) == self.song, z["state"] == "playing", self.asked) {
            (false, ..) => Place::Done,
            (true, false, _) => Place::Show,
            (true, true, None) => Place::Ask,
            (true, true, Some(t)) if now.duration_since(t) < Duration::from_secs(2) => Place::Show,
            _ => Place::Done,
        }
    }
}

fn seek_body(zone: &str, to: f64) -> Value {
    json!({ "zone_or_output_id": zone, "how": "absolute", "seconds": to as i64 })
}

/// Checks what Roon just said about a room against where its song was put. Gives the place to ask
/// for again, if that's needed.
fn put_right(st: &mut State, id: &str) -> Option<(String, f64)> {
    let now = std::time::Instant::now();
    let z = st.zones.iter_mut().find(|z| z["zone_id"] == id)?;
    let p = st.placed.get_mut(id)?;
    let (what, to) = (p.look(z, now), p.to);
    if what == Place::Done {
        st.placed.remove(id);
        return None;
    }
    z["now_playing"]["seek_position"] = json!(to);
    if what == Place::Show {
        return None;
    }
    p.asked = Some(now);
    Some((id.to_string(), to))
}

fn song_of(z: &Value) -> String {
    z["now_playing"]["three_line"].to_string()
}

/// Which genres each album is in, as numbers into `names`.
#[derive(Default, Clone, Serialize, Deserialize)]
struct Genres {
    at: u64,
    names: Vec<String>,
    /// The larger genre each one is part of.
    #[serde(default)]
    up: Vec<Option<u16>>,
    of: HashMap<String, Vec<u16>>,
    /// Has the tiny ones too, which hum left out up to 0.6.
    #[serde(default)]
    whole: bool,
}

impl Genres {
    /// Smaller genres with an album or two. They're no use for finding things, and there are a lot of those.
    fn tiny(&self) -> HashSet<u16> {
        let mut n = vec![0; self.names.len()];
        self.of.values().flatten().for_each(|g| n[*g as usize] += 1);
        (0..n.len()).filter(|i| n[*i] < 3 && self.up.get(*i).is_some_and(Option::is_some)).map(|i| i as u16).collect()
    }
}

/// One kind of thing in the library, as last read from the server.
#[derive(Default, Clone, Serialize, Deserialize)]
struct Index {
    items: Vec<Item>,
    total: u64,
    at: u64,
}

#[derive(Default)]
struct State {
    status: &'static str,
    note: Option<String>,
    core: Option<Value>,
    host: Option<(String, u16)>,
    zones: Vec<Value>,
    queue_zone: Option<String>,
    queue: Vec<Value>,
    quality: Value,
    waves: quality::Waves,
    quality_note: Option<String>,
    hearing: HashMap<String, Hearing>,
    placed: HashMap<String, Placed>,
    /// The room, and when; no time means at the end of the song.
    sleep: Option<(String, Option<u64>)>,
}

/// What the connection to TIDAL is up to.
#[derive(Default)]
struct TidalNow {
    waiting: bool,
    /// What's being read, and how many so far.
    reading: Option<(String, usize)>,
    error: Option<String>,
}

pub type Emit = Box<dyn Fn(&str, Value) + Send + Sync>;

pub struct Hub {
    dir: PathBuf,
    emit: Emit,
    pub log: Arc<Log>,
    pub art: Art,
    browser: Browser,
    state: Mutex<State>,
    saved: Mutex<Saved>,
    history: Mutex<Vec<Play>>,
    /// The songs that can't be played, as far as is known.
    marks: Mutex<unplayable::Marks>,
    /// The song last put on by itself, and in which room.
    began: Mutex<Option<(String, unplayable::Tune)>>,
    /// Songs that were passed over before they counted as played.
    skips: Mutex<Vec<Play>>,
    index: Mutex<HashMap<String, Index>>,
    /// When each album was first seen in the library, for "Recently added".
    seen: Mutex<HashMap<String, u64>>,
    genres: Mutex<Genres>,
    outside: Outside,
    tidal: Tidal,
    /// The covers that stand in for a playlist's own, by its name, as "one+two+three+four".
    collages: Mutex<HashMap<String, String>>,
    tidal_now: Mutex<TidalNow>,
    /// The sign-in that's waiting for the browser, to call off.
    tidal_wait: Mutex<Option<tokio::task::AbortHandle>>,
    wants_tidal: Notify,
    /// What's saved on TIDAL and not in Roon yet, by kind: "tracks" and "albums".
    coming: Mutex<HashMap<&'static str, Vec<Coming>>>,
    wants_coming: Notify,
    /// When hum last looked for new music without being asked.
    looked: AtomicU64,
    mood: Mood,
    moods: Mutex<moods::Moods>,
    wants_mood: Notify,
    meter: Meter,
    /// What hum took and did over the last day.
    pub past: Arc<Past>,
    busy: Mutex<HashSet<String>>,
    conn: Mutex<Option<Arc<Conn>>>,
    /// The address or the server changed: drop what we have and connect again.
    again: Notify,
    follow: Notify,
    wants_quality: Notify,
    /// One question about lyrics at a time.
    lyrics: tokio::sync::Mutex<()>,
    /// To whoever changes the queue, while it's connected.
    lineup: Mutex<Option<tokio::sync::mpsc::UnboundedSender<Order>>>,
    /// What each room was last noted as doing.
    rooms: Mutex<HashMap<String, (String, String)>>,
    job: AtomicU64,
    /// Held by whoever is adding songs, so that a second lot waits for the first.
    adding: tokio::sync::Mutex<()>,
    /// The same for one thing at a time, which needn't wait for a long lot.
    adding_one: tokio::sync::Mutex<()>,
    /// The lists that play on from a song, one a room at most.
    onward: Mutex<Vec<onward::Onward>>,
    watching: AtomicU64,
    sleeping: AtomicU64,
    /// hum on the other computer.
    together: together::Together,
}

/// Where Roon's own apps connect. The pretend server, on `port`, has it two further on: HUM_FAKE=1.
fn own_port(port: u16) -> u16 {
    if std::env::var_os("HUM_FAKE").is_some() { port + 2 } else { quality::PORT }
}

pub(crate) fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn arg<T: DeserializeOwned>(a: &Value, k: &str) -> Result<T, String> {
    T::deserialize(&a[k]).map_err(|e| format!("{k}: {e}"))
}

fn root(kind: &str) -> Result<Ref, String> {
    let of = |h: &str| Ref { h: h.into(), input: None, path: vec![] };
    Ok(match kind {
        "albums" | "artists" | "playlists" | "genres" | "composers" => of(kind),
        "radio" => of("internet_radio"),
        "tracks" => Ref {
            path: ["Library", "Tracks"].iter().map(|t| Step { i: None, t: t.to_string(), s: None }).collect(),
            ..of("browse")
        },
        _ => return Err(format!("unknown list: {kind}")),
    })
}

/// The number in "12 Artists, 34 Albums".
fn albums_in(s: Option<&str>) -> Option<u64> {
    let s = s?.to_lowercase();
    let before = s[..s.find("album")?].trim_end();
    let digits: String = before.rsplit(|c: char| !c.is_ascii_digit() && c != ',').next()?.chars().filter(char::is_ascii_digit).collect();
    digits.parse().ok()
}

/// Whether `name` is one of the artists on a line like "A, B & C".
fn credited(line: &str, name: &str) -> bool {
    let same = |x: &str| x.trim().to_lowercase() == name.trim().to_lowercase();
    same(line) || line.split(", ").flat_map(|x| x.split(" / ")).any(|x| same(x) || x.split(" & ").any(same))
}

fn album_key(t: &str, s: Option<&str>) -> String {
    format!("{t}\u{1}{}", s.unwrap_or(""))
}

/// The first four covers in a list. Empty for none.
fn four(items: &[Item]) -> String {
    let mut out: Vec<&str> = Vec::new();
    for k in items.iter().filter_map(|i| i.k.as_deref()) {
        if out.len() < 4 && !out.contains(&k) {
            out.push(k);
        }
    }
    out.join("+")
}

/// Whether the line under something says how many albums: then it's an artist.
fn counted(i: &Item) -> bool {
    i.s.as_deref().and_then(|s| s.split_once(' ')).is_some_and(|(n, w)| n.bytes().all(|b| b.is_ascii_digit() || b == b',') && matches!(w, "Album" | "Albums"))
}

impl Hub {
    pub fn new(dir: PathBuf, emit: Emit) -> Arc<Hub> {
        let _ = std::fs::create_dir_all(&dir);
        Arc::new(Hub {
            emit,
            log: Arc::new(Log::new(&dir)),
            art: Art::new(&dir),
            browser: Browser::default(),
            state: Mutex::new(State { status: "searching", quality: json!({}), ..State::default() }),
            saved: Mutex::new(store::read(&dir.join("state.json"))),
            marks: Mutex::new(store::read(&dir.join("unplayable.json"))),
            began: Mutex::default(),
            history: Mutex::new(store::read(&dir.join("history.json"))),
            skips: Mutex::new(store::read(&dir.join("skips.json"))),
            index: Mutex::new(store::read(&dir.join("library.json"))),
            seen: Mutex::new(store::read(&dir.join("seen.json"))),
            genres: Mutex::new(store::read(&dir.join("genres.json"))),
            outside: Outside::new(&dir),
            tidal: Tidal::new(&dir),
            collages: Mutex::new(store::read(&dir.join("collages.json"))),
            tidal_now: Mutex::default(),
            tidal_wait: Mutex::default(),
            mood: Mood::new(&dir),
            moods: Mutex::new(moods::Moods::read(&dir)),
            wants_mood: Notify::new(),
            meter: Meter::new(10),
            past: Past::new(&dir),
            wants_tidal: Notify::new(),
            coming: Mutex::default(),
            wants_coming: Notify::new(),
            looked: AtomicU64::new(0),
            busy: Mutex::default(),
            conn: Mutex::default(),
            again: Notify::new(),
            follow: Notify::new(),
            wants_quality: Notify::new(),
            lyrics: Default::default(),
            lineup: Mutex::default(),
            rooms: Mutex::default(),
            job: AtomicU64::new(0),
            adding: Default::default(),
            adding_one: Default::default(),
            onward: Mutex::new(Hub::onward_read(&dir)),
            watching: AtomicU64::new(0),
            sleeping: AtomicU64::new(0),
            together: together::Together::new(&dir),
            dir,
        })
    }

    fn tell(&self, name: &str, v: Value) {
        (self.emit)(name, v)
    }

    /// For the log. The server's name would be the one thing in it that says where it is.
    fn note(&self, what: &str) {
        let host = self.setting("host");
        let host = host.as_str().map(|h| h.trim().split(':').next().unwrap_or("")).filter(|h| h.len() > 2);
        self.log.note(&host.map_or(what.into(), |h| what.replace(h, "<address>")));
    }

    fn save(&self) {
        store::write(&self.dir.join("state.json"), &*self.saved.lock().unwrap());
    }

    pub fn setting(&self, k: &str) -> Value {
        self.saved.lock().unwrap().settings.get(k).cloned().unwrap_or(Value::Null)
    }

    pub fn http(&self) -> Option<String> {
        self.state.lock().unwrap().host.as_ref().map(|(h, p)| format!("http://{h}:{p}"))
    }

    fn conn(&self) -> Result<Arc<Conn>, String> {
        self.conn.lock().unwrap().clone().filter(|c| !c.is_closed()).ok_or(OFFLINE.into())
    }

    fn status(&self, s: &'static str, note: Option<String>) {
        self.note(&format!("Connection: {s}{}", note.as_ref().map_or(String::new(), |n| format!(". {n}"))));
        {
            let mut st = self.state.lock().unwrap();
            st.status = s;
            st.note = note;
        }
        self.tell("status", self.status_value());
    }

    fn status_value(&self) -> Value {
        let st = self.state.lock().unwrap();
        json!({ "status": st.status, "note": st.note, "core": st.core, "host": st.host.as_ref().map(|h| format!("{}:{}", h.0, h.1)) })
    }

    // ---- What hum takes ----

    /// Looks every few seconds at what hum takes. Shares are over the time since the look before, so
    /// nothing goes missing in between, and with no window to see it's enough to look now and then.
    async fn past_loop(self: Arc<Self>) {
        let meter = Arc::new(Meter::new(120));
        let mut saved = now();
        loop {
            tokio::time::sleep(Duration::from_secs(if self.past.is("hidden") { 30 } else { 5 })).await;
            self.past.set("playing", self.state.lock().unwrap().zones.iter().any(|z| z["state"] == "playing"));
            self.past.set("library", !self.busy.lock().unwrap().is_empty());
            self.past.set("rating", self.moods.lock().unwrap().rating);
            self.past.set("model", matches!(self.mood.stage(), Stage::Getting(_) | Stage::Checking));
            let (hub, meter) = (self.clone(), meter.clone());
            let look = move || {
                let t = std::time::Instant::now();
                let l = meter.read(&[usage::own(), hub.mood.pid().into_iter().collect()]);
                hub.past.add(now(), &l, t.elapsed().as_secs_f64() * 1000.0);
            };
            let _ = tokio::task::spawn_blocking(look).await;
            if now() - saved > 900 {
                saved = now();
                self.past.save();
            }
        }
    }

    // ---- The connection ----

    /// Runs for as long as the app does.
    pub async fn run(self: Arc<Self>) {
        tokio::spawn(self.clone().quality_loop());
        tokio::spawn(self.clone().mood_loop());
        tokio::spawn(self.clone().tidal_loop());
        tokio::spawn(self.clone().coming_loop());
        let me = self.clone();
        tokio::spawn(async move {
            let mut hold = me.tidal.hold.subscribe();
            while hold.changed().await.is_ok() {
                me.tell("tidal", me.tidal_value());
            }
        });
        tokio::spawn(self.clone().past_loop());
        tokio::spawn(self.clone().together_loop());
        self.note(&format!("hum started on {}", std::env::consts::OS));
        let mut fails = 0u32;
        loop {
            let started = std::time::Instant::now();
            let r = tokio::select! {
                r = self.session() => r,
                _ = self.again.notified() => { fails = 0; Ok(()) }
            };
            if let Some(c) = self.conn.lock().unwrap().take() {
                c.close();
            }
            {
                let mut st = self.state.lock().unwrap();
                st.zones.clear();
                st.queue.clear();
                st.quality = json!({});
                st.host = None;
            }
            self.tell("zones", json!([]));
            self.tell("queue", json!({ "zone": null, "items": [] }));
            match r {
                Ok(()) => fails = 0,
                Err(e) => {
                    fails = if started.elapsed() > Duration::from_secs(60) { 0 } else { fails + 1 };
                    self.status("searching", Some(e));
                    let wait = Duration::from_secs(2u64.pow(fails.min(4)).min(15));
                    tokio::select! { _ = tokio::time::sleep(wait) => {}, _ = self.again.notified() => { fails = 0 } }
                }
            }
        }
    }

    async fn target(&self) -> Result<(String, u16), String> {
        if let Some(h) = self.setting("host").as_str().map(str::trim).filter(|h| !h.is_empty()) {
            let (h, p) = match h.rsplit_once(':') {
                Some((a, p)) => (a, p.parse().map_err(|_| format!("\u{201c}{h}\u{201d} isn't an address."))?),
                None => (h, 9330),
            };
            return Ok((h.to_string(), p));
        }
        let found = sood::find(Duration::from_secs(3)).await;
        let last = self.saved.lock().unwrap().last.clone();
        // With more than one server, stay with the one used last.
        if let Some(l) = &last
            && found.iter().any(|f| f.host == l.0 && f.port == l.1)
        {
            return Ok(l.clone());
        }
        if let Some(f) = found.first() {
            return Ok((f.host.clone(), f.port));
        }
        // Some networks block the search but not the connection.
        last.ok_or("No Roon Server answered on this network.".into())
    }

    async fn session(self: &Arc<Self>) -> Result<(), String> {
        let (host, port) = self.target().await?;
        let conn = Conn::open(&host, port, self.log.clone()).await.map_err(|e| format!("Couldn't connect to {host}:{port} ({e})."))?;
        let info = conn.ask("com.roonlabs.registry:1/info", None, Some(Duration::from_secs(10))).await?.body;
        let id = info["core_id"].as_str().ok_or("That isn't a Roon Server.")?.to_string();
        let core = json!({ "id": id, "name": info["display_name"], "version": info["display_version"] });
        {
            let mut st = self.state.lock().unwrap();
            st.core = Some(core);
            st.host = Some((host.clone(), port));
        }
        let mut reg = json!({
            "extension_id": "com.matt.hum",
            "display_name": "Hum",
            "display_version": env!("CARGO_PKG_VERSION"),
            "publisher": "Matt",
            "email": "none@example.com",
            "required_services": ["com.roonlabs.browse:1", TRANSPORT, "com.roonlabs.image:1"],
            "optional_services": [],
            "provided_services": ["com.roonlabs.ping:1"],
        });
        let token = self.saved.lock().unwrap().tokens.get(&id).cloned();
        if let Some(t) = &token {
            reg["token"] = json!(t);
        }
        // Until Hum is enabled in Roon's settings, there's simply no answer.
        self.status(if token.is_some() { "connecting" } else { "approve" }, None);
        let ask = conn.ask("com.roonlabs.registry:1/register", Some(reg), None);
        tokio::pin!(ask);
        let r = match tokio::time::timeout(Duration::from_secs(4), &mut ask).await {
            Ok(r) => r?,
            Err(_) => {
                self.status("approve", None);
                ask.await?
            }
        };
        if r.name != "Registered" {
            return Err(format!("Roon didn't accept hum ({}).", r.name));
        }
        {
            let mut s = self.saved.lock().unwrap();
            if let Some(t) = r.body["token"].as_str() {
                s.tokens.insert(id, t.to_string());
            }
            s.last = Some((host, port));
        }
        self.save();
        *self.conn.lock().unwrap() = Some(conn.clone());
        self.status("connected", None);
        self.wants_quality.notify_one();
        self.onward_again(&conn);

        let (_, mut zones) = conn.subscribe(&format!("{TRANSPORT}/subscribe_zones"), json!({ "subscription_key": 0 }))?;
        let me = self.clone();
        let c = conn.clone();
        let queue = tokio::spawn(async move { me.queue_loop(&c).await });
        let me = self.clone();
        let index = tokio::spawn(async move {
            for k in ["albums", "playlists", "artists", "genres", "radio"] {
                let _ = me.refresh(k).await;
            }
            me.collages().await;
            let old = {
                let g = me.genres.lock().unwrap();
                g.at + 24 * 60 * 60 < now() || g.up.len() != g.names.len() || !g.whole
            };
            if old {
                let _ = me.read_genres().await;
            }
            me.wants_mood.notify_one();
        });
        while let Some(m) = zones.recv().await {
            self.zones_changed(&m.name, &m.body);
        }
        queue.abort();
        index.abort();
        self.busy.lock().unwrap().clear();
        Err("Lost the connection to Roon.".into())
    }

    // ---- Zones ----

    fn zones_changed(&self, name: &str, b: &Value) {
        let list = |k: &str| b[k].as_array().cloned().unwrap_or_default();
        let mut seeks = Vec::new();
        let mut shape = false;
        let mut again = Vec::new();
        {
            let mut st = self.state.lock().unwrap();
            if name == "Subscribed" {
                st.zones = list("zones");
                shape = true;
            }
            for id in list("zones_removed") {
                st.zones.retain(|z| z["zone_id"] != id);
                shape = true;
            }
            for z in list("zones_added").into_iter().chain(list("zones_changed")) {
                match st.zones.iter_mut().find(|o| o["zone_id"] == z["zone_id"]) {
                    Some(o) => *o = z,
                    None => st.zones.push(z),
                }
                shape = true;
            }
            // Only what Roon has just said: the rest may be showing a place it hasn't agreed to yet.
            for z in ["zones", "zones_added", "zones_changed"].into_iter().flat_map(list) {
                if let Some(id) = z["zone_id"].as_str() {
                    again.extend(put_right(&mut st, id));
                }
            }
            for mut s in list("zones_seek_changed") {
                if let Some(z) = st.zones.iter_mut().find(|z| z["zone_id"] == s["zone_id"]) {
                    z["queue_time_remaining"] = s["queue_time_remaining"].clone();
                    if z["now_playing"].is_object() {
                        z["now_playing"]["seek_position"] = s["seek_position"].clone();
                    }
                } else {
                    continue;
                }
                let id = s["zone_id"].as_str().unwrap_or("").to_string();
                again.extend(put_right(&mut st, &id));
                if let Some(z) = st.zones.iter().find(|z| z["zone_id"] == id.as_str() && z["now_playing"].is_object()) {
                    s["seek_position"] = z["now_playing"]["seek_position"].clone();
                }
                seeks.push(s);
            }
        }
        for (zone, to) in again {
            if let Ok(c) = self.conn() {
                tokio::spawn(async move { drop(c.call(&format!("{TRANSPORT}/seek"), seek_body(&zone, to)).await) });
            }
        }
        if shape {
            self.note_rooms();
            // Let go of the lock first: the tray and media keys ask for the zone as soon as they're told.
            let (zones, waves) = {
                let mut guard = self.state.lock().unwrap();
                let st = &mut *guard;
                let new = st.waves.plays(&st.zones, std::time::Instant::now());
                (st.zones.clone(), new.then(|| st.waves.value()))
            };
            let zones = json!(self.dressed(zones));
            // Before the song, so that it doesn't start out with the last one's wave.
            if let Some(waves) = waves {
                self.tell("waves", waves);
            }
            self.tell("zones", zones);
            self.wants_quality.notify_one();
        }
        if !seeks.is_empty() {
            self.tell("seek", json!(seeks));
        }
        self.log_plays();
    }

    /// Notes which rooms started, stopped or moved on, without saying what they play.
    fn note_rooms(&self) {
        let zones = self.state.lock().unwrap().zones.clone();
        let mut was = self.rooms.lock().unwrap();
        for z in &zones {
            let id = z["zone_id"].as_str().unwrap_or("");
            let now = (z["state"].as_str().unwrap_or("").to_string(), song_of(z));
            let old = was.insert(id.to_string(), now.clone());
            if old.as_ref() != Some(&now) && (old.is_some() || now.0 != "stopped") {
                let new = if old.is_some_and(|o| o.1 != now.1) { ", another song" } else { "" };
                self.note(&format!("Room {}: {}{new}, {} in the queue", room(id), now.0, z["queue_items_remaining"]));
            }
        }
    }

    /// A song counts as played after 30 seconds, or half of a shorter one. How much of it was
    /// heard is known once the room moves on.
    fn log_plays(&self) {
        let (mut add, mut done, mut plays) = (Vec::new(), Vec::new(), Vec::new());
        {
            let t = std::time::Instant::now();
            let mut guard = self.state.lock().unwrap();
            let st = &mut *guard;
            let gone: Vec<String> = st.hearing.keys().filter(|id| !st.zones.iter().any(|z| z["zone_id"] == ***id)).cloned().collect();
            done.extend(gone.iter().filter_map(|id| st.hearing.remove(id)).map(|h| h.over(false)));
            for z in &st.zones {
                let n = &z["now_playing"];
                let line = |k: &str| crate::browse::clean(n["three_line"][k].as_str().unwrap_or(""));
                let id = z["zone_id"].as_str().unwrap_or("").to_string();
                let (title, a, al) = (line("line1"), line("line2"), line("line3"));
                let pos = n["seek_position"].as_f64().unwrap_or(0.0);
                // Radio has no length; its titles come and go, so it's left out.
                let Some(len) = n["length"].as_f64().filter(|l| *l > 0.0) else {
                    done.extend(st.hearing.remove(&id).map(|h| h.over(false)));
                    continue;
                };
                let song = album_key(&title, Some(&format!("{a}\u{1}{al}")));
                // From the top again is another play.
                if st.hearing.get(&id).is_some_and(|h| h.song != song || (pos < 5.0 && h.pos > pos && h.logged.is_some())) {
                    done.extend(st.hearing.remove(&id).map(|h| {
                        let next = h.song != song;
                        h.over(next)
                    }));
                }
                if z["state"] != "playing" {
                    if let Some(h) = st.hearing.get_mut(&id) {
                        h.look(pos, t);
                    }
                    continue;
                }
                let h = st.hearing.entry(id).or_insert_with(|| {
                    let k = n["image_key"].as_str().map(str::to_string);
                    let play = Play { t: title, a, al, k, z: z["display_name"].as_str().unwrap_or("").into(), at: now(), s: None, q: None, m: None, d: None, p: None };
                    Hearing { song, pos, seen: t, heard: 0.0, logged: None, play, len, from: pos, since: t, told: false }
                });
                h.look(pos, t);
                if !h.told && h.heard >= 3.0 {
                    h.told = true;
                    plays.push((unplayable::Tune::new(&h.play.t, &h.play.a), h.since));
                }
                if h.logged.is_none() && h.counts() {
                    let enough = h.enough();
                    let at = now();
                    h.logged = Some(at);
                    let source = z["outputs"].as_array().into_iter().flatten().find_map(|o| {
                        let path = &st.quality[o["display_name"].as_str()?];
                        let format = path["steps"].as_array()?.iter().find(|s| s["kind"] == "Source")?["details"]["Format"].as_str()?;
                        Some((format.to_string(), path["mqa"] == true))
                    });
                    let (q, m) = source.unzip();
                    add.push(Play { q, m, at, p: (pos > enough + 10.0).then_some(pos as u64), s: Some(h.heard.round() as u64), ..h.play.clone() });
                }
            }
        }
        for (t, since) in plays {
            self.heard_song(&t, since);
        }
        let skips: Vec<Play> = done.iter().filter(|h| h.skipped()).map(|h| h.play.clone()).collect();
        if !skips.is_empty() {
            let mut l = self.skips.lock().unwrap();
            l.extend(skips);
            let extra = l.len().saturating_sub(SKIPS_MAX);
            l.drain(..extra);
            self.dropped(together::SKIPS, extra);
            store::write(&self.dir.join("skips.json"), &*l);
            drop(l);
            self.noted(together::SKIPS);
        }
        done.retain(|h| h.logged.is_some());
        if add.is_empty() && done.is_empty() {
            return;
        }
        let mut h = self.history.lock().unwrap();
        for d in done {
            let same = |p: &&mut Play| Some(p.at) == d.logged && album_key(&p.t, Some(&format!("{}\u{1}{}", p.a, p.al))) == d.song;
            if let Some(p) = h.iter_mut().rev().take(200).find(same) {
                (p.s, p.d) = (d.play.s, d.play.d);
            }
        }
        h.extend(add);
        let extra = h.len().saturating_sub(HISTORY_MAX);
        h.drain(..extra);
        self.dropped(together::HISTORY, extra);
        store::write(&self.dir.join("history.json"), &*h);
        drop(h);
        self.noted(together::HISTORY);
        self.tell("history", Value::Null);
    }

    fn zone(&self, id: &str) -> Option<Value> {
        self.state.lock().unwrap().zones.iter().find(|z| z["zone_id"] == id).cloned()
    }

    // ---- The queue of the zone on screen ----

    async fn queue_loop(&self, conn: &Conn) {
        let mut key = 100u64;
        loop {
            let Some(zone) = self.state.lock().unwrap().queue_zone.clone() else {
                self.follow.notified().await;
                continue;
            };
            key += 1;
            let body = json!({ "zone_or_output_id": zone, "max_item_count": QUEUE_MAX, "subscription_key": key });
            let Ok((id, mut rx)) = conn.subscribe(&format!("{TRANSPORT}/subscribe_queue"), body) else { return };
            loop {
                tokio::select! {
                    m = rx.recv() => {
                        let Some(m) = m else { return };
                        let items = {
                            let mut st = self.state.lock().unwrap();
                            if m.name == "Subscribed" {
                                st.queue = m.body["items"].as_array().cloned().unwrap_or_default();
                            } else {
                                apply_queue(&mut st.queue, &m.body);
                            }
                            st.queue.clone()
                        };
                        self.tell("queue", json!({ "zone": zone, "items": self.dressed(items) }));
                        if m.verb == "COMPLETE" {
                            self.follow.notified().await;
                            break;
                        }
                    }
                    _ = self.follow.notified() => break,
                }
            }
            conn.forget(id);
            let _ = conn.ask(&format!("{TRANSPORT}/unsubscribe_queue"), Some(json!({ "subscription_key": key })), Some(Duration::from_secs(3))).await;
            if conn.is_closed() {
                return;
            }
        }
    }

    // ---- The library ----

    async fn refresh(&self, kind: &str) -> Result<(), String> {
        let at = root(kind)?;
        if !self.busy.lock().unwrap().insert(kind.to_string()) {
            return Ok(());
        }
        let r = async {
            let conn = self.conn()?;
            // Each kind walks in a session of its own, so nothing waits behind a long list.
            let page = self
                .browser
                .open(&conn, &format!("hum-list-{kind}"), at, (0, ALL), |n, total| {
                    self.tell("indexing", json!({ "kind": kind, "done": n, "total": total }));
                })
                .await?;
            let fresh = Index { total: page.total, at: now(), items: page.items };
            if kind == "albums" {
                self.note_new(&fresh.items);
            }
            let mut ix = self.index.lock().unwrap();
            let same = ix.get(kind).is_some_and(|o| o.items == fresh.items);
            ix.insert(kind.to_string(), fresh);
            // Songs can run to many megabytes; they're read again when asked for.
            if !same && kind != "tracks" {
                let keep: HashMap<_, _> = ix.iter().filter(|(k, _)| *k != "tracks").collect();
                store::write(&self.dir.join("library.json"), &keep);
            }
            Ok(())
        }
        .await;
        self.busy.lock().unwrap().remove(kind);
        self.tell("library", json!({ "kind": kind, "error": r.as_ref().err() }));
        if r.is_ok() && matches!(kind, "albums" | "tracks") {
            self.find_coming();
        }
        r
    }

    /// Roon doesn't say when an album was added, so Hum remembers when it first saw each one.
    /// Everything there on the first look counts as old.
    fn note_new(&self, items: &[Item]) {
        let mut seen = self.seen.lock().unwrap();
        let first = seen.is_empty();
        let t = if first { 0 } else { now() };
        let before = seen.len();
        for i in items {
            seen.entry(album_key(&i.t, i.s.as_deref())).or_insert(t);
        }
        if first {
            self.first_look(t.max(now()));
        }
        if seen.len() != before {
            store::write(&self.dir.join("seen.json"), &*seen);
        }
    }

    // ---- Pictures Roon hasn't got ----

    /// Rooms, or songs in the queue, with TIDAL's cover of the album where Roon has none.
    fn dressed(&self, mut l: Vec<Value>) -> Vec<Value> {
        let line = |v: &Value, k: &str| crate::browse::clean(v["three_line"][k].as_str().unwrap_or(""));
        let bare = |v: &Value| v["image_key"].is_null() && !line(v, "line3").is_empty();
        let mut l2: Vec<&mut Value> = l.iter_mut().filter_map(|v| if v.get("zone_id").is_some() { v.get_mut("now_playing") } else { Some(v) }).filter(|v| bare(v)).collect();
        if !l2.is_empty() && self.tidal.on() {
            let about: Vec<_> = l2.iter().map(|v| (line(v, "line3"), line(v, "line2"))).collect();
            let ask: Vec<_> = about.iter().map(|(t, s)| (t.as_str(), Some(s.as_str()))).collect();
            for (v, k) in l2.iter_mut().zip(self.tidal.album_covers(&ask)) {
                v["image_key"] = json!(k);
            }
        }
        l
    }

    /// Plays that Roon had no cover for, with the album's from the library or else TIDAL's.
    fn covered(&self, mut l: Vec<Play>) -> Vec<Play> {
        let bare: HashSet<(String, String)> = l.iter().filter(|p| p.k.is_none() && !p.al.is_empty()).map(|p| (p.al.clone(), p.a.clone())).collect();
        if bare.is_empty() {
            return l;
        }
        let mut here: HashMap<String, Vec<(Vec<String>, String)>> = HashMap::new();
        for a in self.index.lock().unwrap().get("albums").iter().flat_map(|i| &i.items) {
            if let (Some(s), Some(k)) = (&a.s, &a.k) {
                here.entry(crate::tidal::plain(&a.t)).or_default().push((crate::tidal::names(s), k.clone()));
            }
        }
        let own = |(t, a): &(String, String)| {
            let who = crate::tidal::names(a);
            here.get(&crate::tidal::plain(t))?.iter().find(|(n, _)| n.iter().any(|n| who.contains(n))).map(|x| x.1.clone())
        };
        let (mut found, mut left) = (HashMap::new(), vec![]);
        for b in bare {
            match own(&b) {
                Some(k) => drop(found.insert(b, k)),
                None => left.push(b),
            }
        }
        if self.tidal.on() && !left.is_empty() {
            let k = self.tidal.album_covers(&left.iter().map(|(t, a)| (t.as_str(), Some(a.as_str()))).collect::<Vec<_>>());
            found.extend(left.into_iter().zip(k).filter_map(|(b, k)| Some((b, k?))));
        }
        for p in l.iter_mut().filter(|p| p.k.is_none()) {
            p.k = found.get(&(p.al.clone(), p.a.clone())).cloned();
        }
        l
    }

    /// Gives albums and artists without a picture one: TIDAL's, or for an artist else the cover of
    /// one of their albums. Returns which ones only have such a cover.
    fn picture(&self, items: &mut [Item], artists: impl Fn(&Item) -> bool) -> Vec<u64> {
        let on = self.tidal.on();
        let (who, what): (Vec<&mut Item>, Vec<&mut Item>) = items.iter_mut().filter(|i| i.k.is_none() && i.h.as_deref() == Some("list")).partition(|i| artists(i));
        let mut what: Vec<_> = what.into_iter().filter(|i| i.s.is_some()).collect();
        if on && !what.is_empty() {
            let ask: Vec<_> = what.iter().map(|i| (i.t.clone(), i.s.clone())).collect();
            let ask: Vec<_> = ask.iter().map(|(t, s)| (t.as_str(), s.as_deref())).collect();
            what.iter_mut().zip(self.tidal.album_covers(&ask)).for_each(|(i, k)| i.k = k);
        }
        let mut who = who;
        if on && !who.is_empty() {
            let ask: Vec<_> = who.iter().map(|i| i.t.clone()).collect();
            let faces = self.tidal.faces(&ask.iter().map(String::as_str).collect::<Vec<_>>());
            who.iter_mut().zip(faces).for_each(|(i, k)| i.k = k);
        }
        who.retain(|i| i.k.is_none());
        if who.is_empty() {
            return vec![];
        }
        let mut albums = self.index.lock().unwrap().get("albums").map(|l| l.items.clone()).unwrap_or_default();
        if on {
            let bare: Vec<usize> = (0..albums.len()).filter(|n| albums[*n].k.is_none()).collect();
            let covers = self.tidal.album_covers(&bare.iter().map(|n| (albums[*n].t.as_str(), albums[*n].s.as_deref())).collect::<Vec<_>>());
            bare.into_iter().zip(covers).for_each(|(n, k)| albums[n].k = k);
        }
        // An album of their own before one they share.
        let (mut own, mut shared) = (HashMap::new(), HashMap::new());
        for (s, k) in albums.iter().filter_map(|a| Some((a.s.as_deref()?, a.k.as_ref()?))) {
            let mut n = crate::tidal::names(s).into_iter();
            own.entry(n.next().unwrap_or_default()).or_insert(k);
            for n in n {
                shared.entry(n).or_insert(k);
            }
        }
        let mut lent = vec![];
        for i in who {
            let n = crate::tidal::plain(&i.t);
            i.k = own.get(&n).or(shared.get(&n)).map(|k| k.to_string());
            if i.k.is_some() {
                lent.push(i.i);
            }
        }
        lent
    }

    /// The same for a page of Roon's. An artist's line there says how many albums they have.
    fn pictured(&self, mut p: Page) -> Page {
        let kind = |h: &str| p.at.h == h && p.at.path.len() == 1;
        if p.image.is_none() && (kind("albums") || kind("artists")) {
            let mut one = [Item { i: 0, t: p.title.clone(), s: p.subtitle.clone(), k: None, h: Some("list".into()), prompt: None }];
            let artist = kind("artists");
            self.picture(&mut one, |_| artist);
            p.image = one[0].k.take();
        }
        self.picture(&mut p.items, counted);
        p
    }

    fn list(&self, kind: &str) -> Value {
        let mut out = self.bare_list(kind);
        if matches!(kind, "albums" | "artists") {
            let mut items = self.index.lock().unwrap().get(kind).map(|i| i.items.clone()).unwrap_or_default();
            let lent = self.picture(&mut items, |_| kind == "artists");
            // The list may have been read again in between.
            if out["items"].as_array().is_some_and(|l| l.len() == items.len()) {
                out["items"] = json!(items);
                out["lent"] = json!(lent);
            }
        }
        out
    }

    fn bare_list(&self, kind: &str) -> Value {
        let ix = self.index.lock().unwrap();
        let Some(i) = ix.get(kind) else { return json!({ "items": [], "at": 0, "total": 0 }) };
        let mut out = json!({ "items": i.items, "at": i.at, "total": i.total });
        if kind == "albums" {
            let seen = self.seen.lock().unwrap();
            let when: Vec<u64> = i.items.iter().map(|x| seen.get(&album_key(&x.t, x.s.as_deref())).copied().unwrap_or(0)).collect();
            out["seen"] = json!(when);
        }
        // Kept apart from "seen", which Discover uses: these are only for sorting by.
        if matches!(kind, "albums" | "tracks" | "playlists") && self.tidal.on() {
            let names: Vec<_> = i.items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
            let seen = out["seen"].as_array().cloned();
            // What TIDAL doesn't know, such as files of one's own, has the day hum first saw it, if any.
            let when = self.tidal.dates(kind, &names).into_iter().enumerate();
            out["added"] = when.map(|(n, d)| d.or_else(|| seen.as_ref()?.get(n)?.as_u64()).unwrap_or(0)).collect();
            if kind == "playlists" {
                let covers = self.tidal.covers(&names);
                for (n, k) in covers.into_iter().enumerate().filter(|(n, k)| k.is_some() && i.items[*n].k.is_none()) {
                    out["items"][n]["k"] = json!(k);
                }
            }
            if kind != "playlists" {
                out["best"] = json!(self.tidal.best_of(kind, &names));
                let mut released = self.tidal.released(kind, &names);
                if let Some(albums) = ix.get("albums").filter(|_| kind == "tracks") {
                    // Roon shows a song with the cover of its album, which may have a day where the song hasn't.
                    let on: Vec<_> = albums.items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
                    let days: HashMap<&str, u32> = albums.items.iter().zip(self.tidal.released("albums", &on)).filter(|(_, d)| *d > 0).filter_map(|(x, d)| Some((x.k.as_deref()?, d))).collect();
                    for (x, d) in i.items.iter().zip(&mut released).filter(|(_, d)| **d == 0) {
                        *d = x.k.as_deref().and_then(|k| days.get(k).copied()).unwrap_or(0);
                    }
                }
                out["released"] = json!(released);
                if kind == "tracks" {
                    out["by"] = json!(self.tidal.artists_of(&names));
                }
                if kind == "albums" {
                    out["length"] = json!(self.tidal.lengths(&names));
                }
            }
            if kind == "playlists" {
                out["edited"] = self.tidal.edited(&names).into_iter().map(|d| d.unwrap_or(0)).collect();
            }
        }
        if kind == "playlists" {
            // Those get a cover drawn by hum, in the colours of what's in them.
            let c = self.collages.lock().unwrap();
            let plain = self.plain_ones(&i.items).into_iter().zip(&i.items);
            out["own"] = plain.map(|(p, x)| c.get(&x.t).filter(|_| p).map_or(Value::Null, |k| json!(k))).collect();
        }
        out
    }

    /// Reads which albums are in each genre: Roon doesn't say it on the album itself.
    async fn read_genres(&self) -> Result<(), String> {
        let genres = self.index.lock().unwrap().get("genres").map(|i| i.items.clone()).unwrap_or_default();
        if genres.is_empty() || !self.busy.lock().unwrap().insert("genremap".into()) {
            return Ok(());
        }
        let r = async {
            let conn = self.conn()?;
            let mut g = Genres { at: now(), whole: true, ..Genres::default() };
            let mut of: Vec<Vec<String>> = vec![];
            // Smaller genres sit on the page of the larger one, as deep as it goes.
            let mut todo: Vec<(Ref, Option<u16>)> = vec![];
            for i in genres.iter().rev() {
                let mut at = root("genres")?;
                at.path.push(Step { i: Some(i.i), t: i.t.clone(), s: i.s.clone() });
                todo.push((at, None));
            }
            let mut failed = 0;
            while let Some((at, up)) = todo.pop() {
                let name = at.path.last().map(|p| p.t.clone()).unwrap_or_default();
                // Some sit in two places; once is enough.
                if g.names.contains(&name) {
                    continue;
                }
                let got = self.genre(&conn, at).await;
                let (albums, inside) = match got {
                    Ok(r) => r,
                    // One that can't be read is left out, but what's read must be most of it.
                    Err(e) if up.is_none() || conn.is_closed() || failed == 5 => return Err(e),
                    Err(_) => {
                        failed += 1;
                        continue;
                    }
                };
                if albums.is_empty() {
                    continue;
                }
                let n = g.names.len() as u16;
                g.names.push(name);
                g.up.push(up);
                of.push(albums);
                todo.extend(inside.into_iter().rev().map(|r| (r, Some(n))));
            }
            for (n, albums) in of.into_iter().enumerate() {
                let n = n as u16;
                for a in albums {
                    let l = g.of.entry(a).or_default();
                    // What's in a smaller genre is in the larger ones around it.
                    let mut up = Some(n);
                    while let Some(x) = up {
                        if !l.contains(&x) {
                            l.push(x);
                        }
                        up = g.up[x as usize];
                    }
                }
            }
            store::write(&self.dir.join("genres.json"), &g);
            *self.genres.lock().unwrap() = g;
            Ok(())
        }
        .await;
        self.busy.lock().unwrap().remove("genremap");
        self.tell("genremap", Value::Null);
        r
    }

    /// The albums of one genre, and the smaller genres on its page.
    async fn genre(&self, conn: &Conn, at: Ref) -> Result<(Vec<String>, Vec<Ref>), String> {
        let depth = at.path.len();
        let page = self.browser.open(conn, "hum-genres", at, (0, 1000), |_, _| {}).await?;
        let key = |x: &Item| album_key(&x.t, x.s.as_deref());
        let below = |x: &Item| {
            let mut at = page.at.clone();
            at.path.push(Step { i: Some(x.i), t: x.t.clone(), s: x.s.clone() });
            at
        };
        let is = |x: &Item, w: &str| x.t.eq_ignore_ascii_case(w);
        let Some(a) = page.items.iter().find(|x| is(x, "albums")) else {
            return Ok((page.items.iter().filter(|x| x.h.as_deref() == Some("list") && x.k.is_some()).map(key).collect(), vec![]));
        };
        let albums = self.browser.open(conn, "hum-genres", below(a), (0, ALL), |_, _| {}).await?.items.iter().map(key).collect();
        let bare = |x: &Item| albums_in(x.s.as_deref()) == Some(0);
        let inside = page.items.iter().filter(|x| depth < 4 && x.h.as_deref() == Some("list") && !is(x, "albums") && !is(x, "artists") && !bare(x));
        Ok((albums, inside.map(below).collect()))
    }

    /// A song by its name, in what Roon's search has for `q`.
    async fn find_song(&self, conn: &Conn, q: &str, t: &str, s: &str) -> Result<Option<(Item, Ref)>, String> {
        let Some((mut at, l)) = self.browser.songs(conn, q, 50).await? else { return Ok(None) };
        let names: Vec<_> = l.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
        let Some(i) = crate::tidal::same(t, s, &names) else { return Ok(None) };
        at.path.push(Step { i: Some(l[i].i), t: l[i].t.clone(), s: l[i].s.clone() });
        Ok(Some((l[i].clone(), at)))
    }

    /// Plays, queues… one thing. What's only known by its name ("named", from the history) is looked up first.
    async fn act(&self, conn: &Conn, r: &Ref, act: Act, zone: &str, ready: &(dyn Fn() + Sync)) -> Result<Value, String> {
        let asked = AtomicBool::new(false);
        let answer = self.act_on(conn, r, act, zone, &|| (asked.store(true, Ordering::SeqCst), ready()).1).await;
        let r = match answer {
            // Roon was asked and only its answer is missing. Whoever adds to the queue looks there anyway.
            Err(e) if e == NO_ANSWER && asked.load(Ordering::SeqCst) && (matches!(act, Act::Next | Act::Queue) || (act == Act::Now && self.is_on(zone, r))) => Value::Null,
            a => a?,
        };
        if !matches!(act, Act::Next | Act::Queue) {
            *self.began.lock().unwrap() = unplayable::song_of(&r).filter(|_| act == Act::Now).map(|t| (zone.to_string(), t));
        }
        Ok(r)
    }

    /// Whether this song is the one that's on in a room.
    fn is_on(&self, zone: &str, r: &Ref) -> bool {
        let z = self.zone(zone).unwrap_or_default();
        let on = z["now_playing"]["three_line"]["line1"].as_str().map(|t| onward::title(&crate::browse::clean(t)));
        on.is_some() && on == r.path.last().map(|s| onward::title(&s.t)) && (z["state"] == "playing" || z["state"] == "loading")
    }

    /// Whether Roon did what it was asked, going by what it says of the room now and said before.
    fn done(&self, m: &str, b: &Value, was: &Value) -> bool {
        let Some(id) = b["zone_or_output_id"].as_str() else { return false };
        if m == "play_from_here" {
            let st = self.state.lock().unwrap();
            // The song is first in line, or was already heard.
            if st.queue_zone.as_deref() == Some(id) {
                return st.queue.iter().position(|i| i["queue_item_id"] == b["queue_item_id"]).is_none_or(|n| n == 0);
            }
        }
        let z = self.zone(id).unwrap_or_default();
        matches!(m, "play_from_here" | "control") && (song_of(&z) != song_of(was) || z["state"] != was["state"])
    }

    async fn act_on(&self, conn: &Conn, r: &Ref, act: Act, zone: &str, ready: &(dyn Fn() + Sync)) -> Result<Value, String> {
        if r.h != "named" {
            return self.browser.act(conn, r, act, zone, ready).await;
        }
        let Some(p) = r.path.first() else { return Err("Nothing to play.".into()) };
        let (t, s) = (p.t.as_str(), p.s.as_deref().unwrap_or_default());
        // Some only turn up by the title alone.
        for q in [&crate::tidal::words(t, s), t] {
            if let Some((_, at)) = self.find_song(conn, q, t, s).await? {
                return self.browser.act(conn, &at, act, zone, ready).await;
            }
        }
        Err(format!("Couldn't find \u{201c}{t}\u{201d} in Roon."))
    }

    /// What's in a room's queue: how many songs, and which, where that's the queue on screen.
    fn queued(&self, zone: &str) -> Queued {
        let st = self.state.lock().unwrap();
        let ids = (st.queue_zone.as_deref() == Some(zone)).then(|| st.queue.iter().filter_map(|i| i["queue_item_id"].as_i64()).collect());
        let left = st.zones.iter().find(|z| z["zone_id"] == zone).and_then(|z| z["queue_items_remaining"].as_u64());
        Queued { left, ids }
    }

    /// Waits until that many more songs are in the queue than there were. Gives back how many are,
    /// or nothing if Roon doesn't tell.
    async fn joined(&self, zone: &str, was: &Queued, want: usize) -> Option<usize> {
        let since = Instant::now();
        loop {
            let got = was.gained(&self.queued(zone))?;
            if got >= want || since.elapsed() > SHOWS_UP {
                return Some(got);
            }
            tokio::time::sleep(Duration::from_millis(40)).await;
        }
    }

    /// Keeps the last few times Roon said yes and added nothing, for "Copy details" in Settings.
    fn not_added(&self, what: Value) {
        self.note(&format!("Roon said yes, but nothing joined the queue. It had {} songs, asked for {}, got {}", what["queued"], what["asked"].as_u64().unwrap_or(1), what["added"].as_u64().unwrap_or(0)));
        let l = {
            let mut s = self.saved.lock().unwrap();
            let mut l = s.settings.get("queue.missed").and_then(|v| v.as_array().cloned()).unwrap_or_default();
            l.insert(0, what);
            l.truncate(5);
            s.settings.insert("queue.missed".into(), json!(l));
            json!(l)
        };
        self.save();
        self.tell("setting", json!({ "key": "queue.missed", "value": l }));
    }

    /// Adds one thing to the queue, and makes sure that it's there.
    async fn add(&self, conn: &Conn, r: &Ref, act: Act, zone: &str) -> Result<(), String> {
        let _one = self.adding_one.lock().await;
        // Looked at as late as can be: the song before may only just have been put on.
        let was = Mutex::new(self.queued(zone));
        let answer = self.act(conn, r, act, zone, &|| *was.lock().unwrap() = self.queued(zone)).await?;
        let was = was.into_inner().unwrap();
        if self.joined(zone, &was, 1).await != Some(0) {
            return Ok(());
        }
        // "Play Album" stands for the album it's on.
        let name = r.path.iter().rev().map(|p| p.t.as_str()).find(|t| !t.starts_with("Play ")).unwrap_or("that");
        let z = self.zone(zone).unwrap_or_default();
        self.not_added(json!({ "at": now(), "what": r, "queued": was.left, "state": z["state"], "settings": z["settings"], "roon": answer }));
        if let Some(t) = unplayable::song_of(&answer) {
            self.doubt(t);
        }
        Err(format!("Roon didn't add \u{201c}{name}\u{201d} to the queue. It may not be available right now."))
    }

    /// Plays several things in the order given: the first starts, the rest join the queue. Playing
    /// something else calls off whatever was still being added; adding more waits its turn.
    async fn many(&self, refs: Vec<Ref>, act: Act, zone: &str) -> Result<Value, String> {
        let adds = matches!(act, Act::Next | Act::Queue);
        let me = if adds { self.job.load(Ordering::SeqCst) } else { self.job.fetch_add(1, Ordering::SeqCst) + 1 };
        let _one = self.adding.lock().await;
        let conn = self.conn()?;
        let total = refs.len().min(MANY_MAX);
        let mut refs: Vec<Ref> = refs.into_iter().take(MANY_MAX).collect();
        if act == Act::Next {
            refs.reverse();
        }
        let mut missed = 0;
        let was = std::sync::OnceLock::new();
        for (n, r) in refs.iter().enumerate() {
            if self.job.load(Ordering::SeqCst) != me {
                return Ok(json!({ "stopped": true, "played": n - missed }));
            }
            let a = match act {
                // Shuffled ones come in their order already. Starting each would leave only the last.
                Act::Now | Act::Shuffle | Act::Radio if n > 0 => Act::Queue,
                Act::Shuffle | Act::Radio => Act::Now,
                a => a,
            };
            match self.act(&conn, r, a, zone, &|| drop(was.set(self.queued(zone)))).await {
                Ok(answer) => {
                    if n == 0 && !adds && total > 1 {
                        self.begun(zone, unplayable::song_of(&answer).map(|s| s.t).as_deref(), || self.job.load(Ordering::SeqCst) == me).await;
                    }
                }
                // Without the first one there's nothing to queue behind.
                Err(e) if (n == 0 && !adds) || conn.is_closed() => {
                    self.tell("job", Value::Null);
                    return Err(e);
                }
                Err(_) => missed += 1,
            }
            // Called off in the meantime, there's nothing to show any more.
            if total > 1 && self.job.load(Ordering::SeqCst) == me {
                self.tell("job", if n + 1 < total { json!({ "done": n + 1, "total": total }) } else { Value::Null });
            }
        }
        // Each is at least one song, so with fewer than that Roon left some out.
        let want = total - missed;
        if adds && let Some(was) = was.get() && let Some(got) = self.joined(zone, was, want).await && got < want {
            self.not_added(json!({ "at": now(), "asked": want, "added": got, "queued": was.left }));
            missed += want - got;
        }
        Ok(json!({ "played": total - missed, "missed": missed }))
    }

    // ---- Who is meant by a name ----

    /// The albums that are surely by the artist of this name you listen to, from the library and
    /// what was played. They're only compared with here, never sent.
    fn titles_by(&self, name: &str) -> Vec<String> {
        let mut out: HashSet<String> = HashSet::new();
        if let Some(l) = self.index.lock().unwrap().get("albums") {
            out.extend(l.items.iter().filter(|i| i.s.as_deref().is_some_and(|s| credited(s, name))).map(|i| i.t.clone()));
        }
        out.extend(self.plays(together::HISTORY).iter().filter(|p| credited(&p.a, name)).map(|p| p.al.clone()));
        out.into_iter().filter(|t| !t.is_empty()).collect()
    }

    /// Which artist at TIDAL this is, among those who made something that's saved, or else by the link
    /// MusicBrainz has. `titles` tells several of the same name apart.
    async fn star(&self, name: &str, titles: &[String]) -> Result<Option<String>, String> {
        let l = self.tidal.artists(name);
        if l.len() > 1 || (l.len() == 1 && !titles.is_empty()) {
            let all = if titles.is_empty() { self.titles_by(name) } else { titles.to_vec() };
            for id in l.iter().take(4) {
                let w = self.tidal.works(&self.tidal_id(), id).await?;
                if w.has(name, &all) {
                    return Ok(Some(id.clone()));
                }
            }
            return Ok(None);
        }
        if let Some(id) = l.into_iter().next() {
            return Ok(Some(id));
        }
        if self.setting("newmusic") == false {
            return Ok(None);
        }
        let titles = if titles.is_empty() { self.titles_by(name) } else { titles.to_vec() };
        self.outside.at_tidal(name, &titles, now()).await
    }

    async fn album_by(&self, name: &str, id: &str) -> Result<Option<Value>, String> {
        let own: Vec<_> = self.outside.works(id, now()).await?.into_iter().filter(|w| w.long).collect();
        // Known for singing on somebody else's songs, or for writing them.
        let Some(first) = own.iter().find(|w| crate::outside::made(&own, name, std::slice::from_ref(&w.t))) else { return Ok(None) };
        let conn = self.conn()?;
        // Where many have the name, theirs may only turn up by its title.
        for q in [name.to_string(), format!("{name} {}", first.t)] {
            let Some((mut at, l)) = self.browser.albums(&conn, &q, 24).await? else { continue };
            let fits = |i: &&Item| i.s.as_deref().is_some_and(|s| credited(s, name)) && crate::outside::made(&own, name, std::slice::from_ref(&i.t));
            if let Some(i) = l.iter().find(fits) {
                at.path.push(Step { i: Some(i.i), t: i.t.clone(), s: i.s.clone() });
                return Ok(Some(json!({ "item": i, "at": at })));
            }
        }
        Ok(None)
    }

    async fn release_by(&self, r: &crate::outside::Release, id: Option<&str>) -> Result<Option<Value>, String> {
        let right = match id {
            Some(id) => r.by.iter().any(|x| x == id),
            None => {
                let (mine, mut any) = (self.titles_by(&r.a), false);
                for id in r.by.iter().filter(|_| !mine.is_empty()) {
                    any = any || crate::outside::made(&self.outside.works(id, now()).await?, &r.a, &mine);
                }
                any
            }
        };
        if !right {
            return Ok(None);
        }
        let Some((mut at, l)) = self.browser.albums(&*self.conn()?, &format!("{} {}", r.a, r.t), 24).await? else { return Ok(None) };
        let Some(i) = l.iter().find(|i| i.t.to_lowercase() == r.t.to_lowercase() && i.s.as_deref().is_some_and(|s| credited(s, &r.a))) else { return Ok(None) };
        at.path.push(Step { i: Some(i.i), t: i.t.clone(), s: i.s.clone() });
        Ok(Some(json!({ "item": i, "at": at })))
    }

    // ---- Dates from TIDAL ----

    fn tidal_id(&self) -> String {
        self.setting("tidal.id").as_str().unwrap_or("").to_string()
    }

    fn tidal_value(&self) -> Value {
        let mut v = self.tidal.summary();
        let n = self.tidal_now.lock().unwrap();
        v["on"] = json!(self.tidal.on());
        v["waiting"] = json!(n.waiting);
        v["reading"] = n.reading.as_ref().map_or(Value::Null, |(k, n)| json!({ "kind": k, "done": n }));
        v["error"] = json!(n.error);
        v
    }

    fn tidal_is(&self, change: impl FnOnce(&mut TidalNow)) {
        change(&mut self.tidal_now.lock().unwrap());
        self.tell("tidal", self.tidal_value());
    }

    /// The lists on screen have other dates now.
    fn redate(&self) {
        self.tell("unplayable", self.unplayable_value());
        for k in ["albums", "artists", "tracks", "playlists"] {
            if self.index.lock().unwrap().contains_key(k) {
                self.tell("library", json!({ "kind": k, "error": null }));
            }
        }
        self.find_coming();
    }

    // ---- From TIDAL to Roon ----
    // Roon copies what's saved on TIDAL now and then, and nobody but its own app can hurry it. So hum
    // shows what's on its way, and keeps an eye on how many songs Roon has.

    fn coming_value(&self) -> Value {
        let c = self.coming.lock().unwrap();
        let of = |k: &str| c.get(k).cloned().unwrap_or_default();
        json!({ "tracks": of("tracks"), "albums": of("albums") })
    }

    /// Compares what TIDAL and Roon have. A list that hasn't been read from Roon has nothing missing.
    fn find_coming(&self) {
        let mut new = HashMap::new();
        if self.tidal.on() {
            let ix = self.index.lock().unwrap();
            for kind in ["tracks", "albums"] {
                let Some(i) = ix.get(kind).filter(|i| i.total > 0) else { continue };
                let names: Vec<_> = i.items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
                new.insert(kind, self.tidal.coming(kind, &names, now()));
            }
        }
        new.retain(|_, l| !l.is_empty());
        let mut c = self.coming.lock().unwrap();
        if *c == new {
            return;
        }
        *c = new;
        drop(c);
        self.tell("coming", self.coming_value());
        self.wants_coming.notify_one();
    }

    /// While something is on its way, asks Roon whether it has more by now: often at first, then less.
    async fn coming_loop(self: Arc<Self>) {
        loop {
            let newest = self.coming.lock().unwrap().values().flatten().map(|c| c.at).max();
            let Some(at) = newest else {
                self.wants_coming.notified().await;
                continue;
            };
            let wait = match now().saturating_sub(at) {
                0..900 => 30,
                900..7200 => 120,
                _ => 600,
            };
            tokio::select! {
                _ = tokio::time::sleep(Duration::from_secs(wait)) => {
                    self.catch_up().await;
                    // What has waited too long is let go of.
                    self.find_coming();
                }
                _ = self.wants_coming.notified() => {}
            }
        }
    }

    /// Reads the songs and albums again if Roon has another number of them than before. Asking for the
    /// number is next to nothing; reading thousands isn't.
    async fn catch_up(&self) {
        let mut new = false;
        for kind in ["tracks", "albums"] {
            let Some(had) = self.index.lock().unwrap().get(kind).map(|i| i.total).filter(|n| *n > 0) else { continue };
            let (Ok(conn), Ok(at)) = (self.conn(), root(kind)) else { return };
            let Ok(page) = self.browser.open(&conn, "hum-count", at, (0, 0), |_, _| {}).await else { return };
            if page.total != had {
                new |= self.refresh(kind).await.is_ok();
            }
        }
        if new {
            let _ = self.refresh("artists").await;
        }
    }

    /// Asks TIDAL what was saved since, and says whether there's anything: `redate` is for the caller, once
    /// Roon was asked too. If it takes long it goes on by itself: a sign-in that's being renewed must
    /// not be broken off, or it's lost.
    async fn glance(self: &Arc<Self>) -> Result<bool, String> {
        if !self.tidal.on() || *self.tidal.hold.borrow() > now() {
            return Ok(false);
        }
        let me = self.clone();
        let mut task = tokio::spawn(async move {
            let _doing = me.past.during("tidal");
            me.tidal.glance(&me.tidal_id(), now()).await
        });
        if let Ok(r) = tokio::time::timeout(Duration::from_secs(15), &mut task).await {
            return r.unwrap_or(Ok(false));
        }
        let me = self.clone();
        tokio::spawn(async move {
            if let Ok(Ok(true)) = task.await {
                me.redate();
            }
        });
        Ok(false)
    }

    /// Everything the button above a list does. Says how many are new in it.
    async fn look(self: &Arc<Self>, kind: &str) -> Result<Value, String> {
        let keys = || -> HashSet<String> { self.index.lock().unwrap().get(kind).map(|i| i.items.iter().map(|x| album_key(&x.t, x.s.as_deref())).collect()).unwrap_or_default() };
        let had = keys();
        let (asked, read) = tokio::join!(self.glance(), self.refresh(kind));
        read?;
        match kind {
            "playlists" => {
                self.wants_tidal.notify_one();
                self.collages().await;
            }
            // A new song mostly brings an album along, and the other way round.
            "tracks" | "albums" => self.catch_up().await,
            _ => {}
        }
        if asked == Ok(true) {
            self.redate();
        }
        let new = if had.is_empty() || kind == "playlists" { 0 } else { keys().difference(&had).count() };
        Ok(json!({ "new": new, "error": asked.err().filter(|e| e != crate::tidal::OFF) }))
    }

    /// Looks for new additions when hum opens, every hour, and whenever the library is read again.
    async fn tidal_loop(self: Arc<Self>) {
        loop {
            if self.tidal.on() {
                let _doing = self.past.during("tidal");
                self.tidal_is(|n| n.reading = Some(("albums".into(), 0)));
                let r = self.tidal.sync(&self.tidal_id(), now(), |k, done| self.tidal_is(|n| n.reading = Some((k.into(), done)))).await;
                if let Err(e) = r.as_ref()
                    && e != crate::tidal::OFF
                {
                    self.note(&format!("TIDAL: {e}"));
                }
                // Disconnecting halfway isn't something going wrong.
                self.tidal_is(|n| (n.reading, n.error) = (None, r.err().filter(|e| e != crate::tidal::OFF)));
                self.catch_up().await;
                self.redate();
                self.collages().await;
            }
            // Once that's done, the songs of the playlists, for as long as nothing else is wanted.
            let read = async {
                if self.tidal.on() {
                    let _doing = self.past.during("tidal");
                    // The albums first: there are fewer of them, and they say who's on the songs.
                    if self.tidal.read_albums(&self.tidal_id()).await == Ok(true) {
                        self.redate();
                    }
                    self.find_days().await;
                    let _ = self.tidal.read_lists(&self.tidal_id(), now()).await;
                    // Those only known from a playlist.
                    self.find_days().await;
                }
                tokio::time::sleep(Duration::from_secs(60 * 60)).await;
            };
            tokio::select! {
                _ = read => {}
                _ = self.wants_tidal.notified() => {}
            }
        }
    }

    /// Asks TIDAL when the songs came out that still have no day.
    async fn find_days(&self) {
        let list = self.bare_list("tracks");
        let of = |x: &Value| Some((x["t"].as_str()?.to_string(), x["s"].as_str().map(str::to_string)));
        let days = list["released"].as_array().cloned().unwrap_or_default();
        let bare: Vec<_> = list["items"].as_array().into_iter().flatten().zip(days).filter(|(_, d)| *d == 0).filter_map(|(x, _)| of(x)).collect();
        let ask: Vec<_> = bare.iter().map(|(t, s)| (t.as_str(), s.as_deref())).collect();
        match self.tidal.read_days(&self.tidal_id(), &ask, now()).await {
            Ok(true) => self.redate(),
            Err(e) if e != crate::tidal::OFF => self.note(&format!("TIDAL, release dates: {e}")),
            _ => {}
        }
        self.tell("tidal", self.tidal_value());
    }

    /// Passes an answer on. If it's that TIDAL ended the sign-in, the screens hear of it.
    fn signed_out(&self, r: Result<Value, String>) -> Result<Value, String> {
        if r.is_err() && !self.tidal.on() {
            self.tell("tidal", self.tidal_value());
            self.redate();
        }
        r
    }

    /// Which playlists have no picture, or most likely only the default one of four albums.
    fn plain_ones(&self, items: &[Item]) -> Vec<bool> {
        let names: Vec<_> = items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
        let theirs = self.tidal.covers(&names).into_iter().zip(self.tidal.homemade(&names));
        items.iter().zip(theirs).map(|(i, (cover, homemade))| homemade || i.k.is_none() && cover.is_none()).collect()
    }

    /// Finds four of the covers in each of those, to take the colours of their own cover from.
    async fn collages(&self) {
        // With TIDAL still to be read, most of them wouldn't be needed.
        if self.tidal.on() && self.tidal.summary()["playlists"] == 0 || !self.busy.lock().unwrap().insert("collages".into()) {
            return;
        }
        let items = self.index.lock().unwrap().get("playlists").map(|i| i.items.clone()).unwrap_or_default();
        let plain = self.plain_ones(&items);
        let mut new = false;
        for (i, _) in items.iter().zip(plain).filter(|(_, p)| *p) {
            // By name alone: what's under it is the number of songs, which changes.
            let key = i.t.clone();
            if self.collages.lock().unwrap().contains_key(&key) {
                continue;
            }
            let Ok(conn) = self.conn() else { break };
            let at = Ref { h: "playlists".into(), input: None, path: vec![Step { i: Some(i.i), t: i.t.clone(), s: i.s.clone() }] };
            let Ok(page) = self.browser.open(&conn, "hum-covers", at, (0, 100), |_, _| {}).await else { continue };
            self.collages.lock().unwrap().insert(key, four(&page.items));
            new = true;
        }
        if new {
            {
                let mut c = self.collages.lock().unwrap();
                let now: HashSet<&str> = items.iter().map(|i| i.t.as_str()).collect();
                c.retain(|k, _| now.contains(k.as_str()));
                store::write(&self.dir.join("collages.json"), &*c);
            }
            self.tell("library", json!({ "kind": "playlists", "error": null }));
        }
        self.busy.lock().unwrap().remove("collages");
    }

    /// A cover: Roon's, or a playlist's from TIDAL.
    pub async fn cover(&self, key: &str, size: u32) -> Option<(Vec<u8>, String)> {
        if key.starts_with("tidal_") { self.tidal.cover(key, size).await } else { self.art.get(self.http(), key, size).await }
    }

    fn tidal_stop_waiting(&self) {
        if let Some(w) = self.tidal_wait.lock().unwrap().take() {
            w.abort();
        }
    }

    /// Says which page to open, and waits for the answer behind the scenes.
    async fn tidal_connect(self: &Arc<Self>, id: String, mixes: bool, adds: bool) -> Result<Value, String> {
        self.tidal_stop_waiting();
        // The port of a sign-in just called off takes a moment to come free.
        tokio::time::sleep(Duration::from_millis(50)).await;
        let w = self.tidal.begin(&id, mixes, adds).await?;
        let url = w.url.clone();
        self.saved.lock().unwrap().settings.insert("tidal.id".into(), json!(id.trim()));
        self.save();
        self.tidal_is(|n| (n.waiting, n.error) = (true, None));
        let hub = self.clone();
        let task = tokio::spawn(async move {
            let r = hub.tidal.finish(w).await;
            hub.tidal_is(|n| (n.waiting, n.error) = (false, r.err()));
            hub.wants_tidal.notify_one();
        });
        *self.tidal_wait.lock().unwrap() = Some(task.abort_handle());
        Ok(json!(url))
    }

    // ---- Changing the queue ----

    /// The extension API can only read the queue, so this asks the way Roon's own apps do. See lineup.rs.
    async fn queue_edit(self: &Arc<Self>, zone: String, change: Change) -> Result<Value, String> {
        if change != Change::Look && self.setting("queueedit") != true {
            return Err("Changing the queue is switched off in Settings.".into());
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        let order = Order { zone, change, tell: tx };
        {
            let mut l = self.lineup.lock().unwrap();
            // The last connection can have closed on its own.
            let left = match l.as_ref() {
                Some(t) => t.send(order).err().map(|e| e.0),
                None => Some(order),
            };
            if let Some(order) = left {
                let (host, port, core) = {
                    let st = self.state.lock().unwrap();
                    match (&st.host, &st.core) {
                        (Some((h, p)), Some(c)) if st.status == "connected" => (h.clone(), own_port(*p), c["id"].as_str().unwrap_or("").to_string()),
                        _ => return Err("Not connected to Roon.".into()),
                    }
                };
                let (t, orders) = tokio::sync::mpsc::unbounded_channel();
                let _ = t.send(order);
                *l = Some(t);
                let me = self.clone();
                tokio::spawn(lineup::serve(host, port, core, orders, move |zone| me.lined_up(zone)));
            }
        }
        rx.await.unwrap_or_else(|_| Err(Fail::now("Roon's own connection closed."))).map_err(|f| {
            if f.broken && self.setting("queueedit") == true {
                self.saved.lock().unwrap().settings.insert("queueedit".into(), json!(false));
                self.save();
                self.tell("setting", json!({ "key": "queueedit", "value": false }));
                return format!("{} hum has switched this off. You can turn it on again in Settings, under Playing.", f.text);
            }
            f.text
        })
    }

    /// The words of the song a room is playing. See lyrics.rs.
    async fn lyrics(&self, zone: String) -> Result<Value, String> {
        let ask = || {
            let st = self.state.lock().unwrap();
            let (Some((host, port)), Some(core), "connected") = (&st.host, &st.core, st.status) else { return Err("Not connected to Roon.") };
            let z = st.zones.iter().find(|z| z["zone_id"] == zone.as_str()).ok_or("That room isn't there any more.")?;
            let n = &z["now_playing"];
            let title = n["three_line"]["line1"].as_str().ok_or("Nothing is playing.")?;
            let outs: Vec<String> = z["outputs"].as_array().into_iter().flatten().filter_map(|o| o["display_name"].as_str().map(str::to_string)).collect();
            Ok((host.clone(), own_port(*port), core["id"].as_str().unwrap_or("").to_string(), outs, Song { id: 0, title: title.into(), length: n["length"].as_f64() }))
        };
        let first = ask()?.4;
        let _one = self.lyrics.lock().await;
        let (host, port, core, outs, song) = ask()?;
        // Someone who skips on and on only wants those of the last.
        if song.title != first.title || song.length != first.length {
            return Err("Another song is on.".into());
        }
        lyrics::fetch(&host, port, &core, &outs, &song).await.map_err(|f| f.text)
    }

    /// The outputs of a room and what's in its queue, as Roon last said.
    fn lined_up(&self, zone: &str) -> Option<(Vec<String>, Vec<Song>)> {
        let st = self.state.lock().unwrap();
        if st.queue_zone.as_deref() != Some(zone) {
            return None;
        }
        let z = st.zones.iter().find(|z| z["zone_id"] == zone)?;
        let outs = z["outputs"].as_array()?.iter().filter_map(|o| o["display_name"].as_str().map(str::to_string)).collect();
        let song = |i: &Value| Song { id: i["queue_item_id"].as_i64().unwrap_or(-1), title: i["three_line"]["line1"].as_str().unwrap_or("").into(), length: i["length"].as_f64() };
        Some((outs, st.queue.iter().map(song).collect()))
    }

    // ---- Stream quality ----

    async fn quality_loop(self: Arc<Self>) {
        const FIRST_WAIT: Duration = Duration::from_secs(5);
        const LAST_WAIT: Duration = Duration::from_secs(10 * 60);
        let mut wait = FIRST_WAIT;
        loop {
            let ready = {
                let st = self.state.lock().unwrap();
                let on = st.status == "connected" && st.zones.iter().any(|z| z["state"] == "playing" || z["state"] == "loading");
                on.then(|| (st.host.clone(), st.core.clone()))
            };
            let (Some((Some((host, port)), Some(core))), true) = (ready, self.setting("quality") == true) else {
                self.wants_quality.notified().await;
                continue;
            };
            let port = own_port(port);
            // Roon Labs ask that these connections don't linger: it closes when switched off, and
            // two minutes after the music stops.
            let me = self.clone();
            let idle = async move {
                let mut quiet = 0;
                let mut blank = 0;
                loop {
                    tokio::time::sleep(Duration::from_secs(2)).await;
                    if me.setting("quality") != true || me.state.lock().unwrap().status != "connected" {
                        return;
                    }
                    let playing = me.state.lock().unwrap().zones.iter().any(|z| z["state"] == "playing" || z["state"] == "loading");
                    quiet = if playing { 0 } else { quiet + 2 };
                    // Connected, but nothing in what arrives makes sense: say so rather than wait forever.
                    let empty = me.state.lock().unwrap().quality == json!({});
                    blank = if playing && empty { blank + 2 } else { 0 };
                    if blank == 16 {
                        let note = "Roon answered, but hum can't read what it sends. It may be a newer version than hum knows.";
                        me.state.lock().unwrap().quality_note = Some(note.into());
                        me.tell("quality", json!({ "paths": {}, "note": note }));
                    }
                    if quiet >= 120 {
                        return;
                    }
                }
            };
            let me = self.clone();
            let tell = move |v: Value| {
                {
                    let mut st = me.state.lock().unwrap();
                    st.quality = v.clone();
                    st.quality_note = None;
                }
                me.tell("quality", json!({ "paths": v, "note": null }));
            };
            let me = self.clone();
            let wave = move |v| {
                let mut st = me.state.lock().unwrap();
                if st.waves.came(v, std::time::Instant::now()) {
                    let now = st.waves.value();
                    drop(st);
                    me.tell("waves", now);
                }
            };
            let r = quality::listen(&host, port, core["id"].as_str().unwrap_or(""), tell, wave, idle).await;
            // While the connection is swapped for a fresh one, what's on screen still holds.
            if r == Ok(quality::End::Renew) {
                continue;
            }
            let worked = self.state.lock().unwrap().quality != json!({});
            let note = r.err();
            if let Some(n) = &note {
                self.note(&format!("Stream quality: {n}"));
            }
            {
                let mut st = self.state.lock().unwrap();
                st.quality = json!({});
                st.quality_note = note.clone();
            }
            // A pause keeps the song's wave, though the connection closes; switching it off doesn't.
            if self.setting("quality") != true {
                self.state.lock().unwrap().waves = Default::default();
                self.tell("waves", json!({}));
            }
            self.tell("quality", json!({ "paths": {}, "note": note }));
            if note.is_none() {
                wait = FIRST_WAIT;
                continue;
            }
            // Ever longer between tries, so a server that says no isn't pestered. Switching it off
            // and on again tries at once.
            if worked {
                wait = FIRST_WAIT;
            }
            let until = tokio::time::Instant::now() + wait;
            wait = (wait * 2).min(LAST_WAIT);
            while tokio::time::Instant::now() < until && self.setting("quality") == true {
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        }
    }

    // ---- Sleep timer ----

    fn sleep_in(self: &Arc<Self>, zone: String, minutes: u64) {
        let me = self.sleeping.fetch_add(1, Ordering::SeqCst) + 1;
        let until = (minutes > 0).then(|| now() + minutes * 60);
        self.state.lock().unwrap().sleep = until.map(|u| (zone.clone(), Some(u)));
        self.tell("sleep", self.sleep_value());
        let Some(until) = until else { return };
        let hub = self.clone();
        tokio::spawn(async move {
            // By the clock on the wall, so it's right even if the PC slept meanwhile.
            while now() < until {
                tokio::time::sleep(Duration::from_secs((until - now()).clamp(1, 5))).await;
                if hub.sleeping.load(Ordering::SeqCst) != me {
                    return;
                }
            }
            hub.fall_asleep(&zone).await;
        });
    }

    async fn fall_asleep(&self, zone: &str) {
        self.state.lock().unwrap().sleep = None;
        self.tell("sleep", Value::Null);
        if let Ok(c) = self.conn() {
            let _ = c.call(&format!("{TRANSPORT}/control"), json!({ "zone_or_output_id": zone, "control": "pause" })).await;
        }
    }

    /// Pauses as the song ends, by following the song itself: pausing it or moving in it is fine,
    /// and skipping it moves the timer on to the next one.
    fn sleep_after_song(self: &Arc<Self>, zone: String) {
        let me = self.sleeping.fetch_add(1, Ordering::SeqCst) + 1;
        self.state.lock().unwrap().sleep = Some((zone.clone(), None));
        self.tell("sleep", self.sleep_value());
        let hub = self.clone();
        tokio::spawn(async move {
            let mut song = SongEnd::default();
            loop {
                tokio::time::sleep(Duration::from_millis(100)).await;
                if hub.sleeping.load(Ordering::SeqCst) != me {
                    return;
                }
                // A lost connection has no zones for a moment: wait for them to come back.
                let z = hub.state.lock().unwrap().zones.iter().find(|z| z["zone_id"] == zone.as_str()).cloned();
                let Some(z) = z else { continue };
                match song.look(&z, std::time::Instant::now()) {
                    Ending::NotYet => {}
                    Ending::Now => return hub.fall_asleep(&zone).await,
                    // It ran into the next song by a moment: that one starts afresh next time.
                    Ending::Over => {
                        hub.fall_asleep(&zone).await;
                        if let Ok(c) = hub.conn() {
                            let _ = c.call(&format!("{TRANSPORT}/seek"), json!({ "zone_or_output_id": zone, "how": "absolute", "seconds": 0 })).await;
                        }
                        return;
                    }
                }
            }
        });
    }

    fn sleep_value(&self) -> Value {
        self.state.lock().unwrap().sleep.as_ref().map_or(Value::Null, |(z, u)| json!({ "zone": z, "until": u }))
    }

    /// Play/pause, next and so on for the zone in use, from media keys and the tray.
    pub async fn control(&self, what: &str) -> Result<(), String> {
        let zone = self.current().ok_or("No room picked.")?;
        if what == "previous" {
            return self.previous(&zone).await;
        }
        let body = json!({ "zone_or_output_id": zone["zone_id"], "control": what });
        self.conn()?.call(&format!("{TRANSPORT}/control"), body).await.map(|_| ())
    }

    pub async fn seek_to(&self, seconds: f64) -> Result<(), String> {
        let zone = self.current().ok_or("No room picked.")?;
        self.place(&zone, seconds).await
    }

    /// Back to the start of the song, or from there to the one before. Roon does that itself while
    /// it plays; a paused song is put at its start here, and stays paused.
    async fn previous(&self, zone: &Value) -> Result<(), String> {
        let n = &zone["now_playing"];
        let paused = zone["state"] == "paused" || zone["state"] == "stopped";
        let within = n["seek_position"].as_f64().unwrap_or(0.0) >= 3.0;
        if n["length"].as_f64().is_some_and(|l| l > 0.0) && (zone["is_previous_allowed"] == false || (paused && within)) {
            return self.place(zone, 0.0).await;
        }
        let body = json!({ "zone_or_output_id": zone["zone_id"], "control": "previous" });
        self.conn()?.call(&format!("{TRANSPORT}/control"), body).await.map(|_| ())
    }

    /// Moves to a place in the song. If it's paused, the new place shows at once.
    async fn place(&self, zone: &Value, to: f64) -> Result<(), String> {
        let conn = self.conn()?;
        let id = zone["zone_id"].as_str().unwrap_or("").to_string();
        let to = to.max(0.0).round();
        let shown = {
            let mut st = self.state.lock().unwrap();
            // Where Roon thinks it is, which after an earlier move isn't what's shown.
            let was = st.placed.remove(&id).map(|p| p.was).or(zone["now_playing"]["seek_position"].as_f64()).unwrap_or(0.0);
            let paused = zone["state"] == "paused" || zone["state"] == "stopped";
            if paused && let Some(z) = st.zones.iter_mut().find(|z| z["zone_id"] == id.as_str()) {
                z["now_playing"]["seek_position"] = json!(to);
                let song = song_of(z);
                st.placed.insert(id.clone(), Placed { song, was, to, asked: None });
            }
            paused.then(|| st.zones.clone())
        };
        if let Some(zones) = shown {
            self.tell("zones", json!(self.dressed(zones)));
        }
        conn.call(&format!("{TRANSPORT}/seek"), seek_body(&id, to)).await.map(|_| ())
    }

    pub fn current(&self) -> Option<Value> {
        let id = self.state.lock().unwrap().queue_zone.clone()?;
        self.zone(&id)
    }

    // ---- What the screens can ask ----

    /// Does what the screens ask, and notes it down if somebody did it, it was slow or it went wrong.
    pub async fn call(self: &Arc<Self>, cmd: &str, a: Value) -> Result<Value, String> {
        let (what, since) = (asked(cmd, &a), Instant::now());
        let r = self.answer(cmd, a).await;
        let took = since.elapsed();
        let time = if took >= SLOW { format!(", after {}", secs(took)) } else { String::new() };
        match (&r, what) {
            (Err(e), w) => self.note(&format!("{}: failed{time}. {e}", w.as_deref().unwrap_or(cmd))),
            (Ok(_), Some(w)) => self.note(&format!("{w}: done{time}")),
            (Ok(_), None) if took >= SLOW && !LONG.contains(&cmd) => self.note(&format!("{cmd}: done{time}")),
            _ => {}
        }
        r
    }

    async fn answer(self: &Arc<Self>, cmd: &str, a: Value) -> Result<Value, String> {
        match cmd {
            // What went wrong on the page, and what "Copy details" takes along.
            "note" => {
                self.note(&format!("On screen: {}", arg::<String>(&a, "text")?));
                Ok(Value::Null)
            }
            "log" => Ok(json!(self.log.read(LINES))),
            "state" => {
                let status = self.status_value();
                let sleep = self.sleep_value();
                let settings = self.saved.lock().unwrap().settings.clone();
                let (zones, queue) = {
                    let st = self.state.lock().unwrap();
                    (st.zones.clone(), st.queue.clone())
                };
                let (zones, queue) = (self.dressed(zones), self.dressed(queue));
                let st = self.state.lock().unwrap();
                Ok(json!({
                    "status": status, "sleep": sleep, "settings": settings, "zones": zones,
                    "queue": { "zone": st.queue_zone, "items": queue },
                    "quality": { "paths": st.quality, "note": st.quality_note },
                    "waves": st.waves.value(), "onward": self.onward_value(),
                }))
            }
            "set" => {
                let k: String = arg(&a, "key")?;
                let was = self.saved.lock().unwrap().settings.insert(k.clone(), a["value"].clone());
                self.save();
                if was.as_ref() != Some(&a["value"]) {
                    self.setting_changed(&k);
                }
                self.tell("setting", json!({ "key": k, "value": a["value"] }));
                if k == "host" {
                    self.again.notify_one();
                }
                if k == "playon" && a["value"] == false {
                    self.onward_end_all();
                }
                if k == "quality" {
                    self.wants_quality.notify_one();
                }
                if k.starts_with("mood") {
                    self.mood_set();
                }
                Ok(Value::Null)
            }
            "reconnect" => {
                self.again.notify_one();
                Ok(Value::Null)
            }
            "follow" => {
                let z: Option<String> = arg(&a, "zone")?;
                let changed = {
                    let mut st = self.state.lock().unwrap();
                    let c = st.queue_zone != z;
                    st.queue_zone = z;
                    if c {
                        st.queue.clear();
                    }
                    c
                };
                if changed {
                    self.follow.notify_one();
                }
                Ok(Value::Null)
            }
            "lyrics" => self.lyrics(arg(&a, "zone")?).await,
            "queue_edit" => self.queue_edit(arg(&a, "zone")?, arg(&a, "change")?).await,
            "transport" => {
                let m: String = arg(&a, "method")?;
                const OK: [&str; 13] = [
                    "control", "seek", "change_volume", "mute", "change_settings", "group_outputs", "ungroup_outputs", "transfer_zone",
                    "standby", "toggle_standby", "convenience_switch", "play_from_here", "pause_all",
                ];
                if !OK.contains(&m.as_str()) {
                    return Err(format!("unknown method: {m}"));
                }
                let b = &a["body"];
                if let Some(z) = b["zone_or_output_id"].as_str().and_then(|id| self.zone(id)) {
                    if m == "control" && b["control"] == "previous" {
                        return self.previous(&z).await.map(|_| Value::Null);
                    }
                    if m == "seek" {
                        let from = if b["how"] == "relative" { z["now_playing"]["seek_position"].as_f64().unwrap_or(0.0) } else { 0.0 };
                        return self.place(&z, from + b["seconds"].as_f64().unwrap_or(0.0)).await.map(|_| Value::Null);
                    }
                }
                let was = b["zone_or_output_id"].as_str().and_then(|id| self.zone(id)).unwrap_or_default();
                let r = match self.conn()?.call(&format!("{TRANSPORT}/{m}"), b.clone()).await {
                    Err(e) if e == NO_ANSWER && self.done(&m, b, &was) => Value::Null,
                    r => r?,
                };
                if m == "transfer_zone" {
                    let id = |k: &str| b[k].as_str().unwrap_or("");
                    self.onward_move(id("from_zone_or_output_id"), id("to_zone_or_output_id"));
                }
                Ok(r)
            }
            "list" => Ok(self.list(&arg::<String>(&a, "kind")?)),
            "refresh" => {
                self.wants_tidal.notify_one();
                let kind: String = arg(&a, "kind")?;
                self.refresh(&kind).await?;
                if kind == "playlists" {
                    self.collages().await;
                }
                if kind == "genres" {
                    self.read_genres().await?;
                }
                Ok(Value::Null)
            }
            "coming" => Ok(self.coming_value()),
            // Looks for new music on TIDAL and in Roon: for one list when asked to, or by itself when
            // somebody comes back to hum, which is once a minute at most.
            "look" => match a["kind"].as_str() {
                Some(kind) => self.look(kind).await,
                None => {
                    if now().saturating_sub(self.looked.load(Ordering::Relaxed)) >= 60 {
                        self.looked.store(now(), Ordering::Relaxed);
                        let new = self.glance().await == Ok(true);
                        self.catch_up().await;
                        if new {
                            self.redate();
                        }
                    }
                    Ok(Value::Null)
                }
            },
            "tidal" => Ok(self.tidal_value()),
            "tidal_connect" => self.tidal_connect(arg(&a, "id")?, a["mixes"] != false, a["adds"] != false).await,
            "tidal_cancel" => {
                self.tidal_stop_waiting();
                self.tidal_is(|n| n.waiting = false);
                Ok(Value::Null)
            }
            "tidal_disconnect" => {
                self.tidal_stop_waiting();
                self.tidal.disconnect();
                self.tidal_is(|n| *n = TidalNow::default());
                self.redate();
                Ok(Value::Null)
            }
            // Whether TIDAL has this playlist; and when each of its songs was added to it.
            "tidal_has" => Ok(json!(self.tidal.on() && self.tidal.has_playlist(&arg::<String>(&a, "t")?, a["s"].as_str()))),
            // The playlists that can be added to; and adding songs or albums to one, to a new one, or to
            // the library. That's done on TIDAL, and Roon follows when it next syncs.
            "tidal_lists" => self.signed_out(self.tidal.own_lists(&self.tidal_id()).await.map(|l| json!(l))),
            "tidal_add" => {
                let (items, to): (Vec<Wish>, To) = (arg(&a, "items")?, arg(&a, "to")?);
                let _doing = self.past.during("tidal");
                let r = self.tidal.add(&self.tidal_id(), &items, a["albums"] == true, to, |done, total| self.tell("adding", json!({ "done": done, "total": total }))).await;
                self.wants_tidal.notify_one();
                self.signed_out(r.map(|x| json!(x)))
            }
            // TIDAL's own mixes, then the names of the songs in one. Each is then found in Roon by "find_song".
            "tidal_mixes" => Ok(json!(self.tidal.mixes(&self.tidal_id()).await?)),
            // A playlist of TIDAL's own, by the name Roon shows it under.
            "tidal_offer" => Ok(json!(self.tidal.offer(&self.tidal_id(), &arg::<String>(&a, "t")?, arg(&a, "n")?, a["known"] == true, now()).await?)),
            "tidal_mix" => Ok(json!(self.tidal.mix(&self.tidal_id(), &arg::<String>(&a, "id")?).await?)),
            // Whether slow work that nobody waits for should stay off for now: a game is on.
            "held" => Ok(json!(self.held())),
            // What's popular by an artist, and what else is on their page. Nothing when TIDAL isn't
            // connected, or it can't be told which artist there is meant.
            "tidal_top" | "tidal_works" => {
                if !self.tidal.on() {
                    return Ok(Value::Null);
                }
                let (name, titles): (String, Vec<String>) = (arg(&a, "artist")?, arg(&a, "titles").unwrap_or_default());
                let Some(star) = self.star(&name, &titles).await? else { return Ok(Value::Null) };
                Ok(if cmd == "tidal_top" { json!(self.tidal.top(&self.tidal_id(), &star).await?) } else { json!(self.tidal.works(&self.tidal_id(), &star).await?) })
            }
            "find_album" => {
                let (t, s): (String, String) = (arg(&a, "t")?, arg(&a, "s")?);
                let conn = self.conn()?;
                // Some only turn up by the title alone.
                for q in [&crate::tidal::words(&t, &s), &t] {
                    let Some((mut at, l)) = self.browser.albums(&conn, q, 24).await? else { continue };
                    let names: Vec<_> = l.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
                    let Some(i) = crate::tidal::same(&t, &s, &names) else { continue };
                    at.path.push(Step { i: Some(l[i].i), t: l[i].t.clone(), s: l[i].s.clone() });
                    return Ok(json!({ "item": l[i], "at": at }));
                }
                Ok(Value::Null)
            }
            "find_song" => {
                let (t, s): (String, String) = (arg(&a, "t")?, arg(&a, "s")?);
                Ok(self.find_song(&*self.conn()?, &crate::tidal::words(&t, &s), &t, &s).await?.map_or(Value::Null, |(item, at)| json!({ "item": item, "at": at })))
            }
            // Only for the label on a song's row; mood playlists never see it.
            "tidal_songs" => {
                let l: Vec<Value> = arg(&a, "items")?;
                let ask: Vec<_> = l.iter().map(|x| (x["t"].as_str().unwrap_or(""), x["s"].as_str(), x["al"].as_str())).collect();
                Ok(json!(if self.tidal.on() { self.tidal.best_songs(&ask) } else { vec![None; ask.len()] }))
            }
            // Of a playlist's songs, when each was added and the best it comes in, from what's been
            // read of it so far.
            "tidal_inside" => {
                let items: Vec<Item> = arg(&a, "items")?;
                let names: Vec<_> = items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
                let got = self.tidal.on().then(|| self.tidal.inside(a["t"].as_str().unwrap_or(""), a["s"].as_str(), &names)).flatten();
                Ok(json!(got))
            }
            // Reads the rest of it, and says so with every page.
            "tidal_read" => {
                let (t, s) = (arg::<String>(&a, "t")?, a["s"].as_str());
                let _doing = self.past.during("tidal");
                let step = |far| self.tell("tidallist", json!({ "t": t, "s": s, "far": far }));
                self.signed_out(self.tidal.read_list(&self.tidal_id(), &t, s, now(), step).await.map(|far| json!(far)))
            }
            "tidal_best" => {
                let items: Vec<Item> = arg(&a, "items")?;
                let names: Vec<_> = items.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
                self.signed_out(self.tidal.best(&self.tidal_id(), &arg::<String>(&a, "t")?, a["s"].as_str(), &names).await.map(|l| json!(l)))
            }
            "open" => {
                let conn = self.conn()?;
                let page = self.browser.open(&conn, "hum-view", arg(&a, "ref")?, (0, FIRST), |_, _| {}).await?;
                if let Some(n) = page.missing {
                    self.log.note(&format!("Roon says there are {n} songs in this list and gives none"));
                }
                Ok(json!(self.pictured(page)))
            }
            // What "open" left out, in a session of its own so that going elsewhere needn't wait for it.
            "rest" => {
                let conn = self.conn()?;
                let page = self.browser.open(&conn, "hum-rest", arg(&a, "ref")?, (arg(&a, "from")?, ALL), |_, _| {}).await?;
                Ok(json!(self.pictured(page)))
            }
            // A second session, for reading playlists in the background while someone browses. A glance at
            // the first few of a list has one of its own, so as not to wait for those.
            "peek" => {
                let conn = self.conn()?;
                let (session, most) = a["most"].as_u64().map_or(("hum-peek", ALL), |n| (GLANCES[a["lane"].as_u64().unwrap_or(0) as usize % GLANCES.len()], n));
                let page = self.browser.open(&conn, session, arg(&a, "ref")?, (0, most), |_, _| {}).await?;
                Ok(json!(self.pictured(page)))
            }
            "search" => {
                let conn = self.conn()?;
                let mut r = self.browser.search(&conn, &arg::<String>(&a, "q")?, a["each"].as_u64().unwrap_or(24)).await?;
                for g in r["groups"].as_array_mut().into_iter().flatten().filter(|g| g["title"] == "Artists" || g["title"] == "Albums") {
                    let artists = g["title"] == "Artists";
                    if let Ok(mut items) = serde_json::from_value::<Vec<Item>>(g["items"].take()) {
                        self.picture(&mut items, |_| artists);
                        g["items"] = json!(items);
                    }
                }
                Ok(r)
            }
            "play" => {
                let zone: String = arg(&a, "zone")?;
                let act: Act = arg(&a, "act")?;
                let refs: Vec<Ref> = arg(&a, "refs")?;
                if refs.is_empty() {
                    return Err("There's nothing here to play.".into());
                }
                if !matches!(act, Act::Next | Act::Queue) {
                    self.onward_end(&zone);
                }
                // From a song in a list, with the rest of the list behind it.
                if let (Act::Now, Some(from)) = (act, a["onward"].as_str()) {
                    return self.play_on(refs.into(), &zone, from.into()).await;
                }
                if refs.len() == 1 {
                    // Anything still being queued up would land behind this.
                    if act == Act::Now {
                        self.job.fetch_add(1, Ordering::SeqCst);
                        self.tell("job", Value::Null);
                    }
                    let conn = self.conn()?;
                    if matches!(act, Act::Next | Act::Queue) {
                        self.add(&conn, &refs[0], act, &zone).await?;
                    } else {
                        self.act(&conn, &refs[0], act, &zone, &|| {}).await?;
                    }
                    return Ok(json!({ "played": 1, "missed": 0 }));
                }
                self.many(refs, act, &zone).await
            }
            "onward_stop" => {
                self.onward_end(&arg::<String>(&a, "zone")?);
                Ok(Value::Null)
            }
            "stop_job" => {
                self.job.fetch_add(1, Ordering::SeqCst);
                self.tell("job", Value::Null);
                Ok(Value::Null)
            }
            "unplayable" => Ok(self.unplayable_value()),
            // Nothing's heard yet of what was put on in this room. `now` is what it shows, if that's
            // something new: the one that's stuck, also when a whole album was put on.
            "not_started" => {
                let zone: String = arg(&a, "zone")?;
                let began = self.began.lock().unwrap().clone().filter(|(z, _)| *z == zone).map(|(_, t)| t);
                let shown = a["now"]["t"].as_str().map(|t| unplayable::Tune::new(t, a["now"]["a"].as_str().unwrap_or("")));
                if let Some(t) = shown.or(began) {
                    self.doubt(t);
                }
                Ok(Value::Null)
            }
            "history" => {
                let l = self.plays(together::HISTORY).to_vec();
                Ok(json!(self.covered(l)))
            }
            "skips" => {
                let l = self.plays(together::SKIPS).to_vec();
                Ok(json!(self.covered(l)))
            }
            // The genres of every album, in the order of the album list. `all` has the tiny ones too.
            "genremap" => {
                let g = self.genres.lock().unwrap();
                let tiny = if a["all"] == true { HashSet::new() } else { g.tiny() };
                let ix = self.index.lock().unwrap();
                let of: Vec<Vec<u16>> = ix.get("albums").map_or(vec![], |l| l.items.iter().map(|x| g.of.get(&album_key(&x.t, x.s.as_deref())).into_iter().flatten().filter(|n| !tiny.contains(n)).copied().collect()).collect());
                Ok(json!({ "names": g.names, "up": g.up, "of": of }))
            }
            // Outside help, unless it's been switched off.
            "near" | "fresh" | "album_by" | "release_by" if self.setting("newmusic") == false => Err("Looking for new music is switched off in Settings.".into()),
            // Who an artist is. Only asked for by hand, one artist at a time.
            "bio" => {
                let name: String = arg(&a, "artist")?;
                Ok(json!(self.outside.bio(&name, &self.titles_by(&name), now()).await?))
            }
            "near" => {
                let name: String = arg(&a, "artist")?;
                Ok(json!(self.outside.near(&name, &self.titles_by(&name), now()).await?))
            }
            // An album in Roon by exactly this artist, or nothing when that can't be told.
            "album_by" => {
                let (name, id): (String, String) = (arg(&a, "name")?, arg(&a, "id")?);
                Ok(json!(self.album_by(&name, &id).await?))
            }
            // The same for a new release: by `id`, or by the artist of that name in the library.
            "release_by" => Ok(json!(self.release_by(&arg::<crate::outside::Release>(&a, "release")?, a["id"].as_str()).await?)),
            "fresh" => {
                // The names only pick from what was fetched for everybody; they aren't sent.
                let mut mine: Vec<String> = arg(&a, "names").unwrap_or_default();
                mine.extend(self.index.lock().unwrap().get("artists").iter().flat_map(|l| l.items.iter().map(|i| i.t.clone())));
                Ok(json!(self.outside.fresh(&mine, now()).await?))
            }
            "clear_history" => {
                self.clear_history(now());
                Ok(Value::Null)
            }
            "sleep" => {
                if a["minutes"] == "song" {
                    self.sleep_after_song(arg(&a, "zone")?);
                } else {
                    self.sleep_in(arg(&a, "zone")?, arg(&a, "minutes")?);
                }
                Ok(Value::Null)
            }
            // What hum takes from this computer now. The disk is only looked through when asked.
            "usage" => {
                let hub = self.clone();
                let read = move || {
                    let model = hub.mood.pid();
                    let l = hub.meter.read(&[usage::own(), model.into_iter().collect()]);
                    let disk = (a["disk"] == true).then(|| {
                        let at = |n: &str| usage::size(&hub.dir.join(n));
                        let (covers, model, window, all) = (at("art"), at("mood"), usage::view(&hub.dir), usage::size(&hub.dir));
                        json!({ "covers": covers, "model": model, "window": window, "rest": all.saturating_sub(covers + model + if cfg!(target_os = "macos") { 0 } else { window }) })
                    });
                    json!({ "app": l[0], "model": model.map(|_| &l[1]), "disk": disk })
                };
                tokio::task::spawn_blocking(read).await.map_err(|e| e.to_string())
            }
            "usage_past" => Ok(self.past.read(a["after"].as_u64().unwrap_or(0), a["day"] == true, a["midnight"].as_u64().unwrap_or(0))),
            // The page started or ended something. Without a name it has just loaded.
            "doing" => {
                self.past.page(a["what"].as_str(), a["on"] == true);
                Ok(Value::Null)
            }
            _ if cmd.starts_with("together") => self.together_call(cmd, &a),
            _ if cmd.starts_with("mood_") => self.mood_call(cmd, &a).await,
            _ => Err(format!("unknown command: {cmd}")),
        }
    }
}

/// A glance at several lists at once, each in a session of its own.
const GLANCES: [&str; 3] = ["hum-glance", "hum-glance-2", "hum-glance-3"];
/// How much of the log goes along with "Copy details".
const LINES: usize = 400;
/// These take their time by nature.
const LONG: [&str; 4] = ["tidal_read", "tidal_best", "mood_get", "mood_make"];

/// A room, by the end of its number: enough to tell them apart.
fn room(id: &str) -> &str {
    id.get(id.len().saturating_sub(4)..).unwrap_or(id)
}

/// What somebody did, for the log. Nothing for what hum asks by itself, and for what comes in
/// dozens, like dragging the volume.
fn asked(cmd: &str, a: &Value) -> Option<String> {
    let zone = |v: &Value| v.as_str().map_or(String::new(), |z| format!(" in room {}", room(z)));
    let word = |v: &Value| v.as_str().unwrap_or("?").to_string();
    Some(match cmd {
        "play" => {
            let refs = a["refs"].as_array().map_or(0, Vec::len);
            let more = if a["onward"].is_string() { ", with the rest of the list" } else { "" };
            format!("play {} ({refs} from {}{more}){}", word(&a["act"]), word(&a["refs"][0]["h"]), zone(&a["zone"]))
        }
        "transport" => match a["method"].as_str()? {
            "seek" | "change_volume" => return None,
            m => format!("{m}{}{}", a["body"]["control"].as_str().map_or(String::new(), |c| format!(" {c}")), zone(&a["body"]["zone_or_output_id"])),
        },
        "queue_edit" => {
            let c = &a["change"];
            let (kind, ids) = c.as_object().and_then(|o| o.iter().next()).map_or((c.as_str().unwrap_or("?"), 1), |(k, v)| (k, v["ids"].as_array().map_or(0, Vec::len)));
            if kind == "look" {
                return None;
            }
            format!("queue {kind} ({ids}){}", zone(&a["zone"]))
        }
        "open" => format!("open {} (level {})", word(&a["ref"]["h"]), a["ref"]["path"].as_array().map_or(0, Vec::len)),
        "set" if a["value"].is_boolean() && !a["key"].as_str()?.starts_with("sort.in.") => format!("set {} {}", word(&a["key"]), a["value"]),
        "refresh" => format!("refresh {}", word(&a["kind"])),
        "look" if a["kind"].is_string() => format!("look for new {}", word(&a["kind"])),
        "search" | "reconnect" | "lyrics" | "onward_stop" | "stop_job" | "sleep" | "tidal_connect" | "tidal_disconnect" | "tidal_add" | "mood_make" | "clear_history" | "together_show" | "together_type" | "together_stop" | "together_end" | "together_remove" => cmd.into(),
        _ => return None,
    })
}

struct Queued {
    left: Option<u64>,
    ids: Option<HashSet<i64>>,
}

impl Queued {
    /// How many songs have joined since, though others may have finished meanwhile.
    fn gained(&self, now: &Queued) -> Option<usize> {
        // Of a long queue, only the start is known.
        let seen = |q: &Queued| q.ids.as_ref().is_some_and(|l| (l.len() as u64) < QUEUE_MAX);
        let (new, gone) = match (&self.ids, &now.ids) {
            (Some(a), Some(b)) => (Some(b.difference(a).count()), a.difference(b).count()),
            _ => (None, 0),
        };
        if seen(self) && seen(now) {
            return new;
        }
        let more = self.left.zip(now.left).map(|(a, b)| (b as usize + gone).saturating_sub(a as usize));
        more.max(new)
    }
}

/// Roon sends changes to the queue as inserts and removes, in order.
fn apply_queue(q: &mut Vec<Value>, body: &Value) {
    for c in body["changes"].as_array().into_iter().flatten() {
        let at = (c["index"].as_u64().unwrap_or(0) as usize).min(q.len());
        match c["operation"].as_str() {
            Some("remove") => {
                let end = (at + c["count"].as_u64().unwrap_or(0) as usize).min(q.len());
                q.drain(at..end);
            }
            Some("insert") => {
                let new = c["items"].as_array().cloned().unwrap_or_default();
                q.splice(at..at, new);
            }
            _ => {}
        }
    }
}

#[derive(Debug, PartialEq)]
enum Ending {
    NotYet,
    Now,
    Over,
}

/// Works out when a song ends from what Roon says about it, once a second or so.
#[derive(Default)]
struct SongEnd {
    song: String,
    said: f64,
    at: Option<std::time::Instant>,
    left: f64,
}
impl SongEnd {
    fn look(&mut self, z: &Value, t: std::time::Instant) -> Ending {
        let n = &z["now_playing"];
        let song = format!("{}{}", n["three_line"], n["length"]);
        let near = self.at.is_some() && self.left < 3.0;
        let (Some(len), pos) = (n["length"].as_f64().filter(|l| *l > 0.0), n["seek_position"].as_f64().unwrap_or(0.0)) else {
            return if near { Ending::Over } else { Ending::NotYet };
        };
        // Another song, or the same one from the top again.
        if near && (song != self.song || pos + 3.0 < self.said) {
            return Ending::Over;
        }
        let playing = z["state"] == "playing";
        if song != self.song || pos != self.said || !playing || self.at.is_none() {
            (self.song, self.said, self.at) = (song, pos, Some(t));
        }
        self.left = len - pos - if playing { t.duration_since(self.at.unwrap_or(t)).as_secs_f64().min(2.0) } else { 0.0 };
        if playing && self.left <= 0.15 { Ending::Now } else { Ending::NotYet }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sleeps_when_the_song_ends() {
        let zone = |name: &str, pos: u32, state: &str| json!({ "state": state, "now_playing": { "seek_position": pos, "length": 100, "three_line": { "line1": name } } });
        let (t, mut s) = (std::time::Instant::now(), SongEnd::default());
        let after = |ms: u64| t + Duration::from_millis(ms);
        assert_eq!(s.look(&zone("a", 50, "playing"), t), Ending::NotYet);
        // Skipped halfway: it waits for the next song instead.
        assert_eq!(s.look(&zone("b", 0, "playing"), after(100)), Ending::NotYet);
        assert_eq!(s.look(&zone("b", 99, "paused"), after(200)), Ending::NotYet);
        assert_eq!(s.look(&zone("b", 99, "paused"), after(9000)), Ending::NotYet);
        assert_eq!(s.look(&zone("b", 99, "playing"), after(9100)), Ending::NotYet);
        assert_eq!(s.look(&zone("b", 99, "playing"), after(9900)), Ending::Now);
        // Roon was already on to the next one, or the same one again.
        assert_eq!(s.look(&zone("c", 0, "playing"), after(9950)), Ending::Over);
        let mut s = SongEnd::default();
        s.look(&zone("b", 98, "playing"), t);
        assert_eq!(s.look(&zone("b", 0, "playing"), after(900)), Ending::Over);
    }

    #[test]
    fn a_paused_song_stays_where_it_was_put() {
        let now = std::time::Instant::now();
        let at = |state: &str, pos: f64, song: &str| json!({ "state": state, "now_playing": { "seek_position": pos, "three_line": { "line1": song } } });
        let mut p = Placed { song: song_of(&at("", 0.0, "a")), was: 80.0, to: 0.0, asked: None };
        assert_eq!(p.look(&at("paused", 80.0, "a"), now), Place::Show);
        assert_eq!(p.look(&at("loading", 80.0, "a"), now), Place::Show);
        assert_eq!(p.look(&at("playing", 81.0, "a"), now), Place::Ask);
        assert_eq!(p.look(&at("paused", 0.0, "a"), now), Place::Done);
        assert_eq!(p.look(&at("playing", 1.0, "a"), now), Place::Done);
        assert_eq!(p.look(&at("playing", 80.0, "b"), now), Place::Done);
        p.asked = Some(now);
        assert_eq!(p.look(&at("playing", 82.0, "a"), now), Place::Show);
        assert_eq!(p.look(&at("playing", 83.0, "a"), now + Duration::from_secs(3)), Place::Done);
    }

    #[test]
    fn jumping_ahead_is_not_listening() {
        let t = std::time::Instant::now();
        let after = |s: u64| t + Duration::from_secs(s);
        let hearing = || Hearing { song: "a".into(), pos: 0.0, seen: t, heard: 0.0, since: t, told: false, logged: None, play: serde_json::from_value(json!({ "t": "a", "a": "", "al": "", "z": "", "at": 1 })).unwrap(), len: 200.0, from: 0.0 };
        let mut h = hearing();
        h.look(10.0, after(10));
        h.look(200.0, after(11));
        h.look(150.0, after(12));
        h.look(160.0, after(22));
        assert_eq!(h.heard, 22.0);
        assert!(!h.counts());
        h.look(168.0, after(30));
        assert!(h.counts());
        // Thirty seconds, but half of a short one.
        assert!(Hearing { heard: 12.0, len: 20.0, ..hearing() }.counts());
        let mut h = hearing();
        h.look(10.0, after(10));
        h.look(200.0, after(11));
        h.look(150.0, after(12));
        h.look(160.0, after(22));
        // Another song in its place is a skip, silence isn't, and neither is one that counted.
        assert!(h.over(true).skipped());
        assert!(!hearing().over(true).skipped());
        assert!(!Hearing { heard: 20.0, pos: 199.0, ..hearing() }.over(true).skipped());
        assert!(!Hearing { heard: 12.0, from: 100.0, ..hearing() }.over(true).skipped());
        assert!(!Hearing { heard: 12.0, ..hearing() }.over(false).skipped());
        assert!(!Hearing { heard: 40.0, logged: Some(1), ..hearing() }.over(true).skipped());
        assert_eq!(Hearing { heard: 195.0, logged: Some(1), ..hearing() }.over(false).play.d, Some(200));
        assert_eq!(Hearing { heard: 95.0, logged: Some(1), ..hearing() }.over(false).play.d, None);
    }

    #[test]
    fn how_many_albums_a_genre_says_it_has() {
        assert_eq!(albums_in(Some("12 Artists, 34 Albums")), Some(34));
        assert_eq!(albums_in(Some("1,204 Albums")), Some(1204));
        assert_eq!(albums_in(Some("1 Album")), Some(1));
        assert_eq!(albums_in(Some("12 Artists")), None);
        assert_eq!(albums_in(None), None);
    }

    #[test]
    fn songs_that_joined() {
        let q = |left, ids: Option<std::ops::Range<i64>>| Queued { left, ids: ids.map(|r| r.collect()) };
        // Nothing did; one did as another finished; Roon doesn't say.
        assert_eq!(q(Some(1), Some(0..1)).gained(&q(Some(1), Some(0..1))), Some(0));
        assert_eq!(q(Some(3), Some(0..3)).gained(&q(Some(3), Some(1..4))), Some(1));
        assert_eq!(q(None, None).gained(&q(None, None)), None);
        // Another room's queue is only known by its length, and so is the end of a long one.
        assert_eq!(q(Some(3), None).gained(&q(Some(5), None)), Some(2));
        assert_eq!(q(Some(900), Some(0..500)).gained(&q(Some(901), Some(0..500))), Some(1));
        assert_eq!(q(Some(900), Some(0..500)).gained(&q(Some(900), Some(0..500))), Some(0));
    }

    #[test]
    fn queue_changes() {
        let mut q: Vec<Value> = (1..=4).map(|i| json!(i)).collect();
        apply_queue(&mut q, &json!({ "changes": [
            { "operation": "remove", "index": 0, "count": 2 },
            { "operation": "insert", "index": 1, "items": [9, 8] },
            { "operation": "remove", "index": 3, "count": 50 } ] }));
        assert_eq!(q, [json!(3), json!(9), json!(8)]);
    }
}
