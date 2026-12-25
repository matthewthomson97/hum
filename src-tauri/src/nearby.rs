//! The line between hum on two computers: finding each other on the home network, pairing once with a
//! short code, and a locked connection after that. What goes over it is in `hub/together.rs`.
//!
//! - Finding: a small UDP question to everybody on the network, on `PORT`. A hum that's paired or is
//!   pairing answers with its number, which says nothing about it.
//! - Pairing: SPAKE2 turns the code into a strong key on both sides without giving away anything the
//!   code could be guessed from. Every guess takes a try, and there are only a few.
//! - After that: Noise (NNpsk0) with a key that only these two have, and fresh keys each time.
//!
//! On Windows hum doesn't listen, as the firewall would ask about that; it calls instead. Only when two
//! PCs are to be paired does the one that shows the code listen, because somebody asked for that.

use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::time::Duration;

use serde::{Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use snow::{Builder, HandshakeState, TransportState};
use spake2::{Ed25519Group, Identity, Password, Spake2};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::tcp::{OwnedReadHalf, OwnedWriteHalf};
use tokio::net::{TcpStream, UdpSocket};
use tokio::sync::mpsc;

pub const PORT: u16 = 47864;
/// Whether this computer can be called without further ado, or has to do the calling.
pub const LISTENS: bool = !cfg!(windows);

const ASK: &[u8] = b"hum? 1";
const NOISE: &str = "Noise_NNpsk0_25519_ChaChaPoly_SHA256";
/// The most that Noise takes at once, and what of it is its own.
const FRAME: usize = 65535;
const TAG: usize = 16;
/// More than seven years of plays twice over.
const MOST: usize = 64 << 20;
/// How long the other side may take over one step of a greeting.
pub const STEP: Duration = Duration::from_secs(8);

pub type Key = [u8; 32];

pub fn random<const N: usize>() -> [u8; N] {
    let mut b = [0; N];
    getrandom::fill(&mut b).expect("the system has random numbers");
    b
}

/// Six digits, each as likely as the next.
pub fn code() -> String {
    loop {
        let n = u32::from_be_bytes(random());
        if n < u32::MAX - u32::MAX % 1_000_000 {
            return format!("{:06}", n % 1_000_000);
        }
    }
}

/// What this computer is called, for the other one to show.
pub fn name() -> String {
    let said = if cfg!(windows) {
        std::env::var("COMPUTERNAME").ok()
    } else {
        let (what, args): (&str, &[&str]) = if cfg!(target_os = "macos") { ("/usr/sbin/scutil", &["--get", "ComputerName"]) } else { ("hostname", &[]) };
        std::process::Command::new(what).args(args).output().ok().map(|o| String::from_utf8_lossy(&o.stdout).into_owned())
    };
    let said: String = said.unwrap_or_default().trim().chars().filter(|c| !c.is_control()).take(60).collect();
    if !said.is_empty() {
        return said;
    }
    if cfg!(windows) { "PC".into() } else { "Mac".into() }
}

// ---- Finding ----

/// Asks who's there, and gives the number and address of every hum that answers in time.
pub async fn find(port: u16, wait: Duration) -> Vec<(String, SocketAddr)> {
    let mut nets = vec![(Ipv4Addr::UNSPECIFIED, Ipv4Addr::BROADCAST)];
    for i in if_addrs::get_if_addrs().unwrap_or_default() {
        if let if_addrs::IfAddr::V4(a) = i.addr {
            // Two on the same computer, in tests, meet here.
            nets.push((a.ip, if a.ip.is_loopback() { a.ip } else { a.broadcast.unwrap_or(Ipv4Addr::BROADCAST) }));
        }
    }
    let (tx, mut rx) = mpsc::unbounded_channel();
    let mut tasks = tokio::task::JoinSet::new();
    for (ip, to) in nets {
        let tx = tx.clone();
        tasks.spawn(async move {
            let Ok(s) = UdpSocket::bind((ip, 0)).await else { return };
            let _ = s.set_broadcast(true);
            let _ = s.send_to(ASK, (to, port)).await;
            let mut b = [0; 512];
            loop {
                match s.recv_from(&mut b).await {
                    Ok((n, from)) => {
                        if let Some((id, port)) = answered(&b[..n]) {
                            let _ = tx.send((id, SocketAddr::new(from.ip(), port)));
                        }
                    }
                    // Windows reports an unreachable port as an error here; keep listening.
                    Err(_) => tokio::time::sleep(Duration::from_millis(50)).await,
                }
            }
        });
    }
    let mut found: Vec<(String, SocketAddr)> = vec![];
    let end = tokio::time::sleep(wait);
    tokio::pin!(end);
    loop {
        tokio::select! {
            Some(f) = rx.recv() => if found.len() < 20 && !found.contains(&f) { found.push(f) },
            _ = &mut end => return found,
        }
    }
}

fn answered(b: &[u8]) -> Option<(String, u16)> {
    let v: Value = serde_json::from_slice(b).ok()?;
    let id = v["hum"].as_str().filter(|i| !i.is_empty() && i.len() <= 40)?;
    Some((id.into(), v["port"].as_u64()?.try_into().ok()?))
}

/// Answers whoever asks, for as long as it's left running.
pub async fn answer(s: UdpSocket, id: impl Fn() -> String, port: u16) {
    let mut b = [0; 64];
    loop {
        match s.recv_from(&mut b).await {
            Ok((n, from)) if &b[..n] == ASK && near(from.ip()) => drop(s.send_to(json!({ "hum": id(), "port": port }).to_string().as_bytes(), from).await),
            Ok(_) => {}
            Err(_) => tokio::time::sleep(Duration::from_millis(200)).await,
        }
    }
}

/// Only the home network has any business here.
pub fn near(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(a) => a.is_private() || a.is_loopback() || a.is_link_local(),
        IpAddr::V6(a) => a.to_ipv4_mapped().is_some_and(|a| near(a.into())),
    }
}

// ---- Before it's locked: whole messages, each with its length in front ----

pub async fn send(s: &mut TcpStream, b: &[u8]) -> Result<(), String> {
    let mut out = (b.len() as u16).to_be_bytes().to_vec();
    out.extend_from_slice(b);
    timed(s.write_all(&out)).await
}
pub async fn receive(s: &mut TcpStream) -> Result<Vec<u8>, String> {
    let mut n = [0; 2];
    timed(s.read_exact(&mut n)).await?;
    let mut b = vec![0; u16::from_be_bytes(n) as usize];
    timed(s.read_exact(&mut b)).await?;
    Ok(b)
}
pub async fn receive_json(s: &mut TcpStream) -> Result<Value, String> {
    serde_json::from_slice(&receive(s).await?).map_err(|e| e.to_string())
}
async fn timed<T>(f: impl Future<Output = std::io::Result<T>>) -> Result<T, String> {
    tokio::time::timeout(STEP, f).await.map_err(|_| "It didn't answer.".to_string())?.map_err(|e| e.to_string())
}

pub async fn call(to: SocketAddr) -> Result<TcpStream, String> {
    let s = tokio::time::timeout(Duration::from_secs(4), TcpStream::connect(to)).await.map_err(|_| "It didn't answer.".to_string())?.map_err(|e| e.to_string())?;
    let _ = s.set_nodelay(true);
    Ok(s)
}

/// The other side has another key: the wrong code was typed, or it isn't who it says it is.
pub const WRONG: &str = "The keys don't match.";

/// Makes a strong key of the code, together with the other side.
pub async fn from_code(s: &mut TcpStream, code: &str) -> Result<Key, String> {
    let (me, mine) = Spake2::<Ed25519Group>::start_symmetric(&Password::new(code), &Identity::new(b"hum pairing 1"));
    send(s, &mine).await?;
    let theirs = receive(s).await?;
    // Sent back what was said: that would be hum talking to itself.
    if theirs == mine {
        return Err(WRONG.into());
    }
    me.finish(&theirs).ok().and_then(|k| k.try_into().ok()).ok_or(WRONG.into())
}

/// Locks the connection. It only works out if both have the same key and saw the same greeting,
/// `about`. Whoever called goes first.
pub async fn lock(mut s: TcpStream, key: &Key, calling: bool, about: &[u8]) -> Result<Line, String> {
    let b = Builder::new(NOISE.parse().expect("a known pattern")).psk(0, key).prologue(about);
    let mut h: HandshakeState = if calling { b.build_initiator() } else { b.build_responder() }.map_err(|e| e.to_string())?;
    let mut buf = vec![0; FRAME];
    let mut write = |h: &mut HandshakeState| h.write_message(&[], &mut buf).map(|n| buf[..n].to_vec()).map_err(|e| e.to_string());
    let read = |h: &mut HandshakeState, b: Vec<u8>| h.read_message(&b, &mut vec![0; FRAME]).map(drop).map_err(|_| WRONG.to_string());
    if calling {
        send(&mut s, &write(&mut h)?).await?;
        let b = receive(&mut s).await?;
        // Nothing in it is how the other side says no.
        read(&mut h, b)?;
    } else {
        let b = receive(&mut s).await?;
        if let Err(e) = read(&mut h, b) {
            let _ = send(&mut s, &[]).await;
            return Err(e);
        }
        send(&mut s, &write(&mut h)?).await?;
    }
    let state = h.into_transport_mode().map_err(|e| e.to_string())?;
    let (from, to) = s.into_split();
    // Read on its own, so that two long messages crossing each other can't hold both up.
    let (tx, frames) = mpsc::channel(4096);
    let reader = tokio::spawn(read_all(from, tx));
    Ok(Line { state, to, frames, reader, part: vec![] })
}

async fn read_all(mut from: OwnedReadHalf, tx: mpsc::Sender<Vec<u8>>) {
    loop {
        let mut n = [0; 2];
        if from.read_exact(&mut n).await.is_err() {
            return;
        }
        let mut b = vec![0; u16::from_be_bytes(n) as usize];
        if from.read_exact(&mut b).await.is_err() || tx.send(b).await.is_err() {
            return;
        }
    }
}

/// A locked connection. Messages can be as long as they like; they go in several frames.
pub struct Line {
    state: TransportState,
    to: OwnedWriteHalf,
    frames: mpsc::Receiver<Vec<u8>>,
    reader: tokio::task::JoinHandle<()>,
    /// What there is so far of the message that's coming in.
    part: Vec<u8>,
}
impl Drop for Line {
    fn drop(&mut self) {
        self.reader.abort();
    }
}
impl Line {
    pub async fn say<T: Serialize>(&mut self, v: &T) -> Result<(), String> {
        let b = serde_json::to_vec(v).map_err(|e| e.to_string())?;
        let mut left = (b.len() as u32).to_be_bytes().to_vec();
        left.extend(b);
        for chunk in left.chunks(FRAME - TAG) {
            let mut out = vec![0; 2 + chunk.len() + TAG];
            let n = self.state.write_message(chunk, &mut out[2..]).map_err(|e| e.to_string())?;
            out[..2].copy_from_slice(&(n as u16).to_be_bytes());
            tokio::time::timeout(Duration::from_secs(30), self.to.write_all(&out[..2 + n])).await.map_err(|_| "It stopped listening.".to_string())?.map_err(|e| e.to_string())?;
        }
        Ok(())
    }

    /// The next message. May be dropped while waiting, without losing anything.
    pub async fn hear<T: DeserializeOwned>(&mut self) -> Result<T, String> {
        loop {
            if let Some((n, rest)) = self.part.split_first_chunk::<4>() {
                let n = u32::from_be_bytes(*n) as usize;
                if n > MOST {
                    return Err("That message is too long.".into());
                }
                if rest.len() >= n {
                    let v = serde_json::from_slice(&rest[..n]).map_err(|e| e.to_string());
                    self.part.drain(..4 + n);
                    return v;
                }
            }
            let f = self.frames.recv().await.ok_or("The other computer hung up.")?;
            let at = self.part.len();
            self.part.resize(at + f.len(), 0);
            let n = self.state.read_message(&f, &mut self.part[at..]).map_err(|_| WRONG.to_string())?;
            self.part.truncate(at + n);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    async fn two() -> (TcpStream, TcpStream) {
        let l = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let (a, b) = tokio::join!(TcpStream::connect(l.local_addr().unwrap()), l.accept());
        (a.unwrap(), b.unwrap().0)
    }
    async fn paired(a: &str, b: &str) -> (Result<Line, String>, Result<Line, String>) {
        let (mut x, mut y) = two().await;
        let (k, l) = tokio::join!(from_code(&mut x, a), from_code(&mut y, b));
        tokio::join!(lock_owned(x, k.unwrap(), true), lock_owned(y, l.unwrap(), false))
    }
    async fn lock_owned(s: TcpStream, k: Key, calling: bool) -> Result<Line, String> {
        lock(s, &k, calling, b"test").await
    }

    #[tokio::test]
    async fn the_right_code_opens_a_line() {
        let (a, b) = paired("123456", "123456").await;
        let (mut a, mut b) = (a.unwrap(), b.unwrap());
        // Long ones both ways at once, longer than any buffer in between.
        let long = "x".repeat(6_000_000);
        let (p, q) = tokio::join!(a.say(&long), b.say(&long));
        assert!(p.is_ok() && q.is_ok());
        a.say(&json!({ "n": 1 })).await.unwrap();
        assert_eq!(b.hear::<String>().await.unwrap(), long);
        assert_eq!(b.hear::<Value>().await.unwrap()["n"], 1);
        assert_eq!(a.hear::<String>().await.unwrap(), long);
        drop(a);
        assert!(b.hear::<Value>().await.is_err());
    }

    #[tokio::test]
    async fn a_wrong_code_or_key_does_not() {
        let (a, b) = paired("123456", "123457").await;
        assert_eq!((a.err().as_deref(), b.err().as_deref()), (Some(WRONG), Some(WRONG)));
        let (x, y) = two().await;
        let (a, b) = tokio::join!(lock_owned(x, [1; 32], true), lock_owned(y, [2; 32], false));
        assert!(a.is_err() && b.is_err());
    }

    #[tokio::test]
    async fn the_greeting_counts_and_nothing_goes_in_the_clear() {
        let (x, y) = two().await;
        let (a, b) = tokio::join!(lock(x, &[1; 32], true, b"one"), lock(y, &[1; 32], false, b"other"));
        assert!(a.is_err() && b.is_err());

        // What's on the wire can't be read, and can't be changed either.
        let (x, y) = two().await;
        let (mut a, mut from) = {
            let (p, mut q) = two().await;
            let (mut x, y) = (x, y);
            let relay = async {
                let one = receive(&mut q).await.unwrap();
                send(&mut x, &one).await.unwrap();
                let two = receive(&mut x).await.unwrap();
                send(&mut q, &two).await.unwrap();
            };
            let (a, b, _) = tokio::join!(lock(p, &[1; 32], true, b"t"), lock(y, &[1; 32], false, b"t"), relay);
            (a.unwrap(), (b.unwrap(), q, x))
        };
        a.say(&"a secret song").await.unwrap();
        let mut f = receive(&mut from.1).await.unwrap();
        assert!(!f.windows(6).any(|w| w == b"secret"));
        f[3] ^= 1;
        send(&mut from.2, &f).await.unwrap();
        assert_eq!(from.0.hear::<String>().await, Err(WRONG.into()));
    }

    #[test]
    fn small_things() {
        let c = code();
        assert!(c.len() == 6 && c.bytes().all(|b| b.is_ascii_digit()));
        assert_ne!(random::<32>(), random::<32>());
        assert_eq!(answered(br#"{"hum":"a","port":47864}"#), Some(("a".into(), 47864)));
        for bad in ["", "{}", r#"{"hum":"","port":1}"#, r#"{"hum":"a","port":70000}"#] {
            assert_eq!(answered(bad.as_bytes()), None);
        }
        assert!(near([192, 168, 1, 2].into()) && !near([8, 8, 8, 8].into()));
        assert!(!name().is_empty());
    }
}
