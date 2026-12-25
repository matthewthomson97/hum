//! Two computers with hum each note down what plays, in every room. Put together, a play that both
//! noted counts once. Both computers do this for themselves and must come to the same, so nothing in
//! here may depend on whose list is whose.

use std::cmp::Ordering;
use std::collections::HashMap;

use super::Play;

/// Both note a song at the same place in it, so only their clocks and Roon's messages differ.
const APART: u64 = 30;
/// Paused halfway for longer than this, going on with a song counts as another play.
const PAUSED: u64 = 6 * 60 * 60;

fn order(a: &Play, b: &Play) -> Ordering {
    let key = |p: &Play| (p.at, p.s, p.d, p.p);
    key(a).cmp(&key(b)).then_with(|| (&p_text(a)).cmp(&p_text(b)))
}
fn p_text(p: &Play) -> [&str; 6] {
    [&p.z, &p.t, &p.a, &p.al, p.k.as_deref().unwrap_or(""), p.q.as_deref().unwrap_or("")]
}

fn same(a: &Play, b: &Play) -> bool {
    a.t == b.t && a.a == b.a && a.al == b.al && a.z == b.z
}

/// What's known of one play from two notes of it. `a` is the earlier.
fn both(a: &mut Play, b: Play) {
    a.s = a.s.max(b.s);
    a.d = a.d.max(b.d);
    // One of them may not have had stream quality on. What one of them says goes together.
    if a.q.is_none() {
        (a.q, a.m) = (b.q, b.m);
    }
    a.k = a.k.take().or(b.k);
    a.p = if a.p.is_some() { a.p.min(b.p) } else { None };
}

pub(super) fn together(a: &[Play], b: &[Play]) -> Vec<Play> {
    // Each play finds at most one partner, in the order they were played.
    let mut songs: HashMap<[&str; 4], [Vec<&Play>; 2]> = HashMap::new();
    for (n, l) in [a, b].into_iter().enumerate() {
        for p in l {
            songs.entry([&p.z, &p.t, &p.a, &p.al]).or_default()[n].push(p);
        }
    }
    let mut all: Vec<Play> = Vec::with_capacity(a.len().max(b.len()));
    for [mut x, mut y] in songs.into_values() {
        x.sort_by(|a, b| order(a, b));
        y.sort_by(|a, b| order(a, b));
        let (mut x, mut y) = (x.into_iter().peekable(), y.into_iter().peekable());
        loop {
            let (first, second) = match (x.peek(), y.peek()) {
                (None, None) => break,
                (Some(_), None) => (x.next(), None),
                (None, Some(_)) => (y.next(), None),
                (Some(p), Some(q)) => {
                    let (pair, before) = (p.at.abs_diff(q.at) <= APART, order(p, q).is_le());
                    let (first, other) = if before { (x.next(), &mut y) } else { (y.next(), &mut x) };
                    (first, if pair { other.next() } else { None })
                }
            };
            let Some(mut p) = first.cloned() else { break };
            if let Some(q) = second {
                both(&mut p, q.clone());
            }
            all.push(p);
        }
    }
    all.sort_by(order);

    // A hum that was opened halfway through a song notes it then. If that song was the last thing in
    // this room anyway, it's still the same play.
    let mut last: HashMap<String, usize> = HashMap::new();
    let mut out: Vec<Play> = Vec::with_capacity(all.len());
    for p in all {
        let before = last.get(&p.z).copied();
        if let Some(n) = before
            && p.p.is_some()
            && same(&out[n], &p)
            && p.at - out[n].at <= PAUSED
        {
            both(&mut out[n], p);
            continue;
        }
        last.insert(p.z.clone(), out.len());
        out.push(p);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn play(t: &str, z: &str, at: u64) -> Play {
        Play { t: t.into(), a: "A".into(), al: "L".into(), k: None, z: z.into(), at, s: Some(200), q: None, m: None, d: None, p: None }
    }
    fn late(t: &str, z: &str, at: u64, p: u64) -> Play {
        Play { p: Some(p), s: Some(60), ..play(t, z, at) }
    }
    /// The same whichever way round, and with itself.
    fn put(a: &[Play], b: &[Play]) -> Vec<Play> {
        let (x, y) = (together(a, b), together(b, a));
        let text = |l: &[Play]| serde_json::to_string(l).unwrap();
        assert_eq!(text(&x), text(&y));
        assert_eq!(text(&together(&x, &x)), text(&x));
        x
    }
    fn when(l: &[Play]) -> Vec<(&str, u64)> {
        l.iter().map(|p| (p.t.as_str(), p.at)).collect()
    }

    #[test]
    fn both_open_counts_once() {
        let a = [play("one", "Den", 1000), play("two", "Den", 1240), play("one", "Den", 1500)];
        let b = [play("one", "Den", 1002), play("two", "Den", 1239), play("one", "Den", 1503)];
        assert_eq!(when(&put(&a, &b)), [("one", 1000), ("two", 1239), ("one", 1500)]);
    }

    #[test]
    fn taking_turns_counts_all() {
        let a = [play("one", "Den", 1000), play("two", "Den", 1240)];
        let b = [play("one", "Den", 9000), play("three", "Den", 9300)];
        assert_eq!(put(&a, &b).len(), 4);
        assert_eq!(put(&a, &[]).len(), 2);
    }

    #[test]
    fn on_repeat_and_in_two_rooms() {
        // A short song over and over, with one computer missing the first.
        let a: Vec<Play> = (0..5).map(|n| play("loop", "Den", 1000 + n * 45)).collect();
        let b: Vec<Play> = (1..5).map(|n| play("loop", "Den", 1000 + n * 45 + 3)).collect();
        assert_eq!(put(&a, &b).len(), 5);
        assert_eq!(put(&[play("one", "Den", 1000)], &[play("one", "Bath", 1000)]).len(), 2);
    }

    #[test]
    fn opened_halfway_through() {
        let a = [play("one", "Den", 1000), play("two", "Den", 1240)];
        // 90 seconds into "two", then again after it was paused for an hour.
        assert_eq!(when(&put(&a, &[late("two", "Den", 1330, 120)])), [("one", 1000), ("two", 1240)]);
        assert_eq!(put(&a, &[late("two", "Den", 4900, 120)]).len(), 2);
        // Something else was on in between, or it's the next day: that's another play.
        assert_eq!(put(&a, &[late("one", "Den", 1330, 120)]).len(), 3);
        assert_eq!(put(&a, &[late("two", "Den", 1240 + 80_000, 120)]).len(), 3);
        // Neither saw it begin.
        assert_eq!(put(&[late("x", "Den", 1000, 60)], &[late("x", "Den", 1100, 160)]).len(), 1);
    }

    #[test]
    fn keeps_what_either_knows() {
        let a = Play { s: Some(100), k: Some("cover".into()), ..play("one", "Den", 1000) };
        let b = Play { s: Some(180), d: Some(200), q: Some("FLAC".into()), m: Some(false), ..play("one", "Den", 1001) };
        let l = put(&[a], &[b]);
        assert_eq!((l[0].s, l[0].d, l[0].q.as_deref(), l[0].m, l[0].k.as_deref()), (Some(180), Some(200), Some("FLAC"), Some(false), Some("cover")));
    }

    #[test]
    fn years_of_it_are_quick() {
        let list = |off: u64| (0..100_000u64).map(|n| play(&format!("song {}", n * 7919 % 9000), if n % 3 == 0 { "Den" } else { "Bath" }, n * 200 + off)).collect::<Vec<_>>();
        let t = std::time::Instant::now();
        assert_eq!(together(&list(0), &list(2)).len(), 100_000);
        assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
    }
}
