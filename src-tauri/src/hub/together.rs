//! hum on two computers, kept alike: what was played on either, and the settings that are a matter of
//! taste. `nearby.rs` is the connection, `twice.rs` how two lists of plays become one.
//!
//! Each computer writes only its own list of plays, and keeps a copy of the other's beside it. So
//! nothing can be lost or doubled by sending something again, and what's shown is worked out from the
//! two. Settings go by the last change to each. What TIDAL said stays out of it (TIDAL's terms).

use std::net::SocketAddr;

use sha2::Digest;
use tokio::net::{TcpListener, TcpStream, UdpSocket};
use tokio::sync::mpsc::{UnboundedReceiver, UnboundedSender, unbounded_channel};

use super::*;
use crate::nearby::{self, Key, Line, WRONG};
use crate::vault;

/// Which list: of what was played, or of what was skipped.
pub(super) const HISTORY: usize = 0;
pub(super) const SKIPS: usize = 1;
const OWN: [&str; 2] = ["history.json", "skips.json"];
const THEIRS: [&str; 2] = ["history.other.json", "skips.other.json"];
/// So many of the latest go along each time, as how long they were heard is only known later.
const AGAIN: u64 = 200;
/// How long a code is good for, and how many wrong guesses it takes.
const CODE_FOR: u64 = 10 * 60;
const GUESSES: u8 = 3;
/// How long to look for the computer that shows the code.
const LOOK_FOR: u64 = 60;
const PING: Duration = Duration::from_secs(15);
const GONE: Duration = Duration::from_secs(45);
/// Clocks further apart than this get a mention: plays could count twice.
const CLOCKS: u64 = 25;
/// Of so many deleted mood playlists it's remembered that they were.
const GONE_MOST: usize = 1000;

/// The settings that go along. Whatever belongs to a computer, its screen or its connections isn't
/// here, and neither is what hum works out by itself.
fn shared(k: &str) -> bool {
    const ALL: [&str; 26] = [
        "menu.order", "menu.hidden", "genres.own", "genres.by", "genres.how", "artists.said", "notforme", "newmusic", "notdated", "sleeves", "pressings",
        "records", "rooms.own", "mixes", "aside", "sources", "recent", "look", "glass", "moves", "pull", "progress", "tap", "playon", "skip", "page.first",
    ];
    ALL.contains(&k) || ["sort.", "back.", "view."].iter().any(|p| k.starts_with(p))
}

/// Where a list of plays stands: `epoch` changes when it starts afresh, and `base` counts what has
/// dropped off its beginning since.
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Mark {
    epoch: String,
    base: u64,
}
impl Default for Mark {
    fn default() -> Mark {
        Mark { epoch: uuid::Uuid::new_v4().to_string(), base: 0 }
    }
}

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Peer {
    id: String,
    name: String,
    listens: bool,
    #[serde(default)]
    at: Option<SocketAddr>,
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    /// A number made up for this hum, so the other one can find it.
    id: String,
    peer: Option<Peer>,
    /// Paired, but not yet in step for the first time.
    first: bool,
    marks: [Mark; 2],
    /// Everything played up to here was cleared, on either.
    cleared: u64,
    /// When each setting was last changed, in milliseconds.
    stamps: HashMap<String, u64>,
    /// When hum first looked through the library: albums it found then count as old.
    looked: Option<u64>,
    /// When each mood playlist was last changed, and when others were deleted, in milliseconds.
    lists: HashMap<String, u64>,
    gone: HashMap<String, u64>,
    /// When the two were last in step.
    last: u64,
}
impl Default for Kept {
    fn default() -> Kept {
        Kept { id: uuid::Uuid::new_v4().to_string(), peer: None, first: false, marks: Default::default(), cleared: 0, stamps: HashMap::new(), looked: None, lists: HashMap::new(), gone: HashMap::new(), last: 0 }
    }
}

/// The copy of the other computer's list.
#[derive(Default, Clone, Serialize, Deserialize)]
struct Theirs {
    epoch: String,
    base: u64,
    plays: Vec<Play>,
}
impl Theirs {
    fn end(&self) -> u64 {
        self.base + self.plays.len() as u64
    }
    /// Takes in a piece of the list. False if it doesn't join up, and more is needed.
    fn take(&mut self, epoch: String, base: u64, start: u64, plays: Vec<Play>) -> bool {
        if self.epoch != epoch {
            if start != base {
                return false;
            }
            *self = Theirs { epoch, base, plays };
            return true;
        }
        if start < self.base || start > self.end() {
            if start != base {
                return false;
            }
            (self.base, self.plays) = (base, plays);
            return true;
        }
        self.plays.truncate((start - self.base) as usize);
        self.plays.extend(plays);
        let gone = (base.saturating_sub(self.base) as usize).min(self.plays.len());
        self.plays.drain(..gone);
        self.base = self.base.max(base);
        true
    }
}

/// How much of a list somebody has.
#[derive(Clone, Serialize, Deserialize, Default)]
struct Have {
    epoch: String,
    end: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "lowercase")]
enum Said {
    Hello { name: String, now: u64, first: bool, plays: u64, have: [Have; 2], cleared: u64, settings: HashMap<String, (u64, Value)>, looked: u64, seen: HashMap<String, u64>,
        // From 0.10 on: which mood playlists there are, and which no longer.
        #[serde(default)] lists: HashMap<String, u64>, #[serde(default)] gone: HashMap<String, u64> },
    /// A mood playlist, or that one was deleted.
    List { at: u64, list: Value },
    Gone { id: String, at: u64 },
    Plays { which: usize, epoch: String, base: u64, start: u64, plays: Vec<Play> },
    /// A piece that came didn't join up with what's there.
    Want { which: usize, have: Have },
    Set { key: String, at: u64, value: Value },
    Clear { at: u64 },
    /// The two are no longer a pair.
    Bye,
    Ping,
    /// From a newer hum.
    #[serde(other)]
    Other,
}

/// What the open connection is told to send.
enum Tell {
    Plays(usize),
    Set(String),
    List(String),
    Clear(u64),
    Bye,
}

#[derive(Clone)]
struct Pairing {
    code: String,
    /// The code is shown here; otherwise it was typed here.
    shows: bool,
    until: u64,
    wrong: u8,
}

#[derive(Default)]
struct Now {
    pairing: Option<Pairing>,
    /// To the open connection, and which one that is.
    link: Option<(u64, UnboundedSender<Tell>)>,
    links: u64,
    error: Option<String>,
    /// How many seconds the other clock is off.
    clocks: u64,
}

pub(super) struct Together {
    dir: PathBuf,
    kept: Mutex<Kept>,
    theirs: Mutex<[Theirs; 2]>,
    /// Both lists as one, once somebody asked. Held while it's worked out, so it can't be out of date.
    both: Mutex<[Option<Arc<Vec<Play>>>; 2]>,
    now: Mutex<Now>,
    key: Mutex<Option<Key>>,
    changed: Notify,
    /// One try to pair at a time.
    trying: tokio::sync::Mutex<()>,
}

fn ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

impl Together {
    pub fn new(dir: &std::path::Path) -> Together {
        let kept: Kept = store::read(&dir.join("together.json"));
        let theirs = THEIRS.map(|f| if kept.peer.is_some() { store::read(&dir.join(f)) } else { Theirs::default() });
        let key = kept.peer.is_some().then(|| vault::read(&dir.join("together.key"))).flatten().and_then(|k| from_hex(&k));
        Together { dir: dir.into(), kept: Mutex::new(kept), theirs: Mutex::new(theirs), both: Mutex::default(), now: Mutex::default(), key: Mutex::new(key), changed: Notify::new(), trying: Default::default() }
    }
    fn save(&self) {
        store::write(&self.dir.join("together.json"), &*self.kept.lock().unwrap());
    }
    fn peer(&self) -> Option<Peer> {
        self.kept.lock().unwrap().peer.clone()
    }
    fn send(&self, t: Tell) {
        if let Some((_, l)) = &self.now.lock().unwrap().link {
            let _ = l.send(t);
        }
    }
    fn pairing(&self) -> Option<Pairing> {
        self.now.lock().unwrap().pairing.clone().filter(|p| p.until > now())
    }
    fn have(&self) -> [Have; 2] {
        self.theirs.lock().unwrap().each_ref().map(|t| Have { epoch: t.epoch.clone(), end: t.end() })
    }
}

fn hex(k: &Key) -> String {
    k.iter().map(|b| format!("{b:02x}")).collect()
}
fn from_hex(s: &str) -> Option<Key> {
    let b: Option<Vec<u8>> = (0..s.len() / 2).map(|n| u8::from_str_radix(s.get(n * 2..n * 2 + 2)?, 16).ok()).collect();
    b?.try_into().ok()
}

/// The two sides of a greeting, the same for both.
fn about(what: &str, caller: &str, called: &str) -> Vec<u8> {
    sha2::Sha256::digest(json!([what, caller, called]).to_string()).to_vec()
}

/// Takes out the covers that came from TIDAL, wherever they are in a playlist.
fn without_tidal(v: &mut Value) {
    match v {
        Value::Object(o) => {
            o.retain(|k, v| k != "k" || !v.as_str().is_some_and(|s| s.starts_with("tidal_")));
            o.values_mut().for_each(without_tidal);
        }
        Value::Array(l) => l.iter_mut().for_each(without_tidal),
        _ => {}
    }
}

/// Two values of one setting from before the two knew each other. `a` is the one that counts; from
/// `b` comes what `a` doesn't have, in the settings that are collections.
fn merged(k: &str, a: &Value, b: &Value) -> Value {
    if a.is_null() {
        return b.clone();
    }
    match (k, a, b) {
        ("recent", Value::Object(x), Value::Object(y)) => {
            let mut out = Map::new();
            for kind in x.keys().chain(y.keys()) {
                let mut l: Vec<&Value> = [x, y].iter().filter_map(|o| o.get(kind)?.as_array()).flatten().collect();
                l.sort_by_key(|v| std::cmp::Reverse(v["at"].as_u64().unwrap_or(0)));
                let mut named = HashSet::new();
                l.retain(|v| named.insert((v["t"].to_string(), v["s"].to_string())));
                out.insert(kind.clone(), l.into_iter().take(12).cloned().collect());
            }
            Value::Object(out)
        }
        ("sleeves" | "pressings" | "rooms.own", Value::Object(x), Value::Object(y)) => {
            let mut out = y.clone();
            out.extend(x.clone());
            Value::Object(out)
        }
        ("genres.own" | "artists.said" | "notforme" | "notdated" | "mixes" | "aside", Value::Array(x), Value::Array(y)) => {
            let same = |p: &Value, q: &Value| if p["id"].is_string() { p["id"] == q["id"] || p["name"] == q["name"] } else { p == q };
            let more = y.iter().filter(|q| !x.iter().any(|p| same(p, q)));
            Value::Array(x.iter().chain(more).cloned().collect())
        }
        _ => a.clone(),
    }
}

/// When an album was first seen, from what two computers know. 0 is for those there at the first
/// look, which was at `fa` and `fb`.
fn first_seen(a: Option<u64>, fa: u64, b: Option<u64>, fb: u64) -> Option<u64> {
    // Old to the one that came later only means that it's from before that.
    let known = |x: Option<u64>, f: u64, other: Option<u64>, of: u64| if x == Some(0) && f > of && other != Some(0) { Some(f) } else { x };
    let (a, b) = (known(a, fa, b, fb), known(b, fb, a, fa));
    a.into_iter().chain(b).min()
}

impl Hub {
    // ---- What the rest of hum asks and tells ----

    /// Everything played, or skipped, on either computer.
    pub(super) fn plays(&self, which: usize) -> Arc<Vec<Play>> {
        let mut both = self.together.both.lock().unwrap();
        if let Some(l) = &both[which] {
            return l.clone();
        }
        let own = self.own(which).lock().unwrap().clone();
        let theirs = self.together.theirs.lock().unwrap()[which].plays.clone();
        let l = Arc::new(if theirs.is_empty() {
            own
        } else {
            let from = self.together.kept.lock().unwrap().cleared;
            let theirs: Vec<Play> = theirs.into_iter().filter(|p| p.at > from).collect();
            twice::together(&own, &theirs)
        });
        both[which] = Some(l.clone());
        l
    }
    fn own(&self, which: usize) -> &Mutex<Vec<Play>> {
        if which == HISTORY { &self.history } else { &self.skips }
    }
    fn stale(&self) {
        *self.together.both.lock().unwrap() = Default::default();
    }

    /// So many dropped off the beginning of a list, as it got too long.
    pub(super) fn dropped(&self, which: usize, n: usize) {
        if n > 0 {
            self.together.kept.lock().unwrap().marks[which].base += n as u64;
            self.together.save();
        }
    }
    /// Something new is in one of the lists.
    pub(super) fn noted(&self, which: usize) {
        self.together.both.lock().unwrap()[which] = None;
        self.together.send(Tell::Plays(which));
    }
    pub(super) fn first_look(&self, t: u64) {
        self.together.kept.lock().unwrap().looked = Some(t);
        self.together.save();
    }

    pub(super) fn setting_changed(&self, k: &str) {
        if !shared(k) {
            return;
        }
        {
            let mut s = self.together.kept.lock().unwrap();
            let at = s.stamps.entry(k.into()).or_default();
            *at = ms().max(*at + 1);
        }
        self.together.save();
        self.together.send(Tell::Set(k.into()));
    }

    /// The page changed these mood playlists, or deleted them.
    pub(super) fn lists_changed(&self, ids: &[String]) {
        let there = self.lists();
        {
            let mut k = self.together.kept.lock().unwrap();
            for id in ids {
                let at = ms().max(k.lists.remove(id).max(k.gone.remove(id)).unwrap_or(0) + 1);
                if there.contains_key(id) { &mut k.lists } else { &mut k.gone }.insert(id.clone(), at);
            }
            if k.gone.len() > GONE_MOST {
                let mut l: Vec<u64> = k.gone.values().copied().collect();
                l.sort_unstable();
                let from = l[l.len() - GONE_MOST];
                k.gone.retain(|_, t| *t >= from);
            }
        }
        self.together.save();
        for id in ids {
            self.together.send(Tell::List(id.clone()));
        }
    }
    /// One of them, as it goes to the other computer. TIDAL's covers stay here.
    fn list_for(&self, id: &str) -> Said {
        let list = self.lists().remove(id);
        let k = self.together.kept.lock().unwrap();
        match list {
            Some(mut list) => {
                without_tidal(&mut list);
                Said::List { at: k.lists.get(id).copied().unwrap_or(1), list }
            }
            None => Said::Gone { id: id.into(), at: k.gone.get(id).copied().unwrap_or(0) },
        }
    }
    /// Takes one in, or out, if that's newer than what's known here.
    fn take_list(&self, id: &str, at: u64, list: Option<Value>) -> bool {
        {
            let there = self.lists().contains_key(id);
            let mut k = self.together.kept.lock().unwrap();
            let known = k.lists.get(id).copied().unwrap_or(there as u64).max(k.gone.get(id).copied().unwrap_or(0));
            if id.is_empty() || at <= known {
                return false;
            }
            k.lists.remove(id);
            k.gone.remove(id);
            if list.is_some() { &mut k.lists } else { &mut k.gone }.insert(id.into(), at);
        }
        match list {
            Some(l) => self.change_lists(vec![l], &[]),
            None => self.change_lists(vec![], &[id.to_string()]),
        }
        true
    }
    fn tell_lists(&self) {
        self.together.save();
        let kept = self.moods.lock().unwrap().kept.clone();
        self.tell("moods", json!(kept));
    }

    pub(super) fn clear_history(&self, at: u64) {
        self.forget_plays(at);
        self.together.send(Tell::Clear(at));
    }
    /// Forgets everything up to then, here.
    fn forget_plays(&self, at: u64) {
        {
            let mut k = self.together.kept.lock().unwrap();
            k.cleared = k.cleared.max(at);
            k.marks = Default::default();
        }
        self.together.save();
        for (which, name) in OWN.iter().enumerate() {
            let mut l = self.own(which).lock().unwrap();
            l.retain(|p| p.at > at);
            store::write(&self.dir.join(name), &*l);
        }
        self.keep_theirs(|t| *t = Default::default());
        self.stale();
        self.tell("history", Value::Null);
    }
    fn keep_theirs(&self, f: impl FnOnce(&mut [Theirs; 2])) {
        let mut t = self.together.theirs.lock().unwrap();
        f(&mut t);
        for (l, name) in t.iter().zip(THEIRS) {
            let at = self.dir.join(name);
            if l.epoch.is_empty() { drop(std::fs::remove_file(at)) } else { store::write(&at, l) }
        }
    }

    // ---- The page in Settings ----

    pub(super) fn together_call(self: &Arc<Self>, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "together" => return Ok(self.together_value()),
            "together_show" => self.pair_with(nearby::code(), true, CODE_FOR),
            "together_type" => {
                let code: String = arg::<String>(a, "code")?.chars().filter(char::is_ascii_digit).collect();
                if code.len() != 6 {
                    return Err("The code has six digits.".into());
                }
                self.pair_with(code, false, LOOK_FOR);
            }
            "together_stop" => {
                let mut n = self.together.now.lock().unwrap();
                (n.pairing, n.error) = (None, None);
            }
            "together_end" => {
                self.together.send(Tell::Bye);
                self.part();
            }
            _ => return Err(format!("unknown command: {cmd}")),
        }
        self.together.changed.notify_one();
        self.tell_together();
        Ok(Value::Null)
    }
    fn pair_with(&self, code: String, shows: bool, long: u64) {
        let mut n = self.together.now.lock().unwrap();
        (n.pairing, n.error) = (Some(Pairing { code, shows, until: now() + long, wrong: 0 }), None);
    }
    fn together_value(&self) -> Value {
        let pairing = self.together.pairing().map(|p| json!({ "code": p.shows.then_some(p.code), "until": p.until }));
        let n = self.together.now.lock().unwrap();
        let k = self.together.kept.lock().unwrap();
        json!({ "peer": k.peer.as_ref().map(|p| &p.name), "on": n.link.is_some(), "last": k.last, "pairing": pairing, "error": n.error, "clocks": if n.clocks > CLOCKS { n.clocks } else { 0 } })
    }
    fn tell_together(&self) {
        self.tell("together", self.together_value());
    }
    fn together_error(&self, e: Option<&str>) {
        let changed = {
            let mut n = self.together.now.lock().unwrap();
            let c = n.error.as_deref() != e;
            n.error = e.map(str::to_string);
            c
        };
        if changed {
            self.tell_together();
        }
    }

    /// No longer a pair. What came from the other computer stays, as if it had been noted here.
    fn part(&self) {
        for (which, name) in OWN.iter().enumerate() {
            let all = self.plays(which);
            let mut l = self.own(which).lock().unwrap();
            let most = if which == HISTORY { HISTORY_MAX } else { SKIPS_MAX };
            *l = all[all.len().saturating_sub(most)..].to_vec();
            store::write(&self.dir.join(name), &*l);
        }
        {
            let mut k = self.together.kept.lock().unwrap();
            (k.peer, k.first, k.last, k.marks) = (None, false, 0, Default::default());
        }
        self.together.save();
        *self.together.key.lock().unwrap() = None;
        let _ = std::fs::remove_file(self.dir.join("together.key"));
        self.keep_theirs(|t| *t = Default::default());
        self.stale();
        {
            let mut n = self.together.now.lock().unwrap();
            // The connection sends what it still has to, and then ends as nobody can tell it more.
            (n.link, n.error, n.clocks) = (None, None, 0);
        }
        self.note("Sync: no longer paired");
        self.together.changed.notify_one();
        self.tell_together();
        self.tell("history", Value::Null);
    }

    fn joined_up(&self, peer: Peer, key: Key) {
        if self.together.peer().is_some() {
            self.part();
        }
        if !vault::write(&self.dir.join("together.key"), &hex(&key)) {
            self.note("Sync: the key couldn't be kept, so it's only for as long as hum is open");
        }
        *self.together.key.lock().unwrap() = Some(key);
        {
            let mut k = self.together.kept.lock().unwrap();
            (k.peer, k.first) = (Some(peer), true);
        }
        self.together.save();
        {
            let mut n = self.together.now.lock().unwrap();
            (n.pairing, n.error) = (None, None);
        }
        self.note("Sync: paired");
        self.together.changed.notify_one();
        self.tell_together();
    }

    // ---- Finding each other ----

    /// Where others find this hum, and whether they can. Only tests have two on one computer.
    fn nearby(&self) -> (u16, bool) {
        let s = self.setting("nearby");
        (s["port"].as_u64().map_or(nearby::PORT, |p| p as u16), s["listens"].as_bool().unwrap_or(nearby::LISTENS))
    }

    /// Nothing at all goes over the network until a code is shown or typed.
    pub(super) async fn together_loop(self: Arc<Self>) {
        let mut server: Option<tokio::task::JoinHandle<()>> = None;
        let mut wait = 2;
        loop {
            let ((port, listens), pairing, peer) = (self.nearby(), self.together.pairing(), self.together.peer());
            self.pairing_over();
            if pairing.is_none() && peer.is_none() {
                if let Some(s) = server.take() {
                    s.abort();
                }
                self.together.changed.notified().await;
                continue;
            }
            if listens && server.as_ref().is_none_or(|s| s.is_finished()) {
                server = Some(tokio::spawn(self.clone().serve(port)));
            }
            let on = self.together.now.lock().unwrap().link.is_some();
            let every = if let Some(p) = pairing {
                self.try_to_pair(port, listens, &p).await;
                wait = 2;
                1
            } else if let Some(p) = peer.filter(|p| !on && self.calls(listens, p)) {
                wait = if self.try_to_call(port, p).await { 2 } else { (wait * 2).min(30) };
                wait
            } else {
                wait = 2;
                30
            };
            tokio::select! {
                _ = self.together.changed.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(every)) => {}
            }
        }
    }
    /// Of two that can both be called, one calls.
    fn calls(&self, listens: bool, p: &Peer) -> bool {
        p.listens && (!listens || self.together.kept.lock().unwrap().id < p.id)
    }
    /// Takes away a code that's out of date.
    fn pairing_over(&self) {
        let over = {
            let mut n = self.together.now.lock().unwrap();
            let over = n.pairing.as_ref().is_some_and(|p| p.until <= now());
            if over {
                let shows = n.pairing.take().is_some_and(|p| p.shows);
                n.error = Some(if shows { "Nobody typed the code in time. You can show a new one.".into() } else { "Couldn't find a hum that shows a code. Both have to be open, on the same home network.".into() });
            }
            over
        };
        if over {
            self.tell_together();
        }
    }

    async fn serve(self: Arc<Self>, port: u16) {
        let id = self.together.kept.lock().unwrap().id.clone();
        let l = match TcpListener::bind(("0.0.0.0", port)).await {
            Ok(l) => l,
            // Something else has that one. The answer to who's looking says which it is.
            Err(_) => match TcpListener::bind("0.0.0.0:0").await {
                Ok(l) => l,
                Err(e) => return self.note(&format!("Sync: can't be called ({e})")),
            },
        };
        let mut jobs = tokio::task::JoinSet::new();
        let at = l.local_addr().map_or(port, |a| a.port());
        match UdpSocket::bind(("0.0.0.0", port)).await {
            Ok(u) => drop(jobs.spawn(nearby::answer(u, id, at))),
            Err(e) => self.note(&format!("Sync: can't be found ({e})")),
        }
        // Whoever connects and says nothing can't keep others out for long.
        let room = Arc::new(tokio::sync::Semaphore::new(8));
        loop {
            let Ok((s, from)) = l.accept().await else {
                tokio::time::sleep(Duration::from_millis(500)).await;
                continue;
            };
            if !nearby::near(from.ip()) {
                continue;
            }
            let Ok(seat) = room.clone().try_acquire_owned() else { continue };
            let hub = self.clone();
            // On its own: the connection outlives this when it's no longer to be found.
            tokio::spawn(async move {
                let _ = s.set_nodelay(true);
                match hub.called(s).await {
                    Ok(Some((line, id))) => {
                        drop(seat);
                        hub.in_step(line, id).await;
                    }
                    Ok(None) => {}
                    Err(e) => hub.note(&format!("Sync: a call came to nothing. {e}")),
                }
            });
        }
    }

    /// Somebody called: to pair, or, if it's the other one of the pair, to get in step.
    async fn called(self: &Arc<Self>, mut s: TcpStream) -> Result<Option<(Line, String)>, String> {
        let hi = nearby::receive_json(&mut s).await?;
        let (id, want) = (hi["id"].as_str().unwrap_or("").to_string(), hi["want"].as_str().unwrap_or(""));
        let me = self.together.kept.lock().unwrap().id.clone();
        let no = |why: &str| json!({ "no": why }).to_string();
        if want == "sync" {
            let key = self.together.peer().filter(|p| p.id == id).and(*self.together.key.lock().unwrap());
            let Some(key) = key else {
                nearby::send(&mut s, no("unknown").as_bytes()).await?;
                return Ok(None);
            };
            nearby::send(&mut s, b"{}").await?;
            return Ok(Some((nearby::lock(s, &key, false, &about("sync", &id, &me)).await?, id)));
        }
        let one = self.together.trying.try_lock();
        // The code is shown on one and typed on the other.
        let p = self.together.pairing().filter(|p| want == "pair" && one.is_ok() && !id.is_empty() && id != me && hi["shows"] == !p.shows);
        let Some(p) = p else {
            nearby::send(&mut s, no("busy").as_bytes()).await?;
            return Ok(None);
        };
        nearby::send(&mut s, b"{}").await?;
        self.pair(s, &p, false, &id, &me).await?;
        Ok(None)
    }

    async fn try_to_pair(self: &Arc<Self>, port: u16, listens: bool, p: &Pairing) {
        let me = self.together.kept.lock().unwrap().id.clone();
        for (id, at) in nearby::find(port, Duration::from_millis(900)).await {
            if id == me || (listens && me > id) {
                continue;
            }
            let r = async {
                let _one = self.together.trying.lock().await;
                let mut s = nearby::call(at).await?;
                nearby::send(&mut s, json!({ "v": 1, "id": me, "want": "pair", "shows": p.shows }).to_string().as_bytes()).await?;
                if nearby::receive_json(&mut s).await?["no"].is_string() {
                    return Ok(());
                }
                self.pair(s, p, true, &me, &id).await
            };
            if let Err(e) = r.await {
                self.note(&format!("Sync: pairing didn't work. {e}"));
            }
            if self.together.pairing().is_none_or(|x| x.code != p.code) {
                return;
            }
        }
    }

    /// With the same code on both sides, they agree on a key to keep.
    async fn pair(self: &Arc<Self>, mut s: TcpStream, p: &Pairing, calling: bool, caller: &str, called: &str) -> Result<(), String> {
        self.guess(p);
        let at = s.peer_addr().ok();
        let r = async {
            let key = nearby::from_code(&mut s, &p.code).await?;
            let mut line = nearby::lock(s, &key, calling, &about("pair", caller, called)).await?;
            let me = json!({ "name": nearby::name(), "listens": self.nearby().1 });
            let slow = || "The other computer took too long.".to_string();
            // The one that was called makes the key, and keeps it once the other one has.
            let (key, them) = if calling {
                let v: Value = tokio::time::timeout(nearby::STEP, line.hear()).await.map_err(|_| slow())??;
                let key = v["key"].as_str().and_then(from_hex).ok_or("There was no key.")?;
                line.say(&me).await?;
                (key, v)
            } else {
                let key: Key = nearby::random();
                let mut v = me;
                v["key"] = json!(hex(&key));
                line.say(&v).await?;
                (key, tokio::time::timeout(nearby::STEP, line.hear::<Value>()).await.map_err(|_| slow())??)
            };
            let name: String = them["name"].as_str().unwrap_or("").chars().take(60).collect();
            let (id, listens) = (if calling { called } else { caller }, them["listens"] == true);
            // Where it called from isn't where it can be called.
            Ok((Peer { id: id.into(), name, listens, at: at.filter(|_| calling) }, key))
        }
        .await;
        match r {
            Ok((peer, key)) => {
                self.joined_up(peer, key);
                Ok(())
            }
            Err(e) => {
                self.guessed_wrong(p, e == WRONG);
                Err(e)
            }
        }
    }
    /// Counts before anything is known, so that hanging up doesn't make a guess free.
    fn guess(&self, p: &Pairing) {
        let mut n = self.together.now.lock().unwrap();
        if let Some(x) = n.pairing.as_mut().filter(|x| x.code == p.code) {
            x.wrong += 1;
        }
    }
    fn guessed_wrong(&self, p: &Pairing, wrong: bool) {
        {
            let mut n = self.together.now.lock().unwrap();
            let Some(x) = n.pairing.as_mut().filter(|x| x.code == p.code) else { return };
            if !p.shows {
                if !wrong && x.wrong < GUESSES {
                    return;
                }
                n.pairing = None;
                n.error = Some("That code didn't match. Look at the other computer and type it again.".into());
            } else if x.wrong >= GUESSES {
                (x.code, x.wrong) = (nearby::code(), 0);
                n.error = Some("The code was typed wrong a few times, so here's a new one.".into());
            } else {
                return;
            }
        }
        self.tell_together();
    }

    // ---- In step ----

    /// True once it's connected.
    async fn try_to_call(self: &Arc<Self>, port: u16, p: Peer) -> bool {
        let Some(key) = *self.together.key.lock().unwrap() else {
            self.together_error(Some("The key for the other computer is gone. Unpair, and pair the two again."));
            return false;
        };
        let me = self.together.kept.lock().unwrap().id.clone();
        // Where it was the last time, and only then the whole network.
        for looked in [false, true] {
            let to: Vec<SocketAddr> = if looked {
                nearby::find(port, Duration::from_millis(1200)).await.into_iter().filter(|f| f.0 == p.id).map(|f| f.1).collect()
            } else {
                p.at.into_iter().collect()
            };
            for at in to {
                let r = async {
                    let mut s = nearby::call(at).await?;
                    nearby::send(&mut s, json!({ "v": 1, "id": me, "want": "sync" }).to_string().as_bytes()).await?;
                    if nearby::receive_json(&mut s).await?["no"].is_string() {
                        return Ok(None);
                    }
                    nearby::lock(s, &key, true, &about("sync", &me, &p.id)).await.map(Some)
                };
                match r.await {
                    Ok(Some(line)) => {
                        if let Some(p) = &mut self.together.kept.lock().unwrap().peer {
                            p.at = Some(at);
                        }
                        let (hub, id) = (self.clone(), p.id.clone());
                        tokio::spawn(async move { hub.in_step(line, id).await });
                        return true;
                    }
                    // Anybody could say that, so it's only passed on. Right after pairing it's a moment behind.
                    Ok(None) if looked => self.together_error(Some("The other computer no longer knows this one. Unpair, and pair the two again.")),
                    Ok(None) => {}
                    Err(e) => self.note(&format!("Sync: couldn't connect. {e}")),
                }
            }
        }
        false
    }

    /// Runs for as long as both are open.
    async fn in_step(self: Arc<Self>, mut line: Line, id: String) {
        let (tx, rx) = unbounded_channel();
        let me = {
            let mut n = self.together.now.lock().unwrap();
            n.links += 1;
            n.link = Some((n.links, tx));
            n.links
        };
        self.note("Sync: connected");
        self.together_error(None);
        let r = self.talk(&mut line, rx, &id).await;
        let last = {
            let mut n = self.together.now.lock().unwrap();
            let mine = n.link.as_ref().is_some_and(|l| l.0 == me);
            if mine {
                n.link = None;
            }
            mine
        };
        self.note(&format!("Sync: over. {}", r.err().unwrap_or_default()));
        if last {
            self.together.save();
            self.together.changed.notify_one();
            self.tell_together();
        }
    }

    async fn talk(self: &Arc<Self>, line: &mut Line, mut rx: UnboundedReceiver<Tell>, id: &str) -> Result<(), String> {
        line.say(&self.hello()).await?;
        let mut heard = Instant::now();
        let mut ping = tokio::time::interval(PING);
        loop {
            tokio::select! {
                // First what's to be said: a goodbye mustn't get lost.
                biased;
                t = rx.recv() => match t {
                    Some(Tell::Plays(w)) => {
                        let v = self.piece(w, None);
                        line.say(&v).await?;
                    }
                    Some(Tell::Set(key)) => {
                        let (at, value) = (self.together.kept.lock().unwrap().stamps.get(&key).copied().unwrap_or(0), self.setting(&key));
                        line.say(&Said::Set { key, at, value }).await?;
                    }
                    Some(Tell::List(id)) => {
                        let v = self.list_for(&id);
                        line.say(&v).await?;
                    }
                    Some(Tell::Clear(at)) => line.say(&Said::Clear { at }).await?,
                    Some(Tell::Bye) => line.say(&Said::Bye).await?,
                    // Unpaired, or there's a newer connection.
                    None => return Ok(()),
                },
                m = line.hear::<Said>() => {
                    heard = Instant::now();
                    // It may have been unpaired here with something still on its way.
                    if self.together.peer().is_none_or(|p| p.id != id) {
                        return Ok(());
                    }
                    for v in self.heard_from(m?) {
                        line.say(&v).await?;
                    }
                }
                _ = ping.tick() => {
                    if heard.elapsed() > GONE {
                        return Err("Nothing more came.".into());
                    }
                    line.say(&Said::Ping).await?;
                }
            }
        }
    }

    fn hello(&self) -> Said {
        let settings = self.saved.lock().unwrap().settings.clone();
        let plays = self.history.lock().unwrap().len() as u64;
        let seen = self.seen.lock().unwrap().clone();
        let have = self.together.have();
        let there = self.lists();
        let k = self.together.kept.lock().unwrap();
        let settings = settings.into_iter().filter(|(n, _)| shared(n)).map(|(n, v)| (k.stamps.get(&n).copied().unwrap_or(0), n, v)).map(|(at, n, v)| (n, (at, v))).collect();
        Said::Hello { name: nearby::name(), now: now(), first: k.first, plays, have, cleared: k.cleared, settings, looked: looked(k.looked, &seen), seen,
            lists: there.into_keys().map(|id| (k.lists.get(&id).copied().unwrap_or(1), id)).map(|(at, id)| (id, at)).collect(), gone: k.gone.clone() }
    }

    /// The part of a list that somebody lacks: all of it, or what's new since `have` with the last few
    /// before that. Without `have`, just the last few.
    fn piece(&self, which: usize, have: Option<&Have>) -> Said {
        let l = self.own(which).lock().unwrap();
        let mark = self.together.kept.lock().unwrap().marks[which].clone();
        let end = mark.base + l.len() as u64;
        let from = match have {
            Some(h) if h.epoch != mark.epoch || h.end > end => mark.base,
            Some(h) => h.end.saturating_sub(AGAIN),
            None => end.saturating_sub(AGAIN),
        };
        let start = from.max(mark.base);
        Said::Plays { which, epoch: mark.epoch, base: mark.base, start, plays: l[(start - mark.base) as usize..].to_vec() }
    }

    /// Takes in what the other one said, and gives what to answer.
    fn heard_from(&self, m: Said) -> Vec<Said> {
        match m {
            Said::Hello { name, now: theirs, first, plays, have, cleared, settings, looked, seen, lists, gone } => {
                self.together.now.lock().unwrap().clocks = theirs.abs_diff(now());
                if cleared > self.together.kept.lock().unwrap().cleared {
                    self.forget_plays(cleared);
                }
                self.take_settings(settings, first, plays);
                self.take_seen(looked, seen);
                {
                    let mut k = self.together.kept.lock().unwrap();
                    (k.first, k.last) = (false, now());
                    if let Some(p) = &mut k.peer {
                        p.name = name.chars().take(60).collect();
                    }
                }
                self.together.save();
                self.tell_together();
                let went = gone.into_iter().filter(|(id, at)| self.take_list(id, *at, None)).count();
                if went > 0 {
                    self.tell_lists();
                }
                let mut out: Vec<Said> = [HISTORY, SKIPS].map(|w| self.piece(w, Some(&have[w]))).into();
                // The playlists it lacks, or has as they were before.
                let mine = self.lists();
                let k = self.together.kept.lock().unwrap();
                let new: Vec<&String> = mine.keys().filter(|id| k.lists.get(*id).copied().unwrap_or(1) > lists.get(*id).copied().unwrap_or(0)).collect();
                drop(k);
                out.extend(new.into_iter().map(|id| self.list_for(id)));
                out
            }
            Said::List { at, list } => {
                let id = list["id"].as_str().unwrap_or("").to_string();
                if self.take_list(&id, at, Some(list)) {
                    self.tell_lists();
                }
                vec![]
            }
            Said::Gone { id, at } => {
                if self.take_list(&id, at, None) {
                    self.tell_lists();
                }
                vec![]
            }
            Said::Plays { which: which @ 0..=1, epoch, base, start, plays } => {
                let mut fits = true;
                let some = !plays.is_empty();
                self.keep_one(which, |t| fits = t.take(epoch, base, start, plays));
                if !fits {
                    // All of it, then.
                    return vec![Said::Want { which, have: Have::default() }];
                }
                self.together.both.lock().unwrap()[which] = None;
                self.together.kept.lock().unwrap().last = now();
                if which == HISTORY && some {
                    self.tell("history", Value::Null);
                }
                self.tell_together();
                vec![]
            }
            Said::Want { which: which @ 0..=1, have } => vec![self.piece(which, Some(&have))],
            Said::Set { key, at, value } => {
                let old = self.together.kept.lock().unwrap().stamps.get(&key).copied().unwrap_or(0);
                if shared(&key) && at > old {
                    self.take_setting(&key, at, value);
                    self.together.save();
                    self.save();
                }
                vec![]
            }
            Said::Clear { at } => {
                if at > self.together.kept.lock().unwrap().cleared {
                    self.forget_plays(at);
                }
                [HISTORY, SKIPS].map(|w| self.piece(w, Some(&Have::default()))).into()
            }
            Said::Bye => {
                self.part();
                vec![]
            }
            Said::Plays { .. } | Said::Want { .. } | Said::Ping | Said::Other => vec![],
        }
    }
    fn keep_one(&self, which: usize, f: impl FnOnce(&mut Theirs)) {
        let mut t = self.together.theirs.lock().unwrap();
        f(&mut t[which]);
        store::write(&self.dir.join(THEIRS[which]), &t[which]);
    }

    fn take_settings(&self, theirs: HashMap<String, (u64, Value)>, first: bool, plays: u64) {
        let mine = self.saved.lock().unwrap().settings.clone();
        let own = self.history.lock().unwrap().len() as u64;
        let (first, stamps, wins) = {
            let k = self.together.kept.lock().unwrap();
            let id = k.peer.as_ref().map(|p| p.id.clone()).unwrap_or_default();
            // The hum that's been in use the longest counts, until there's something to go by.
            (first || k.first, k.stamps.clone(), (own, &k.id) > (plays, &id))
        };
        for (key, (at, value)) in theirs {
            let was = stamps.get(&key).copied().unwrap_or(0);
            let old = mine.get(&key).cloned().unwrap_or(Value::Null);
            if !shared(&key) || (old == value && at == was) {
                continue;
            }
            if first {
                let new = if wins { merged(&key, &old, &value) } else { merged(&key, &value, &old) };
                self.take_setting(&key, at.max(was).max(1), new);
            } else if at > was || (at == was && value.to_string() > old.to_string()) {
                self.take_setting(&key, at, value);
            }
        }
        self.save();
    }
    fn take_setting(&self, key: &str, at: u64, value: Value) {
        self.together.kept.lock().unwrap().stamps.insert(key.into(), at);
        let was = self.saved.lock().unwrap().settings.insert(key.into(), value.clone());
        if was.as_ref() == Some(&value) {
            return;
        }
        if key == "playon" && value == false {
            self.onward_end_all();
        }
        self.tell("setting", json!({ "key": key, "value": value, "from": "other" }));
    }

    /// When albums came into the library: whichever saw one first is right.
    fn take_seen(&self, theirs: u64, l: HashMap<String, u64>) {
        let first = {
            let mut seen = self.seen.lock().unwrap();
            let mine = looked(self.together.kept.lock().unwrap().looked, &seen);
            let keys: HashSet<String> = seen.keys().chain(l.keys()).cloned().collect();
            let new: HashMap<String, u64> = keys.into_iter().filter_map(|k| first_seen(seen.get(&k).copied(), mine, l.get(&k).copied(), theirs).map(|t| (k, t))).collect();
            if new == *seen {
                None
            } else {
                store::write(&self.dir.join("seen.json"), &new);
                *seen = new;
                Some(mine.min(theirs))
            }
        };
        if let Some(t) = first {
            self.first_look(t);
            self.tell("library", json!({ "kind": "albums", "error": null }));
        }
    }
}

/// When the first look was. For those from before hum kept that, it was before the first new album.
fn looked(kept: Option<u64>, seen: &HashMap<String, u64>) -> u64 {
    kept.unwrap_or_else(|| if seen.is_empty() { u64::MAX } else { seen.values().copied().filter(|t| *t > 0).min().unwrap_or_else(now) })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(n: u64) -> Play {
        serde_json::from_value(json!({ "t": n.to_string(), "a": "", "al": "", "z": "Den", "at": n })).unwrap()
    }
    fn plays(l: std::ops::Range<u64>) -> Vec<Play> {
        l.map(play).collect()
    }

    #[test]
    fn a_copy_keeps_up() {
        let mut t = Theirs::default();
        let at = |t: &Theirs| (t.base, t.plays.iter().map(|p| p.at).collect::<Vec<_>>());
        let e = || "e".to_string();
        // The end of a list it knows nothing of is no use.
        assert!(!t.take(e(), 0, 3, plays(3..5)));
        assert!(t.take(e(), 0, 0, plays(0..5)));
        assert!(t.take(e(), 0, 3, plays(3..7)));
        assert!(t.take(e(), 0, 3, plays(3..7)));
        assert_eq!(at(&t), (0, (0..7).collect()));
        assert!(!t.take(e(), 0, 9, plays(9..10)));
        // The first two dropped off there.
        assert!(t.take(e(), 2, 6, plays(6..8)));
        assert_eq!(at(&t), (2, (2..8).collect()));
        // All of it, long after.
        assert!(t.take(e(), 50, 50, plays(50..52)));
        assert_eq!(at(&t), (50, vec![50, 51]));
        assert!(!t.take("f".into(), 0, 1, plays(1..2)));
        assert!(t.take("f".into(), 0, 0, vec![]));
        assert_eq!(at(&t), (0, vec![]));
    }

    #[test]
    fn settings_from_before() {
        let m = |k: &str, a: Value, b: Value| merged(k, &a, &b);
        assert_eq!(m("look", json!("title"), json!("cover")), "title");
        assert_eq!(m("look", Value::Null, json!("cover")), "cover");
        assert_eq!(m("menu.hidden", json!(["radio"]), json!(["genres"])), json!(["radio"]));
        assert_eq!(m("notforme", json!(["A", "B"]), json!(["B", "C"])), json!(["A", "B", "C"]));
        let (x, y) = (json!({ "id": "1", "name": "Loud", "of": ["Rock"] }), json!({ "id": "2", "name": "Loud", "of": [] }));
        assert_eq!(m("genres.own", json!([x]), json!([y, { "id": "3", "name": "Soft" }])), json!([x, { "id": "3", "name": "Soft" }]));
        assert_eq!(m("sleeves", json!({ "a": true }), json!({ "a": false, "b": true })), json!({ "a": true, "b": true }));
        let r = m("recent", json!({ "playlists": [{ "t": "x", "at": 5 }] }), json!({ "playlists": [{ "t": "y", "at": 9 }, { "t": "x", "at": 2 }], "radio": [{ "t": "r" }] }));
        assert_eq!(r, json!({ "playlists": [{ "t": "y", "at": 9 }, { "t": "x", "at": 5 }], "radio": [{ "t": "r" }] }));
    }

    #[test]
    fn whoever_saw_it_first() {
        // The PC first looked at 10, the Mac at 100.
        let both = |pc: Option<u64>, mac: Option<u64>| {
            let r = first_seen(pc, 10, mac, 100);
            assert_eq!(first_seen(mac, 100, pc, 10), r);
            r
        };
        assert_eq!(both(Some(0), Some(0)), Some(0));
        assert_eq!(both(Some(0), Some(150)), Some(0));
        assert_eq!(both(Some(50), Some(0)), Some(50));
        assert_eq!(both(Some(150), Some(0)), Some(100));
        assert_eq!(both(None, Some(0)), Some(100));
        assert_eq!(both(Some(200), Some(190)), Some(190));
        assert_eq!(both(Some(70), None), Some(70));
        assert_eq!(first_seen(Some(50), 10, None, u64::MAX), Some(50));
    }

    #[test]
    fn what_stays_at_home() {
        for k in ["host", "output", "guard", "guard.screens", "drift.after", "tiles", "tray", "quality", "queueedit", "tidal.id", "mood", "nearby", "room.first"] {
            assert!(!shared(k), "{k}");
        }
        assert!(shared("menu.order") && shared("genres.own") && shared("sort.albums"));
        assert_eq!(from_hex(&hex(&[7; 32])), Some([7; 32]));
        assert_eq!(from_hex("07"), None);
    }
}
