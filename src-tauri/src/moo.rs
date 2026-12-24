//! MOO/1: the request/response protocol Roon's extension API speaks over a websocket.
//! Written from Roon Labs' own node-roon-api (moo.js, moomsg.js).

use std::collections::HashMap;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant};
use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::sync::{Notify, mpsc, oneshot};
use tokio_tungstenite::tungstenite::Message;

use crate::log::{Log, SLOW, secs};

#[derive(Debug, Clone, PartialEq)]
pub struct Msg {
    pub verb: String,
    /// "Success", "Changed"… for answers; "service/method" for requests.
    pub name: String,
    pub id: u64,
    pub body: Value,
}

pub fn encode(verb: &str, name: &str, id: u64, body: Option<&Value>) -> Vec<u8> {
    let mut head = format!("MOO/1 {verb} {name}\nRequest-Id: {id}\n");
    match body {
        Some(b) => {
            let data = b.to_string();
            head += &format!("Content-Length: {}\nContent-Type: application/json\n\n", data.len());
            let mut out = head.into_bytes();
            out.extend_from_slice(data.as_bytes());
            out
        }
        None => {
            head.push('\n');
            head.into_bytes()
        }
    }
}

pub fn parse(buf: &[u8]) -> Option<Msg> {
    let end = buf.windows(2).position(|w| w == b"\n\n")?;
    let head = std::str::from_utf8(&buf[..end]).ok()?;
    let mut lines = head.lines();
    let mut first = lines.next()?.strip_prefix("MOO/")?.splitn(3, ' ');
    first.next()?;
    let verb = first.next()?.to_string();
    let name = first.next()?.to_string();
    let (mut id, mut json) = (None, false);
    for l in lines {
        let (k, v) = l.split_once(':')?;
        match k {
            "Request-Id" => id = v.trim().parse().ok(),
            "Content-Type" => json = v.trim() == "application/json",
            _ => {}
        }
    }
    let rest = &buf[end + 2..];
    let body = if json && !rest.is_empty() { serde_json::from_slice(rest).ok()? } else { Value::Null };
    Some(Msg { verb, name, id: id?, body })
}

enum Waiting {
    Once(oneshot::Sender<Msg>),
    Many(mpsc::UnboundedSender<Msg>),
}

pub struct Conn {
    out: mpsc::UnboundedSender<Message>,
    waiting: Mutex<HashMap<u64, Waiting>>,
    next: AtomicU64,
    closed: AtomicBool,
    closing: Notify,
    /// When the server last sent anything at all.
    heard: Mutex<Instant>,
    /// What was given up on, in case the answer still comes.
    late: Mutex<HashMap<u64, (String, Instant)>>,
    log: Arc<Log>,
}

impl Conn {
    pub async fn open(host: &str, port: u16, log: Arc<Log>) -> Result<Arc<Conn>, String> {
        let url = format!("ws://{host}:{port}/api");
        let (ws, _) = tokio::time::timeout(Duration::from_secs(8), tokio_tungstenite::connect_async(url))
            .await
            .map_err(|_| "timed out".to_string())?
            .map_err(|e| e.to_string())?;
        let (mut sink, mut stream) = ws.split();
        let (out, mut rx) = mpsc::unbounded_channel::<Message>();
        let conn = Arc::new(Conn {
            out,
            waiting: Mutex::default(),
            next: AtomicU64::new(0),
            closed: AtomicBool::new(false),
            closing: Notify::new(),
            heard: Mutex::new(Instant::now()),
            late: Mutex::default(),
            log,
        });
        let c = conn.clone();
        tokio::spawn(async move {
            let mut ping = tokio::time::interval(Duration::from_secs(10));
            loop {
                tokio::select! {
                    m = rx.recv() => match m {
                        Some(m) => if sink.send(m).await.is_err() { break },
                        None => break,
                    },
                    m = stream.next() => match m {
                        Some(Ok(m)) => {
                            *c.heard.lock().unwrap() = Instant::now();
                            match m {
                                Message::Binary(b) => c.incoming(&b),
                                Message::Text(t) => c.incoming(t.as_bytes()),
                                Message::Close(_) => break,
                                _ => {}
                            }
                        }
                        _ => break,
                    },
                    _ = ping.tick() => {
                        // A server that went away without closing (sleep, Wi-Fi) never answers these.
                        if c.silent() > Duration::from_secs(35) {
                            c.log.note("Roon: nothing heard for 35 s, so hum hangs up");
                            break;
                        }
                        if sink.send(Message::Ping(Vec::new().into())).await.is_err() { break }
                    }
                    _ = c.closing.notified() => break,
                }
            }
            let _ = sink.close().await;
            c.closed.store(true, Ordering::SeqCst);
            // Dropping the senders wakes everyone who is still waiting for an answer.
            c.waiting.lock().unwrap().clear();
            c.closing.notify_waiters();
        });
        Ok(conn)
    }

    pub fn close(&self) {
        self.closing.notify_one();
    }

    fn silent(&self) -> Duration {
        self.heard.lock().unwrap().elapsed()
    }

    pub fn is_closed(&self) -> bool {
        self.closed.load(Ordering::SeqCst)
    }

    fn incoming(&self, buf: &[u8]) {
        let Some(m) = parse(buf) else { return };
        if m.verb == "REQUEST" {
            // The Core checks on its extensions with this one; nothing else is offered.
            let (name, body) = if m.name == "com.roonlabs.ping:1/ping" {
                ("Success", None)
            } else {
                ("InvalidRequest", Some(json!({ "error": format!("unknown request: {}", m.name) })))
            };
            let _ = self.out.send(Message::Binary(encode("COMPLETE", name, m.id, body.as_ref()).into()));
            return;
        }
        let done = m.verb == "COMPLETE";
        let mut w = self.waiting.lock().unwrap();
        match w.get(&m.id) {
            Some(Waiting::Many(tx)) => {
                let _ = tx.send(m.clone());
                if done {
                    w.remove(&m.id);
                }
            }
            Some(Waiting::Once(_)) => {
                if let Some(Waiting::Once(tx)) = w.remove(&m.id) {
                    let _ = tx.send(m);
                }
            }
            None => {
                if let Some((what, since)) = self.late.lock().unwrap().remove(&m.id) {
                    self.log.note(&format!("Roon: {what} was answered after all, {} after asking ({})", secs(since.elapsed()), m.name));
                }
            }
        }
    }

    fn start(&self, name: &str, body: Option<&Value>, w: Waiting) -> Result<u64, String> {
        if self.is_closed() {
            return Err(OFFLINE.into());
        }
        let id = self.next.fetch_add(1, Ordering::SeqCst);
        self.waiting.lock().unwrap().insert(id, w);
        if self.out.send(Message::Binary(encode("REQUEST", name, id, body).into())).is_err() {
            self.waiting.lock().unwrap().remove(&id);
            return Err(OFFLINE.into());
        }
        Ok(id)
    }

    /// One question, one answer. `patience` of None waits as long as the connection lasts
    /// (registering waits for someone to press Enable in Roon).
    pub async fn ask(&self, name: &str, body: Option<Value>, patience: Option<Duration>) -> Result<Msg, String> {
        let (tx, rx) = oneshot::channel();
        let (what, since) = (called(name, body.as_ref()), Instant::now());
        let id = self.start(name, body.as_ref(), Waiting::Once(tx))?;
        let answer = match patience {
            Some(p) => match tokio::time::timeout(p, rx).await {
                Ok(a) => a,
                Err(_) => {
                    let others = {
                        let mut w = self.waiting.lock().unwrap();
                        w.remove(&id);
                        w.values().filter(|w| matches!(w, Waiting::Once(_))).count()
                    };
                    self.log.note(&format!("Roon: {what} had no answer in {}. Last heard from Roon {} ago, {others} other questions open", secs(p), secs(self.silent())));
                    self.late.lock().unwrap().insert(id, (what, since));
                    return Err(NO_ANSWER.into());
                }
            },
            None => rx.await,
        };
        // Without patience it's somebody in Roon who has to do something first.
        if let (Ok(m), Some(_)) = (&answer, patience) {
            let took = since.elapsed();
            if !["Success", "Unsubscribed"].contains(&m.name.as_str()) {
                self.log.note(&format!("Roon: {what} was turned down ({})", m.name));
            } else if took >= SLOW {
                self.log.note(&format!("Roon: {what} took {}", secs(took)));
            }
        }
        answer.map_err(|_| OFFLINE.to_string())
    }

    /// Like `ask`, but anything other than Success is an error.
    pub async fn call(&self, name: &str, body: Value) -> Result<Value, String> {
        let m = self.ask(name, Some(body), Some(Duration::from_millis(PATIENCE.load(Ordering::Relaxed)))).await?;
        if m.name == "Success" { Ok(m.body) } else { Err(format!("Roon said no ({}).", m.name)) }
    }

    pub fn subscribe(&self, name: &str, body: Value) -> Result<(u64, mpsc::UnboundedReceiver<Msg>), String> {
        let (tx, rx) = mpsc::unbounded_channel();
        let id = self.start(name, Some(&body), Waiting::Many(tx))?;
        Ok((id, rx))
    }

    pub fn forget(&self, id: u64) {
        self.waiting.lock().unwrap().remove(&id);
    }
}

/// What a question is called in the log: its name, and which list or button it's about.
fn called(name: &str, body: Option<&Value>) -> String {
    let about: Vec<&str> = ["hierarchy", "multi_session_key", "control", "how"].iter().filter_map(|k| body?[*k].as_str()).collect();
    let name = name.trim_start_matches("com.roonlabs.");
    if about.is_empty() { name.into() } else { format!("{name} ({})", about.join(", ")) }
}

pub const OFFLINE: &str = "Not connected to Roon.";
/// It may still do what it was asked, or have done it already.
pub const NO_ANSWER: &str = "Roon is slow to answer. It may still do that in a moment.";

/// How long an answer is waited for, in milliseconds.
pub static PATIENCE: AtomicU64 = AtomicU64::new(20_000);

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let b = json!({ "title": "Sigur Rós" });
        let m = parse(&encode("COMPLETE", "Success", 7, Some(&b))).unwrap();
        assert_eq!(m, Msg { verb: "COMPLETE".into(), name: "Success".into(), id: 7, body: b });
    }

    #[test]
    fn no_body() {
        let m = parse(b"MOO/1 REQUEST com.roonlabs.ping:1/ping\nLogging: quiet\nRequest-Id: 3\n\n").unwrap();
        assert_eq!((m.name.as_str(), m.id), ("com.roonlabs.ping:1/ping", 3));
        assert!(m.body.is_null());
    }

    #[test]
    fn rubbish_is_ignored() {
        for b in [&b""[..], b"hello\n\n", b"MOO/1 COMPLETE Success\n\n", b"MOO/1 COMPLETE Success\nRequest-Id: 1\nContent-Type: application/json\n\n{"] {
            assert!(parse(b).is_none());
        }
    }
}
