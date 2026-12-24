//! What hum did and what went wrong, for "Copy details" in Settings. It stays on this PC until
//! somebody copies it, and has no names of songs, artists or rooms, no addresses and no sign-ins.
//!
//! One line each: the time in milliseconds since 1970, then what happened.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

/// Past this it starts afresh, and keeps the one before.
const FULL: u64 = 512 * 1024;
/// Anything quicker isn't worth a word.
pub const SLOW: Duration = Duration::from_secs(2);

#[derive(Default)]
struct Pen {
    file: Option<File>,
    size: u64,
    last: String,
    again: u32,
}

pub struct Log {
    at: PathBuf,
    old: PathBuf,
    pen: Mutex<Pen>,
}

impl Log {
    pub fn new(dir: &Path) -> Log {
        Log { at: dir.join("log.txt"), old: dir.join("log.old.txt"), pen: Mutex::default() }
    }

    /// Notes something down. The same thing over and over is counted instead.
    pub fn note(&self, what: &str) {
        let what = plain(what);
        // A panic while writing mustn't take the log along.
        let mut p = self.pen.lock().unwrap_or_else(|e| e.into_inner());
        if p.last == what {
            p.again += 1;
            return;
        }
        self.count(&mut p);
        self.write(&mut p, &what);
        p.last = what;
    }

    fn count(&self, p: &mut Pen) {
        let n = std::mem::take(&mut p.again);
        if n > 0 {
            self.write(p, &format!("(that, {n} more times)"));
        }
    }

    fn write(&self, p: &mut Pen, what: &str) {
        if p.size > FULL {
            p.file = None;
            let _ = std::fs::rename(&self.at, &self.old);
        }
        if p.file.is_none() {
            p.file = OpenOptions::new().create(true).append(true).open(&self.at).ok();
            p.size = p.file.as_ref().and_then(|f| f.metadata().ok()).map_or(0, |m| m.len());
        }
        let ms = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_millis();
        let line = format!("{ms} {what}\n");
        if let Some(f) = &mut p.file
            && f.write_all(line.as_bytes()).is_ok()
        {
            p.size += line.len() as u64;
        }
    }

    /// The last so many lines, oldest first.
    pub fn read(&self, most: usize) -> String {
        let mut p = self.pen.lock().unwrap_or_else(|e| e.into_inner());
        self.count(&mut p);
        // What follows starts a line of its own, or it would be counted with nothing above it.
        p.last.clear();
        let all = [&self.old, &self.at].map(|f| std::fs::read(f).map(|b| String::from_utf8_lossy(&b).into_owned()).unwrap_or_default()).concat();
        let lines: Vec<&str> = all.lines().collect();
        lines[lines.len().saturating_sub(most)..].join("\n")
    }
}

/// Seconds, as they're written in the log.
pub fn secs(t: Duration) -> String {
    format!("{:.1} s", t.as_secs_f64())
}

/// Leaves out what's private: anything in quotes, addresses, folders, and long keys.
pub fn plain(text: &str) -> String {
    let mut s = text.split_whitespace().collect::<Vec<_>>().join(" ");
    // Names can have quotes in them, so from the first to the last.
    for (open, close) in [('\u{201c}', '\u{201d}'), ('"', '"')] {
        if let (Some(a), Some(b)) = (s.find(open), s.rfind(close))
            && a < b
        {
            s.replace_range(a + open.len_utf8()..b, "…");
        }
    }
    let l: Vec<String> = s.split(' ').map(word).collect();
    // Enough for any message, and no more of an answer that was never meant to be one.
    l.join(" ").chars().take(600).collect()
}

fn word(w: &str) -> String {
    let core = w.trim_matches(|c: char| !c.is_ascii_alphanumeric());
    // A folder with a space in it is several words, each with its own share.
    if w.contains("://") || w.contains('\\') || w.starts_with("/home/") || w.starts_with("/Users/") {
        return "<address>".into();
    }
    let host = core.rsplit_once(':').map_or(core, |(h, _)| h);
    if host.parse::<std::net::Ipv4Addr>().is_ok() || core.parse::<std::net::Ipv6Addr>().is_ok_and(|_| core.matches(':').count() > 1) {
        return w.replace(core, "<address>");
    }
    // Keys and tokens are long, and have digits in them.
    let run = core.split(|c: char| !c.is_ascii_alphanumeric() && !"-_+/=".contains(c)).any(|r| r.len() >= 24 && r.bytes().any(|b| b.is_ascii_digit()));
    if run { "<key>".into() } else { w.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_things_stay_out() {
        for (said, kept) in [
            ("Couldn't find \u{201c}Some \u{201c}Song\u{201d} (Live)\u{201d} in Roon.", "Couldn't find \u{201c}…\u{201d} in Roon."),
            ("Couldn't connect to 192.168.1.20:9330 (timed out).", "Couldn't connect to <address> (timed out)."),
            ("Couldn't connect to 192.168.1.20.", "Couldn't connect to <address>."),
            ("error sending request for url (https://musicbrainz.org/ws/2/artist?query=Glades)", "error sending request for url <address>"),
            ("can't open C:\\Users\\some one\\x.json", "can't open <address> <address>"),
            ("Unexpected token, \"Glades\" is not JSON", "Unexpected token, \"…\" is not JSON"),
            ("token eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.x", "token <key>"),
            ("browse:1/browse (hum-view) no answer in 20.0 s\nat 12:30", "browse:1/browse (hum-view) no answer in 20.0 s at 12:30"),
        ] {
            assert_eq!(plain(said), kept);
        }
    }

    #[test]
    fn keeps_the_newest_and_counts_the_same() {
        let dir = std::env::temp_dir().join(format!("hum-log-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let log = Log::new(&dir);
        for _ in 0..3 {
            log.note("same");
        }
        log.note("other");
        let what = |l: &Log, n| l.read(n).lines().map(|x| x.split_once(' ').unwrap().1.to_string()).collect::<Vec<_>>();
        assert_eq!(what(&log, 9), ["same", "(that, 2 more times)", "other"]);
        // Goes on where the last start left off.
        let log = Log::new(&dir);
        log.note("next start");
        assert_eq!(what(&log, 2), ["other", "next start"]);
        let long = "x ".repeat(250);
        for n in 0..3000 {
            log.note(&format!("{n} {long}"));
        }
        assert!(what(&log, 1)[0].starts_with("2999 "));
        assert!(what(&log, 1500).len() > 900);
        let size: u64 = std::fs::read_dir(&dir).unwrap().map(|f| f.unwrap().metadata().unwrap().len()).sum();
        assert!(size < 2 * FULL + 2000, "{size}");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
