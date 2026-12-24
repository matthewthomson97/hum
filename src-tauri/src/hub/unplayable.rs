//! Songs that most likely can't be played: those Roon wouldn't start or add, and those TIDAL says
//! can't be streamed. They're only marked. Playing one after all takes its mark away.

use std::collections::HashSet;

use super::*;
use crate::tidal::{names, plain};

/// A song may be back after this long, so it gets another chance.
const FORGET: u64 = 30 * 24 * 60 * 60;
/// Another song has to play within this time to show that it wasn't the speaker or the connection.
const PROOF: Duration = Duration::from_secs(10 * 60);
const MOST: usize = 500;

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub(super) struct Tune {
    pub t: String,
    pub a: String,
    #[serde(default)]
    pub at: u64,
}
impl Tune {
    pub fn new(t: &str, a: &str) -> Tune {
        Tune { t: t.into(), a: a.into(), at: 0 }
    }
    fn is(&self, o: &Tune) -> bool {
        let mine = names(&self.a);
        title(&self.t) == title(&o.t) && names(&o.a).iter().any(|n| !n.is_empty() && mine.contains(n))
    }
}
fn title(s: &str) -> String {
    plain(onward::unnumbered(s))
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
pub(super) struct Marks {
    failed: Vec<Tune>,
    /// Played although TIDAL says it can't be.
    fine: Vec<Tune>,
    /// Failed just now, with nothing yet to show whose fault it was.
    #[serde(skip)]
    doubts: Vec<(Tune, Instant)>,
}

impl Marks {
    fn doubt(&mut self, t: Tune, now: Instant) {
        self.doubts.retain(|(d, _)| !d.is(&t));
        self.doubts.push((t, now));
    }

    /// A song is heard, having begun `since`. True if the marks are others now.
    fn heard(&mut self, t: &Tune, since: Instant, at: u64, off: &[Tune]) -> bool {
        let was = (self.failed.len(), self.fine.len());
        self.failed.retain(|f| !f.is(t));
        let mut new = was.0 != self.failed.len();
        self.doubts.retain(|(d, _)| !d.is(t));
        if off.iter().any(|o| o.is(t)) && !self.fine.iter().any(|f| f.is(t)) {
            self.fine.push(Tune { at, ..t.clone() });
            new = true;
        }
        // What failed before this one began was really about that song.
        let proven: Vec<Tune> = self.doubts.iter().filter(|(_, d)| *d < since && since.duration_since(*d) < PROOF).map(|(d, _)| d.clone()).collect();
        self.doubts.retain(|(_, d)| *d >= since);
        for p in proven {
            self.failed.retain(|f| !f.is(&p));
            self.fine.retain(|f| !f.is(&p));
            self.failed.push(Tune { at, ..p });
            new = true;
        }
        for l in [&mut self.failed, &mut self.fine] {
            let extra = l.len().saturating_sub(MOST);
            l.drain(..extra);
        }
        new
    }

    /// What to mark, those that failed first. Only they have a date.
    fn all(&self, now: u64, off: &[Tune]) -> Vec<Tune> {
        let mut out: Vec<Tune> = self.failed.iter().filter(|f| f.at + FORGET > now).cloned().collect();
        let known: HashSet<String> = self.fine.iter().chain(&out).map(|f| title(&f.t)).collect();
        let other = |o: &&Tune| !known.contains(&title(&o.t)) || !self.fine.iter().chain(&self.failed).any(|f| f.is(o));
        let rest: Vec<Tune> = off.iter().filter(other).cloned().collect();
        out.extend(rest);
        out
    }
}

impl Hub {
    fn off_on_tidal(&self) -> Vec<Tune> {
        self.tidal.unplayable().into_iter().map(|(t, a)| Tune::new(&t, &a)).collect()
    }

    pub(super) fn unplayable_value(&self) -> Value {
        let off = self.off_on_tidal();
        json!(self.marks.lock().unwrap().all(now(), &off))
    }

    /// Roon didn't start or add this one.
    pub(super) fn doubt(&self, t: Tune) {
        self.marks.lock().unwrap().doubt(t, Instant::now());
    }

    pub(super) fn heard_song(&self, t: &Tune, since: Instant) {
        let off = self.off_on_tidal();
        {
            let mut m = self.marks.lock().unwrap();
            if !m.heard(t, since, now(), &off) {
                return;
            }
            store::write(&self.dir.join("unplayable.json"), &*m);
        }
        self.tell("unplayable", self.unplayable_value());
    }
}

/// The song an answer of `Browser::act` was about, if it was a single one.
pub(super) fn song_of(answer: &Value) -> Option<Tune> {
    Some(Tune::new(answer["song"]["t"].as_str()?, answer["song"]["a"].as_str()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marked_only_once_another_plays() {
        let (mut m, t0) = (Marks::default(), Instant::now());
        let s = |n: u64| t0 + Duration::from_secs(n);
        let (bad, good) = (Tune::new("1. Crush", "Glades"), Tune::new("Fuse", "Oskar Vetter"));
        m.doubt(bad.clone(), s(10));
        assert!(m.all(5, &[]).is_empty());
        // It was playing already, so that says nothing.
        assert!(!m.heard(&good, s(1), 5, &[]));
        assert!(m.heard(&good, s(20), 5, &[]));
        assert_eq!(m.all(6, &[])[0].t, "1. Crush");
        // For a month at most, and not when it plays after all.
        assert!(m.all(6 + FORGET, &[]).is_empty());
        assert!(m.heard(&Tune::new("Crush", "Glades / Somebody"), s(30), 7, &[]));
        assert!(m.all(8, &[]).is_empty());
        // Something that starts late was only slow, and long after says nothing either.
        m.doubt(bad.clone(), s(40));
        assert!(!m.heard(&Tune::new("Crush", "Glades"), s(41), 7, &[]) && !m.heard(&good, s(42), 7, &[]));
        m.doubt(bad, s(50));
        assert!(!m.heard(&good, s(5000), 7, &[]));
    }

    #[test]
    fn what_plays_isnt_marked_whatever_tidal_says() {
        let (mut m, off) = (Marks::default(), [Tune::new("Fuse", "Oskar Vetter"), Tune::new("Fuse", "Somebody Else")]);
        assert_eq!(m.all(5, &off).len(), 2);
        assert!(m.heard(&off[0], Instant::now(), 5, &off));
        assert_eq!(m.all(5, &off), off[1..]);
        assert!(!m.heard(&off[0], Instant::now(), 6, &off));
    }
}
