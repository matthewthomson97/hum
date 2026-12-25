//! Mood playlists: how each album sounds, asked of the model once and kept; and what it picks for
//! a request. It only ever chooses from numbered lists of what's in the library.

use std::sync::atomic::AtomicUsize;

use super::*;
use crate::mood::{self, Feel, Mood, Stage};

/// How many albums are rated at a time. A request waits for no more than these.
const AT_ONCE: usize = 12;
/// How many fitting albums the model gets to choose from.
const SHORTLIST: usize = 80;
/// So many others between two songs of one artist, as long as nobody comes so often that it can't be.
const APART: usize = 12;
/// How many songs of one album are judged.
const OF_ALBUM: usize = 16;
/// And this many of those get judged, so there's time for more artists.
const A_FEW: usize = 8;
/// Songs that suit a request less than this, out of 9, stay out.
const FITS: u8 = 6;
/// How many songs are judged in one question.
const JUDGED: usize = 30;
/// After something that filled the screen but isn't surely a game, like a film. A game counts until it's closed.
const FULL: Duration = Duration::from_secs(120);
/// Fewer than this and the picks would be the same few albums.
const ENOUGH: usize = 40;

#[derive(Default)]
pub struct Moods {
    feels: HashMap<String, Feel>,
    /// Playlists that were kept, newest first.
    pub(super) kept: Vec<Value>,
    pub(super) rating: bool,
    error: Option<String>,
    /// The game that's being played, and when anything else last filled the screen.
    game: Option<crate::usage::Game>,
    full: Option<std::time::Instant>,
    /// Told to carry on in spite of it, until it's closed.
    anyway: bool,
    /// Goes up to call off the requests under way.
    stops: u64,
}
impl Moods {
    pub fn read(dir: &std::path::Path) -> Moods {
        let mut kept: Vec<Value> = store::read(&dir.join("moods.json"));
        // Those from before 0.5 have no number yet. It has to stay the same, for the other computer.
        let mut new = false;
        for l in kept.iter_mut().filter(|l| l.is_object() && l["id"].as_str().is_none_or(str::is_empty)) {
            l["id"] = json!(uuid::Uuid::new_v4().to_string());
            new = true;
        }
        if new {
            store::write(&dir.join("moods.json"), &kept);
        }
        Moods { feels: store::read(&dir.join("feels.json")), kept, ..Moods::default() }
    }
}

/// Requests under way: rating waits for them.
static ASKING: AtomicUsize = AtomicUsize::new(0);
struct Asking {
    /// What `stops` was when it began.
    stops: u64,
    /// For the graphs in Usage, except while it waits for a game to end.
    doing: std::sync::Mutex<Option<crate::past::During>>,
}
impl Asking {
    fn new(stops: u64) -> Asking {
        ASKING.fetch_add(1, Ordering::SeqCst);
        Asking { stops, doing: Default::default() }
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
        let next = [a.find(|s| !s.who.iter().any(|w| had.contains(w))), b.find(|s| !s.who.iter().any(|w| had.contains(w)))];
        if next.iter().all(Option::is_none) {
            return out;
        }
        for s in next.into_iter().flatten() {
            if !s.who.iter().any(|w| had.contains(w)) {
                had.extend(s.who.clone());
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

/// An album's name without which edition it is.
fn edition(t: &str) -> String {
    let cut = t.find(['(', '[']).filter(|i| !t[..*i].trim().is_empty()).unwrap_or(t.len());
    let w = words(&t[..cut]);
    if w.trim().is_empty() { t.to_lowercase() } else { w }
}
/// An album whatever its edition, from the key of one.
fn album_of(key: &str) -> (String, String) {
    let (t, a) = key.split_once('\u{1}').unwrap_or((key, ""));
    (edition(t), words(a))
}

/// Who's on a song: its artist and any guests. Roon names writers and producers in the same line,
/// after the artists. So whoever follows the artist only counts as long as they have an album of
/// their own here (`known`): that's a guest, and the first one without is where the writers start.
fn people(credits: &str, by: &str, known: &HashSet<String>) -> Vec<String> {
    let own = !by.is_empty() && !words(by).contains(" various artists ");
    let mut out = Vec::new();
    let mut rest: Vec<&str> = credits.split(", ").collect();
    let len = by.split(", ").count();
    if own && (credits == by || rest.len() > len && rest[..len].join(", ") == by) {
        out.push(words(by));
        // An album by two, each of them with others of their own.
        out.extend(rest.drain(..len).map(words).filter(|w| known.contains(w)));
    }
    while !rest.is_empty() {
        // Some names have a comma in them.
        match (1..=rest.len().min(3)).find(|k| known.contains(&words(&rest[..*k].join(", ")))) {
            Some(k) => out.push(words(&rest.drain(..k).collect::<Vec<_>>().join(", "))),
            None if out.is_empty() => out.push(words(rest.remove(0))),
            None => break,
        }
    }
    let mut had = HashSet::new();
    out.retain(|w| had.insert(w.clone()));
    out
}

/// Artists who go by several names in Roon count as one: how each of the others is known.
fn aliases(names: &Value) -> HashMap<String, String> {
    names.as_object().into_iter().flatten().filter_map(|(from, to)| Some((words(from), words(to.as_str()?)))).collect()
}
fn known_as(w: String, names: &HashMap<String, String>) -> String {
    names.get(&w).cloned().unwrap_or(w)
}

/// A song that may go in, with how well it suits.
struct Song {
    v: Value,
    /// How the model gets to read it.
    name: String,
    /// Its artist and guests.
    who: Vec<String>,
    fits: u8,
}

impl Song {
    fn shares(&self, who: &[String]) -> bool {
        self.who.iter().any(|w| who.contains(w))
    }
}

/// The best of them, one for each artist. Only when that leaves the list short does anybody come
/// a second time, and then a third. `had` is who's on the songs that are in already, in their
/// order, and `free` who the request asks for: they come as often as they suit.
fn arranged(mut l: Vec<Song>, n: usize, had: &[Vec<String>], free: &HashSet<String>) -> Vec<Song> {
    l.retain(|s| s.fits >= FITS);
    // Equals come in any order.
    let mut l = shuffle(l);
    l.sort_by_key(|s| std::cmp::Reverse(s.fits));
    let mut times: HashMap<String, usize> = HashMap::new();
    had.iter().flatten().for_each(|w| *times.entry(w.clone()).or_default() += 1);
    let mut few: Vec<Song> = Vec::new();
    let mut round = 0;
    while few.len() < n && !l.is_empty() {
        let mut later = Vec::new();
        for s in l {
            let often = s.who.iter().filter(|w| !free.contains(*w)).filter_map(|w| times.get(w)).max().copied().unwrap_or(0);
            if often <= round && few.len() < n {
                s.who.iter().for_each(|w| *times.entry(w.clone()).or_default() += 1);
                few.push(s);
            } else {
                later.push(s);
            }
        }
        l = later;
        round += 1;
    }
    let mut out: Vec<Song> = Vec::new();
    let most = few.iter().map(|s| few.iter().filter(|x| x.shares(&s.who)).count()).max().unwrap_or(1);
    let gap = if most > 1 { ((few.len() - 1) / (most - 1)).saturating_sub(1).min(APART) } else { APART };
    while !few.is_empty() {
        let near = |s: &Song, back: usize| out.iter().rev().map(|o| &o.who).chain(had.iter().rev()).take(back).any(|w| s.shares(w));
        let i = (1..=gap).rev().find_map(|b| {
            let open = || few.iter().enumerate().filter(|(_, s)| !near(s, b));
            // With so many left of one artist, waiting would leave them side by side at the end.
            let now = |s: &Song| (few.iter().filter(|x| x.shares(&s.who)).count() - 1) * (b + 1) + 1 >= few.len();
            open().find(|(_, s)| now(s)).or_else(|| open().next()).map(|x| x.0)
        });
        out.push(few.remove(i.unwrap_or(0)));
    }
    out
}

impl Hub {
    fn mood_albums(&self) -> Vec<Album> {
        let (ix, g) = (self.index.lock().unwrap(), self.genres.lock().unwrap());
        let (items, tiny) = (ix.get("albums").map(|l| l.items.as_slice()).unwrap_or_default(), g.tiny());
        items
            .iter()
            .map(|i| {
                let key = album_key(&i.t, i.s.as_deref());
                let genres = g.of.get(&key).into_iter().flatten().rev().filter(|n| !tiny.contains(n)).filter_map(|n| g.names.get(*n as usize).cloned()).collect();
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
        let (paused, on, game) = (self.held(), self.setting("mood") == true, self.game());
        let ix = self.index.lock().unwrap();
        let m = self.moods.lock().unwrap();
        let items = ix.get("albums").map(|l| l.items.as_slice()).unwrap_or_default();
        let rated = items.iter().filter(|i| m.feels.contains_key(&album_key(&i.t, i.s.as_deref()))).count();
        json!({ "on": on, "paused": paused, "game": game, "anyway": m.anyway, "loaded": self.mood.pid().is_some(), "making": ASKING.load(Ordering::SeqCst) > 0, "stage": stage, "done": done, "size": Mood::size(), "old": self.mood.old(), "rated": rated, "albums": items.len(), "rating": m.rating, "enough": rated >= ENOUGH.min(items.len()) && rated > 0, "error": m.error })
    }
    /// Why it isn't rating albums, if something keeps it from that.
    pub(super) fn held(&self) -> Option<&'static str> {
        if self.setting("mood.pause") == true {
            return Some("you");
        }
        self.gaming().then_some("game")
    }
    /// The game that's open, or nothing in its name when something else fills the screen.
    fn game(&self) -> Option<String> {
        let off = self.setting("mood.games") == false;
        let (now, full) = if off { (None, false) } else { (crate::usage::game(), crate::usage::full_screen()) };
        let mut m = self.moods.lock().unwrap();
        if now.is_some() && now.as_ref().map(|g| g.pid) != m.game.as_ref().map(|g| g.pid) {
            // What was said about the one before doesn't go for this one.
            m.anyway &= m.game.is_none() && m.full.is_some();
            m.game = now;
        } else if off || m.game.as_ref().is_some_and(|g| !g.runs()) {
            m.game = None;
        }
        if m.game.is_some() || off {
            m.full = None;
        } else if full {
            m.full = Some(std::time::Instant::now());
        }
        m.full = m.full.filter(|t| t.elapsed() < FULL);
        let name = m.game.as_ref().map(|g| g.name.clone()).or(m.full.map(|_| String::new()));
        m.anyway &= name.is_some();
        name
    }
    /// Whether the graphics card is left to a game.
    fn gaming(&self) -> bool {
        self.game().is_some() && !self.moods.lock().unwrap().anyway
    }
    /// Comes back once `f` says so.
    async fn once(&self, f: impl Fn() -> bool) {
        while !f() {
            tokio::time::sleep(Duration::from_secs(1)).await;
        }
    }
    /// Asks the model for somebody's request. While a game is on it waits, with the model closed,
    /// and a question it was in the middle of is asked again after.
    async fn asked(&self, request: &Asking, text: &str, grammar: &str, most: u32) -> Result<String, String> {
        let stopped = || self.moods.lock().unwrap().stops != request.stops;
        loop {
            if self.gaming() {
                *request.doing.lock().unwrap() = None;
                self.mood.quit().await;
                self.tell_mood();
                self.once(|| stopped() || !self.gaming()).await;
                self.tell_mood();
            }
            if stopped() {
                return Err("Called off.".into());
            }
            request.doing.lock().unwrap().get_or_insert_with(|| self.past.during("making"));
            tokio::select! {
                r = self.mood.ask(text, grammar, most) => return r,
                _ = self.once(|| stopped() || self.gaming()) => {}
            }
        }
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
            let answer = tokio::select! {
                r = self.mood.ask(&text, &grammar, 16 * AT_ONCE as u32) => r,
                _ = self.once(|| !go()) => return Ok(()),
            };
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
    async fn mood_make(&self, q: &str, n: usize, not: Vec<String>, had: Vec<Vec<String>>, add: bool, fresh: usize) -> Result<Value, String> {
        let request = Asking::new(self.moods.lock().unwrap().stops);
        self.tell_mood();
        let step = |s: &str| self.tell("moodstep", json!(s));
        let conn = self.conn()?;
        let albums = self.mood_albums();
        let known: HashSet<String> = albums.iter().filter_map(|a| a.item.s.as_deref()).map(words).collect();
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
        let need = self.asked(&request, &text, &grammar, 150).await?;
        let (text, grammar) = mood::want_question(q, &need, &genres);
        let mut want = mood::want(&self.asked(&request, &text, &grammar, 60).await?).ok_or("The model gave an answer hum can't read. Try again.")?;
        let wanted: HashSet<&str> = want.genres.iter().filter_map(|i| genres.get(*i)).map(String::as_str).collect();

        let said = words(q);
        let names = aliases(&self.setting("artists.names"));
        let by_whom = |a: &Album| known_as(words(a.item.s.as_deref().unwrap_or_default()), &names);
        // "Some jazz for dinner" means jazz.
        want.only |= wanted.iter().any(|g| said.contains(&words(g)));
        let named = |a: &Album| a.item.s.as_deref().is_some_and(|s| words(s).len() > 5 && said.contains(&words(s)));
        let been: HashSet<(String, String)> = not.iter().map(|k| album_of(k)).collect();
        let there: HashSet<&String> = had.iter().flatten().collect();
        let mut near: Vec<(f64, Album)> = rated
            .into_iter()
            .filter(|(a, _)| !add || !been.contains(&album_of(&a.key)))
            .map(|(a, f)| {
                // A little chance, so that asking twice doesn't give the same list.
                let mut d = mood::far(f, &want, a.genres.iter().any(|g| wanted.contains(g.as_str()))) + dice() * 1.5;
                if named(&a) {
                    d -= 8.0;
                } else if there.contains(&by_whom(&a)) {
                    d += 20.0;
                }
                if been.contains(&album_of(&a.key)) {
                    d += 20.0;
                }
                (d, a)
            })
            .collect();
        near.sort_by(|a, b| a.0.total_cmp(&b.0));
        // Two versions of an album would bring its songs twice.
        let mut seen = HashSet::new();
        near.retain(|(_, a)| seen.insert(album_of(&a.key)));
        // One song for each artist takes more albums than there will be songs: not all have one that suits.
        let some = n * 5 / 4 + 1;
        let artists = near.iter().map(|(_, a)| by_whom(a)).collect::<HashSet<_>>().len();
        let each = if artists >= some * 2 { 1 } else { 2 };
        let mut by: HashMap<String, usize> = HashMap::new();
        near.retain(|(_, a)| {
            let k = by.entry(by_whom(a)).or_default();
            *k += 1;
            *k <= if named(a) { 8 } else { each }
        });
        let some = some.min(near.len());
        // From a small library, a long list would be mostly albums that don't fit.
        near.truncate(SHORTLIST.max(some * 2).min((near.len() / 3).max(some * 2)));
        if near.is_empty() {
            return Ok(json!({ "songs": [], "spare": [], "way": want.way, "all": true }));
        }

        step("Choosing albums");
        // The order of the list shouldn't sway it.
        let near: Vec<Album> = shuffle(near.into_iter().map(|x| x.1).collect());
        let (text, grammar) = mood::pick_question(q, &near.iter().map(Album::line).collect::<Vec<_>>(), some);
        let mut picked = mood::places(&self.asked(&request, &text, &grammar, 5 * some as u32 + 10).await?);
        picked.retain(|i| *i < near.len());

        step("Reading their songs");
        let mut songs: Vec<Song> = Vec::new();
        for i in picked {
            let a = &near[i];
            let at = Ref { path: vec![Step { i: Some(a.item.i), t: a.item.t.clone(), s: a.item.s.clone() }], ..root("albums")? };
            // An album that's gone since doesn't spoil the rest.
            let Ok(page) = self.browser.open(&conn, "hum-mood", at, (0, 200), |_, _| {}).await else { continue };
            let by = a.item.s.clone().unwrap_or_default();
            let l = page.items.into_iter().filter(|x| x.h.as_deref() == Some("action_list") && !x.t.to_lowercase().starts_with("play ")).take(OF_ALBUM).collect();
            for s in shuffle(l).into_iter().take(if named(a) { OF_ALBUM } else { A_FEW }) {
                // Roon names the writers too, behind the artist. On a guest's song the artist is someone else.
                let mut on: Vec<String> = people(s.s.as_deref().unwrap_or(&by), &by, &known).into_iter().map(|w| known_as(w, &names)).collect();
                let mut once = HashSet::new();
                on.retain(|w| once.insert(w.clone()));
                let who = s.s.clone().filter(|s| !s.starts_with(&by)).unwrap_or(by.clone());
                songs.push(Song {
                    v: json!({
                        "t": bare(&s.t), "s": s.s.clone().or(a.item.s.clone()), "al": a.item.t, "k": s.k.clone().or(a.item.k.clone()), "of": a.key, "e": feels.get(&a.key).map(|f| f.0), "who": on,
                        "ref": { "h": "albums", "path": [{ "i": a.item.i, "t": a.item.t, "s": a.item.s }, { "i": s.i, "t": s.t, "s": s.s }] },
                    }),
                    name: format!("{} by {}", mood::line(&bare(&s.t)), mood::line(&who)),
                    who: on,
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
            songs.extend(self.mood_new(&conn, q, &need, want.feel[0], fresh, &request, like, &not).await);
        }

        // Songs of one album beside each other would get the same number.
        let order = shuffle((0..songs.len()).collect());
        for (i, part) in order.chunks(JUDGED).enumerate() {
            step(&format!("Judging songs, {} of {}", i * JUDGED, songs.len()));
            let (text, grammar) = mood::fit_question(q, &need, &part.iter().map(|i| songs[*i].name.clone()).collect::<Vec<_>>());
            let l = mood::fits(&self.asked(&request, &text, &grammar, 14 * part.len() as u32).await?);
            for (i, f) in part.iter().zip(l) {
                songs[*i].fits = if want.quiet && f.voice { f.fit.min(FITS - 1) } else { f.fit };
                songs[*i].v["e"] = json!(f.energy);
            }
        }
        // The new ones once for each artist, the closer and the stranger ones in turn.
        let (near_by, other): (Vec<Song>, Vec<Song>) = arranged(songs.split_off(own), usize::MAX, &[], &HashSet::new()).into_iter().partition(|s| s.v["new"] != "");
        let mut new = dealt(near_by, other);
        let spare = new.split_off(fresh.min(new.len()));
        let free = known.into_iter().filter(|w| w.len() > 5 && said.contains(w.as_str())).map(|w| known_as(w, &names)).collect();
        let mut l = arranged(songs, n - new.len(), if add { &had } else { &[] }, &free);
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
    async fn mood_new(&self, conn: &Conn, q: &str, need: &str, energy: u8, n: usize, request: &Asking, like: Vec<String>, not: &[String]) -> Vec<Song> {
        let plain = |s: &str| words(s).trim().to_string();
        let mine: HashSet<String> = {
            let ix = self.index.lock().unwrap();
            let l = ["artists", "albums"].iter().filter_map(|k| ix.get(*k).map(|l| (k, l)));
            let l = l.flat_map(|(k, l)| l.items.iter().filter_map(move |i| if *k == "artists" { Some(i.t.as_str()) } else { i.s.as_deref() }));
            l.chain(not.iter().filter_map(|k| k.split('\u{1}').nth(1))).map(plain).collect()
        };
        let heard: HashSet<String> = self.plays(together::HISTORY).iter().map(|p| plain(&p.a)).collect();
        let is_new = |a: &str| !plain(a).is_empty() && !mine.contains(&plain(a)) && !heard.contains(&plain(a));
        let song = |at: &Ref, s: &Item, by: &str, why: &str| {
            let mut r = at.clone();
            r.path.push(Step { i: Some(s.i), t: s.t.clone(), s: s.s.clone() });
            Song {
                v: json!({ "t": bare(&s.t), "s": s.s.as_deref().unwrap_or(by), "al": "", "k": s.k, "of": format!("{}\u{1}{by}", s.t), "e": energy, "new": why, "who": [words(by)], "ref": r }),
                name: format!("{} by {}", mood::line(&bare(&s.t)), mood::line(by)),
                who: vec![words(by)],
                fits: 0,
            }
        };
        let mut out = Vec::new();
        let mut had = HashSet::new();
        if self.setting("newmusic") != false {
            // Only the name of an artist goes out, as on the Discover page.
            // Somebody is waiting: slow servers get this long, and then it's up to the model.
            let until = tokio::time::Instant::now() + std::time::Duration::from_secs(20);
            'seeds: for seed in like.into_iter().collect::<HashSet<_>>().into_iter().take(4) {
                let Ok(near) = tokio::time::timeout_at(until, self.outside.near(&seed, &self.titles_by(&seed), now())).await else { break };
                for x in near.unwrap_or_default().into_iter().filter(|x| is_new(&x.name)).take(n.div_ceil(3) + 1) {
                    if !had.insert(plain(&x.name)) {
                        continue;
                    }
                    // Others may have the same name, so only songs from an album that's surely theirs.
                    let Ok(album) = tokio::time::timeout_at(until, self.album_by(&x.name, &x.id)).await else { break 'seeds };
                    let Some(at) = album.ok().flatten().and_then(|v| Ref::deserialize(&v["at"]).ok()) else { continue };
                    let Ok(page) = self.browser.open(conn, "hum-mood", at, (0, 60), |_, _| {}).await else { continue };
                    let l: Vec<Item> = page.items.into_iter().filter(|s| s.h.as_deref() == Some("action_list") && !s.t.to_lowercase().starts_with("play ")).take(OF_ALBUM).collect();
                    out.extend(shuffle(l).into_iter().take(6).map(|mut s| {
                        s.k = s.k.or(page.image.clone());
                        song(&page.at, &s, &x.name, &seed)
                    }));
                }
            }
        }
        let (text, grammar) = mood::new_question(q, need, (n * 2 + 4).min(24));
        let Ok(answer) = self.asked(request, &text, &grammar, 40 * (n as u32 * 2 + 4).min(24)).await else { return out };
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

    /// Every playlist that's kept, by its number.
    pub(super) fn lists(&self) -> HashMap<String, Value> {
        self.moods.lock().unwrap().kept.iter().filter_map(|l| Some((l["id"].as_str()?.to_string(), l.clone()))).collect()
    }
    /// Puts playlists in, each where it was or by its age, and takes others out.
    pub(super) fn change_lists(&self, put: Vec<Value>, gone: &[String]) {
        let mut m = self.moods.lock().unwrap();
        m.kept.retain(|l| !gone.iter().any(|g| l["id"] == g.as_str()));
        for l in put {
            let made = |l: &Value| l["at"].as_u64().unwrap_or(0);
            if let Some(was) = m.kept.iter_mut().find(|x| x["id"] == l["id"]) {
                *was = l;
            } else {
                let n = m.kept.iter().position(|x| made(x) <= made(&l)).unwrap_or(m.kept.len());
                m.kept.insert(n, l);
            }
        }
        store::write(&self.dir.join("moods.json"), &m.kept);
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
            // Somebody doesn't want what's being made any more.
            "mood_call_off" => {
                self.moods.lock().unwrap().stops += 1;
                Ok(Value::Null)
            }
            // Carries on although a game is open, until it's closed.
            "mood_anyway" => {
                // For the one that's open now.
                let open = self.game().is_some();
                self.moods.lock().unwrap().anyway = open && a["on"] == true;
                self.wants_mood.notify_one();
                self.tell_mood();
                Ok(Value::Null)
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
                let r = self.mood_make(&q, n, arg(a, "not").unwrap_or_default(), arg(a, "had").unwrap_or_default(), a["add"] == true, a["fresh"].as_u64().unwrap_or(0).min(n as u64) as usize).await;
                if self.held().is_some() {
                    self.mood_free().await;
                }
                self.tell_mood();
                r
            }
            "mood_kept" => Ok(json!(self.moods.lock().unwrap().kept)),
            // Only what the page changed: the other computer may have changed others meanwhile.
            "mood_keep" => {
                let (put, gone): (Vec<Value>, Vec<String>) = (arg(a, "put")?, arg(a, "gone")?);
                let ids: Vec<String> = put.iter().filter_map(|l| l["id"].as_str()).chain(gone.iter().map(String::as_str)).map(str::to_string).collect();
                self.change_lists(put, &gone);
                self.lists_changed(&ids);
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

    fn song(who: &[&str], fits: u8) -> Song {
        Song { v: json!(null), name: String::new(), who: who.iter().map(|w| w.to_string()).collect(), fits }
    }
    fn who(l: Vec<Song>) -> Vec<String> {
        l.into_iter().map(|s| s.who.join("+")).collect()
    }

    #[test]
    fn one_song_for_each_artist() {
        let none = HashSet::new();
        let l = || vec![song(&["a"], 9), song(&["a"], 9), song(&["a"], 9), song(&["b"], 8), song(&["c", "a"], 7), song(&["d"], 6), song(&["e"], 5)];
        // Others come before a second song, and what doesn't fit never does. Being a guest counts.
        assert_eq!(who(arranged(l(), 3, &[], &none)), ["a", "b", "d"]);
        // Too few others: then somebody comes again, but only as often as it takes.
        assert_eq!(who(arranged(l(), 4, &[], &none)).iter().filter(|x| *x == "a").count(), 2);
        assert_eq!(arranged(l(), 9, &[], &none).len(), 6);
        // Who's in the list already, and who was asked for.
        assert_eq!(who(arranged(l(), 2, &[vec!["a".into()]], &none)), ["b", "d"]);
        assert_eq!(who(arranged(l(), 3, &[], &HashSet::from(["a".into()]))).iter().filter(|x| *x == "a").count(), 3);
    }

    #[test]
    fn two_of_an_artist_stay_apart() {
        let none = HashSet::new();
        let l = ["r", "a", "b", "r", "c", "r", "d", "e", "r", "f", "g", "h"].map(|x| song(&[x], 8)).into();
        let l = who(arranged(l, 12, &[], &none));
        assert!(l.windows(3).all(|w| w.iter().filter(|x| *x == "r").count() < 2), "{l:?}");
        // 40 artists, eight of them twice.
        let l = (0..48).map(|i| song(&[&format!("{}", i % 40)], 8)).collect();
        let l = who(arranged(l, 48, &[], &none));
        assert_eq!(l.len(), 48);
        assert!(l.windows(6).all(|w| w.iter().collect::<HashSet<_>>().len() == 6), "{l:?}");
    }

    #[test]
    fn guests_count_and_writers_dont() {
        let known: HashSet<String> = ["Foster the People", "Louis the Child", "Ariana Grande", "Tyler, The Creator", "George Michael"].map(words).into();
        let on = |c: &str, by: &str| people(c, by, &known).iter().map(|w| w.trim().to_string()).collect::<Vec<_>>();
        assert_eq!(on("Louis the Child, Foster the People, Robby Hauldren, Mark Foster", "Louis the Child"), ["louis the child", "foster the people"]);
        assert_eq!(on("Ariana Grande, Max Martin, ILYA", "Ariana Grande"), ["ariana grande"]);
        assert_eq!(on("Backstreet Boys, Max Martin, George Michael", "Backstreet Boys"), ["backstreet boys"]);
        assert_eq!(on("Kali Uchis, Tyler, The Creator, Bootsy Collins", "Kali Uchis"), ["kali uchis", "tyler the creator"]);
        assert_eq!(on("Wham!, George Michael", "Various Artists"), ["wham", "george michael"]);
        assert_eq!(on("Louis the Child, Foster the People", "Louis the Child, Foster the People"), ["louis the child foster the people", "louis the child", "foster the people"]);
        assert_eq!(on("", ""), [""]);
    }

    #[test]
    fn other_names_of_an_artist() {
        let names = aliases(&json!({ "The Night Owls": "Night Owls" }));
        assert_eq!(known_as(words("the night owls"), &names), words("Night Owls"));
        assert_eq!(known_as(words("Owls"), &names), words("Owls"));
        assert!(aliases(&Value::Null).is_empty());
    }

    #[test]
    fn editions_are_one_album() {
        assert_eq!(album_of("gg bb xx (deluxe)\u{1}LANY"), album_of("gg bb xx\u{1}LANY"));
        assert_eq!(album_of("eternal sunshine (slightly deluxe)\u{1}Ariana Grande"), album_of("eternal sunshine\u{1}Ariana Grande"));
        assert_ne!(album_of("(What's the Story)\u{1}x"), album_of("(515)\u{1}x"));
    }

    #[test]
    fn names() {
        assert_eq!(bare("12. Night Ferry"), "Night Ferry");
        assert_eq!(bare("Mr. Blue"), "Mr. Blue");
        assert!(words("something like Khruangbin, please").contains(&words("Khruangbin")));
        assert!(!words("airy").contains(&words("Air")));
    }
}
