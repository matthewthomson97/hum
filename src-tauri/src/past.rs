//! What hum took from this PC over the last day, and what it was doing then, for the graphs on the
//! Usage page. It looks seldom, keeps no more than a day, and writes that down rarely.
//!
//! Whatever works in the background says so, and shows up in the graphs by itself:
//! `let _doing = self.past.during("tidal");` counts until it's dropped. The page has the same thing
//! in `src/doing.ts`, which is also where the names and colours are.

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::store;
use crate::usage::Usage;

const HOUR: u64 = 3600;
const DAY: u64 = 24 * HOUR;
/// Stopped and started again within this many seconds is one stretch.
const SAME: u64 = 15;
/// More stretches than this don't fit a graph.
const MOST: usize = 1500;

/// Processor, memory, graphics card and its memory: of the app, then of the model.
type Took = [Option<f64>; 8];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Look {
    t: u64,
    v: Took,
    /// The most in this minute, app and model together, and when: of the processor, then of memory.
    #[serde(default)]
    top: [(u64, f64); 2],
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct Stretch {
    what: String,
    from: u64,
    /// Still going on without one.
    to: Option<u64>,
}

#[derive(Default)]
struct Doing {
    /// How many jobs of this kind run at the moment.
    jobs: usize,
    /// It's on, whoever said so.
    on: bool,
}

#[derive(Serialize, Deserialize, Default)]
struct Kept {
    day: VecDeque<Look>,
    did: VecDeque<Stretch>,
}

#[derive(Default)]
struct Now {
    kept: Kept,
    /// Every look of the last hour.
    hour: VecDeque<Look>,
    doing: HashMap<String, Doing>,
    /// What the page said is on: a page that loads anew starts over.
    page: HashSet<String>,
    /// What looking takes, in milliseconds, evened out.
    cost: f64,
}

pub struct Past {
    file: PathBuf,
    now: Mutex<Now>,
}

/// Something is going on for as long as this is kept.
pub struct During(Arc<Past>, &'static str);
impl Drop for During {
    fn drop(&mut self) {
        self.0.change(self.1, crate::hub::now(), |d| d.jobs = d.jobs.saturating_sub(1));
    }
}

fn round(v: f64, by: f64) -> f64 {
    (v * by).round() / by
}
fn took(l: &[Usage]) -> Took {
    let mut v = [None; 8];
    for (i, u) in l.iter().take(2).enumerate() {
        let mb = |n: Option<u64>| n.map(|n| round(n as f64 / 1_048_576.0, 1.0));
        v[i * 4] = u.cpu.map(|c| round(c, 100.0));
        v[i * 4 + 1] = mb(u.memory);
        v[i * 4 + 2] = u.load.map(|c| round(c, 10.0));
        v[i * 4 + 3] = mb(u.card);
    }
    v
}
fn total(v: &Took, i: usize) -> f64 {
    round(v[i].unwrap_or(0.0) + v[i + 4].unwrap_or(0.0), 100.0)
}

impl Past {
    pub fn new(dir: &Path) -> Arc<Past> {
        let file = dir.join("usage.json");
        let kept: Kept = store::read(&file);
        Arc::new(Past { file, now: Mutex::new(Now { kept, ..Now::default() }) })
    }

    pub fn during(self: &Arc<Self>, what: &'static str) -> During {
        self.change(what, crate::hub::now(), |d| d.jobs += 1);
        During(self.clone(), what)
    }
    /// For what is simply on or off, however often it's said.
    pub fn set(&self, what: &str, on: bool) {
        self.change(what, crate::hub::now(), |d| d.on = on);
    }
    pub fn is(&self, what: &str) -> bool {
        self.now.lock().unwrap().doing.get(what).is_some_and(|d| d.on || d.jobs > 0)
    }
    /// The page says what it's up to. Without anything it has just loaded.
    pub fn page(&self, what: Option<&str>, on: bool) {
        let l: Vec<String> = match what {
            Some(w) => {
                self.now.lock().unwrap().page.insert(w.into());
                vec![w.into()]
            }
            None => self.now.lock().unwrap().page.drain().collect(),
        };
        l.iter().for_each(|w| self.set(w, on && what.is_some()));
    }

    fn change(&self, what: &str, t: u64, f: impl FnOnce(&mut Doing)) {
        let mut n = self.now.lock().unwrap();
        let d = n.doing.entry(what.into()).or_default();
        let was = d.on || d.jobs > 0;
        f(d);
        let is = d.on || d.jobs > 0;
        if was == is {
            return;
        }
        let last = n.kept.did.iter_mut().rev().find(|s| s.what == what);
        match last {
            Some(s) if !is => s.to = Some(t.max(s.from)),
            Some(s) if s.to.is_some_and(|to| t.saturating_sub(to) <= SAME) => s.to = None,
            _ if is => n.kept.did.push_back(Stretch { what: what.into(), from: t, to: None }),
            _ => {}
        }
        if n.kept.did.len() > MOST {
            n.kept.did.pop_front();
        }
    }

    /// One look: what hum took since the one before. `cost` is how long looking took.
    pub fn add(&self, t: u64, l: &[Usage], cost: f64) {
        let mut n = self.now.lock().unwrap();
        n.cost = if n.cost == 0.0 { cost } else { n.cost * 0.9 + cost * 0.1 };
        let v = took(l);
        let one = Look { t, v, top: [(t, total(&v, 0)), (t, total(&v, 1))] };
        // A minute is over: only what it came to is kept for the day.
        let last = n.hour.back().map(|l| l.t / 60);
        if last.is_some_and(|m| m != t / 60) {
            let l: Vec<&Look> = n.hour.iter().rev().take_while(|x| Some(x.t / 60) == last).collect();
            let sum = minute(&l);
            n.kept.day.push_back(sum);
        }
        n.hour.push_back(one);
        while n.hour.front().is_some_and(|x| x.t + HOUR < t) {
            n.hour.pop_front();
        }
        while n.kept.day.front().is_some_and(|x| x.t + DAY < t) {
            n.kept.day.pop_front();
        }
        n.kept.did.retain(|s| s.to.is_none_or(|to| to + DAY >= t));
    }

    pub fn save(&self) {
        let n = self.now.lock().unwrap();
        // It may not be there to say when something ended.
        let did = n.kept.did.iter().map(|s| Stretch { to: s.to.or(Some(crate::hub::now())), ..s.clone() }).collect();
        store::write(&self.file, &Kept { day: n.kept.day.clone(), did });
    }

    /// What the page draws: every look after `after`, or a value a minute with `day`, and the most
    /// there was since `midnight`.
    pub fn read(&self, after: u64, day: bool, midnight: u64) -> Value {
        let n = self.now.lock().unwrap();
        // After a start the hour isn't full yet, but its minutes may be known from before.
        let first = n.hour.front().map_or(u64::MAX, |l| l.t / 60);
        let looks: Vec<_> = if day { n.kept.day.iter().collect() } else { n.kept.day.iter().filter(|l| l.t / 60 < first).chain(&n.hour).collect() };
        let looks: Vec<_> = looks.into_iter().filter(|l| l.t > after).map(|l| json!([l.t, l.v])).collect();
        let most = |i: usize| {
            let all = n.kept.day.iter().chain(&n.hour).filter(|l| l.top[i].0 >= midnight).map(|l| l.top[i]);
            all.max_by(|a, b| a.1.total_cmp(&b.1).then(b.0.cmp(&a.0)))
        };
        json!({ "looks": looks, "did": n.kept.did, "top": [most(0), most(1)], "cost": round(n.cost, 10.0) })
    }
}

/// The looks of a minute as one: on average, and the most.
fn minute(l: &[&Look]) -> Look {
    let mut v = [None; 8];
    for (i, v) in v.iter_mut().enumerate() {
        let known: Vec<f64> = l.iter().filter_map(|x| x.v[i]).collect();
        *v = (!known.is_empty()).then(|| round(known.iter().sum::<f64>() / known.len() as f64, 100.0));
    }
    let top = [0, 1].map(|i| l.iter().map(|x| x.top[i]).max_by(|a, b| a.1.total_cmp(&b.1)).unwrap_or_default());
    Look { t: l.iter().map(|x| x.t).max().unwrap_or(0), v, top }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn past() -> Arc<Past> {
        Past::new(&std::env::temp_dir().join(format!("hum-past-{}", uuid::Uuid::new_v4())))
    }
    fn used(cpu: f64, mb: u64) -> Usage {
        Usage { cpu: Some(cpu), memory: Some(mb << 20), ..Usage::default() }
    }

    #[test]
    fn a_day_stays_small() {
        let p = past();
        for i in 0..30 * 720 {
            p.add(1_000_000 + i * 5, &[used(if i == 21_000 { 40.0 } else { 1.0 }, 200), Usage::default()], 1.0);
        }
        let n = p.now.lock().unwrap();
        assert!((715..=725).contains(&n.hour.len()), "{}", n.hour.len());
        assert!((1435..=1445).contains(&n.kept.day.len()), "{}", n.kept.day.len());
        drop(n);
        let v = p.read(0, true, 0);
        assert_eq!(v["top"][0], json!([1_000_000 + 21_000 * 5, 40.0]));
        assert_eq!(v["top"][1][1], 200.0);
        assert_eq!(p.read(1_000_000 + 30 * 720 * 5 - 11, false, 0)["looks"].as_array().unwrap().len(), 2);
    }

    #[test]
    fn stretches() {
        let p = past();
        let did = || p.read(0, true, 0)["did"].clone();
        p.change("tidal", 100, |d| d.jobs += 1);
        p.change("tidal", 110, |d| d.jobs += 1);
        p.change("tidal", 120, |d| d.jobs -= 1);
        assert_eq!(did(), json!([{ "what": "tidal", "from": 100, "to": null }]));
        p.change("tidal", 130, |d| d.jobs -= 1);
        // A short break doesn't count, a long one does.
        p.change("tidal", 140, |d| d.on = true);
        p.change("tidal", 150, |d| d.on = false);
        p.change("tidal", 300, |d| d.on = true);
        assert_eq!(did(), json!([{ "what": "tidal", "from": 100, "to": 150 }, { "what": "tidal", "from": 300, "to": null }]));
    }

    #[test]
    fn a_page_starts_over() {
        let p = past();
        p.page(Some("full"), true);
        p.set("playing", true);
        p.page(None, true);
        assert!(!p.is("full") && p.is("playing"));
        drop(p.during("making"));
        assert!(!p.is("making"));
    }
}
