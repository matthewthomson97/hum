//! Mood playlists: how each album sounds, asked of the model once and kept; and what it picks for
//! a request. It only ever chooses from numbered lists of what's in the library.

use std::sync::atomic::AtomicUsize;

use super::*;
use crate::mood::{self, Feel, Mood, Stage};

/// How many albums are rated at a time. A request waits for no more than these.
const AT_ONCE: usize = 12;
/// How many fitting albums the model gets to choose from.
const SHORTLIST: usize = 60;
/// Fewer than this and the picks would be the same few albums.
const ENOUGH: usize = 40;

#[derive(Default)]
pub struct Moods {
    feels: HashMap<String, Feel>,
    /// Playlists that were kept, newest first.
    kept: Vec<Value>,
    rating: bool,
    error: Option<String>,
}
impl Moods {
    pub fn read(dir: &std::path::Path) -> Moods {
        Moods { feels: store::read(&dir.join("feels.json")), kept: store::read(&dir.join("moods.json")), ..Moods::default() }
    }
}

/// Requests under way: rating waits for them.
static ASKING: AtomicUsize = AtomicUsize::new(0);
struct Asking;
impl Asking {
    fn new() -> Asking {
        ASKING.fetch_add(1, Ordering::SeqCst);
        Asking
    }
}
impl Drop for Asking {
    fn drop(&mut self) {
        ASKING.fetch_sub(1, Ordering::SeqCst);
    }
}

/// An album with the names of its genres, the smaller ones first: they say the most.
struct Album {
    item: Item,
    key: String,
    genres: Vec<String>,
}
impl Album {
    fn line(&self) -> String {
        let by = self.item.s.as_deref().map_or(String::new(), |s| format!(" by {}", mood::line(s)));
        let g = if self.genres.is_empty() { String::new() } else { format!(" ({})", self.genres.iter().take(3).cloned().collect::<Vec<_>>().join(", ")) };
        format!("{}{by}{g}", mood::line(&self.item.t))
    }
}

/// A number from 0 to 1 that nobody can guess, good enough for shuffling.
fn dice() -> f64 {
    f64::from(uuid::Uuid::new_v4().as_fields().0) / f64::from(u32::MAX)
}
fn shuffle<T>(l: Vec<T>) -> Vec<T> {
    let mut l: Vec<(f64, T)> = l.into_iter().map(|x| (dice(), x)).collect();
    l.sort_by(|a, b| a.0.total_cmp(&b.0));
    l.into_iter().map(|x| x.1).collect()
}

/// The words of a name, for finding it in a request: "like Khruangbin" means Khruangbin.
fn words(s: &str) -> String {
    let w: String = s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    format!(" {} ", w.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// The first pick of each album, then the second ones, so an album's songs stay apart.
fn dealt<T>(albums: Vec<Vec<T>>, n: usize) -> Vec<T> {
    let mut rounds: Vec<Vec<T>> = Vec::new();
    for l in albums {
        for (i, x) in l.into_iter().enumerate() {
            if rounds.len() <= i {
                rounds.push(vec![]);
            }
            rounds[i].push(x);
        }
    }
    rounds.into_iter().flatten().take(n).collect()
}

impl Hub {
    fn mood_albums(&self) -> Vec<Album> {
        let (ix, g) = (self.index.lock().unwrap(), self.genres.lock().unwrap());
        let items = ix.get("albums").map(|l| l.items.as_slice()).unwrap_or_default();
        items
            .iter()
            .map(|i| {
                let key = album_key(&i.t, i.s.as_deref());
                let genres = g.of.get(&key).into_iter().flatten().rev().filter_map(|n| g.names.get(*n as usize).cloned()).collect();
                Album { item: i.clone(), key, genres }
            })
            .collect()
    }

    fn mood_value(&self) -> Value {
        let (stage, done) = match self.mood.stage() {
            Stage::Missing => ("missing", 0),
            Stage::Getting(n) => ("getting", n),
            Stage::Checking => ("checking", 0),
            Stage::Ready => ("ready", 0),
        };
        let ix = self.index.lock().unwrap();
        let m = self.moods.lock().unwrap();
        let items = ix.get("albums").map(|l| l.items.as_slice()).unwrap_or_default();
        let rated = items.iter().filter(|i| m.feels.contains_key(&album_key(&i.t, i.s.as_deref()))).count();
        json!({ "stage": stage, "done": done, "size": Mood::size(), "rated": rated, "albums": items.len(), "rating": m.rating, "enough": rated >= ENOUGH.min(items.len()) && rated > 0, "error": m.error })
    }
    fn tell_mood(&self) {
        self.tell("mood", self.mood_value());
    }

    /// Rates the albums that haven't been yet, whenever there's a model and any are left, and
    /// closes the model once it's idle.
    pub(super) async fn mood_loop(self: Arc<Self>) {
        loop {
            tokio::select! {
                _ = self.wants_mood.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(20)) => { self.mood.rest().await; continue }
            }
            let r = self.rate_all().await;
            {
                let mut m = self.moods.lock().unwrap();
                m.rating = false;
                m.error = r.err();
            }
            if self.setting("mood") != true {
                self.mood.quit().await;
            }
            self.tell_mood();
        }
    }

    async fn rate_all(&self) -> Result<(), String> {
        let go = || self.setting("mood") == true && self.setting("mood.pause") != true && self.mood.ready();
        loop {
            while ASKING.load(Ordering::SeqCst) > 0 {
                tokio::time::sleep(Duration::from_millis(200)).await;
            }
            if !go() {
                return Ok(());
            }
            // The genres help with albums it doesn't know. They're on their way after the first connection.
            let wait = self.genres.lock().unwrap().names.is_empty() && self.index.lock().unwrap().get("genres").is_none_or(|g| !g.items.is_empty());
            if wait {
                return Ok(());
            }
            let left: Vec<Album> = {
                let all = self.mood_albums();
                let m = self.moods.lock().unwrap();
                all.into_iter().filter(|a| !m.feels.contains_key(&a.key)).collect()
            };
            if left.is_empty() {
                return Ok(());
            }
            // Spread over the whole library, so that requests work well before it's done.
            let step = (left.len() / AT_ONCE).max(1);
            let l: Vec<&Album> = left.iter().step_by(step).take(AT_ONCE).collect();
            self.moods.lock().unwrap().rating = true;
            self.tell_mood();
            let (text, grammar) = mood::feel_question(&l.iter().map(|a| a.line()).collect::<Vec<_>>());
            let answer = self.mood.ask(&text, &grammar, 16 * AT_ONCE as u32).await;
            if !go() {
                return Ok(());
            }
            let got = mood::feels(&answer?, l.len()).ok_or("The model gave an answer hum can't read.")?;
            let mut m = self.moods.lock().unwrap();
            m.error = None;
            m.feels.extend(l.iter().map(|a| a.key.clone()).zip(got));
            store::write(&self.dir.join("feels.json"), &m.feels);
        }
    }

    async fn mood_make(&self, q: &str, n: usize, not: HashSet<String>) -> Result<Value, String> {
        let _first = Asking::new();
        let step = |s: &str| self.tell("moodstep", json!(s));
        let conn = self.conn()?;
        let albums = self.mood_albums();
        let feels = self.moods.lock().unwrap().feels.clone();
        let rated: Vec<(Album, Feel)> = albums.into_iter().filter_map(|a| feels.get(&a.key).copied().map(|f| (a, f))).collect();
        if rated.is_empty() {
            return Err("hum hasn't got to know your albums yet. Give it a few minutes.".into());
        }

        step("Working out the mood");
        let genres: Vec<String> = {
            let mut n: HashMap<&str, usize> = HashMap::new();
            rated.iter().flat_map(|(a, _)| &a.genres).for_each(|g| *n.entry(g).or_default() += 1);
            let mut l: Vec<_> = n.into_iter().collect();
            l.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(b.0)));
            l.into_iter().take(70).map(|x| x.0.to_string()).collect()
        };
        let (text, grammar) = mood::want_question(q, &genres);
        let want = mood::want(&self.mood.ask(&text, &grammar, 40).await?).ok_or("The model gave an answer hum can't read. Try again.")?;
        let wanted: HashSet<&str> = want.genres.iter().filter_map(|i| genres.get(*i)).map(String::as_str).collect();

        let said = words(q);
        let mut near: Vec<(f64, Album)> = rated
            .into_iter()
            .filter(|(a, _)| !not.contains(&a.key))
            .map(|(a, f)| {
                // A little chance, so that asking twice doesn't give the same list.
                let mut d = mood::far(f, &want, a.genres.iter().any(|g| wanted.contains(g.as_str()))) + dice() * 1.5;
                if a.item.s.as_deref().is_some_and(|s| words(s).len() > 5 && said.contains(&words(s))) {
                    d -= 8.0;
                }
                (d, a)
            })
            .collect();
        near.sort_by(|a, b| a.0.total_cmp(&b.0));
        // Two versions of an album would bring its songs twice.
        let mut had = HashSet::new();
        near.retain(|(_, a)| had.insert(a.key.clone()));
        let mut by: HashMap<String, usize> = HashMap::new();
        near.retain(|(_, a)| {
            let k = by.entry(a.item.s.clone().unwrap_or_default().to_lowercase()).or_default();
            *k += 1;
            *k <= 3
        });
        // One more than two songs from each need, for albums that turn out to have nothing.
        let some = (n.div_ceil(2) + 1).min(near.len());
        // From a small library, a long list would be mostly albums that don't fit.
        near.truncate(SHORTLIST.min((near.len() / 3).max(some * 2)));
        if near.is_empty() {
            return Err("There's nothing left that fits. Start over to see the first picks again.".into());
        }

        step("Choosing albums");
        // The order of the list shouldn't sway it.
        let near: Vec<Album> = shuffle(near.into_iter().map(|x| x.1).collect());
        let (text, grammar) = mood::pick_question(q, &near.iter().map(Album::line).collect::<Vec<_>>(), some);
        let mut picked = mood::places(&self.mood.ask(&text, &grammar, 5 * some as u32 + 10).await?);
        picked.retain(|i| *i < near.len());

        step("Choosing songs");
        let mut open: Vec<(&Album, Vec<Item>)> = Vec::new();
        for i in picked {
            let a = &near[i];
            let at = Ref { path: vec![Step { i: Some(a.item.i), t: a.item.t.clone(), s: a.item.s.clone() }], ..root("albums")? };
            // An album that's gone since doesn't spoil the rest.
            let Ok(page) = self.browser.open(&conn, "hum-mood", at, 200, |_, _| {}).await else { continue };
            let songs: Vec<Item> = page.items.into_iter().filter(|x| x.h.as_deref() == Some("action_list") && !x.t.to_lowercase().starts_with("play ")).take(40).collect();
            if !songs.is_empty() {
                open.push((a, songs));
            }
        }
        if open.is_empty() {
            return Err("Roon didn't open any of the albums. Try again.".into());
        }
        let mut dealt_to: Vec<Vec<Value>> = Vec::new();
        // In parts, since the names of many songs together are more than it can take in.
        for part in open.chunks(8) {
            let list: Vec<(String, Vec<String>)> = part.iter().map(|(a, l)| (a.line(), l.iter().map(|s| bare(&s.t)).collect())).collect();
            let (text, grammar) = mood::songs_question(q, &list);
            let answer = self.mood.ask(&text, &grammar, 14 * part.len() as u32).await?;
            let lines: Vec<&str> = answer.lines().collect();
            for (i, (a, songs)) in part.iter().enumerate() {
                let two = lines.get(i).and_then(|l| l.split_once(": ")).map(|l| mood::places(l.1)).unwrap_or_default();
                dealt_to.push(
                    two.iter()
                        .filter_map(|p| songs.get(*p))
                        .map(|s| {
                            json!({
                                "t": bare(&s.t), "s": s.s.clone().or(a.item.s.clone()), "al": a.item.t, "k": s.k.clone().or(a.item.k.clone()), "of": a.key,
                                "ref": { "h": "albums", "path": [{ "i": a.item.i, "t": a.item.t, "s": a.item.s }, { "i": s.i, "t": s.t, "s": s.s }] },
                            })
                        })
                        .collect(),
                );
            }
        }
        Ok(json!({ "q": q, "songs": dealt(dealt_to, n) }))
    }

    pub(super) async fn mood_call(self: &Arc<Self>, cmd: &str, a: &Value) -> Result<Value, String> {
        match cmd {
            "mood_state" => Ok(self.mood_value()),
            "mood_get" => {
                self.moods.lock().unwrap().error = None;
                let hub = self.clone();
                // It goes on whatever page is open.
                tokio::spawn(async move {
                    if let Err(e) = hub.mood.get(|| hub.tell_mood()).await {
                        hub.moods.lock().unwrap().error = Some(e);
                    }
                    hub.tell_mood();
                    hub.wants_mood.notify_one();
                });
                Ok(Value::Null)
            }
            "mood_stop" => {
                self.mood.stop_getting();
                self.tell_mood();
                Ok(Value::Null)
            }
            "mood_remove" => {
                let r = self.mood.remove().await;
                self.moods.lock().unwrap().error = None;
                self.tell_mood();
                r.map(|_| Value::Null)
            }
            "mood_try" => {
                self.wants_mood.notify_one();
                Ok(Value::Null)
            }
            "mood_make" => {
                let q: String = arg(a, "q")?;
                if q.trim().is_empty() {
                    return Err("Say what you're in the mood for first.".into());
                }
                let n = a["n"].as_u64().unwrap_or(24).clamp(2, 60) as usize;
                self.mood_make(&q, n, arg(a, "not").unwrap_or_default()).await
            }
            "mood_kept" => Ok(json!(self.moods.lock().unwrap().kept)),
            // The whole list, as the page has it now.
            "mood_keep" => {
                let mut m = self.moods.lock().unwrap();
                m.kept = arg(a, "lists")?;
                store::write(&self.dir.join("moods.json"), &m.kept);
                Ok(Value::Null)
            }
            _ => Err(format!("unknown command: {cmd}")),
        }
    }
}

/// "3. Song" is only "Song" here.
fn bare(t: &str) -> String {
    t.split_once(". ").filter(|(n, _)| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit() || c == '-')).map_or(t, |x| x.1).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn songs_of_one_album_stay_apart() {
        assert_eq!(dealt(vec![vec![1, 2], vec![3], vec![4, 5]], 9), [1, 3, 4, 2, 5]);
        assert_eq!(dealt(vec![vec![1, 2], vec![3, 4]], 3), [1, 3, 2]);
    }

    #[test]
    fn names() {
        assert_eq!(bare("12. Night Ferry"), "Night Ferry");
        assert_eq!(bare("Mr. Blue"), "Mr. Blue");
        assert!(words("something like Khruangbin, please").contains(&words("Khruangbin")));
        assert!(!words("airy").contains(&words("Air")));
    }
}
