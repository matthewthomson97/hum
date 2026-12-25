//! hum on several computers, kept alike: what was played on any of them, and the settings that are a
//! matter of taste. `nearby.rs` is the connection, `twice.rs` how several lists of plays become one.
//!
//! Each computer writes only its own list of plays, and keeps a copy of everybody else's beside it. So
//! nothing can be lost or doubled by sending something again, and what's shown is worked out from all
//! of them. Settings go by the last change to each. What TIDAL said stays out of it (TIDAL's terms).
//!
//! Every two that can connect do. Two that never met by a code are brought together by a third one
//! that knows both: it makes up a key for them (`introduce`). What's new is passed on, so two that
//! can't connect get it by way of the others.

use std::net::SocketAddr;

use futures_util::future::join_all;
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
/// The others' lists are in files with their number in the name.
const THEIRS: [&str; 2] = ["history", "skips"];
/// More computers than anybody has, and lists of ones that are no longer there.
const HUMS_MOST: usize = 20;
const LISTS_MOST: usize = 64;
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
/// Of so many deleted mood playlists, and computers taken out, it's remembered that they were.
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

/// Another computer.
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug, Default)]
#[serde(default)]
struct Peer {
    id: String,
    name: String,
    /// Whether it can be called.
    listens: bool,
    at: Option<SocketAddr>,
    /// When it came along, in milliseconds.
    joined: u64,
    /// Paired, but not yet in step for the first time.
    first: bool,
    /// When the two were last in step.
    last: u64,
}

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Kept {
    /// A number made up for this hum, so the others can find it. A new one each time it's on its own again.
    id: String,
    peers: Vec<Peer>,
    /// When this one came along, as the others know it.
    joined: u64,
    /// Computers that were taken out, and when.
    out: HashMap<String, u64>,
    /// On Windows: this one was asked to answer other PCs.
    answers: bool,
    marks: [Mark; 2],
    /// Everything played up to here was cleared, on any of them.
    cleared: u64,
    /// When each setting was last changed, in milliseconds.
    stamps: HashMap<String, u64>,
    /// When hum first looked through the library: albums it found then count as old.
    looked: Option<u64>,
    /// When each mood playlist was last changed, and when others were deleted, in milliseconds.
    lists: HashMap<String, u64>,
    gone: HashMap<String, u64>,
    /// Up to 0.10 there was only one other.
    #[serde(skip_serializing)]
    peer: Option<Peer>,
    #[serde(skip_serializing)]
    first: bool,
    #[serde(skip_serializing)]
    last: u64,
}
impl Default for Kept {
    fn default() -> Kept {
        Kept {
            id: uuid::Uuid::new_v4().to_string(),
            peers: vec![],
            joined: 0,
            out: HashMap::new(),
            answers: false,
            marks: Default::default(),
            cleared: 0,
            stamps: HashMap::new(),
            looked: None,
            lists: HashMap::new(),
            gone: HashMap::new(),
            peer: None,
            first: false,
            last: 0,
        }
    }
}
impl Kept {
    fn peer(&mut self, id: &str) -> Option<&mut Peer> {
        self.peers.iter_mut().find(|p| p.id == id)
    }
}

/// The key that this computer and one other have.
#[derive(Clone, Serialize, Deserialize)]
struct Secret {
    key: String,
    /// When a third one made it up, in milliseconds. The later one counts.
    made: u64,
    /// The other side seems to have another one.
    #[serde(default)]
    doubt: bool,
}

/// The copy of another computer's list.
#[derive(Default, Clone, Serialize, Deserialize)]
struct Theirs {
    epoch: String,
    base: u64,
    plays: Vec<Play>,
    /// How new it is, by the clock of the computer it's from, in milliseconds.
    #[serde(default)]
    at: u64,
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
            *self = Theirs { epoch, base, plays, at: self.at };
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
    #[serde(default)]
    at: u64,
}

/// One of the computers, as another one knows it.
#[derive(Clone, Serialize, Deserialize)]
struct Member {
    id: String,
    name: String,
    listens: bool,
    joined: u64,
    /// Whether the two have a key.
    key: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(tag = "is", rename_all = "lowercase")]
enum Said {
    Hello { name: String, now: u64, first: bool, plays: u64, have: [Have; 2], cleared: u64, settings: HashMap<String, (u64, Value)>, looked: u64, seen: HashMap<String, u64>,
        // From 0.10 on: which mood playlists there are, and which no longer.
        #[serde(default)] lists: HashMap<String, u64>, #[serde(default)] gone: HashMap<String, u64>,
        // From 0.11 on, for more than two: who there is and who no longer, and how much of each one's lists is there.
        #[serde(default)] listens: bool, #[serde(default)] group: Option<Vec<Member>>, #[serde(default)] out: HashMap<String, u64>, #[serde(default)] logs: HashMap<String, [Have; 2]> },
    /// A mood playlist, or that one was deleted.
    List { at: u64, list: Value },
    Gone { id: String, at: u64 },
    Plays { which: usize, epoch: String, base: u64, start: u64, plays: Vec<Play>, #[serde(default)] at: u64 },
    /// A piece that came didn't join up with what's there.
    Want { which: usize, have: Have },
    /// The same two for the list of a third computer.
    Log { of: String, which: usize, epoch: String, base: u64, start: u64, plays: Vec<Play>, at: u64 },
    Need { of: String, which: usize },
    Set { key: String, at: u64, value: Value },
    Clear { at: u64 },
    /// Who else there is, once that has changed.
    Group { group: Vec<Member> },
    /// Another computer to connect to, and the key for it.
    Meet { id: String, name: String, listens: bool, joined: u64, key: String, made: u64 },
    /// A computer was taken out, or left.
    Out { id: String, at: u64 },
    /// The two are no longer a pair. Up to 0.10 that was all there was to say.
    Bye,
    Ping,
    /// From a newer hum.
    #[serde(other)]
    Other,
}

/// What an open connection is told to send.
#[derive(Clone)]
enum Tell {
    Plays(usize),
    Log(String, usize),
    Set(String),
    List(String),
    Group,
    Say(Arc<Said>),
}

#[derive(Clone)]
struct Pairing {
    code: String,
    /// The code is shown here; otherwise it was typed here.
    shows: bool,
    until: u64,
    wrong: u8,
    /// The other one is a PC too, so this one has to answer.
    answers: bool,
}

/// An open connection.
struct Link {
    n: u64,
    tx: UnboundedSender<Tell>,
    /// Whom that computer has a key for. None if its hum only knows about two.
    knows: Option<HashSet<String>>,
    /// How many seconds its clock is off.
    clocks: u64,
}

#[derive(Default)]
struct Now {
    pairing: Option<Pairing>,
    /// The open connections, by the number of the other computer.
    links: HashMap<String, Link>,
    count: u64,
    /// What went wrong with pairing, and with each of the others.
    error: Option<String>,
    errors: HashMap<String, String>,
}

pub(super) struct Together {
    dir: PathBuf,
    kept: Mutex<Kept>,
    theirs: Mutex<HashMap<String, [Theirs; 2]>>,
    /// All lists as one, once somebody asked. Held while it's worked out, so it can't be out of date.
    both: Mutex<[Option<Arc<Vec<Play>>>; 2]>,
    now: Mutex<Now>,
    keys: Mutex<HashMap<String, Secret>>,
    changed: Notify,
    /// One try to pair at a time.
    trying: tokio::sync::Mutex<()>,
    /// What several computers say is taken in one after the other.
    hearing: Mutex<()>,
}

fn ms() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64)
}

/// A number is part of a file's name, so it has to look like one.
fn valid(id: &str) -> bool {
    (1..=40).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}
fn file(which: usize, id: &str) -> String {
    format!("{}.{id}.json", THEIRS[which])
}

impl Together {
    pub fn new(dir: &std::path::Path) -> Together {
        let mut kept: Kept = store::read(&dir.join("together.json"));
        if let Some(p) = kept.peer.take().filter(|p| valid(&p.id)) {
            // From up to 0.10: the one other becomes the first of them.
            for (which, name) in THEIRS.iter().enumerate() {
                let _ = std::fs::rename(dir.join(format!("{name}.other.json")), dir.join(file(which, &p.id)));
            }
            kept.peers = vec![Peer { first: kept.first, last: kept.last, ..p }];
            store::write(&dir.join("together.json"), &kept);
        }
        let mut theirs: HashMap<String, [Theirs; 2]> = HashMap::new();
        for f in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = f.file_name().to_string_lossy().into_owned();
            for (which, start) in THEIRS.iter().enumerate() {
                let id = name.strip_prefix(start).and_then(|n| n.strip_prefix('.')?.strip_suffix(".json"));
                if let Some(id) = id.filter(|i| valid(i) && *i != "other" && !kept.peers.is_empty()) {
                    theirs.entry(id.into()).or_default()[which] = store::read(&f.path());
                }
            }
        }
        let keys = kept.peers.first().and_then(|p| keys_in(vault::read(&dir.join("together.key"))?, &p.id));
        Together { dir: dir.into(), kept: Mutex::new(kept), theirs: Mutex::new(theirs), both: Mutex::default(), now: Mutex::default(), keys: Mutex::new(keys.unwrap_or_default()), changed: Notify::new(), trying: Default::default(), hearing: Mutex::default() }
    }
    fn save(&self) {
        store::write(&self.dir.join("together.json"), &*self.kept.lock().unwrap());
    }
    fn save_keys(&self) -> bool {
        let s = json!(*self.keys.lock().unwrap()).to_string();
        vault::write(&self.dir.join("together.key"), &s)
    }
    fn me(&self) -> String {
        self.kept.lock().unwrap().id.clone()
    }
    fn peers(&self) -> Vec<Peer> {
        self.kept.lock().unwrap().peers.clone()
    }
    fn peer(&self, id: &str) -> Option<Peer> {
        self.kept.lock().unwrap().peer(id).cloned()
    }
    fn key(&self, id: &str) -> Option<Key> {
        from_hex(&self.keys.lock().unwrap().get(id)?.key)
    }
    /// Tells every open connection, but not the one it came from.
    fn send(&self, t: Tell, from: &str) {
        for (id, l) in &self.now.lock().unwrap().links {
            // A hum that only knows about two has no use for the others' lists.
            if id != from && !(matches!(t, Tell::Log(..)) && l.knows.is_none()) {
                let _ = l.tx.send(t.clone());
            }
        }
    }
    fn say(&self, s: Said, from: &str) {
        self.send(Tell::Say(Arc::new(s)), from);
    }
    fn say_to(&self, id: &str, s: Said) {
        if let Some(l) = self.now.lock().unwrap().links.get(id) {
            let _ = l.tx.send(Tell::Say(Arc::new(s)));
        }
    }
    fn pairing(&self) -> Option<Pairing> {
        self.now.lock().unwrap().pairing.clone().filter(|p| p.until > now())
    }
    /// The others, for one of them to know.
    fn group(&self) -> Vec<Member> {
        let peers = self.peers();
        let keys = self.keys.lock().unwrap();
        peers.into_iter().map(|p| Member { key: keys.get(&p.id).is_some_and(|k| !k.doubt), id: p.id, name: p.name, listens: p.listens, joined: p.joined }).collect()
    }
}

fn hex(k: &Key) -> String {
    k.iter().map(|b| format!("{b:02x}")).collect()
}
fn from_hex(s: &str) -> Option<Key> {
    let b: Option<Vec<u8>> = (0..s.len() / 2).map(|n| u8::from_str_radix(s.get(n * 2..n * 2 + 2)?, 16).ok()).collect();
    b?.try_into().ok()
}

/// The keys as they were kept. Up to 0.10 that was only the one, of the first of the others.
fn keys_in(s: String, first: &str) -> Option<HashMap<String, Secret>> {
    if from_hex(&s).is_some() { Some(HashMap::from([(first.into(), Secret { key: s, made: 0, doubt: false })])) } else { serde_json::from_str(&s).ok() }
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

/// Leaves only so many of the latest.
fn latest(l: &mut HashMap<String, u64>) {
    if l.len() > GONE_MOST {
        let mut at: Vec<u64> = l.values().copied().collect();
        at.sort_unstable();
        let from = at[at.len() - GONE_MOST];
        l.retain(|_, t| *t >= from);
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

    /// Everything played, or skipped, on any of the computers.
    pub(super) fn plays(&self, which: usize) -> Arc<Vec<Play>> {
        let mut both = self.together.both.lock().unwrap();
        if let Some(l) = &both[which] {
            return l.clone();
        }
        let own = self.own(which).lock().unwrap().clone();
        let mut all: Vec<(String, Vec<Play>)> = self.together.theirs.lock().unwrap().iter().filter(|(_, t)| !t[which].plays.is_empty()).map(|(id, t)| (id.clone(), t[which].plays.clone())).collect();
        let l = Arc::new(if all.is_empty() {
            own
        } else {
            let from = self.together.kept.lock().unwrap().cleared;
            all.iter_mut().for_each(|(_, l)| l.retain(|p| p.at > from));
            all.push((self.together.me(), own));
            // In the same order everywhere, so that everywhere the same comes out.
            all.sort_by(|a, b| a.0.cmp(&b.0));
            let mut lists = all.into_iter().map(|(_, l)| l);
            let first = lists.next().unwrap_or_default();
            lists.fold(first, |a, b| twice::together(&a, &b))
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
        self.together.send(Tell::Plays(which), "");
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
        self.together.send(Tell::Set(k.into()), "");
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
            latest(&mut k.gone);
        }
        self.together.save();
        for id in ids {
            self.together.send(Tell::List(id.clone()), "");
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
        self.together.say(Said::Clear { at }, "");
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
        self.forget_theirs();
        self.stale();
        self.tell("history", Value::Null);
    }
    fn forget_theirs(&self) {
        for (id, _) in self.together.theirs.lock().unwrap().drain() {
            (0..THEIRS.len()).for_each(|w| drop(std::fs::remove_file(self.dir.join(file(w, &id)))));
        }
    }

    // ---- The page in Settings ----

    pub(super) fn together_call(self: &Arc<Self>, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "together" => return Ok(self.together_value()),
            "together_show" => {
                if self.together.peers().len() >= HUMS_MOST {
                    return Err("That's as many computers as hum can keep in sync.".into());
                }
                self.pair_with(nearby::code(), true, CODE_FOR, a["pc"] == true);
            }
            "together_type" => {
                let code: String = arg::<String>(a, "code")?.chars().filter(char::is_ascii_digit).collect();
                if code.len() != 6 {
                    return Err("The code has six digits.".into());
                }
                self.pair_with(code, false, LOOK_FOR, false);
            }
            "together_stop" => {
                let mut n = self.together.now.lock().unwrap();
                (n.pairing, n.error) = (None, None);
            }
            "together_end" => {
                let _one = self.together.hearing.lock().unwrap();
                self.part();
            }
            "together_remove" => {
                let _one = self.together.hearing.lock().unwrap();
                let id: String = arg(a, "id")?;
                if let Some(p) = self.together.peer(&id) {
                    self.take_out(&id, ms().max(p.joined + 1), "");
                }
            }
            _ => return Err(format!("unknown command: {cmd}")),
        }
        self.together.changed.notify_one();
        self.tell_together();
        Ok(Value::Null)
    }
    fn pair_with(&self, code: String, shows: bool, long: u64, answers: bool) {
        let mut n = self.together.now.lock().unwrap();
        (n.pairing, n.error) = (Some(Pairing { code, shows, until: now() + long, wrong: 0, answers }), None);
    }
    fn together_value(&self) -> Value {
        let pairing = self.together.pairing().map(|p| json!({ "code": p.shows.then_some(p.code), "until": p.until, "pc": p.answers }));
        let peers = self.together.group();
        let listens = self.nearby().1;
        let n = self.together.now.lock().unwrap();
        let mut k = self.together.kept.lock().unwrap();
        let peers: Vec<Value> = peers
            .into_iter()
            .map(|p| {
                let link = n.links.get(&p.id);
                let clocks = link.map_or(0, |l| l.clocks);
                let last = k.peer(&p.id).map_or(0, |p| p.last);
                // Two that both only call can't connect to each other.
                let error = n.errors.get(&p.id);
                json!({ "id": p.id, "name": p.name, "on": n.links.contains_key(&p.id), "last": last, "error": error, "clocks": if clocks > CLOCKS { clocks } else { 0 }, "through": !p.key && !p.listens && !listens, "met": p.key, "old": link.is_some_and(|l| l.knows.is_none()) })
            })
            .collect();
        json!({ "peers": peers, "pairing": pairing, "error": n.error, "answers": k.answers })
    }
    fn tell_together(&self) {
        self.tell("together", self.together_value());
    }
    fn peer_error(&self, id: &str, e: Option<&str>) {
        let changed = {
            let mut n = self.together.now.lock().unwrap();
            let was = n.errors.remove(id);
            if let Some(e) = e {
                n.errors.insert(id.into(), e.into());
            }
            was.as_deref() != e
        };
        if changed {
            self.tell_together();
        }
    }

    /// On its own again. What came from the others stays, as if it had been noted here.
    fn part(&self) {
        {
            let (me, at) = {
                let k = self.together.kept.lock().unwrap();
                (k.id.clone(), ms().max(k.joined + 1))
            };
            self.together.say(Said::Out { id: me.clone(), at }, "");
            self.together.say(Said::Bye, "");
            for (which, name) in OWN.iter().enumerate() {
                let all = self.plays(which);
                let mut l = self.own(which).lock().unwrap();
                let most = if which == HISTORY { HISTORY_MAX } else { SKIPS_MAX };
                *l = all[all.len().saturating_sub(most)..].to_vec();
                store::write(&self.dir.join(name), &*l);
            }
            let mut k = self.together.kept.lock().unwrap();
            // As somebody new, if it ever comes back: the others still have the old list.
            k.out.insert(me, at);
            latest(&mut k.out);
            (k.id, k.joined, k.answers, k.marks) = (uuid::Uuid::new_v4().to_string(), 0, false, Default::default());
            k.peers.clear();
        }
        self.together.save();
        self.together.keys.lock().unwrap().clear();
        let _ = std::fs::remove_file(self.dir.join("together.key"));
        self.forget_theirs();
        self.stale();
        {
            let mut n = self.together.now.lock().unwrap();
            // The connections send what they still have to, and then end as nobody can tell them more.
            n.links.clear();
            n.errors.clear();
            n.error = None;
        }
        self.note("Sync: no longer paired");
        self.together.changed.notify_one();
        self.tell_together();
        self.tell("history", Value::Null);
    }

    /// Somebody was taken out, or left. Their plays stay, with everybody.
    fn take_out(&self, id: &str, at: u64, from: &str) {
        let (me, there) = {
            let mut k = self.together.kept.lock().unwrap();
            if !valid(id) || k.out.get(id).is_some_and(|t| *t >= at) {
                return;
            }
            k.out.insert(id.into(), at);
            latest(&mut k.out);
            (k.id == id && at > k.joined, k.peer(id).is_some_and(|p| p.joined < at))
        };
        if me {
            return self.part();
        }
        self.together.say(Said::Out { id: id.into(), at }, from);
        if there {
            self.together.say_to(id, Said::Bye);
            self.together.kept.lock().unwrap().peers.retain(|p| p.id != id);
            {
                let mut n = self.together.now.lock().unwrap();
                n.links.remove(id);
                n.errors.remove(id);
            }
            let left = {
                let mut keys = self.together.keys.lock().unwrap();
                keys.remove(id);
                !keys.is_empty()
            };
            if !left {
                return self.part();
            }
            self.together.save_keys();
            self.note("Sync: one computer fewer");
            self.tell_together();
        }
        self.together.save();
    }

    /// Who else there is, from one of them. True if that's news.
    fn take_group(&self, group: Vec<Member>, from: &str) -> bool {
        if let Some(l) = self.together.now.lock().unwrap().links.get_mut(from) {
            l.knows = Some(group.iter().filter(|m| m.key).map(|m| m.id.clone()).collect());
        }
        let mut k = self.together.kept.lock().unwrap();
        let mut new = false;
        for m in group {
            if m.id == k.id {
                k.joined = k.joined.max(m.joined);
            } else if !valid(&m.id) || k.out.get(&m.id).is_some_and(|t| *t >= m.joined) {
                continue;
            } else if let Some(p) = k.peer(&m.id) {
                p.joined = p.joined.max(m.joined);
            } else if k.peers.len() < HUMS_MOST {
                k.peers.push(Peer { id: m.id, name: m.name.chars().take(60).collect(), listens: m.listens, joined: m.joined, ..Default::default() });
                new = true;
            }
        }
        new
    }

    /// Two that are connected to this one but have no key for each other get one.
    fn introduce(&self) {
        let peers = self.together.peers();
        let mut n = self.together.now.lock().unwrap();
        for (i, x) in peers.iter().enumerate() {
            for y in &peers[i + 1..] {
                let knows = |a: &Peer, b: &Peer| n.links.get(&a.id).and_then(|l| Some(l.knows.as_ref()?.contains(&b.id)));
                let (Some(p), Some(q)) = (knows(x, y), knows(y, x)) else { continue };
                if (p && q) || !(x.listens || y.listens) {
                    continue;
                }
                let (key, made) = (hex(&nearby::random()), ms());
                for (to, about) in [(x, y), (y, x)] {
                    if let Some(l) = n.links.get_mut(&to.id) {
                        let m = Said::Meet { id: about.id.clone(), name: about.name.clone(), listens: about.listens, joined: about.joined, key: key.clone(), made };
                        let _ = l.tx.send(Tell::Say(Arc::new(m)));
                        l.knows.get_or_insert_default().insert(about.id.clone());
                    }
                }
            }
        }
    }

    fn joined_up(&self, peer: Peer, key: Key, answers: bool) {
        let _one = self.together.hearing.lock().unwrap();
        let id = peer.id.clone();
        self.together.keys.lock().unwrap().insert(id.clone(), Secret { key: hex(&key), made: ms(), doubt: false });
        if !self.together.save_keys() {
            self.note("Sync: the key couldn't be kept, so it's only for as long as hum is open");
        }
        {
            let mut k = self.together.kept.lock().unwrap();
            let joined = ms().max(k.out.get(&id).copied().unwrap_or(0) + 1).max(k.peer(&id).map_or(0, |p| p.joined));
            k.peers.retain(|p| p.id != id);
            k.peers.push(Peer { joined, first: true, ..peer });
            k.answers |= answers;
        }
        self.together.save();
        {
            let mut n = self.together.now.lock().unwrap();
            (n.pairing, n.error) = (None, None);
            n.errors.remove(&id);
        }
        self.note("Sync: paired");
        self.together.send(Tell::Group, &id);
        self.together.changed.notify_one();
        self.tell_together();
    }

    // ---- Finding each other ----

    /// Where others find this hum, and whether they can. Only tests have two on one computer.
    fn nearby(&self) -> (u16, bool) {
        let s = self.setting("nearby");
        let asked = self.together.kept.lock().unwrap().answers || self.together.pairing().is_some_and(|p| p.answers);
        (s["port"].as_u64().map_or(nearby::PORT, |p| p as u16), asked || s["listens"].as_bool().unwrap_or(nearby::LISTENS))
    }

    /// Nothing at all goes over the network until a code is shown or typed.
    pub(super) async fn together_loop(self: Arc<Self>) {
        let mut server: Option<tokio::task::JoinHandle<()>> = None;
        let (mut wait, mut due) = (2, Instant::now());
        loop {
            let ((port, listens), pairing) = (self.nearby(), self.together.pairing());
            self.pairing_over();
            let alone = pairing.is_none() && self.together.peers().is_empty();
            if (alone || !listens)
                && let Some(s) = server.take()
            {
                s.abort();
            }
            if alone {
                self.together.changed.notified().await;
                due = Instant::now();
                continue;
            }
            if listens && server.as_ref().is_none_or(|s| s.is_finished()) {
                server = Some(tokio::spawn(self.clone().serve(port)));
            }
            if let Some(p) = &pairing {
                self.try_to_pair(port, listens, p).await;
            }
            let away = self.to_call(listens);
            if away.is_empty() {
                (wait, due) = (2, Instant::now() + Duration::from_secs(30));
            } else if due <= Instant::now() {
                wait = if self.call_all(port, away).await { 2 } else { (wait * 2).min(30) };
                due = Instant::now() + Duration::from_secs(wait);
            }
            let next = if pairing.is_some() { Instant::now() + Duration::from_secs(1) } else { due };
            tokio::select! {
                _ = self.together.changed.notified() => due = Instant::now(),
                _ = tokio::time::sleep_until(next.into()) => {}
            }
        }
    }
    /// Those that aren't connected and that this one is to call.
    fn to_call(&self, listens: bool) -> Vec<(Peer, Key)> {
        let peers = self.together.peers();
        if let [p] = &peers[..]
            && self.together.key(&p.id).is_none()
        {
            self.peer_error(&p.id, Some("The key for the other computer is gone. Unpair, and pair the two again."));
        }
        let on: HashSet<String> = self.together.now.lock().unwrap().links.keys().cloned().collect();
        peers.into_iter().filter(|p| !on.contains(&p.id) && self.calls(listens, p)).filter_map(|p| Some((self.together.key(&p.id)?, p))).map(|(k, p)| (p, k)).collect()
    }
    /// Of two that can both be called, one calls.
    fn calls(&self, listens: bool, p: &Peer) -> bool {
        p.listens && (!listens || self.together.me() < p.id)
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
            Ok(u) => {
                let hub = self.clone();
                jobs.spawn(nearby::answer(u, move || hub.together.me(), at));
            }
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
                        hub.step_in(line, id);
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
        let me = self.together.me();
        let no = |why: &str| json!({ "no": why }).to_string();
        if want == "sync" {
            let Some(key) = self.together.key(&id).filter(|_| self.together.peer(&id).is_some()) else {
                nearby::send(&mut s, no("unknown").as_bytes()).await?;
                return Ok(None);
            };
            nearby::send(&mut s, b"{}").await?;
            let line = nearby::lock(s, &key, false, &about("sync", &id, &me)).await.inspect_err(|e| self.key_doubt(&id, e))?;
            return Ok(Some((line, id)));
        }
        let one = self.together.trying.try_lock();
        // The code is shown on one and typed on the other.
        let p = self.together.pairing().filter(|p| want == "pair" && one.is_ok() && valid(&id) && id != me && hi["shows"] == !p.shows);
        let Some(p) = p else {
            nearby::send(&mut s, no("busy").as_bytes()).await?;
            return Ok(None);
        };
        nearby::send(&mut s, b"{}").await?;
        self.pair(s, &p, false, &id, &me).await?;
        Ok(None)
    }

    async fn try_to_pair(self: &Arc<Self>, port: u16, listens: bool, p: &Pairing) {
        let me = self.together.me();
        for (id, at) in nearby::find(port, Duration::from_millis(900)).await {
            if id == me || !valid(&id) || (listens && me > id) {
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
            Ok((Peer { id: id.into(), name, listens, at: at.filter(|_| calling), ..Default::default() }, key))
        }
        .await;
        match r {
            Ok((peer, key)) => {
                self.joined_up(peer, key, p.answers);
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

    /// True once somebody is connected.
    async fn call_all(self: &Arc<Self>, port: u16, away: Vec<(Peer, Key)>) -> bool {
        // Where they were the last time, and only then the whole network.
        let r = join_all(away.iter().filter_map(|(p, k)| Some(self.try_to_call(p.at?, p, k)))).await;
        let mut some = r.contains(&true);
        let left: Vec<&(Peer, Key)> = away.iter().filter(|(p, _)| !self.together.now.lock().unwrap().links.contains_key(&p.id)).collect();
        if !left.is_empty() {
            let found = nearby::find(port, Duration::from_millis(1200)).await;
            let r = join_all(left.iter().filter_map(|(p, k)| Some(self.try_to_call(found.iter().find(|f| f.0 == p.id)?.1, p, k)))).await;
            some |= r.contains(&true);
        }
        some
    }
    async fn try_to_call(self: &Arc<Self>, at: SocketAddr, p: &Peer, key: &Key) -> bool {
        let me = self.together.me();
        let r = async {
            let mut s = nearby::call(at).await?;
            nearby::send(&mut s, json!({ "v": 1, "id": me, "want": "sync" }).to_string().as_bytes()).await?;
            if nearby::receive_json(&mut s).await?["no"].is_string() {
                return Ok(None);
            }
            nearby::lock(s, key, true, &about("sync", &me, &p.id)).await.map(Some)
        };
        match r.await {
            Ok(Some(line)) => {
                if let Some(p) = self.together.kept.lock().unwrap().peer(&p.id) {
                    p.at = Some(at);
                }
                self.clone().step_in(line, p.id.clone());
                return true;
            }
            // Anybody could say that, so it's only passed on. Right after pairing it's a moment behind.
            Ok(None) if p.last > 0 => self.peer_error(&p.id, Some("It no longer knows this computer. Take it out here, and pair the two again.")),
            Ok(None) => {}
            Err(e) => {
                self.key_doubt(&p.id, &e);
                self.note(&format!("Sync: couldn't connect. {e}"));
            }
        }
        false
    }
    /// The other side has another key, as can happen when two others made one up at the same time. Now
    /// they get to know that a new one is needed.
    fn key_doubt(&self, id: &str, e: &str) {
        if e != WRONG {
            return;
        }
        let new = self.together.keys.lock().unwrap().get_mut(id).is_some_and(|k| !std::mem::replace(&mut k.doubt, true));
        if new {
            self.together.send(Tell::Group, "");
        }
    }

    fn step_in(self: Arc<Self>, line: Line, id: String) {
        // Noted right away, so that nobody calls a second time.
        let (tx, rx) = unbounded_channel();
        let n = {
            let mut n = self.together.now.lock().unwrap();
            n.count += 1;
            let l = Link { n: n.count, tx, knows: None, clocks: 0 };
            n.links.insert(id.clone(), l);
            n.count
        };
        tokio::spawn(self.in_step(line, rx, id, n));
    }
    /// Runs for as long as both are open.
    async fn in_step(self: Arc<Self>, mut line: Line, rx: UnboundedReceiver<Tell>, id: String, me: u64) {
        self.note("Sync: connected");
        self.peer_error(&id, None);
        let r = self.talk(&mut line, rx, &id).await;
        let last = {
            let mut n = self.together.now.lock().unwrap();
            let mine = n.links.get(&id).is_some_and(|l| l.n == me);
            if mine {
                n.links.remove(&id);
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
        let (hello, count) = self.hello(id);
        line.say(&hello).await?;
        drop(hello);
        let mut heard = Instant::now();
        let mut ping = tokio::time::interval(PING);
        loop {
            tokio::select! {
                // First what's to be said: a goodbye mustn't get lost.
                biased;
                t = rx.recv() => match t {
                    Some(Tell::Say(s)) => line.say(&*s).await?,
                    Some(t) => {
                        if let Some(v) = self.told(t) {
                            line.say(&v).await?;
                        }
                    }
                    // Unpaired, or there's a newer connection.
                    None => return Ok(()),
                },
                m = line.hear::<Said>() => {
                    heard = Instant::now();
                    let m = m?;
                    let answers = {
                        let _one = self.together.hearing.lock().unwrap();
                        // It may have been unpaired here with something still on its way.
                        if self.together.peer(id).is_none() {
                            return Ok(());
                        }
                        self.heard_from(m, id, count)
                    };
                    for v in answers {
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

    fn told(&self, t: Tell) -> Option<Said> {
        Some(match t {
            Tell::Plays(w) => self.piece(w, None),
            Tell::Log(of, w) => self.piece_of(&of, w, None)?,
            Tell::Set(key) => Said::Set { at: self.together.kept.lock().unwrap().stamps.get(&key).copied().unwrap_or(0), value: self.setting(&key), key },
            Tell::List(id) => self.list_for(&id),
            Tell::Group => Said::Group { group: self.together.group() },
            Tell::Say(_) => return None,
        })
    }

    /// What's said first, and how many plays that mentions.
    fn hello(&self, id: &str) -> (Said, u64) {
        let settings = self.saved.lock().unwrap().settings.clone();
        let plays = self.plays(HISTORY).len() as u64;
        let seen = self.seen.lock().unwrap().clone();
        let mut logs: HashMap<String, [Have; 2]> = self.together.theirs.lock().unwrap().iter().map(|(id, t)| (id.clone(), t.each_ref().map(|t| Have { epoch: t.epoch.clone(), end: t.end(), at: t.at }))).collect();
        let have = logs.remove(id).unwrap_or_default();
        let (there, group, listens) = (self.lists(), self.together.group(), self.nearby().1);
        let mut k = self.together.kept.lock().unwrap();
        let first = k.peer(id).is_some_and(|p| p.first);
        let settings = settings.into_iter().filter(|(n, _)| shared(n)).map(|(n, v)| (k.stamps.get(&n).copied().unwrap_or(0), n, v)).map(|(at, n, v)| (n, (at, v))).collect();
        let lists = there.into_keys().map(|id| (k.lists.get(&id).copied().unwrap_or(1), id)).map(|(at, id)| (id, at)).collect();
        (Said::Hello { name: nearby::name(), now: now(), first, plays, have, cleared: k.cleared, settings, looked: looked(k.looked, &seen), seen, lists, gone: k.gone.clone(), listens, group: Some(group), out: k.out.clone(), logs }, plays)
    }

    /// The part of a list that somebody lacks: all of it, or what's new since `have` with the last few
    /// before that. Without `have`, just the last few.
    fn piece(&self, which: usize, have: Option<&Have>) -> Said {
        let l = self.own(which).lock().unwrap();
        let mark = self.together.kept.lock().unwrap().marks[which].clone();
        let start = lacks(&mark.epoch, mark.base, l.len(), have);
        Said::Plays { which, epoch: mark.epoch, base: mark.base, start, plays: l[(start - mark.base) as usize..].to_vec(), at: ms() }
    }
    /// The same of a third computer's list.
    fn piece_of(&self, of: &str, which: usize, have: Option<&Have>) -> Option<Said> {
        let l = self.together.theirs.lock().unwrap();
        let t = l.get(of).map(|t| &t[which]).filter(|t| !t.epoch.is_empty())?;
        let start = lacks(&t.epoch, t.base, t.plays.len(), have);
        Some(Said::Log { of: of.into(), which, epoch: t.epoch.clone(), base: t.base, start, plays: t.plays[(start - t.base) as usize..].to_vec(), at: t.at })
    }

    /// Takes in what the other one said, and gives what to answer.
    fn heard_from(&self, m: Said, from: &str, count: u64) -> Vec<Said> {
        match m {
            Said::Hello { name, now: theirs, first, plays, have, cleared, settings, looked, seen, lists, gone, listens, group, out, logs } => {
                let newer = group.is_some();
                if let Some(l) = self.together.now.lock().unwrap().links.get_mut(from) {
                    l.clocks = theirs.abs_diff(now());
                }
                let news = group.is_some_and(|g| self.take_group(g, from));
                for (id, at) in out {
                    self.take_out(&id, at, from);
                }
                if self.together.peer(from).is_none() {
                    return vec![];
                }
                if cleared > self.together.kept.lock().unwrap().cleared {
                    self.forget_plays(cleared);
                    self.together.say(Said::Clear { at: cleared }, from);
                }
                self.take_settings(settings, first, plays, from, count);
                self.take_seen(looked, seen);
                if let Some(p) = self.together.kept.lock().unwrap().peer(from) {
                    (p.first, p.last, p.name) = (false, now(), name.chars().take(60).collect());
                    p.listens = if newer { listens } else { p.listens };
                }
                self.together.save();
                self.tell_together();
                if news {
                    self.together.send(Tell::Group, from);
                }
                self.introduce();
                let went: Vec<String> = gone.into_iter().filter(|(id, at)| self.take_list(id, *at, None)).map(|(id, _)| id).collect();
                if !went.is_empty() {
                    went.into_iter().for_each(|id| self.together.send(Tell::List(id), from));
                    self.tell_lists();
                }
                let mut out: Vec<Said> = [HISTORY, SKIPS].map(|w| self.piece(w, Some(&have[w]))).into();
                if newer {
                    // And of the others' lists, what's newer here.
                    let known: Vec<(String, [u64; 2])> = self.together.theirs.lock().unwrap().iter().filter(|(id, _)| *id != from).map(|(id, t)| (id.clone(), t.each_ref().map(|t| t.at))).collect();
                    let none = <[Have; 2]>::default();
                    for (id, at) in &known {
                        let has = logs.get(id).unwrap_or(&none);
                        out.extend([HISTORY, SKIPS].into_iter().filter(|w| at[*w] > has[*w].at).filter_map(|w| self.piece_of(id, w, Some(&has[w]))));
                    }
                }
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
                    self.together.send(Tell::List(id), from);
                }
                vec![]
            }
            Said::Gone { id, at } => {
                if self.take_list(&id, at, None) {
                    self.tell_lists();
                    self.together.send(Tell::List(id), from);
                }
                vec![]
            }
            Said::Plays { which: which @ 0..=1, epoch, base, start, plays, at } => {
                // Up to 0.10 they came without the time.
                let at = if at > 0 { at } else { ms() };
                if !self.keep_one(from, which, at, |t| t.take(epoch, base, start, plays)) {
                    // All of it, then.
                    return vec![Said::Want { which, have: Have::default() }];
                }
                if let Some(p) = self.together.kept.lock().unwrap().peer(from) {
                    p.last = now();
                }
                self.together.send(Tell::Log(from.into(), which), from);
                self.tell_together();
                vec![]
            }
            Said::Log { of, which: which @ 0..=1, epoch, base, start, plays, at } => {
                let known = {
                    let l = self.together.theirs.lock().unwrap();
                    l.get(&of).map_or(l.len() >= LISTS_MOST, |t| t[which].at >= at)
                };
                if known || !valid(&of) || of == from || of == self.together.me() {
                    return vec![];
                }
                if !self.keep_one(&of, which, at, |t| t.take(epoch, base, start, plays)) {
                    return vec![Said::Need { of, which }];
                }
                self.together.send(Tell::Log(of, which), from);
                vec![]
            }
            Said::Need { of, which: which @ 0..=1 } => self.piece_of(&of, which, Some(&Have::default())).into_iter().collect(),
            Said::Want { which: which @ 0..=1, have } => vec![self.piece(which, Some(&have))],
            Said::Set { key, at, value } => {
                let old = self.together.kept.lock().unwrap().stamps.get(&key).copied().unwrap_or(0);
                if shared(&key) && at > old {
                    self.take_setting(&key, at, value);
                    self.together.save();
                    self.save();
                    self.together.send(Tell::Set(key), from);
                }
                vec![]
            }
            Said::Clear { at } => {
                if at > self.together.kept.lock().unwrap().cleared {
                    self.forget_plays(at);
                    self.together.say(Said::Clear { at }, from);
                }
                [HISTORY, SKIPS].map(|w| self.piece(w, Some(&Have::default()))).into()
            }
            Said::Group { group } => {
                if self.take_group(group, from) {
                    self.together.save();
                    self.together.send(Tell::Group, from);
                    self.tell_together();
                }
                self.introduce();
                vec![]
            }
            Said::Meet { id, name, listens, joined, key, made } => {
                let me = Member { id: id.clone(), name, listens, joined, key: false };
                self.meet(me, key, made);
                vec![]
            }
            Said::Out { id, at } => {
                self.take_out(&id, at, from);
                vec![]
            }
            Said::Bye => {
                // From one that only knows about two. Others said before that who's out.
                if let Some(p) = self.together.peer(from) {
                    self.take_out(from, ms().max(p.joined + 1), from);
                }
                vec![]
            }
            Said::Plays { .. } | Said::Want { .. } | Said::Log { .. } | Said::Need { .. } | Said::Ping | Said::Other => vec![],
        }
    }
    /// Somebody that this one and the other are both connected to made up a key for the two.
    fn meet(&self, m: Member, key: String, made: u64) {
        let id = m.id.clone();
        if !valid(&id) || from_hex(&key).is_none() || id == self.together.me() {
            return;
        }
        {
            let mut k = self.together.kept.lock().unwrap();
            if k.out.get(&id).is_some_and(|t| *t >= m.joined) {
                return;
            }
            let room = k.peers.len() < HUMS_MOST;
            match k.peer(&id) {
                Some(p) => p.listens = m.listens,
                None if !room => return,
                None => k.peers.push(Peer { id: m.id, name: m.name.chars().take(60).collect(), listens: m.listens, joined: m.joined, ..Default::default() }),
            }
            let mut keys = self.together.keys.lock().unwrap();
            // Two may introduce them at the same time. Both sides then settle on the same key.
            if keys.get(&id).is_some_and(|s| (s.made, &s.key) >= (made, &key)) {
                return;
            }
            keys.insert(id, Secret { key, made, doubt: false });
        }
        self.together.save_keys();
        self.together.save();
        self.together.send(Tell::Group, "");
        self.together.changed.notify_one();
        self.tell_together();
    }
    /// Puts a piece into the copy of somebody's list. False if it doesn't join up.
    fn keep_one(&self, of: &str, which: usize, at: u64, f: impl FnOnce(&mut Theirs) -> bool) -> bool {
        {
            let mut l = self.together.theirs.lock().unwrap();
            let t = &mut l.entry(of.into()).or_default()[which];
            if !f(t) {
                return false;
            }
            t.at = at;
            store::write(&self.dir.join(file(which, of)), t);
        }
        self.together.both.lock().unwrap()[which] = None;
        if which == HISTORY {
            self.tell("history", Value::Null);
        }
        true
    }

    fn take_settings(&self, theirs: HashMap<String, (u64, Value)>, first: bool, plays: u64, from: &str, own: u64) {
        let mine = self.saved.lock().unwrap().settings.clone();
        let (first, stamps, wins) = {
            let mut k = self.together.kept.lock().unwrap();
            // The hum that's been in use the longest counts, until there's something to go by.
            (first || k.peer(from).is_some_and(|p| p.first), k.stamps.clone(), (own, k.id.as_str()) > (plays, from))
        };
        for (key, (at, value)) in theirs {
            let was = stamps.get(&key).copied().unwrap_or(0);
            let old = mine.get(&key).cloned().unwrap_or(Value::Null);
            if !shared(&key) || (old == value && at == was) {
                continue;
            }
            if first {
                let new = if wins { merged(&key, &old, &value) } else { merged(&key, &value, &old) };
                // As a new change, so that it counts with the others too.
                self.take_setting(&key, at.max(was) + 1, new);
            } else if at > was || (at == was && value.to_string() > old.to_string()) {
                self.take_setting(&key, at, value);
            } else {
                continue;
            }
            self.together.send(Tell::Set(key), from);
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

/// Where the part that somebody lacks begins, of a list that has so many after `base`.
fn lacks(epoch: &str, base: u64, len: usize, have: Option<&Have>) -> u64 {
    let end = base + len as u64;
    let from = match have {
        Some(h) if h.epoch != epoch || h.end > end => base,
        Some(h) => h.end.saturating_sub(AGAIN),
        None => end.saturating_sub(AGAIN),
    };
    from.max(base)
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
        assert!(valid("2843c645-ec59") && !valid("") && !valid("../x") && !valid("a.b"));
    }

    #[test]
    fn keys_from_before() {
        let one = keys_in(hex(&[7; 32]), "mac").unwrap();
        assert_eq!((one.len(), one["mac"].made, from_hex(&one["mac"].key)), (1, 0, Some([7; 32])));
        assert_eq!(keys_in(json!(one).to_string(), "other").unwrap()["mac"].key, one["mac"].key);
        assert!(keys_in("damaged".into(), "mac").is_none());
    }
}
