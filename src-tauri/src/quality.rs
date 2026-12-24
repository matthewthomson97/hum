//! Stream quality: Roon's signal path (the coloured dot in Roon's own apps).
//!
//! The official extension API doesn't offer it, so this reads it over the connection Roon's own
//! apps use (TCP 9332). It only listens: after saying hello it asks for the server's state, answers
//! its keep-alives, and never changes anything. It's off unless switched on in Settings, because
//! Roon can change this protocol with any update, and Roon Labs warn that it isn't made for others.
//!
//! The server keeps every object it has sent until the connection closes, so what matters most for
//! its health is that this one never lives long: it's closed when nothing plays, and opened afresh
//! once it's old or the server has sent a lot over it. Everything is read and answered straight
//! away, so nothing piles up on the server's side either.
//!
//! The wire format follows Arthur Soares' roon-api-reverse-engineering (MIT, see THIRD_PARTY.md),
//! with the fixes from deep-roon-mcp.

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

pub const PORT: u16 = 9332;
const MAX_FRAME: usize = 64 * 1024 * 1024;
/// When to swap the connection for a fresh one, so the server can let go of what it sent.
const OLD: Duration = Duration::from_secs(2 * 60 * 60);
const MANY: u32 = 10_000;
const SETTLED: Duration = Duration::from_secs(10 * 60);
pub(crate) const ROOT_SERVICE: [u8; 16] = [0xbc, 0xd3, 0x6e, 0x84, 0x78, 0xa3, 0xe1, 0x11, 0xb2, 0x72, 0x5b, 0x4a, 0x61, 0x88, 0x70, 0x9b];

/// A malformed message. The connection is dropped and opened again later.
#[derive(Debug)]
pub(crate) struct Bad;
pub(crate) type R<T> = Result<T, Bad>;

pub(crate) struct Reader<'a> {
    b: &'a [u8],
    at: usize,
}

impl<'a> Reader<'a> {
    pub(crate) fn new(b: &'a [u8]) -> Self {
        Reader { b, at: 0 }
    }
    pub(crate) fn left(&self) -> usize {
        self.b.len() - self.at
    }
    pub(crate) fn take(&mut self, n: usize) -> R<&'a [u8]> {
        let s = self.b.get(self.at..self.at.checked_add(n).ok_or(Bad)?).ok_or(Bad)?;
        self.at += n;
        Ok(s)
    }
    pub(crate) fn long(&mut self) -> R<u64> {
        let mut n = 0u64;
        for _ in 0..10 {
            let b = self.take(1)?[0];
            n = (n << 7) | (b & 0x7f) as u64;
            if b & 0x80 == 0 {
                return Ok(n);
            }
        }
        Err(Bad)
    }
    pub(crate) fn int(&mut self) -> R<i32> {
        Ok(self.long()? as u32 as i32)
    }
    pub(crate) fn count(&mut self) -> R<usize> {
        usize::try_from(self.int()?).map_err(|_| Bad)
    }
    fn flag(&mut self) -> R<bool> {
        Ok(self.take(1)?[0] != 0)
    }
    pub(crate) fn bytes(&mut self) -> R<Option<&'a [u8]>> {
        let n = self.int()?;
        if n < 0 { Ok(None) } else { self.take(n as usize).map(Some) }
    }
    pub(crate) fn text(&mut self) -> R<Option<String>> {
        Ok(self.bytes()?.map(|b| String::from_utf8_lossy(b).into_owned()))
    }
}

pub(crate) fn put_long(out: &mut Vec<u8>, v: u64) {
    let groups = (64 - v.leading_zeros()).div_ceil(7).max(1);
    for g in (0..groups).rev() {
        out.push(((v >> (g * 7)) & 0x7f) as u8 | if g > 0 { 0x80 } else { 0 });
    }
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Val {
    Null,
    Int(i64),
    Num(f64),
    Bool(bool),
    Text(String),
    Ref(u64),
    Obj(Fields),
    List(Vec<Val>),
}
pub(crate) type Fields = HashMap<String, Val>;

struct Type {
    name: String,
    members: Vec<(String, i32)>,
}

/// The server's objects, as far as they matter here.
#[derive(Default)]
pub(crate) struct Graph {
    types: HashMap<u32, Type>,
    pub(crate) objects: HashMap<u64, (String, Fields)>,
    /// Keeps the songs as well.
    songs: bool,
    library: Option<u64>,
}

/// Library objects arrive by the thousand and play no part in the signal path.
const SKIP: [&str; 12] = [
    "Album", "AlbumLite", "Track", "TrackLite", "Performer", "PerformerLite", "Work", "WorkLite", "Image", "Genre", "GenreLite", "Playlist",
];

fn short(name: &str) -> &str {
    name.rsplit("::").next().unwrap_or(name)
}

impl Graph {
    /// One that keeps the songs too, for telling what's in the queue.
    pub(crate) fn with_songs() -> Self {
        Graph { songs: true, ..Graph::default() }
    }

    /// What the methods about songs and albums are called on.
    pub(crate) fn library(&self) -> Option<u64> {
        self.library
    }

    pub(crate) fn read(&self, r: &mut Reader, kind: i32, depth: u8) -> R<Val> {
        if depth > 12 {
            return Err(Bad);
        }
        // Nullable kinds: a presence byte, then the plain kind.
        if (10..=19).contains(&kind) {
            return match kind {
                12 => Ok(match r.take(1)?[0] {
                    0 => Val::Bool(false),
                    1 => Val::Bool(true),
                    _ => Val::Null,
                }),
                14 => r.bytes().map(|_| Val::Null),
                _ => if r.flag()? { self.read(r, kind - 10, depth) } else { Ok(Val::Null) },
            };
        }
        Ok(match kind {
            0 | 7 | 9 => Val::Int(r.int()? as i64),
            1 | 8 => Val::Int(r.long()? as i64),
            2 => Val::Bool(r.flag()?),
            3 => r.take(16).map(|_| Val::Null)?,
            4 | 21 | 22 | 24 => r.bytes().map(|_| Val::Null)?,
            5 => Val::Num(f64::from_le_bytes(r.take(8)?.try_into().map_err(|_| Bad)?)),
            6 => Val::Num(f32::from_le_bytes(r.take(4)?.try_into().map_err(|_| Bad)?) as f64),
            20 => r.text()?.map_or(Val::Null, Val::Text),
            23 => match r.long()? {
                0 => Val::Null,
                1 => {
                    // The object itself, in place.
                    let t = r.int()? as u32;
                    let n = r.count()?;
                    let mut sub = Reader::new(r.take(n)?);
                    match self.types.get(&t) {
                        Some(t) => self.fields(&mut sub, t, depth + 1)?,
                        None => Val::Null,
                    }
                }
                oid => Val::Ref(oid),
            },
            _ => return Err(Bad),
        })
    }

    fn fields(&self, r: &mut Reader, t: &Type, depth: u8) -> R<Val> {
        if let Some(el) = t.name.find("DataList<").map(|i| t.name[i + 9..].trim_end_matches('>')) {
            let kind = match el {
                "string" => 20,
                "int" => 0,
                "long" => 1,
                "double" => 5,
                "float" => 6,
                "System.DateTime" => 8,
                _ if ["DsdStrategy", "MediaSource", "StreamFormat"].iter().any(|e| el.ends_with(e)) => 0,
                _ => 23,
            };
            let n = r.count()?;
            let mut out = Vec::new();
            while out.len() < n && r.left() > 0 {
                out.push(self.read(r, kind, depth)?);
            }
            return Ok(Val::List(out));
        }
        let mut out = Fields::new();
        if t.name.contains("Query") {
            return Ok(Val::Obj(out));
        }
        loop {
            let i = r.count()?;
            if i == 0 {
                break;
            }
            let Some((name, kind)) = t.members.get(i - 1) else { break };
            out.insert(name.clone(), self.read(r, *kind, depth)?);
        }
        Ok(Val::Obj(out))
    }

    /// Takes in one message from the server. True when it could have changed a signal path.
    pub(crate) fn take(&mut self, cmd: u8, body: &[u8]) -> R<bool> {
        let r = &mut Reader::new(body);
        match cmd {
            7 => {
                let id = r.int()? as u32;
                let name = r.text()?.unwrap_or_default();
                let n = r.count()?;
                if n > r.left() / 2 {
                    return Err(Bad);
                }
                let mut members = Vec::with_capacity(n);
                for _ in 0..n {
                    let m = r.text()?.unwrap_or_default();
                    members.push((short(&m).to_string(), r.int()?));
                }
                self.types.insert(id, Type { name, members });
                Ok(false)
            }
            // 4 only says that there is one.
            3..=5 => {
                let oid = r.long()?;
                let id = r.int()? as u32;
                let Some(t) = self.types.get(&id) else { return Ok(false) };
                if t.name == "Sooloos.Broker.Api.Library" {
                    self.library = Some(oid);
                }
                if cmd == 4 {
                    return Ok(false);
                }
                let name = t.name.rsplit('.').next().unwrap_or("").to_string();
                if !(t.name.contains("DataList<") || self.songs && name.starts_with("Track")) && SKIP.contains(&name.as_str()) {
                    return Ok(false);
                }
                // One object that can't be read is no reason to drop the rest.
                let Ok(v) = self.fields(r, t, 0) else { return Ok(false) };
                let new = match v {
                    Val::Obj(f) => f,
                    list => Fields::from([("$items".to_string(), list)]),
                };
                let whole = t.name.clone();
                let o = self.objects.entry(oid).or_insert_with(|| (whole, Fields::new()));
                o.1.extend(new);
                Ok(true)
            }
            _ => Ok(false),
        }
    }

    pub(crate) fn get<'a>(&'a self, v: Option<&'a Val>) -> Option<&'a Fields> {
        match v? {
            Val::Ref(o) => self.objects.get(o).map(|o| &o.1),
            Val::Obj(f) => Some(f),
            _ => None,
        }
    }

    pub(crate) fn list<'a>(&'a self, v: Option<&'a Val>) -> &'a [Val] {
        let l = match v {
            Some(Val::List(l)) => return l,
            Some(Val::Ref(o)) => self.objects.get(o).and_then(|o| o.1.get("$items")),
            _ => None,
        };
        if let Some(Val::List(l)) = l { l } else { &[] }
    }

    pub(crate) fn of_type(&self, t: &str) -> impl Iterator<Item = (u64, &Fields)> {
        self.objects.iter().filter(move |(_, o)| o.0.rsplit('.').next() == Some(t)).map(|(id, o)| (*id, &o.1))
    }

    /// One step of the path. The one filled-in member besides Quality says what kind it is.
    fn step(&self, v: &Val) -> Value {
        let Some(f) = self.get(Some(v)) else { return Value::Null };
        let mut out = json!({ "kind": "Other", "quality": quality(f.get("Quality")), "details": {} });
        for (name, v) in f {
            if name == "Quality" || name == "UniqueId" {
                continue;
            }
            let Some(inner) = self.get(Some(v)) else { continue };
            out["kind"] = json!(name);
            let mut d = Map::new();
            for (k, v) in inner {
                let v = match v {
                    Val::Int(i) if k == "OutputType" => json!(OUTPUTS.get(*i as usize).copied().unwrap_or("Other")),
                    Val::Int(i) if k == "ContentSource" => match i {
                        1 => json!("Library"),
                        128 => json!("TIDAL"),
                        256 => json!("Qobuz"),
                        _ => json!("Streaming"),
                    },
                    Val::Int(i) => json!(i),
                    Val::Num(n) => json!(n),
                    Val::Bool(b) => json!(b),
                    Val::Text(s) => json!(crate::browse::clean(s)),
                    Val::Ref(_) => match self.get(Some(v)).and_then(|o| o.get("Name")) {
                        Some(Val::Text(s)) => json!(s),
                        _ => continue,
                    },
                    _ => continue,
                };
                d.insert(k.clone(), v);
            }
            out["details"] = Value::Object(d);
        }
        out
    }

    /// The signal path of every output that has one, by the output's name.
    fn paths(&self) -> Value {
        let mut out = Map::new();
        for (_, e) in self.of_type("Endpoint") {
            let Some(Val::Text(name)) = e.get("Name") else { continue };
            let Some(sp) = self.get(e.get("Zone")).and_then(|z| self.get(z.get("SignalPath"))) else { continue };
            let steps: Vec<Value> = self.list(sp.get("Elements")).iter().map(|v| self.step(v)).filter(|v| !v.is_null()).collect();
            if !steps.is_empty() {
                let mut path = json!({ "quality": quality(sp.get("Quality")) });
                if is_mqa(&steps) {
                    path["mqa"] = json!(true);
                }
                path["steps"] = json!(steps);
                out.insert(name.clone(), path);
            }
        }
        Value::Object(out)
    }

    /// How loud the song on each output is along its length, once Roon has worked that out: null while
    /// it hasn't, and left out while it isn't known.
    fn waves(&self) -> Map<String, Value> {
        const POINTS: usize = 1000;
        let mut out = Map::new();
        for (_, e) in self.of_type("Endpoint") {
            let Some(Val::Text(name)) = e.get("Name") else { continue };
            let Some(wave) = self.get(e.get("Zone")).and_then(|z| z.get("WaveformData")) else { continue };
            // Roon says each number twice, 2,000 in all.
            let all: Vec<f64> = self.list(Some(wave)).iter().filter_map(|v| match v { Val::Int(n) => Some(*n as f64), Val::Num(n) => Some(*n), _ => None }).collect();
            if !all.is_empty() {
                let some = all.chunks(all.len().div_ceil(POINTS));
                out.insert(name.clone(), some.map(|c| (c.iter().sum::<f64>() / c.len() as f64).round() as i64).collect());
            } else if *wave == Val::Null {
                out.insert(name.clone(), Value::Null);
            }
        }
        out
    }

    /// Forgets objects nothing leads to from the outputs any more, so a long evening doesn't pile up.
    fn tidy(&mut self) {
        let mut keep = HashSet::new();
        let mut todo: Vec<u64> = self.of_type("Endpoint").map(|(id, _)| id).chain(self.of_type("Zone").map(|(id, _)| id)).collect();
        fn refs(v: &Val, out: &mut Vec<u64>) {
            match v {
                Val::Ref(o) => out.push(*o),
                Val::List(l) => l.iter().for_each(|v| refs(v, out)),
                Val::Obj(f) => f.values().for_each(|v| refs(v, out)),
                _ => {}
            }
        }
        while let Some(o) = todo.pop() {
            if keep.insert(o)
                && let Some(x) = self.objects.get(&o)
            {
                x.1.values().for_each(|v| refs(v, &mut todo));
            }
        }
        self.objects.retain(|o, _| keep.contains(o));
    }
}

/// Whether Roon found MQA in what it's playing. TIDAL sends what's left of it as plain FLAC without
/// saying so, and Roon only sees it in the sound itself. How Roon words that isn't documented, so any
/// mention counts, but for the output's: that only says what the speaker could do with it.
fn is_mqa(steps: &[Value]) -> bool {
    let has = |s: &str| s.to_ascii_lowercase().contains("mqa");
    let set = |v: &Value| !matches!(v, Value::Null | Value::Bool(false)) && v.as_f64() != Some(0.0) && v != "" && v != "None";
    steps.iter().filter(|s| s["kind"] != "Output").any(|s| {
        s["kind"].as_str().is_some_and(has) || s["details"].as_object().into_iter().flatten().any(|(k, v)| v.as_str().is_some_and(has) || has(k) && set(v))
    })
}

fn quality(v: Option<&Val>) -> &'static str {
    match v {
        Some(Val::Int(1)) => "low",
        Some(Val::Int(2)) => "high",
        Some(Val::Int(3)) => "lossless",
        Some(Val::Int(4)) => "enhanced",
        _ => "unknown",
    }
}

const OUTPUTS: [&str; 38] = [
    "Meridian", "AirPlay", "Songcast", "Roon Speakers", "CoreAudio", "CoreAudio (exclusive)", "WASAPI (shared)", "WASAPI (exclusive)",
    "Android", "Android (exclusive)", "Lossless", "ASIO", "Sonavox", "RAAT", "Squeezebox", "ALSA", "Digital", "Analog", "Analog/Digital",
    "USB", "Other", "HQPlayer", "AES", "I2S", "Sonos", "Ravenna", "Speakers", "Headphones", "BluOS", "Devialet", "KEF", "CoreAudio (iOS)",
    "Songcast Direct", "Chromecast", "Android (exclusive)", "Android (shared)", "Bluetooth", "MSB ProISL",
];

/// One whole message at the front of `buf`, and its length. None until all of it has arrived.
pub(crate) struct Frame {
    pub answer: bool,
    /// An answer can come in parts. This says it's the last.
    pub last: bool,
    pub cmd: u8,
    pub rid: Option<u64>,
    pub body: std::ops::Range<usize>,
}
pub(crate) fn frame(buf: &[u8]) -> R<Option<Frame>> {
    let Some(&b) = buf.first() else { return Ok(None) };
    let mut r = Reader::new(buf);
    r.at = 1;
    let answer = b & 0x80 != 0;
    let mut head = || -> R<(Option<u64>, usize, usize)> {
        let rid = if answer || b & 0x40 != 0 { Some(r.long()?) } else { None };
        let n = r.long()? as usize;
        Ok((rid, n, r.at))
    };
    let Ok((rid, n, at)) = head() else {
        return if buf.len() > 24 { Err(Bad) } else { Ok(None) };
    };
    if n > MAX_FRAME {
        return Err(Bad);
    }
    if buf.len() < at + n {
        return Ok(None);
    }
    Ok(Some(Frame { answer, last: b & 0x40 != 0, cmd: b & 0x3f, rid, body: at..at + n }))
}

pub(crate) fn request(cmd: u8, rid: u64, body: &[u8]) -> Vec<u8> {
    let mut out = vec![cmd | 0x40];
    put_long(&mut out, rid);
    put_long(&mut out, body.len() as u64);
    out.extend_from_slice(body);
    out
}

pub(crate) fn answer(rid: u64) -> Vec<u8> {
    let mut out = vec![0xc0];
    put_long(&mut out, rid);
    out.push(0);
    out
}

/// A core_id in the byte order the server wants (.NET's Guid.ToByteArray).
fn broker_id(core_id: &str) -> Option<[u8; 16]> {
    Some(uuid::Uuid::parse_str(core_id).ok()?.to_bytes_le())
}

/// The hello after the handshake: who's connecting, and which version of the protocol it speaks.
fn connect_request(me: &[u8; 16]) -> Vec<u8> {
    const HEAD: &str = "470181670000000100012c536f6f6c6f6f732e4d73672e446973747269627574656442726f6b65722e436f6e6e6563745265717565737424840e436c69656e7442726f6b65724964";
    const TAIL: &str = "228110436c69656e7442726f6b65724e616d6500000008\
        48756d2d30303031\
        1b810f50726f746f636f6c56657273696f6e0000000232383e810c50726f746f636f6c48617368000000286161656464323265326536653435323233316537346464333039666662396432376139373531656420810c436c69656e744272616e63680000000a70726f64756374696f6e05030503";
    let hex = |s: &str| -> Vec<u8> { s.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).unwrap(), 16).unwrap()).collect() };
    [hex(HEAD), me.to_vec(), hex(TAIL)].concat()
}

/// Why a connection was closed from this side.
#[derive(Debug, PartialEq)]
pub enum End {
    /// `stop` said so.
    Stopped,
    /// It had served long enough; open another.
    Renew,
}

/// How loud the song on each output is, kept apart from the songs before and after it: Roon says which
/// song is on over another connection, and the two don't change at the same moment.
#[derive(Default)]
pub struct Waves {
    sent: HashMap<String, (Value, Instant)>,
    shown: Map<String, Value>,
    songs: HashMap<String, Value>,
}

impl Waves {
    pub fn value(&self) -> Value {
        json!(self.shown)
    }
    /// What Roon sent. True if there's something new to show.
    pub fn came(&mut self, now: Map<String, Value>, t: Instant) -> bool {
        let mut new = false;
        for (name, v) in now {
            if self.sent.get(&name).is_some_and(|(was, _)| *was == v) {
                continue;
            }
            self.sent.insert(name.clone(), (v.clone(), t));
            new |= if v.is_null() { self.shown.remove(&name).is_some() } else { self.shown.insert(name, v.clone()) != Some(v) };
        }
        new
    }
    /// What the rooms play now. A wave from well before a song came on is the last song's.
    pub fn plays(&mut self, zones: &[Value], t: Instant) -> bool {
        const EARLY: Duration = Duration::from_secs(5);
        let mut new = false;
        for z in zones {
            let (id, song) = (z["zone_id"].as_str().unwrap_or(""), &z["now_playing"]["three_line"]);
            if self.songs.insert(id.into(), song.clone()).is_none_or(|was| was == *song) {
                continue;
            }
            for name in z["outputs"].as_array().into_iter().flatten().filter_map(|o| o["display_name"].as_str()) {
                if self.sent.get(name).is_some_and(|(_, at)| t.duration_since(*at) > EARLY) {
                    new |= self.shown.remove(name).is_some();
                }
            }
        }
        new
    }
}

const SLOW: &str = "Roon's own connection timed out.";
fn lost(_: std::io::Error) -> String {
    "Roon's own connection closed.".into()
}

/// Connects and says hello, as far as the first question.
pub(crate) async fn greet(host: &str, port: u16, core_id: &str) -> Result<TcpStream, String> {
    let slow = |_| SLOW.to_string();
    let id = broker_id(core_id).ok_or("Unexpected server id.")?;
    let me = *uuid::Uuid::new_v4().as_bytes();
    let wait = Duration::from_secs(10);
    let mut s = tokio::time::timeout(wait, TcpStream::connect((host, port))).await.map_err(slow)?.map_err(|e| e.to_string())?;
    // Answers go out at once instead of waiting to be bundled.
    let _ = s.set_nodelay(true);

    s.write_all(&[b"ROON\x01\x04", &id[..], &me[..]].concat()).await.map_err(lost)?;
    let mut ack = [0u8; 6];
    tokio::time::timeout(wait, s.read_exact(&mut ack)).await.map_err(slow)?.map_err(lost)?;
    if &ack[..4] != b"ROON" || ack[5] != 0x80 {
        return Err(format!("Roon turned its own connection down (0x{:02x}).", ack[5]));
    }
    s.write_all(b"ROON\x01\x02").await.map_err(lost)?;
    let mut session = [0u8; 22];
    tokio::time::timeout(wait, s.read_exact(&mut session)).await.map_err(slow)?.map_err(lost)?;
    if &session[..4] != b"ROON" || session[5] != 0x82 {
        return Err(format!("Roon turned its own connection down (0x{:02x}).", session[5]));
    }
    s.write_all(&connect_request(&me)).await.map_err(lost)?;
    Ok(s)
}

/// Stays connected until `stop` is done, calling `tell` whenever what's playing where has changed,
/// and `wave` when it's `Graph::waves` that has.
pub async fn listen(host: &str, port: u16, core_id: &str, mut tell: impl FnMut(Value), mut wave: impl FnMut(Map<String, Value>), stop: impl Future<Output = ()>) -> Result<End, String> {
    let mut s = greet(host, port, core_id).await?;

    let mut rid = 1u64;
    let mut asked = false;
    let mut graph = Graph::default();
    let mut buf: Vec<u8> = Vec::new();
    let mut out: Vec<u8> = Vec::new();
    let mut last = json!({});
    let mut last_waves = Map::new();
    let mut dirty = false;
    // How much the server has sent since the first rush, when it describes everything it has.
    let mut sent = 0u32;
    let since = tokio::time::Instant::now();
    let mut ping = tokio::time::interval(Duration::from_secs(10));
    let mut look = tokio::time::interval(Duration::from_millis(400));
    let mut heard = tokio::time::Instant::now();
    let mut beats = 0u32;
    let (mut rd, mut wr) = s.split();
    tokio::pin!(stop);
    let end = loop {
        tokio::select! {
            _ = &mut stop => break End::Stopped,
            n = rd.read_buf(&mut buf) => {
                if n.map_err(lost)? == 0 {
                    return Err(lost(std::io::ErrorKind::UnexpectedEof.into()));
                }
                heard = tokio::time::Instant::now();
                if !asked {
                    asked = true;
                    wr.write_all(&request(2, rid, &ROOT_SERVICE)).await.map_err(lost)?;
                }
                let mut at = 0;
                while let Some(f) = frame(&buf[at..]).map_err(|_| "Roon's own connection sent something unexpected.")? {
                    let body = &buf[at + f.body.start..at + f.body.end];
                    if !f.answer {
                        dirty |= graph.take(f.cmd, body).unwrap_or(false);
                        sent += (f.cmd == 3) as u32;
                        if let Some(r) = f.rid {
                            out.extend(answer(r));
                        }
                    }
                    at += f.body.end;
                }
                buf.drain(..at);
                if !out.is_empty() {
                    wr.write_all(&out).await.map_err(lost)?;
                    out.clear();
                }
            }
            _ = ping.tick() => {
                if heard.elapsed() > Duration::from_secs(40) {
                    return Err(SLOW.into());
                }
                if asked {
                    rid += 1;
                    wr.write_all(&request(1, rid, &[])).await.map_err(lost)?;
                }
                let age = since.elapsed();
                if age < Duration::from_secs(60) {
                    sent = 0;
                }
                if age > OLD || (sent > MANY && age > SETTLED) {
                    break End::Renew;
                }
                beats += 1;
                if beats.is_multiple_of(30) { graph.tidy(); }
            }
            _ = look.tick(), if dirty => {
                dirty = false;
                let now = graph.paths();
                if now != last {
                    last = now.clone();
                    tell(now);
                }
                let now = graph.waves();
                if now != last_waves {
                    last_waves = now.clone();
                    wave(now);
                }
            }
        }
    };
    // A proper goodbye, so the server lets go straight away.
    let _ = wr.shutdown().await;
    Ok(end)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(out: &mut Vec<u8>, s: &str) {
        put_long(out, s.len() as u64);
        out.extend_from_slice(s.as_bytes());
    }
    fn deftype(id: u64, name: &str, members: &[(&str, u64)]) -> Vec<u8> {
        let mut b = Vec::new();
        put_long(&mut b, id);
        text(&mut b, name);
        put_long(&mut b, members.len() as u64);
        for (n, k) in members {
            text(&mut b, &format!("x {name}::{n}"));
            put_long(&mut b, *k);
        }
        b
    }

    #[test]
    fn numbers() {
        for v in [0u64, 1, 127, 128, 143, 16384, u32::MAX as u64, u64::MAX] {
            let mut b = Vec::new();
            put_long(&mut b, v);
            assert_eq!(Reader::new(&b).long().unwrap(), v);
        }
        let mut b = Vec::new();
        put_long(&mut b, 143);
        assert_eq!(b, [0x81, 0x0f]);
        put_long(&mut b, u32::MAX as u64);
        assert_eq!(Reader::new(&b[2..]).int().unwrap(), -1);
    }

    #[test]
    fn id_order() {
        let b = broker_id("00112233-4455-6677-8899-aabbccddeeff").unwrap();
        assert_eq!(b, [0x33, 0x22, 0x11, 0x00, 0x55, 0x44, 0x77, 0x66, 0x88, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff]);
    }

    #[test]
    fn frames_arrive_in_pieces() {
        let whole = request(3, 300, b"hello");
        for n in 0..whole.len() {
            assert!(frame(&whole[..n]).unwrap().is_none());
        }
        let f = frame(&whole).unwrap().unwrap();
        assert_eq!((f.cmd, f.rid, &whole[f.body]), (3, Some(300), &b"hello"[..]));
    }

    #[test]
    fn reads_how_loud_a_song_is() {
        let mut g = Graph::default();
        g.take(7, &deftype(1, "Sooloos.Broker.Api.Endpoint", &[("Name", 20), ("Zone", 23)])).unwrap();
        g.take(7, &deftype(2, "Sooloos.Broker.Api.Zone", &[("WaveformData", 23)])).unwrap();
        g.take(7, &deftype(3, "Sooloos.Broker.Api.DataList<int>", &[])).unwrap();
        g.take(3, &[100, 1, 1, 2, b'P', b'C', 2, 101, 0]).unwrap();
        g.take(3, &[101, 2, 0]).unwrap();
        assert_eq!(Value::Object(g.waves()), json!({}));
        // The list is on its way, then there, then the next song has none.
        g.take(3, &[101, 2, 1, 102, 0]).unwrap();
        assert_eq!(Value::Object(g.waves()), json!({}));
        g.take(3, &[102, 3, 4, 7, 7, 90, 90]).unwrap();
        g.tidy();
        assert_eq!(Value::Object(g.waves()), json!({ "PC": [7, 7, 90, 90] }));
        g.take(3, &[101, 2, 1, 0, 0]).unwrap();
        assert_eq!(Value::Object(g.waves()), json!({ "PC": null }));
        let mut long = vec![102, 3];
        put_long(&mut long, 2000);
        long.extend((0..2000).map(|n| (n / 20) as u8));
        g.take(3, &long).unwrap();
        g.take(3, &[101, 2, 1, 102, 0]).unwrap();
        let w = g.waves();
        assert_eq!((w["PC"].as_array().unwrap().len(), &w["PC"][999]), (1000, &json!(99)));
    }

    #[test]
    fn a_wave_stays_with_its_song() {
        let (t, sec) = (Instant::now(), Duration::from_secs);
        let zone = |song: &str| [json!({ "zone_id": "z", "outputs": [{ "display_name": "PC" }], "now_playing": { "three_line": { "line1": song } } })];
        let sent = |v: Value| v.as_object().unwrap().clone();
        let mut w = Waves::default();
        assert!(!w.plays(&zone("One"), t));
        assert!(w.came(sent(json!({ "PC": [1], "Den": [5] })), t));
        // The next song lets go of it, also when another room's wave comes along with the old one.
        assert!(w.plays(&zone("Two"), t + sec(60)));
        assert_eq!(w.value(), json!({ "Den": [5] }));
        assert!(w.came(sent(json!({ "PC": [1], "Den": [6] })), t + sec(61)));
        assert_eq!(w.value(), json!({ "Den": [6] }));
        assert!(w.came(sent(json!({ "PC": [2], "Den": [6] })), t + sec(62)));
        assert_eq!(w.value()["PC"], json!([2]));
        // One that comes just before its song does is kept, and so is one Roon says nothing about.
        assert!(w.came(sent(json!({ "PC": [3] })), t + sec(99)));
        assert!(!w.plays(&zone("Three"), t + sec(100)));
        assert_eq!(w.value(), json!({ "PC": [3], "Den": [6] }));
        assert!(w.came(sent(json!({ "PC": null })), t + sec(101)));
        assert_eq!(w.value(), json!({ "Den": [6] }));
    }

    #[test]
    fn mqa_is_what_roon_finds_in_the_sound() {
        let src = |d: Value| json!({ "kind": "Source", "quality": "lossless", "details": d });
        let out = json!({ "kind": "Output", "details": { "Name": "MQA DAC", "MqaCapability": 2 } });
        assert!(!is_mqa(&[src(json!({ "Format": "FLAC 44.1kHz 16bit 2ch", "MqaRate": 0, "IsMqa": false })), out.clone()]));
        assert!(is_mqa(&[src(json!({ "Format": "FLAC 44.1kHz 16bit 2ch" })), json!({ "kind": "MqaAuthentication", "details": {} }), out]));
        assert!(is_mqa(&[src(json!({ "Format": "FLAC 48kHz 24bit 2ch, MQA 96kHz" }))]));
        assert!(is_mqa(&[src(json!({ "Format": "FLAC 48kHz 24bit 2ch", "MqaRate": 96000 }))]));
    }

    #[test]
    fn reads_a_signal_path() {
        let mut g = Graph::default();
        g.take(7, &deftype(1, "Sooloos.Broker.Api.Endpoint", &[("Name", 20), ("Zone", 23)])).unwrap();
        g.take(7, &deftype(2, "Sooloos.Broker.Api.Zone", &[("SignalPath", 23)])).unwrap();
        g.take(7, &deftype(3, "Sooloos.Broker.Api.SignalPath", &[("Quality", 9), ("Elements", 23)])).unwrap();
        g.take(7, &deftype(4, "Base.DataList<Sooloos.Broker.Api.SignalPathElement>", &[])).unwrap();
        g.take(7, &deftype(5, "Sooloos.Broker.Api.SignalPathElement", &[("Quality", 9), ("Source", 23)])).unwrap();
        g.take(7, &deftype(6, "Sooloos.Broker.Api.SourceSignalPathElement", &[("Format", 20), ("SampleRate", 0)])).unwrap();
        // The endpoint (100) is in a zone (101), whose path (102) has one element, in place.
        let mut b = vec![100, 1, 1];
        text(&mut b, "Study");
        b.extend([2, 101, 0]);
        g.take(3, &b).unwrap();
        g.take(3, &[101, 2, 1, 102, 0]).unwrap();
        g.take(3, &[102, 3, 1, 3, 2, 103, 0]).unwrap();
        let mut src = vec![1];
        text(&mut src, "FLAC");
        src.push(2);
        put_long(&mut src, 96000);
        src.push(0);
        let mut el = vec![1, 3, 2, 1, 6];
        put_long(&mut el, src.len() as u64);
        el.extend(&src);
        el.push(0);
        let mut list = vec![103, 4, 1, 1, 5];
        put_long(&mut list, el.len() as u64);
        list.extend(&el);
        g.take(3, &list).unwrap();
        let want = json!({ "Study": { "quality": "lossless", "steps": [
            { "kind": "Source", "quality": "lossless", "details": { "Format": "FLAC", "SampleRate": 96000 } } ] } });
        assert_eq!(g.paths(), want);
        g.tidy();
        assert_eq!(g.paths(), want);
        // Cut short anywhere, it neither panics nor loops.
        for n in 0..list.len() {
            let _ = g.take(3, &list[..n]);
        }
    }
}
