//! Mood playlists: how each album sounds, asked of the model once and kept; and what it picks for
//! a request. It only ever chooses from numbered lists of what's in the library.

use std::sync::atomic::AtomicUsize;

use super::*;
use crate::mood::{self, Feel, Mood, Stage};

/// How many albums are rated at a time. A request waits for no more than these.
const AT_ONCE: usize = 12;
/// How many fitting albums the model gets to choose from.
const SHORTLIST: usize = 80;
/// How many songs of one album are judged.
const OF_ALBUM: usize = 16;
/// Songs that suit a request less than this, out of 9, stay out.
const FITS: u8 = 6;
/// How many songs are judged in one question.
const JUDGED: usize = 30;
/// After a game: a look at the desktop in between doesn't load the model again.
const GAME: Duration = Duration::from_secs(120);
/// Fewer than this and the picks would be the same few albums.
const ENOUGH: usize = 40;

#[derive(Default)]
pub struct Moods {
    feels: HashMap<String, Feel>,
    /// Playlists that were kept, newest first.
    kept: Vec<Value>,
    rating: bool,
    error: Option<String>,
    /// When a full-screen program was last seen.
    game: Option<std::time::Instant>,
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

/// One of each in turn, with an artist only once.
fn dealt(a: Vec<Song>, b: Vec<Song>) -> Vec<Song> {
    let (mut a, mut b, mut had, mut out) = (a.into_iter(), b.into_iter(), HashSet::new(), Vec::new());
    loop {
        let next = [a.find(|s| !had.contains(&s.who)), b.find(|s| !had.contains(&s.who))];
        if next.iter().all(Option::is_none) {
            return out;
        }
        for s in next.into_iter().flatten() {
            if had.insert(s.who.clone()) {
                out.push(s);
            }
        }
    }
}

/// The words of a name, for finding it in a request: "like Khruangbin" means Khruangbin.
fn words(s: &str) -> String {
    let w: String = s.to_lowercase().chars().map(|c| if c.is_alphanumeric() { c } else { ' ' }).collect();
    format!(" {} ", w.split_whitespace().collect::<Vec<_>>().join(" "))
}

/// A song that may go in, with how well it suits.
struct Song {
    v: Value,
    /// How the model gets to read it.
    name: String,
    who: String,
    fits: u8,
}

/// The best of them, with no artist more often than `most` as long as there are others. Songs of
/// one artist stay apart. `had` is how often each is in already.
fn arranged(mut l: Vec<Song>, n: usize, most: usize, mut had: HashMap<String, usize>) -> Vec<Song> {
    l.retain(|s| s.fits >= FITS);
    // Equals come in any order.
    let mut l = shuffle(l);
    l.sort_by_key(|s| std::cmp::Reverse(s.fits));
    let (mut few, mut rest) = (Vec::new(), Vec::new());
    for s in l {
        let k = had.entry(s.who.clone()).or_default();
        *k += 1;
        if *k <= most { few.push(s) } else { rest.push(s) }
    }
    few.extend(rest);
    few.truncate(n);
    let mut out: Vec<Song> = Vec::new();
    while !few.is_empty() {
        let near = |s: &Song, back: usize| out.iter().rev().take(back).any(|o| o.who == s.who);
        let i = [3, 2, 1].iter().find_map(|b| {
            let free = || few.iter().enumerate().filter(|(_, s)| !near(s, *b));
            // With so many left of one artist, waiting would leave them side by side at the end.
            let now = |s: &Song| (few.iter().filter(|x| x.who == s.who).count() - 1) * (b + 1) + 1 >= few.len();
            free().find(|(_, s)| now(s)).or_else(|| free().next()).map(|x| x.0)
        });
        out.push(few.remove(i.unwrap_or(0)));
    }
    out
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
        let (paused, on) = (self.held(), self.setting("mood") == true);
        let ix = self.index.lock().unwrap();
        let m = self.moods.lock().unwrap();
        let items = ix.get("albums").map(|l| l.items.as_slice()).unwrap_or_default();
        let rated = items.iter().filter(|i| m.feels.contains_key(&album_key(&i.t, i.s.as_deref()))).count();
        json!({ "on": on, "paused": paused, "loaded": self.mood.pid().is_some(), "making": ASKING.load(Ordering::SeqCst) > 0, "stage": stage, "done": done, "size": Mood::size(), "old": self.mood.old(), "rated": rated, "albums": items.len(), "rating": m.rating, "enough": rated >= ENOUGH.min(items.len()) && rated > 0, "error": m.error })
    }
    /// Why it isn't rating albums, if something keeps it from that.
    fn held(&self) -> Option<&'static str> {
        if self.setting("mood.pause") == true {
            return Some("you");
        }
        if self.setting("mood.games") == false {
            return None;
        }
        let game = crate::usage::full_screen();
        let mut m = self.moods.lock().unwrap();
        if game {
            m.game = Some(std::time::Instant::now());
        }
        m.game.is_some_and(|t| t.elapsed() < GAME).then_some("game")
    }
    /// Closes the model, unless somebody is waiting for a playlist.
    async fn mood_free(&self) {
        if ASKING.load(Ordering::SeqCst) == 0 {
            self.mood.quit().await;
            self.tell_mood();
        }
    }
    /// One of its settings changed.
    pub(super) fn mood_set(self: &Arc<Self>) {
        self.wants_mood.notify_one();
        if self.setting("mood") != true || self.setting("mood.pause") == true {
            let hub = self.clone();
            tokio::spawn(async move { hub.mood_free().await });
        }
    }

    fn tell_mood(&self) {
        self.tell("mood", self.mood_value());
    }

    /// Rates the albums that haven't been yet, whenever there's a model and any are left, and
    /// closes the model once there's nothing for it to do.
    pub(super) async fn mood_loop(self: Arc<Self>) {
        let mut was = None;
        loop {
            tokio::select! {
                _ = self.wants_mood.notified() => {}
                _ = tokio::time::sleep(Duration::from_secs(5)) => {
                    if self.setting("mood") != true || !self.mood.ready() || self.held() == was {
                        if ASKING.load(Ordering::SeqCst) == 0 && self.mood.rest().await {
                            self.tell_mood();
                        }
                        continue;
                    }
                }
            }
            was = self.held();
            let r = self.rate_all().await;
            let done = {
                let mut m = self.moods.lock().unwrap();
                let was = std::mem::take(&mut m.rating);
                m.error = r.err();
                was
            };
            if done || was.is_some() || self.setting("mood") != true {
                self.mood_free().await;
            }
            self.tell_mood();
        }
    }

    async fn rate_all(&self) -> Result<(), String> {
        let go = || self.setting("mood") == true && self.held().is_none() && self.mood.ready();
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

    /// `not` are the albums of songs it was given before. With `add` they're still in the list that
    /// these go behind; otherwise they only come again when there's nothing else.
    /// Up to `fresh` of them come from outside the library.
    async fn mood_make(&self, q: &str, n: usize, not: Vec<String>, add: bool, fresh: usize) -> Result<Value, String> {
        let _first = Asking::new();
        self.tell_mood();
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
        // First in words: asked for numbers right away, it takes a party for a quiet evening.
        let (text, grammar) = mood::need_question(q);
        let need = self.mood.ask(&text, &grammar, 150).await?;
        let (text, grammar) = mood::want_question(q, &need, &genres);
        let mut want = mood::want(&self.mood.ask(&text, &grammar, 60).await?).ok_or("The model gave an answer hum can't read. Try again.")?;
        let wanted: HashSet<&str> = want.genres.iter().filter_map(|i| genres.get(*i)).map(String::as_str).collect();

        let said = words(q);
        // "Some jazz for dinner" means jazz.
        want.only |= wanted.iter().any(|g| said.contains(&words(g)));
        let named = |a: &Album| a.item.s.as_deref().is_some_and(|s| words(s).len() > 5 && said.contains(&words(s)));
        let mut near: Vec<(f64, Album)> = rated
            .into_iter()
            .filter(|(a, _)| !add || !not.contains(&a.key))
            .map(|(a, f)| {
                // A little chance, so that asking twice doesn't give the same list.
                let mut d = mood::far(f, &want, a.genres.iter().any(|g| wanted.contains(g.as_str()))) + dice() * 1.5;
                if named(&a) {
                    d -= 8.0;
                }
                if not.contains(&a.key) {
                    d += 20.0;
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
            *k <= if named(a) { 8 } else { 2 }
        });
        // Few songs of an album suit, and no artist should come often.
        let some = (n * 3 / 4 + 1).min(near.len());
        // From a small library, a long list would be mostly albums that don't fit.
        near.truncate(SHORTLIST.max(some * 2).min((near.len() / 3).max(some * 2)));
        if near.is_empty() {
            return Ok(json!({ "songs": [], "spare": [], "way": want.way, "all": true }));
        }

        step("Choosing albums");
        // The order of the list shouldn't sway it.
        let near: Vec<Album> = shuffle(near.into_iter().map(|x| x.1).collect());
        let (text, grammar) = mood::pick_question(q, &near.iter().map(Album::line).collect::<Vec<_>>(), some);
        let mut picked = mood::places(&self.mood.ask(&text, &grammar, 5 * some as u32 + 10).await?);
        picked.retain(|i| *i < near.len());

        step("Reading their songs");
        let mut songs: Vec<Song> = Vec::new();
        for i in picked {
            let a = &near[i];
            let at = Ref { path: vec![Step { i: Some(a.item.i), t: a.item.t.clone(), s: a.item.s.clone() }], ..root("albums")? };
            // An album that's gone since doesn't spoil the rest.
            let Ok(page) = self.browser.open(&conn, "hum-mood", at, 200, |_, _| {}).await else { continue };
            let by = a.item.s.clone().unwrap_or_default();
            for s in page.items.into_iter().filter(|x| x.h.as_deref() == Some("action_list") && !x.t.to_lowercase().starts_with("play ")).take(OF_ALBUM) {
                // Roon names the writers too, behind the artist. On a guest's song the artist is someone else.
                let who = s.s.clone().filter(|s| !s.starts_with(&by)).unwrap_or(by.clone());
                songs.push(Song {
                    v: json!({
                        "t": bare(&s.t), "s": s.s.clone().or(a.item.s.clone()), "al": a.item.t, "k": s.k.clone().or(a.item.k.clone()), "of": a.key, "e": feels.get(&a.key).map(|f| f.0),
                        "ref": { "h": "albums", "path": [{ "i": a.item.i, "t": a.item.t, "s": a.item.s }, { "i": s.i, "t": s.t, "s": s.s }] },
                    }),
                    name: format!("{} by {}", mood::line(&bare(&s.t)), mood::line(&who)),
                    who: by.to_lowercase(),
                    fits: 0,
                });
            }
        }
        if songs.is_empty() {
            return Err("Roon didn't open any of the albums. Try again.".into());
        }
        let own = songs.len();
        if fresh > 0 {
            step("Looking for songs you don't have");
            let like: Vec<String> = near.iter().filter(|a| a.genres.is_empty() || a.genres.iter().any(|g| wanted.contains(g.as_str()))).filter_map(|a| a.item.s.clone()).collect();
            songs.extend(self.mood_new(&conn, q, &need, want.feel[0], fresh, like, &not).await);
        }

        // Songs of one album beside each other would get the same number.
        let order = shuffle((0..songs.len()).collect());
        for (i, part) in order.chunks(JUDGED).enumerate() {
            step(&format!("Judging songs, {} of {}", i * JUDGED, songs.len()));
            let (text, grammar) = mood::fit_question(q, &need, &part.iter().map(|i| songs[*i].name.clone()).collect::<Vec<_>>());
            let l = mood::fits(&self.mood.ask(&text, &grammar, 14 * part.len() as u32).await?);
            for (i, f) in part.iter().zip(l) {
                songs[*i].fits = if want.quiet && f.voice { f.fit.min(FITS - 1) } else { f.fit };
                songs[*i].v["e"] = json!(f.energy);
            }
        }
        // The new ones once for each artist, the closer and the stranger ones in turn.
        let (near_by, other): (Vec<Song>, Vec<Song>) = arranged(songs.split_off(own), usize::MAX, usize::MAX, HashMap::new()).into_iter().partition(|s| s.v["new"] != "");
        let mut new = dealt(near_by, other);
        let spare = new.split_off(fresh.min(new.len()));
        let mut had: HashMap<String, usize> = HashMap::new();
        let there = if add { not.len() } else { 0 };
        for k in not.iter().take(there) {
            *had.entry(k.split('\u{1}').nth(1).unwrap_or_default().to_lowercase()).or_default() += 1;
        }
        let mut l = arranged(songs, n - new.len(), ((there + n) / 12).max(1), had);
        // Spread through the list, and never the first.
        let every = (l.len() + new.len()) / (new.len() + 1);
        for (i, s) in new.into_iter().enumerate() {
            l.insert(((i + 1) * every.max(1) + i).min(l.len()), s);
        }
        if l.is_empty() && !add {
            return Err("Nothing in your library fits that well. Try other words.".into());
        }
        let spare: Vec<Value> = spare.into_iter().take(8).map(|s| s.v).collect();
        Ok(json!({ "all": l.len() < n, "way": want.way, "spare": spare, "songs": l.into_iter().map(|s| s.v).collect::<Vec<_>>() }))
    }

    /// Songs by artists who aren't in the library and weren't played in hum: some by artists that
    /// people who like `like` listen to, some the model thinks of. Only what Roon finds counts.
    async fn mood_new(&self, conn: &Conn, q: &str, need: &str, energy: u8, n: usize, like: Vec<String>, not: &[String]) -> Vec<Song> {
        let plain = |s: &str| words(s).trim().to_string();
        let mine: HashSet<String> = {
            let ix = self.index.lock().unwrap();
            let l = ["artists", "albums"].iter().filter_map(|k| ix.get(*k).map(|l| (k, l)));
            let l = l.flat_map(|(k, l)| l.items.iter().filter_map(move |i| if *k == "artists" { Some(i.t.as_str()) } else { i.s.as_deref() }));
            l.chain(not.iter().filter_map(|k| k.split('\u{1}').nth(1))).map(plain).collect()
        };
        let heard: HashSet<String> = self.history.lock().unwrap().iter().map(|p| plain(&p.a)).collect();
        let is_new = |a: &str| !plain(a).is_empty() && !mine.contains(&plain(a)) && !heard.contains(&plain(a));
        let song = |at: &Ref, s: &Item, by: &str, why: &str| {
            let mut r = at.clone();
            r.path.push(Step { i: Some(s.i), t: s.t.clone(), s: s.s.clone() });
            Song {
                v: json!({ "t": bare(&s.t), "s": s.s, "al": "", "k": s.k, "of": format!("{}\u{1}{by}", s.t), "e": energy, "new": why, "ref": r }),
                name: format!("{} by {}", mood::line(&bare(&s.t)), mood::line(by)),
                who: by.to_lowercase(),
                fits: 0,
            }
        };
        let mut out = Vec::new();
        let mut had = HashSet::new();
        if self.setting("newmusic") != false {
            // Only the name of an artist goes out, as on the Discover page.
            // Somebody is waiting: a slow server gets this long, and then it's up to the model.
            let by = tokio::time::Instant::now() + std::time::Duration::from_secs(12);
            for seed in like.into_iter().collect::<HashSet<_>>().into_iter().take(4) {
                let Ok(near) = tokio::time::timeout_at(by, self.outside.near(&seed, now())).await else { break };
                let near = near.unwrap_or_default();
                for a in near.into_iter().map(|x| x.name).filter(|a| is_new(a)).take(n.div_ceil(3) + 1) {
                    if !had.insert(plain(&a)) {
                        continue;
                    }
                    let Ok(Some((at, l))) = self.browser.songs(conn, &a, 20).await else { continue };
                    let names: Vec<&Item> = l.iter().filter(|s| s.s.as_deref().is_some_and(|s| words(s).starts_with(&words(&a)))).take(6).collect();
                    out.extend(names.into_iter().map(|s| song(&at, s, &a, &seed)));
                }
            }
        }
        let (text, grammar) = mood::new_question(q, need, (n * 2 + 4).min(24));
        let Ok(answer) = self.mood.ask(&text, &grammar, 40 * (n as u32 * 2 + 4).min(24)).await else { return out };
        for (t, a) in mood::new_songs(&answer) {
            if !is_new(&a) || !had.insert(plain(&a)) {
                continue;
            }
            let Ok(Some((at, l))) = self.browser.songs(conn, &crate::tidal::words(&t, &a), 50).await else { continue };
            let names: Vec<_> = l.iter().map(|x| (x.t.as_str(), x.s.as_deref())).collect();
            if let Some(i) = crate::tidal::same(&t, &a, &names) {
                out.push(song(&at, &l[i], &a, ""));
            }
        }
        out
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
            "mood_free" => {
                self.mood_free().await;
                Ok(Value::Null)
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
                let n = a["n"].as_u64().unwrap_or(24).clamp(1, 60) as usize;
                let r = self.mood_make(&q, n, arg(a, "not").unwrap_or_default(), a["add"] == true, a["fresh"].as_u64().unwrap_or(0).min(n as u64) as usize).await;
                if self.held().is_some() {
                    self.mood_free().await;
                }
                self.tell_mood();
                r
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
    fn artists_are_spread() {
        let song = |who: &str, fits| Song { v: json!(null), name: String::new(), who: who.into(), fits };
        let who = |l: Vec<Song>| l.into_iter().map(|s| s.who).collect::<Vec<_>>();
        // The third of a goes in only when there's nobody else, and what doesn't fit never does.
        let l = || vec![song("a", 9), song("a", 9), song("a", 9), song("b", 7), song("c", 6), song("d", 4)];
        assert_eq!(who(arranged(l(), 4, 2, HashMap::new())), ["a", "b", "c", "a"]);
        assert_eq!(who(arranged(l(), 9, 2, HashMap::new())).len(), 5);
        assert_eq!(who(arranged(l(), 2, 2, HashMap::from([("a".into(), 2)]))), ["b", "c"]);
        // Nor do the ones of somebody who's in often end up side by side.
        let l = ["r", "a", "b", "r", "c", "r", "d", "e", "r", "f", "g", "h"].map(|x| song(x, 8)).into();
        let l = who(arranged(l, 12, 1, HashMap::new()));
        assert!(l.windows(3).all(|w| w.iter().filter(|x| *x == "r").count() < 2), "{l:?}");
    }

    #[test]
    fn names() {
        assert_eq!(bare("12. Night Ferry"), "Night Ferry");
        assert_eq!(bare("Mr. Blue"), "Mr. Blue");
        assert!(words("something like Khruangbin, please").contains(&words("Khruangbin")));
        assert!(!words("airy").contains(&words("Air")));
    }
}
