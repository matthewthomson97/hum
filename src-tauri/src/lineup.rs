//! Changing the queue: moving songs, taking them out, and clearing it.
//!
//! Roon's extension API only lets the queue be read, so this goes over the connection Roon's own apps
//! use, like quality.rs. It's off until switched on in Settings. It calls four methods, and changes
//! nothing but the queue. The connection opens for the first change and closes 20 seconds after the last.
//!
//! The two connections number the songs differently. So before every change the queue as Roon's own
//! apps have it is read and compared with what hum shows, and nothing is sent unless the two agree.
//! Afterwards it's read once more to see that it worked, as Roon doesn't always say.
//!
//! What the methods are called and take was learned from deep-roon-mcp (see THIRD_PARTY.md).

use std::collections::HashMap;
use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::{mpsc, oneshot};
use tokio::time::Instant;

use crate::quality::{Fields, Graph, ROOT_SERVICE, Reader, Val, answer, frame, greet, put_long, request};

/// How long the connection stays open for another change. Roon drops one that's silent for 30 seconds.
const LINGER: Duration = Duration::from_secs(20);
/// Roon says at most this many of the queue over the extension API. See hub.rs.
const SHOWN: usize = 500;

const GET: &str = "Sooloos.Broker.Api.Queue::GetItems(Base.ResultCallback<System.Collections.Generic.IList<Sooloos.Broker.Api.TransportItem>>)";
const MOVE: &str = "Sooloos.Broker.Api.Queue::MoveItems(System.Collections.Generic.IEnumerable<Sooloos.Broker.Api.TransportItem>, Sooloos.Broker.Api.InsertionPoint, Sooloos.Broker.Api.TransportItem, Base.ResultCallback)";
const REMOVE: &str = "Sooloos.Broker.Api.Queue::RemoveItems(System.Collections.Generic.IEnumerable<Sooloos.Broker.Api.TransportItem>)";
const REMOVE_ALL: &str = "Sooloos.Broker.Api.Queue::RemoveAll()";
const AFTER: u64 = 2;
const BEFORE: u64 = 3;

/// Songs are named by the extension API's queue_item_id.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    /// Changes nothing: only whether hum could.
    Look,
    Remove { ids: Vec<i64> },
    /// Puts them, in this order, behind or in front of another.
    Move { ids: Vec<i64>, to: i64, before: bool },
    /// Everything after the song that's playing.
    Clear,
    /// That song as well, which stops the music.
    Empty,
}

/// A song in the queue, as the extension API has it.
#[derive(Debug, Clone)]
pub struct Song {
    pub id: i64,
    pub title: String,
    pub length: Option<f64>,
}

#[derive(Debug)]
pub struct Fail {
    pub text: String,
    /// Roon doesn't work the way hum thinks, so there's no use in trying on.
    pub broken: bool,
    /// What Roon answered instead of doing it, in its own word.
    pub status: Option<String>,
}
impl Fail {
    pub fn now(text: impl Into<String>) -> Self {
        Fail { text: text.into(), broken: false, status: None }
    }
    fn broken(text: &str) -> Self {
        Fail { text: text.into(), broken: true, status: None }
    }
}
impl From<String> for Fail {
    fn from(text: String) -> Self {
        Fail::now(text)
    }
}

pub struct Order {
    pub zone: String,
    pub change: Change,
    pub tell: oneshot::Sender<Result<Value, Fail>>,
}

pub(crate) struct Link {
    pub(crate) s: TcpStream,
    buf: Vec<u8>,
    pub(crate) graph: Graph,
    rid: u64,
    methods: HashMap<&'static str, u64>,
    /// What came of the calls so far, and whether that's all of it.
    answers: HashMap<u64, (Vec<u8>, bool)>,
}

fn lost(_: impl Sized) -> String {
    "Roon's own connection closed.".into()
}

/// Does what it's asked to, one after the other, until nothing has come for a while. `line` says which
/// outputs a room has and what's in its queue.
pub async fn serve(host: String, port: u16, core: String, mut orders: mpsc::UnboundedReceiver<Order>, line: impl Fn(&str) -> Option<(Vec<String>, Vec<Song>)>) {
    let mut link = Link::open(&host, port, &core).await;
    let mut idle = Instant::now();
    loop {
        let order = match &mut link {
            Ok(l) => tokio::select! {
                o = orders.recv() => o,
                n = l.s.read_buf(&mut l.buf) => {
                    if !matches!(n, Ok(n) if n > 0) || l.take_in().await.is_err() {
                        break;
                    }
                    continue;
                }
                _ = tokio::time::sleep_until(idle + LINGER) => break,
            },
            Err(_) => orders.recv().await,
        };
        let Some(o) = order else { break };
        match &mut link {
            Ok(l) => {
                let r = l.change(&o.change, || line(&o.zone)).await;
                // Whatever went wrong, the next change starts afresh.
                let over = r.is_err();
                let _ = o.tell.send(r);
                if over {
                    break;
                }
            }
            Err(e) => {
                let _ = o.tell.send(Err(Fail::now(e.clone())));
                break;
            }
        }
        idle = Instant::now();
    }
    // Those that came in the meantime hear that it's over, by their `tell` being dropped.
    orders.close();
    if let Ok(mut l) = link {
        let _ = l.s.shutdown().await;
    }
}

impl Link {
    pub(crate) async fn open(host: &str, port: u16, core: &str) -> Result<Link, String> {
        let s = greet(host, port, core).await?;
        let mut l = Link { s, buf: Vec::new(), graph: Graph::with_songs(), rid: 1, methods: HashMap::new(), answers: HashMap::new() };
        // The first question waits for the server's first word.
        let n = tokio::time::timeout(Duration::from_secs(10), l.s.read_buf(&mut l.buf)).await.map_err(lost)?.map_err(lost)?;
        if n == 0 {
            return Err(lost(()));
        }
        l.s.write_all(&request(2, 1, &ROOT_SERVICE)).await.map_err(lost)?;
        l.take_in().await?;
        Ok(l)
    }

    /// Reads and answers all that has arrived.
    async fn take_in(&mut self) -> Result<(), String> {
        let (mut at, mut out) = (0, Vec::new());
        while let Some(f) = frame(&self.buf[at..]).map_err(|_| "Roon's own connection sent something unexpected.")? {
            let body = &self.buf[at + f.body.start..at + f.body.end];
            match f.rid {
                Some(r) if f.answer => {
                    if let Some(a) = self.answers.get_mut(&r) {
                        a.0.extend_from_slice(body);
                        a.1 = f.last;
                    }
                }
                rid if !f.answer => {
                    let _ = self.graph.take(f.cmd, body);
                    if let Some(r) = rid {
                        out.extend(answer(r));
                    }
                }
                _ => {}
            }
            at += f.body.end;
        }
        self.buf.drain(..at);
        if out.is_empty() { Ok(()) } else { self.s.write_all(&out).await.map_err(lost) }
    }

    /// Reads on until `done` has something, or nothing once the time is up.
    pub(crate) async fn until<T>(&mut self, most: Duration, mut done: impl FnMut(&mut Self) -> Option<T>) -> Result<Option<T>, String> {
        let end = Instant::now() + most;
        loop {
            if let Some(v) = done(self) {
                return Ok(Some(v));
            }
            match tokio::time::timeout_at(end, self.s.read_buf(&mut self.buf)).await {
                Err(_) => return Ok(None),
                Ok(Ok(n)) if n > 0 => self.take_in().await?,
                Ok(_) => return Err(lost(())),
            }
        }
    }

    pub(crate) async fn call(&mut self, on: u64, method: &'static str, args: &[u8], answers: bool) -> Result<Vec<u8>, Fail> {
        let mut out = Vec::new();
        // Methods are given a number the first time.
        let new = self.methods.len() as u64 + 1;
        let id = *self.methods.entry(method).or_insert(new);
        if id == new {
            let mut b = Vec::new();
            put_long(&mut b, id);
            put_long(&mut b, method.len() as u64);
            b.extend(method.as_bytes());
            out.extend(message(6, &b));
        }
        let mut b = Vec::new();
        put_long(&mut b, on);
        put_long(&mut b, id);
        b.extend(args);
        if !answers {
            out.extend(message(3, &b));
            self.s.write_all(&out).await.map_err(lost)?;
            return Ok(Vec::new());
        }
        self.rid += 1;
        let rid = self.rid;
        self.answers.insert(rid, Default::default());
        out.extend(request(3, rid, &b));
        self.s.write_all(&out).await.map_err(lost)?;
        let got = self.until(Duration::from_secs(10), |l| l.answers.get(&rid).is_some_and(|a| a.1).then(|| l.answers.remove(&rid).unwrap().0)).await?;
        let got = got.ok_or_else(|| Fail::now("Roon didn't answer in time."))?;
        let mut r = Reader::new(&got);
        match r.text() {
            Ok(None) => {}
            Ok(Some(s)) if s.is_empty() || s == "Success" => {}
            Ok(Some(s)) if s.contains("Method") => return Err(Fail::broken("This version of Roon doesn't let hum change the queue.")),
            Ok(Some(s)) => return Err(Fail { status: Some(s.to_string()), ..Fail::now(format!("Roon wouldn't do that ({s}).")) }),
            Err(_) => return Err(Fail::broken("hum can't read what Roon answers about the queue.")),
        }
        Ok(got[got.len() - r.left()..].to_vec())
    }

    /// The queue of the room with these outputs. None until Roon has told of it.
    fn queue_of(&self, outs: &[String]) -> Option<u64> {
        let mut found = self.graph.of_type("Endpoint").filter(|(_, e)| matches!(e.get("Name"), Some(Val::Text(n)) if outs.contains(n)));
        let of = |e: &Fields| match self.graph.get(e.get("Zone"))?.get("Queue")? {
            Val::Ref(q) => self.graph.objects.contains_key(q).then_some(*q),
            _ => None,
        };
        let first = of(found.next()?.1)?;
        // Two outputs with one name can't be told apart.
        found.all(|(_, e)| of(e) == Some(first)).then_some(first)
    }

    /// All songs in the queue, those played before as well.
    async fn items(&mut self, q: u64) -> Result<Vec<u64>, Fail> {
        let b = self.call(q, GET, &[], true).await?;
        if b.is_empty() {
            return Ok(Vec::new());
        }
        let read = || -> crate::quality::R<Vec<u64>> {
            let mut r = Reader::new(&b);
            r.int()?;
            let n = r.count()?;
            // Each takes a byte at least.
            if n > r.left() {
                return Err(crate::quality::Bad);
            }
            (0..n).map(|_| r.long()).collect()
        };
        read().map_err(|_| Fail::broken("hum can't read Roon's queue."))
    }

    fn playing(&self, q: u64) -> usize {
        match self.graph.objects.get(&q).and_then(|o| o.1.get("CurrentItemIndex")) {
            Some(Val::Int(n)) => (*n).max(0) as usize,
            _ => 0,
        }
    }

    /// Whether Roon has said yet what a song is called.
    fn named(&self, item: u64) -> bool {
        self.fits(item, &Song { id: 0, title: String::new(), length: None }).is_some()
    }

    fn fits(&self, item: u64, s: &Song) -> Option<bool> {
        let first = self.graph.list(self.graph.objects.get(&item)?.1.get("Tracks")).first()?;
        same_song(self.graph.get(self.graph.get(Some(first))?.get("Track"))?, s)
    }

    async fn change(&mut self, c: &Change, line: impl Fn() -> Option<(Vec<String>, Vec<Song>)>) -> Result<Value, Fail> {
        let gone = || Fail::now("That room isn't there any more.");
        let (outs, _) = line().ok_or_else(gone)?;
        let q = self.until(Duration::from_secs(15), |l| l.queue_of(&outs)).await?.ok_or_else(|| Fail::broken("hum can't find this room's queue in what Roon sends."))?;
        // The next song may have begun on one side and not yet on the other, so it gets a few tries.
        let mut tries = 0;
        let (refs, at, songs) = loop {
            let refs = self.items(q).await?;
            let ask = refs.clone();
            // What the songs are called can come a little later.
            self.until(Duration::from_millis(2500), |l| ask[l.playing(q).min(ask.len())..].iter().take(SHOWN).all(|i| l.named(*i)).then_some(())).await?;
            let at = self.playing(q).min(refs.len());
            let (_, songs) = line().ok_or_else(gone)?;
            if self.agree(&refs[at..], &songs) {
                break (refs, at, songs);
            }
            tries += 1;
            if tries == 4 {
                return Err(Fail::now("The queue hum shows isn't the one Roon has, so nothing was changed."));
            }
            self.until(Duration::from_millis(400), |_| None::<()>).await?;
        };
        let ahead = &refs[at..];
        // Where a song is by its number. The one that's playing stays where it is.
        let find = |id: &i64| -> Result<u64, Fail> {
            let n = songs.iter().position(|s| s.id == *id).ok_or_else(|| Fail::now("That song has left the queue already."))?;
            match self.fits(ahead[n], &songs[n]) {
                Some(true) => Ok(ahead[n]),
                _ => Err(Fail::now("hum can't tell which song that is in Roon's own queue, so nothing was changed.")),
            }
        };
        let all = |ids: &[i64]| -> Result<Vec<u64>, Fail> {
            let l = ids.iter().map(find).collect::<Result<Vec<_>, _>>()?;
            if l.contains(&ahead[0]) { Err(Fail::now("The song that's playing stays where it is.")) } else { Ok(l) }
        };
        match c {
            Change::Look => {
                let known = ahead.iter().zip(&songs).filter(|(i, s)| self.fits(**i, s) == Some(true)).count();
                // If one of Roon's own numbers turns out to be the extension API's, this could be simpler.
                let number = self.graph.objects.get(ahead.first().unwrap_or(&0)).and_then(|o| o.1.iter().find(|(_, v)| songs.first().is_some_and(|s| **v == Val::Int(s.id))).map(|(k, _)| k.clone()));
                Ok(json!({ "songs": songs.len(), "known": known, "played": at, "number": number }))
            }
            Change::Remove { ids } => {
                let l = all(ids)?;
                self.remove(q, &l).await
            }
            Change::Clear => {
                let l = ahead.get(1..).unwrap_or_default().to_vec();
                self.remove(q, &l).await
            }
            Change::Empty => {
                // Roon Radio can have added one since it was asked for.
                if ahead.len() > 1 {
                    return Err(Fail::now("More songs have joined the queue, so nothing was cleared."));
                }
                self.call(q, REMOVE_ALL, &[], false).await?;
                self.check(q, |now| !now.iter().any(|i| ahead.contains(i))).await?;
                Ok(json!({ "removed": ahead.len() }))
            }
            Change::Move { ids, to, before } => {
                let (l, to) = (all(ids)?, find(to)?);
                if l.contains(&to) || (*before && to == ahead[0]) {
                    return Err(Fail::now("The songs can't go there."));
                }
                // One at a time, each behind the last, so that their order is certain.
                let (mut by, mut point) = (to, if *before { BEFORE } else { AFTER });
                for i in &l {
                    let mut args = some(&[*i]);
                    put_long(&mut args, point);
                    put_long(&mut args, by);
                    self.call(q, MOVE, &args, true).await?;
                    (by, point) = (*i, AFTER);
                }
                let there = |now: &[u64]| {
                    let first = now.iter().position(|i| Some(i) == l.first());
                    first.is_some_and(|n| now[n..].starts_with(&l) && if *before { now.get(n + l.len()) == Some(&to) } else { n > 0 && now[n - 1] == to })
                };
                self.check(q, there).await?;
                Ok(json!({ "moved": l.len() }))
            }
        }
    }

    async fn remove(&mut self, q: u64, l: &[u64]) -> Result<Value, Fail> {
        if !l.is_empty() {
            self.call(q, REMOVE, &some(l), false).await?;
            let l: std::collections::HashSet<_> = l.iter().collect();
            self.check(q, |now| !now.iter().any(|i| l.contains(i))).await?;
        }
        Ok(json!({ "removed": l.len() }))
    }

    /// Whether both queues are the same one.
    fn agree(&self, own: &[u64], shown: &[Song]) -> bool {
        let long = shown.len() >= SHOWN && own.len() >= shown.len();
        if own.is_empty() || (own.len() != shown.len() && !long) {
            return false;
        }
        let l: Vec<bool> = own.iter().zip(shown).filter_map(|(i, s)| self.fits(*i, s)).collect();
        // A few songs can be called something else on either side.
        !l.is_empty() && l.iter().filter(|ok| **ok).count() * 5 >= l.len() * 4
    }

    async fn check(&mut self, q: u64, ok: impl Fn(&[u64]) -> bool) -> Result<(), Fail> {
        for _ in 0..8 {
            if ok(&self.items(q).await?) {
                return Ok(());
            }
            self.until(Duration::from_millis(250), |_| None::<()>).await?;
        }
        Err(Fail::broken("Roon didn't change the queue as asked."))
    }
}

/// Whether a song as Roon's own apps have it is this one. None until Roon has said what it's called.
pub(crate) fn same_song(t: &Fields, s: &Song) -> Option<bool> {
    let Val::Text(title) = t.get("Title")? else { return None };
    let length = match t.get("LengthSeconds") {
        Some(Val::Int(n)) => Some(*n as f64),
        Some(Val::Num(n)) => Some(*n),
        _ => None,
    };
    let same = |a: &str, b: &str| crate::browse::clean(a).trim().to_lowercase() == crate::browse::clean(b).trim().to_lowercase();
    // Of classical music one side can have the piece where the other has the movement.
    Some(same(title, &s.title) || matches!((length, s.length), (Some(a), Some(b)) if a > 0.0 && (a - b).abs() <= 1.0))
}

/// A message that wants no answer.
fn message(cmd: u8, body: &[u8]) -> Vec<u8> {
    let mut out = vec![cmd];
    put_long(&mut out, body.len() as u64);
    out.extend(body);
    out
}

/// Several songs, as methods take them.
fn some(l: &[u64]) -> Vec<u8> {
    let mut b = Vec::new();
    put_long(&mut b, l.len() as u64);
    l.iter().for_each(|i| put_long(&mut b, *i));
    let mut out = Vec::new();
    put_long(&mut out, b.len() as u64);
    out.extend(b);
    out
}
