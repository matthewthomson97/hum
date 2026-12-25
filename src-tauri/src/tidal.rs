//! When things were added on TIDAL, which Roon knows but doesn't tell extensions. Read through
//! TIDAL's official API, and matched to Roon's lists by title and artist, as names are all Roon gives.
//! It only looks, unless the sign-in was also made for adding: then `add.rs` puts songs and albums in
//! the library or a playlist there, and Roon takes that over when it next syncs.
//!
//! TIDAL's developer terms shape this file: what's read is a temporary copy, kept up to date,
//! dropped after a week without contact and deleted on signing out. They also rule out any use
//! with AI, so nothing from here may reach a model. TIDAL's own mixes are kept in memory only, and
//! shown as they are: under TIDAL's name, in its order.

mod add;
pub use add::{To, Wish};

use std::collections::{HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::Duration;

use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::Instant;
use unicode_normalization::{UnicodeNormalization, char::is_combining_mark};

use crate::{art, store, vault};

/// Where TIDAL sends the browser after signing in. It has to be registered in exactly this form.
pub const PORT: u16 = 47863;
const BACK: &str = "http://127.0.0.1:47863/tidal";
const SCOPES: &str = "collection.read playlists.read";
/// For TIDAL's mixes. An app registered without it can still have the dates.
const MIXES: &str = "recommendations.read";
/// For adding to the library and playlists: the last is for finding out which song on TIDAL it is.
const ADDS: &str = "collection.write playlists.write search.read";
/// Mixes change once a day or less.
const HOUR: Duration = Duration::from_secs(60 * 60);
/// What's popular changes slowly.
const DAY: Duration = Duration::from_secs(24 * 60 * 60);
const WEEK: u64 = 7 * 24 * 60 * 60;
/// How many pages of an artist's songs are gone through, when TIDAL doesn't have the best known first.
const SONG_PAGES: usize = 6;
/// The same for their albums and singles, for those with endless ones.
const ALBUM_PAGES: usize = 8;
/// How many artists' pages are remembered.
const STARS: usize = 60;
/// TIDAL doesn't say how much it allows, so this is gentle, and slower when told so.
const APART: Duration = Duration::from_millis(400);
/// The slowest that being told so makes it.
const FAR_APART: Duration = Duration::from_secs(5);
/// The longest it waits before asking again, and in all before it gives up for now.
const HOLD: u64 = 15 * 60;
const PATIENCE: u64 = 45 * 60;
const SIGN_IN: Duration = Duration::from_secs(5 * 60);
/// Goes up when what's kept of each album or song changes, so that everything is read once more.
const FORM: u32 = 3;
const REFUSED: &str = "TIDAL said no (400).";
const SHUT: &str = "TIDAL won't let hum look up songs by their number.";
/// How many songs one question may be about, and how many are asked for one by one at a time.
const AT_ONCE: usize = 20;
const ONE_BY_ONE: usize = 300;
/// When to ask again for a day TIDAL didn't have.
const ASK_AGAIN: u64 = 30 * 24 * 60 * 60;
const GONE: &str = "TIDAL has signed hum out. Connect again in Settings, Library.";
pub const OFF: &str = "hum isn't connected to TIDAL.";
/// How long something saved counts as on its way to Roon. What isn't there by then most likely never
/// comes, or has another name in Roon.
const ON_ITS_WAY: u64 = 3 * 24 * 60 * 60;

/// A picture on TIDAL: an id that changes with it, and where each size of it is, by width.
type Art = (String, Vec<(u32, String)>);

/// An album or song, and when it was added, in seconds since 1970.
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct One {
    id: String,
    t: String,
    a: Vec<String>,
    at: u64,
    /// What it comes in: "LOSSLESS", "HIRES_LOSSLESS", "DOLBY_ATMOS".
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    q: Vec<String>,
    /// Of a saved song, the ids of the albums it's on.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    of: Vec<String>,
    /// Of an album, its cover.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    art: Option<Art>,
    /// Of an album, the day it came out as a number, like 20240531, or 0.
    #[serde(default, skip_serializing_if = "nought")]
    out: u32,
    /// Of an album, how many seconds it takes, or 0.
    #[serde(default, skip_serializing_if = "nought")]
    len: u32,
    /// Whether TIDAL says it can be streamed, where it says anything about that.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    on: Option<bool>,
}
fn nought(n: &u32) -> bool {
    *n == 0
}
/// Something saved on TIDAL that Roon doesn't list yet.
#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct Coming {
    t: String,
    s: String,
    /// The album a song is on.
    al: Option<String>,
    /// Its cover, for `cover`.
    k: Option<String>,
    best: Option<String>,
    /// The day it came out, as in `One`.
    out: u32,
    pub at: u64,
}

/// An artist of something saved.
#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Debug)]
struct Person {
    n: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    art: Option<Art>,
}
/// What reading the saved albums or songs brings along.
#[derive(Default)]
struct Along {
    homes: HashMap<String, One>,
    people: HashMap<String, Person>,
}
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
struct Playlist {
    id: String,
    t: String,
    n: u64,
    at: u64,
    changed: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    art: Option<Art>,
    /// Made by a person, so its picture is most likely the default one of four albums.
    #[serde(default)]
    mine: bool,
}
/// What's been read of a playlist's songs, the ones added last first.
#[derive(Clone, Default, Serialize, Deserialize, PartialEq, Debug)]
#[serde(default)]
struct Songs {
    /// The playlist's `changed` and `n` when `all` was read.
    changed: String,
    n: u64,
    /// When all of it was read from the start.
    read: u64,
    all: Vec<One>,
    /// Something was taken out since, which may still be in `all`.
    loose: bool,
    /// A reading that isn't finished, the `changed` it began at, and where it goes on.
    part: Vec<One>,
    began: String,
    cursor: Option<String>,
}
impl Songs {
    fn known(&self) -> &[One] {
        if self.read > 0 { &self.all } else { &self.part }
    }
    /// Puts what's new in front. Where something was taken out as well, a song that's there again
    /// was moved, not added twice.
    fn add(&mut self, new: Vec<One>, list: &Playlist) {
        if self.n + new.len() as u64 != list.n {
            self.loose = true;
            let ids: HashSet<&str> = new.iter().map(|o| o.id.as_str()).collect();
            self.all.retain(|o| !ids.contains(o.id.as_str()));
        }
        self.all.splice(0..0, new);
        (self.changed, self.n) = (list.changed.clone(), list.n);
    }
}
/// How far the reading of a playlist is.
#[derive(Clone, Copy, Serialize, PartialEq, Debug)]
pub struct Far {
    pub done: usize,
    pub total: u64,
    pub whole: bool,
}
/// What TIDAL knows of the songs in a playlist, in the order they were asked for.
#[derive(Serialize)]
pub struct Inside {
    dates: Vec<Option<u64>>,
    about: Vec<Option<u64>>,
    best: Vec<Option<String>>,
    out: Vec<u32>,
    far: Far,
}
/// One of the mixes TIDAL makes for its listener.
#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct Mix {
    id: String,
    title: String,
    sub: String,
    kind: &'static str,
    songs: u64,
}
/// A song by name, the way Roon's search wants it.
#[derive(Clone, Serialize, PartialEq, Debug)]
pub struct Song {
    t: String,
    s: String,
}
/// A song or an album on an artist's page, most listened to first.
#[derive(Clone, Serialize)]
pub struct Hit {
    pub t: String,
    /// Everyone who's on it.
    pub s: String,
    /// The album a song is on.
    #[serde(skip_serializing_if = "Option::is_none")]
    al: Option<String>,
    /// The name of its picture.
    #[serde(skip_serializing_if = "Option::is_none")]
    k: Option<String>,
    /// What it comes in.
    #[serde(skip_serializing_if = "Option::is_none")]
    best: Option<String>,
    /// The day an album came out, like 20240531, or 0.
    out: u32,
    /// "ALBUM", "EP" or "SINGLE"; empty for a song.
    #[serde(skip_serializing_if = "String::is_empty")]
    kind: String,
    /// How much it's played on TIDAL, from 0 to 1. Only for putting them in order.
    #[serde(skip)]
    pop: f64,
}
/// Somebody the listeners of an artist also play.
#[derive(Clone, Serialize)]
pub struct Face {
    t: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    k: Option<String>,
}
/// What an artist has made, and who's like them.
#[derive(Clone, Serialize)]
pub struct Works {
    albums: Vec<Hit>,
    like: Vec<Face>,
}
impl Works {
    /// Whether one of `titles` is among them. An album named after its artist proves nothing.
    pub fn has(&self, name: &str, titles: &[String]) -> bool {
        let made: HashSet<String> = self.albums.iter().map(|a| base(&a.t)).collect();
        titles.iter().map(|t| base(t)).any(|t| t != plain(name) && made.contains(&t))
    }
}
/// What was read for artists' pages. Like the mixes it's only kept while hum is open.
#[derive(Default)]
struct Stars {
    songs: HashMap<String, (Instant, Vec<Hit>)>,
    works: HashMap<String, (Instant, Works)>,
    /// The pictures of all that, by id.
    art: HashMap<String, Art>,
}

/// A playlist of TIDAL's own that Roon only gives the name of. Without an id, TIDAL has none by that name.
#[derive(Clone, Default, Serialize, Deserialize)]
struct Offer {
    id: String,
    #[serde(default)]
    art: Option<Art>,
    at: u64,
}
/// By their name.
type Offers = HashMap<String, Offer>;
const OFFERS: usize = 600;

#[derive(Default)]
struct Mixes {
    all: Option<(Instant, Vec<Mix>)>,
    songs: HashMap<String, (Instant, Vec<Song>)>,
}

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    /// What the sign-in may be used for.
    #[serde(default)]
    scope: String,
    /// When everything was last read from the start, and when anything was last checked.
    #[serde(default)]
    full: u64,
    #[serde(default)]
    checked: u64,
    /// The `FORM` everything was last read in.
    #[serde(default)]
    form: u32,
    #[serde(default)]
    albums: Vec<One>,
    #[serde(default)]
    tracks: Vec<One>,
    /// The albums the saved songs are on, by id. Their own `at` is 0.
    #[serde(default)]
    homes: HashMap<String, One>,
    /// The artists of everything saved, by id.
    #[serde(default)]
    people: HashMap<String, Person>,
    #[serde(default)]
    playlists: Vec<Playlist>,
    /// The songs of playlists, by the playlist's id.
    #[serde(default)]
    lists: HashMap<String, Songs>,
    /// The songs of the saved albums, by the album's id: Roon lists those too, saved by themselves or not.
    #[serde(default)]
    inside: HashMap<String, Vec<One>>,
    /// The day songs came out that was asked for by itself, or 0, and when it was asked, by the song's id.
    #[serde(default)]
    days: HashMap<String, (u32, u64)>,
}

impl Kept {
    /// The day the song came out: of the albums it's on, the earliest.
    fn day(&self, o: &One) -> u32 {
        let on = |id: &String| self.homes.get(id).map(|a| a.out).filter(|d| *d > 0);
        o.of.iter().filter_map(on).min().or_else(|| self.days.get(&o.id).map(|d| d.0)).unwrap_or(0)
    }
    /// Every song that was read other than the saved ones, those of saved albums with the album's day.
    fn others(&self) -> Vec<One> {
        let albums = self.albums.iter().filter_map(|a| Some((a, self.inside.get(&a.id)?)));
        let mut l: Vec<One> = albums.flat_map(|(a, songs)| songs.iter().map(|o| One { out: a.out, ..o.clone() })).collect();
        l.extend(self.lists.values().flat_map(|l| l.known()).cloned());
        l.iter_mut().filter(|o| o.out == 0).for_each(|o| o.out = self.day(o));
        l
    }

    fn pictures(&self) -> impl Iterator<Item = &Art> {
        let albums = self.albums.iter().chain(self.homes.values()).filter_map(|o| o.art.as_ref());
        self.playlists.iter().filter_map(|l| l.art.as_ref()).chain(albums).chain(self.people.values().filter_map(|p| p.art.as_ref()))
    }

    /// The saved albums, then those that only have saved songs, which count as added when the
    /// newest of those songs was: Roon shows both as albums of the library.
    fn all_albums(&self) -> Vec<One> {
        let saved: HashSet<&str> = self.albums.iter().map(|o| o.id.as_str()).collect();
        let mut newest: HashMap<&str, u64> = HashMap::new();
        for o in &self.tracks {
            for id in o.of.iter().filter(|id| !saved.contains(id.as_str())) {
                let at = newest.entry(id).or_default();
                *at = o.at.max(*at);
            }
        }
        let mut more: Vec<One> = newest.into_iter().filter_map(|(id, at)| Some(One { at, ..self.homes.get(id)?.clone() })).collect();
        more.sort_by(|a, b| b.at.cmp(&a.at).then_with(|| a.id.cmp(&b.id)));
        self.albums.iter().cloned().chain(more).collect()
    }
}

/// How fast questions may go out: when the last one went, how long to leave after it, until when
/// TIDAL wants none at all, and when it last said so.
struct Pace {
    last: Option<Instant>,
    apart: Duration,
    until: Option<Instant>,
    slowed: Option<Instant>,
}
impl Pace {
    fn next(&self) -> Option<Instant> {
        self.last.map(|t| t + self.apart).max(self.until)
    }
    /// Several can be on their way when TIDAL has had enough. Together they count as one.
    fn refused(&mut self, sent: Instant, until: Instant) {
        self.until = self.until.max(Some(until));
        if self.slowed.is_none_or(|t| sent > t) {
            self.apart = (self.apart * 2).min(FAR_APART);
            self.slowed = Some(Instant::now());
        }
    }
    /// Back to the usual speed bit by bit. Says whether TIDAL has nothing against more: an answer to
    /// what went out before it did doesn't.
    fn answered(&mut self, sent: Instant, usual: Duration) -> bool {
        let fine = self.until.is_none_or(|t| sent >= t);
        if fine {
            self.apart = self.apart.mul_f32(0.95).max(usual);
            self.until = None;
        }
        fine
    }
}

#[derive(Default)]
struct Grant {
    refresh: Option<String>,
    access: Option<(String, Instant)>,
}

pub struct Tidal {
    token_file: PathBuf,
    file: PathBuf,
    http: reqwest::Client,
    grant: Mutex<Grant>,
    kept: Mutex<Kept>,
    mixes: Mutex<Mixes>,
    stars: Mutex<Stars>,
    offers: Mutex<Offers>,
    offers_file: PathBuf,
    /// The songs of albums that were opened, by album.
    songs: Mutex<HashMap<String, Vec<One>>>,
    /// The playlists that can be added to, and when they were read.
    own: Mutex<Option<(Instant, Vec<Playlist>)>>,
    /// When the next question may go out.
    pace: Mutex<Pace>,
    /// Holding it is being the next to ask.
    first: tokio::sync::Mutex<()>,
    /// Playlists of TIDAL's own that came along when looking for others.
    beside: Mutex<Vec<Playlist>>,
    /// Until when TIDAL has asked hum to wait, in seconds since 1970, or 0.
    pub hold: tokio::sync::watch::Sender<u64>,
    /// Held while reading what's saved, so that two readings don't undo each other.
    saved: tokio::sync::Mutex<()>,
    /// Held while asking for a new access token, so two askers don't both use the refresh token.
    renewing: tokio::sync::Mutex<()>,
    /// Held while reading a playlist. `wanted` is how many are being waited for by someone, and
    /// `latest` the one asked for last: the others make way for it.
    reading: tokio::sync::Mutex<()>,
    wanted: AtomicUsize,
    latest: Mutex<String>,
    covers: PathBuf,
    few: tokio::sync::Semaphore,
    login: String,
    auth: String,
    api: String,
    apart: Duration,
    /// How the last look for missing release dates went, for "Copy details".
    undated: Mutex<Value>,
}

struct Wants<'a>(&'a AtomicUsize);
impl Drop for Wants<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}

/// A sign-in that's waiting for the browser to come back.
pub struct Waiting {
    pub url: String,
    /// What to ask for and the page for it: everything first, then less for when TIDAL won't have that.
    pages: VecDeque<(String, String)>,
    listener: TcpListener,
    id: String,
    verifier: String,
    state: String,
}

impl Tidal {
    pub fn new(dir: &Path) -> Tidal {
        let base = |k: &str, or: &str| std::env::var(k).unwrap_or(or.into());
        let (file, token_file) = (dir.join("tidal.json"), dir.join("tidal.key"));
        let apart = std::env::var("HUM_TIDAL_APART").ok().and_then(|n| n.parse().ok()).map_or(APART, Duration::from_millis);
        Tidal {
            grant: Mutex::new(Grant { refresh: vault::read(&token_file), access: None }),
            kept: Mutex::new(store::read(&file)),
            undated: Mutex::default(),
            mixes: Mutex::default(),
            stars: Mutex::default(),
            offers: Mutex::new(store::read(&dir.join("tidal-offers.json"))),
            offers_file: dir.join("tidal-offers.json"),
            songs: Mutex::default(),
            own: Mutex::default(),
            token_file,
            file,
            http: reqwest::Client::builder()
                .user_agent(concat!("hum-player/", env!("CARGO_PKG_VERSION")))
                .timeout(Duration::from_secs(40))
                // A redirect could carry the token to somewhere else.
                .redirect(reqwest::redirect::Policy::none())
                .build()
                .unwrap_or_default(),
            pace: Mutex::new(Pace { last: None, apart, until: None, slowed: None }),
            first: Default::default(),
            beside: Mutex::default(),
            hold: tokio::sync::watch::Sender::new(0),
            saved: Default::default(),
            renewing: Default::default(),
            reading: Default::default(),
            wanted: Default::default(),
            latest: Default::default(),
            covers: dir.join("tidal-art"),
            few: tokio::sync::Semaphore::new(4),
            // Tests point these at the pretend server.
            login: base("HUM_TIDAL_LOGIN", "https://login.tidal.com"),
            auth: base("HUM_TIDAL_AUTH", "https://auth.tidal.com"),
            api: base("HUM_TIDAL_API", "https://openapi.tidal.com"),
            apart,
        }
    }

    pub fn on(&self) -> bool {
        self.grant.lock().unwrap().refresh.is_some()
    }

    /// Forgets the sign-in and everything that was read with it.
    pub fn disconnect(&self) {
        *self.grant.lock().unwrap() = Grant::default();
        *self.kept.lock().unwrap() = Kept::default();
        *self.mixes.lock().unwrap() = Mixes::default();
        *self.stars.lock().unwrap() = Stars::default();
        *self.own.lock().unwrap() = None;
        self.songs.lock().unwrap().clear();
        self.offers.lock().unwrap().clear();
        self.beside.lock().unwrap().clear();
        let _ = std::fs::remove_file(&self.offers_file);
        let _ = std::fs::remove_file(&self.token_file);
        let _ = std::fs::remove_file(&self.file);
        let _ = std::fs::remove_dir_all(&self.covers);
    }

    /// Drops a copy that couldn't be brought up to date for a week.
    pub fn expire(&self, now: u64) {
        let mut k = self.kept.lock().unwrap();
        if k.checked > 0 && now > k.checked + WEEK {
            *k = Kept { scope: std::mem::take(&mut k.scope), ..Kept::default() };
            self.offers.lock().unwrap().clear();
            let _ = std::fs::remove_file(&self.offers_file);
            let _ = std::fs::remove_file(&self.file);
            let _ = std::fs::remove_dir_all(&self.covers);
        }
    }

    /// How much is known, and when it was last checked. `albums` are the ones with a date, `saved`
    /// those of them that were saved as an album.
    pub fn summary(&self) -> Value {
        let k = self.kept.lock().unwrap();
        // Of the saved songs without a day: whether TIDAL named no album, didn't send it, or gave it no day.
        let bare: Vec<&One> = k.tracks.iter().filter(|o| k.day(o) == 0).collect();
        let (named, sent) = (bare.iter().filter(|o| !o.of.is_empty()).count(), bare.iter().filter(|o| o.of.iter().any(|id| k.homes.contains_key(id))).count());
        let days = json!({ "none": bare.len(), "no_album": bare.len() - named, "not_sent": named - sent, "no_day": sent, "asked": k.days.len(), "got": k.days.values().filter(|d| d.0 > 0).count(), "roon": *self.undated.lock().unwrap() });
        let said = |x: Option<bool>| k.tracks.iter().filter(|o| o.on == x).count();
        json!({ "days": days, "streams": { "yes": said(Some(true)), "no": said(Some(false)), "unsaid": said(None) }, "albums": k.all_albums().len(), "saved": k.albums.len(), "tracks": k.tracks.len(), "playlists": k.playlists.len(), "at": k.checked, "hold": *self.hold.borrow(), "recommends": allows(&k.scope, MIXES), "adds": allows(&k.scope, ADDS), "finds": allows(&k.scope, "search.read") })
    }

    /// The saved songs TIDAL says can't be streamed, with their artists.
    pub fn unplayable(&self) -> Vec<(String, String)> {
        if !self.on() {
            return vec![];
        }
        unplayable(&self.kept.lock().unwrap().tracks)
    }

    // ---- Signing in ----

    /// Gets ready for the browser to come back, and says which page to open.
    pub async fn begin(&self, id: &str, mixes: bool, adds: bool) -> Result<Waiting, String> {
        let id = id.trim();
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
            return Err("That doesn't look like a Client ID. Copy it from your app on TIDAL's developer dashboard.".into());
        }
        let listener = TcpListener::bind(("127.0.0.1", PORT)).await.map_err(|_| format!("Another program is using port {PORT}, which TIDAL's answer comes back on."))?;
        let random = || format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple());
        let (verifier, state) = (random(), random());
        let challenge = BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        let page = |scope: &str| {
            let mut url = reqwest::Url::parse(&format!("{}/authorize", self.login)).map_err(|e| e.to_string())?;
            url.query_pairs_mut().extend_pairs([
                ("response_type", "code"),
                ("client_id", id),
                ("redirect_uri", BACK),
                ("scope", scope),
                ("code_challenge_method", "S256"),
                ("code_challenge", &challenge),
                ("state", &state),
            ]);
            // Some sign-in pages take a plus for a plus, not a space.
            Ok::<_, String>(url.to_string().replace('+', "%20"))
        };
        let mut pages = VecDeque::new();
        for (m, a) in [(true, true), (false, true), (true, false), (false, false)] {
            if (m && !mixes) || (a && !adds) {
                continue;
            }
            let scope = [SCOPES, if m { MIXES } else { "" }, if a { ADDS } else { "" }].iter().filter(|s| !s.is_empty()).copied().collect::<Vec<_>>().join(" ");
            pages.push_back((scope.clone(), page(&scope)?));
        }
        Ok(Waiting { url: pages[0].1.clone(), pages, listener, id: id.into(), verifier, state })
    }

    /// Waits for the browser, then trades its code for a sign-in.
    pub async fn finish(&self, w: Waiting) -> Result<(), String> {
        let mut pages = w.pages;
        let code = tokio::time::timeout(SIGN_IN, answer(&w.listener, &w.state, &mut pages)).await.map_err(|_| "Signing in to TIDAL took too long. Try again.".to_string())??;
        drop(w.listener);
        let form = [("grant_type", "authorization_code"), ("client_id", &w.id), ("code", &code), ("redirect_uri", BACK), ("code_verifier", &w.verifier)];
        let r = self.token(&form).await.map_err(|e| match e {
            Refused::No => "TIDAL didn't accept the sign-in. Check the Client ID and try again.".to_string(),
            Refused::Later(e) => e,
        })?;
        if r["refresh_token"].as_str().is_none() {
            return Err("TIDAL didn't give a lasting sign-in.".into());
        }
        if self.on() {
            // Signed in again for more. What was read stays, but as it can be another account now,
            // everything is read once more.
            self.kept.lock().unwrap().full = 0;
            *self.mixes.lock().unwrap() = Mixes::default();
            *self.own.lock().unwrap() = None;
            *self.grant.lock().unwrap() = Grant::default();
        } else {
            self.disconnect();
        }
        // An answer that doesn't say what was granted means all that was asked.
        self.kept.lock().unwrap().scope = pages.front().map(|p| p.0.clone()).unwrap_or_default();
        self.keep(&r)
    }

    fn keep(&self, r: &Value) -> Result<(), String> {
        let access = r["access_token"].as_str().ok_or("TIDAL gave an answer hum can't read.")?;
        let life = Duration::from_secs(r["expires_in"].as_u64().unwrap_or(3600).saturating_sub(60));
        let mut g = self.grant.lock().unwrap();
        g.access = Some((access.into(), Instant::now() + life));
        if let Some(t) = r["refresh_token"].as_str() {
            g.refresh = Some(t.into());
            vault::write(&self.token_file, t);
        }
        drop(g);
        if let Some(s) = r["scope"].as_str() {
            self.kept.lock().unwrap().scope = s.into();
        }
        Ok(())
    }

    async fn token(&self, form: &[(&str, &str)]) -> Result<Value, Refused> {
        let mut body = reqwest::Url::parse("http://x").expect("a plain address");
        body.query_pairs_mut().extend_pairs(form);
        let r = self
            .http
            .post(format!("{}/v1/oauth2/token", self.auth))
            .header("Content-Type", "application/x-www-form-urlencoded")
            .body(body.query().unwrap_or("").to_string())
            .send()
            .await
            .map_err(|_| Refused::Later("Couldn't reach TIDAL. Check the internet connection.".into()))?;
        match r.status().as_u16() {
            200 => {}
            400 | 401 => return Err(Refused::No),
            c => return Err(Refused::Later(format!("TIDAL's sign-in isn't working right now ({c})."))),
        }
        let b = r.bytes().await.map_err(|_| Refused::Later("TIDAL's answer broke off.".into()))?;
        serde_json::from_slice(&b).map_err(|_| Refused::Later("TIDAL gave an answer hum can't read.".into()))
    }

    async fn access(&self, id: &str) -> Result<String, String> {
        let _one = self.renewing.lock().await;
        let refresh = {
            let g = self.grant.lock().unwrap();
            if let Some((t, until)) = &g.access
                && Instant::now() < *until
            {
                return Ok(t.clone());
            }
            g.refresh.clone().ok_or(OFF)?
        };
        match self.token(&[("grant_type", "refresh_token"), ("client_id", id.trim()), ("refresh_token", &refresh)]).await {
            Ok(r) => {
                // Signed out while this was on its way: stay signed out.
                if self.grant.lock().unwrap().refresh.as_ref() != Some(&refresh) {
                    return Err(OFF.into());
                }
                self.keep(&r)?;
                Ok(r["access_token"].as_str().unwrap_or("").into())
            }
            Err(Refused::No) => {
                self.disconnect();
                Err(GONE.into())
            }
            Err(Refused::Later(e)) => Err(e),
        }
    }

    // ---- Reading ----

    async fn get(&self, id: &str, path: &str, query: &[(&str, &str)]) -> Result<Value, String> {
        let mut url = reqwest::Url::parse(&format!("{}/v2{path}", self.api)).map_err(|e| e.to_string())?;
        url.query_pairs_mut().extend_pairs(query);
        match self.send(id, url, None).await? {
            (200, v) => Ok(v),
            (401 | 403, _) if path.starts_with("/artists/") => Err("TIDAL won't let hum see artists' pages.".into()),
            (401 | 403, _) if path.starts_with("/tracks") => Err(SHUT.into()),
            (401 | 403, _) if path.starts_with("/searchResults") => Err("TIDAL won't let hum look up songs. Check that search.read is switched on for your app, then connect again.".into()),
            (401 | 403, _) => Err("TIDAL won't show your library. Check that collection.read and playlists.read are switched on for your app, then connect again.".into()),
            (c, _) => Err(format!("TIDAL said no ({c}).")),
        }
    }

    /// Waits in line, for as long as TIDAL wants, and gives the moment to ask.
    async fn my_turn(&self) -> Instant {
        let _first = self.first.lock().await;
        loop {
            // It can be put off further while waiting.
            let next = self.pace.lock().unwrap().next();
            match next.filter(|t| *t > Instant::now()) {
                Some(t) => tokio::time::sleep_until(t).await,
                None => {
                    let now = Instant::now();
                    self.pace.lock().unwrap().last = Some(now);
                    return now;
                }
            }
        }
    }

    /// Asks something, or with a `body` changes something, and gives TIDAL's answer once there is one:
    /// being busy or having trouble isn't.
    async fn send(&self, id: &str, url: reqwest::Url, body: Option<&Value>) -> Result<(u16, Value), String> {
        // By this TIDAL knows a second try from a second wish.
        let key = uuid::Uuid::new_v4().to_string();
        let (mut renewed, mut tries, mut told, mut waited) = (false, 0u32, 0u32, 0u64);
        while tries < 6 && waited < PATIENCE {
            let token = self.access(id).await?;
            let sent = self.my_turn().await;
            let ask = match body {
                Some(b) => self.http.post(url.clone()).header("Content-Type", "application/vnd.api+json").header("Idempotency-Key", &key).body(b.to_string()),
                None => self.http.get(url.clone()),
            };
            // The next one may go out while this one is still being answered.
            let r = ask.bearer_auth(&token).header("Accept", "application/vnd.api+json").send().await;
            let r = r.map_err(|_| "Couldn't reach TIDAL. Check the internet connection.".to_string())?;
            if r.status().as_u16() == 429 {
                let said = r.headers().get("Retry-After").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok());
                let wait = said.unwrap_or(2u64.pow(told.min(7))).clamp(1, HOLD);
                (told, waited) = (told + 1, waited + wait);
                self.pace.lock().unwrap().refused(sent, Instant::now() + Duration::from_secs(wait));
                self.hold.send_replace(now_secs() + wait);
                continue;
            }
            if self.pace.lock().unwrap().answered(sent, self.apart) {
                self.hold.send_if_modified(|h| std::mem::take(h) > 0);
            }
            match r.status().as_u16() {
                401 if !renewed => {
                    renewed = true;
                    self.grant.lock().unwrap().access = None;
                }
                500..=599 => {
                    tokio::time::sleep(Duration::from_secs(2u64.pow(tries))).await;
                    tries += 1;
                }
                c => {
                    let b = r.bytes().await.map_err(|_| "TIDAL's answer broke off.".to_string())?;
                    return match serde_json::from_slice(&b) {
                        Ok(v) => Ok((c, v)),
                        // A change that worked needn't be explained, nor a no.
                        Err(_) if c != 200 || body.is_some() => Ok((c, Value::Null)),
                        Err(_) => Err("TIDAL gave an answer hum can't read.".into()),
                    };
                }
            }
        }
        Err("TIDAL is busy. hum will try again later.".into())
    }

    /// Somebody is waiting for what's read until this is dropped.
    fn wants(&self) -> Wants<'_> {
        self.wanted.fetch_add(1, Ordering::SeqCst);
        Wants(&self.wanted)
    }

    /// What nobody is waiting for lets what somebody is looking at go first.
    async fn give_way(&self) {
        while self.wanted.load(Ordering::SeqCst) > 0 {
            tokio::time::sleep(Duration::from_millis(500)).await;
        }
    }

    /// Goes through a list page by page, until it ends or `each` has had enough.
    async fn pages(&self, id: &str, path: &str, query: &[(&str, &str)], each: impl FnMut(&Value) -> bool) -> Result<(), String> {
        self.pages_of(id, path, query, false, each).await
    }
    async fn pages_of(&self, id: &str, path: &str, query: &[(&str, &str)], quiet: bool, mut each: impl FnMut(&Value) -> bool) -> Result<(), String> {
        let mut cursor: Option<String> = None;
        loop {
            let mut q = query.to_vec();
            if let Some(c) = &cursor {
                q.push(("page[cursor]", c));
            }
            if quiet {
                self.give_way().await;
            }
            let page = self.get(id, path, &q).await?;
            let next = next(&page);
            if !each(&page) || next.is_none() || next == cursor {
                return Ok(());
            }
            cursor = next;
        }
    }

    /// Newest first, with their artists and for songs also the albums they're on. Stops at the first page with nothing
    /// new in it, unless `full`. When it breaks off halfway, what was read still counts: those are
    /// the newest ones.
    async fn collection(&self, id: &str, kind: &str, known: Vec<One>, full: bool, step: impl Fn(usize)) -> (Vec<One>, Along, Result<(), String>) {
        let had: HashSet<(&str, u64)> = known.iter().map(|o| (o.id.as_str(), o.at)).collect();
        let (mut new, mut along) = (Vec::new(), Along::default());
        let (mut ended, mut r) = (true, Ok(()));
        // TIDAL may limit how much comes along with a page. The dates matter more than the
        // albums, and those more than the pictures.
        let wanted: &[&str] = if kind == "Tracks" {
            &["items.artists.profileArt,items.albums.artists,items.albums.coverArt", "items.artists,items.albums.artists", "items.artists"]
        } else {
            &["items.artists.profileArt,items.coverArt", "items.artists"]
        };
        for include in wanted {
            r = self
                .pages_of(id, &format!("/userCollection{kind}/me/relationships/items"), &[("include", include), ("sort", "-addedAt")], true, |p| {
                    let some = ones(p);
                    let nothing_new = !full && !some.is_empty() && some.iter().all(|o| had.contains(&(o.id.as_str(), o.at)));
                    if kind == "Tracks" {
                        along.homes.extend(albums_of(p));
                    }
                    along.people.extend(people_of(p));
                    new.extend(some);
                    step(new.len());
                    ended = !nothing_new;
                    ended
                })
                .await;
            if !new.is_empty() || !r.as_ref().is_err_and(|e| e == REFUSED) {
                break;
            }
        }
        if !ended || r.is_err() {
            let got: HashSet<String> = new.iter().map(|o: &One| o.id.clone()).collect();
            new.extend(known.into_iter().filter(|o| !got.contains(&o.id)));
        }
        (new, along, r)
    }

    /// Only what was saved since the last look, albums and songs: two questions, mostly. Says whether
    /// anything changed. Leaves it to `sync` when that still has to read everything.
    pub async fn glance(&self, id: &str, now: u64) -> Result<bool, String> {
        let had = |k: &Kept| [&k.albums, &k.tracks].map(|l| (l.len(), l.iter().map(|o| o.at).max()));
        let was = {
            let k = self.kept.lock().unwrap();
            if k.form != FORM {
                return Ok(false);
            }
            had(&k)
        };
        // If `sync` is at it, it may be past the very thing that was just saved. What it finds counts too.
        let _one = self.saved.lock().await;
        self.read_saved(id, now, false, |_, _| {}).await?;
        Ok(had(&self.kept.lock().unwrap()) != was)
    }

    /// The saved albums and songs, all of them or what's new. Gives the artists that came along.
    async fn read_saved(&self, id: &str, now: u64, full: bool, step: impl Fn(&str, usize)) -> Result<HashMap<String, Person>, String> {
        let mut people = HashMap::new();
        for (kind, name) in [("Albums", "albums"), ("Tracks", "songs")] {
            let known = {
                let k = self.kept.lock().unwrap();
                if kind == "Albums" { k.albums.clone() } else { k.tracks.clone() }
            };
            let (l, along, r) = self.collection(id, kind, known, full, |n| step(name, n)).await;
            if !self.on() {
                return r.and(Err(OFF.into()));
            }
            let mut k = self.kept.lock().unwrap();
            *if kind == "Albums" { &mut k.albums } else { &mut k.tracks } = l;
            if kind == "Tracks" {
                let on: HashSet<String> = k.tracks.iter().flat_map(|o| o.of.iter().cloned()).collect();
                k.homes.extend(along.homes);
                k.homes.retain(|id, _| on.contains(id));
            }
            k.people.extend(along.people.clone());
            people.extend(along.people);
            k.checked = now;
            store::write(&self.file, &*k);
            drop(k);
            r?;
        }
        Ok(people)
    }

    /// Brings the dates up to date. The first time takes minutes for a big library; after that only
    /// what's new is read, except once a week, to notice what was removed.
    pub async fn sync(&self, id: &str, now: u64, step: impl Fn(&str, usize)) -> Result<(), String> {
        self.expire(now);
        let _one = self.saved.lock().await;
        let full = {
            // What's been read of playlists stays, also when this has to begin again.
            let k = self.kept.lock().unwrap();
            k.form != FORM || now > k.full + WEEK
        };
        let people = self.read_saved(id, now, full, step).await?;
        let mut playlists: Vec<Playlist> = Vec::new();
        let saved: [(&str, &str); 2] = [("collectionView", "FLAT"), ("include", "items.coverArt")];
        let owned = [("filter[owners.id]", "me"), ("include", "coverArt")];
        for (path, query, plainer, own) in [("/userCollectionPlaylists/me/relationships/items", saved, [saved[0], ("include", "items")].to_vec(), false), ("/playlists", owned, vec![owned[0]], true)] {
            let mut add = |p: &Value| {
                for l in lists(p, own) {
                    if !playlists.iter().any(|x| x.id == l.id) {
                        playlists.push(l);
                    }
                }
                true
            };
            match self.pages_of(id, path, &query, true, &mut add).await {
                // Better without covers than without playlists.
                Err(e) if e == REFUSED => self.pages_of(id, path, &plainer, true, &mut add).await?,
                r => r?,
            }
        }
        if !self.on() {
            return Err(OFF.into());
        }
        let mut k = self.kept.lock().unwrap();
        k.lists.retain(|id, _| playlists.iter().any(|p| p.id == *id));
        (k.playlists, k.checked) = (playlists, now);
        if full {
            // Without those nothing is saved of any more.
            k.people = people;
        }
        self.sweep(&k);
        if full {
            k.full = now;
            k.form = FORM;
        }
        store::write(&self.file, &*k);
        Ok(())
    }

    // ---- TIDAL's mixes ----

    /// The mixes TIDAL has made for this listener: daily ones, things to discover, and new releases.
    pub async fn mixes(&self, id: &str) -> Result<Vec<Mix>, String> {
        if let Some((at, l)) = &self.mixes.lock().unwrap().all
            && at.elapsed() < HOUR
        {
            return Ok(l.clone());
        }
        let (mut out, mut failed) = (Vec::new(), None);
        for (path, kind) in [("userDailyMixes", "mix"), ("userDiscoveryMixes", "discovery"), ("userNewReleaseMixes", "new")] {
            let add = |p: &Value| {
                out.extend(mixes(p, kind));
                true
            };
            // Not everyone has all three.
            if let Err(e) = self.pages(id, &format!("/{path}/me/relationships/items"), &[("include", "items")], add).await {
                failed = Some(e);
            }
        }
        match failed {
            Some(e) if out.is_empty() => return Err(e),
            // Something was missing: show the rest, and ask again next time.
            Some(_) => return Ok(out),
            None => {}
        }
        if self.on() {
            self.mixes.lock().unwrap().all = Some((Instant::now(), out.clone()));
        }
        Ok(out)
    }

    /// The songs of one of those mixes, in TIDAL's order.
    pub async fn mix(&self, id: &str, mix: &str) -> Result<Vec<Song>, String> {
        let known = self.offers.lock().unwrap().values().any(|o| o.id == mix) || self.mixes.lock().unwrap().all.as_ref().is_some_and(|(_, l)| l.iter().any(|m| m.id == mix));
        if !known && !self.mixes(id).await?.iter().any(|m| m.id == mix) {
            return Err("TIDAL has made new mixes since. Open the list again.".into());
        }
        if let Some((at, l)) = self.mixes.lock().unwrap().songs.get(mix)
            && at.elapsed() < HOUR
        {
            return Ok(l.clone());
        }
        let mut out = Vec::new();
        self.pages(id, &format!("/playlists/{mix}/relationships/items"), &[("include", "items.artists")], |p| {
            out.extend(ones(p).into_iter().map(|o| Song { s: o.a.join(", "), t: o.t }));
            true
        })
        .await?;
        if self.on() {
            self.mixes.lock().unwrap().songs.insert(mix.into(), (Instant::now(), out.clone()));
        }
        Ok(out)
    }

    /// The id and cover of the playlist of TIDAL's own that Roon calls this, with about `n` songs in it.
    /// With `known`, only if that takes no asking.
    pub async fn offer(&self, id: &str, t: &str, n: u64, known: bool, now: u64) -> Result<Option<(String, Option<String>)>, String> {
        if !self.on() || !allows(&self.kept.lock().unwrap().scope, "search.read") {
            return Ok(None);
        }
        let told = |o: &Offer| (!o.id.is_empty()).then(|| (o.id.clone(), o.art.as_ref().map(|a| format!("tidal_offer_{}", a.0))));
        // What wasn't there may be soon; a cover stays the same for longer.
        if let Some(o) = self.offers.lock().unwrap().get(t).filter(|o| now < o.at + if o.id.is_empty() { DAY.as_secs() } else { WEEK }) {
            return Ok(told(o));
        }
        let near = self.beside.lock().unwrap().iter().find(|l| l.n == n && plain(&l.t) == plain(t)).cloned();
        if let Some(l) = near {
            return Ok(told(&self.keep_offer(t, Offer { id: l.id, art: l.art, at: now })));
        }
        if known {
            return Ok(None);
        }
        let _wants = self.wants();
        let mut page = self.get(id, "/searchResults", &[("filter[query]", t), ("include", "playlists.coverArt")]).await;
        if page.as_ref().is_err_and(|e| e == REFUSED) {
            page = self.get(id, "/searchResults", &[("filter[query]", t), ("include", "playlists")]).await;
        }
        let page = page?;
        // Found ones have no date, which `lists` wants.
        let hits: Vec<Value> = page["data"][0]["relationships"]["playlists"]["data"].as_array().into_iter().flatten().map(|d| json!({ "id": d["id"], "meta": { "addedAt": "2000-01-01T00:00:00Z" } })).collect();
        let hits = lists(&json!({ "data": hits, "included": page["included"] }), false);
        let o = named(&hits, t, n).map_or_else(Offer::default, |l| Offer { id: l.id.clone(), art: l.art.clone(), at: 0 });
        if !self.on() {
            return Ok(None);
        }
        // Looking for one of a series often brings the others along.
        {
            let mut l = self.beside.lock().unwrap();
            l.extend(hits.into_iter().filter(|l| !l.mine && l.art.is_some()));
            let over = l.len().saturating_sub(2000);
            l.drain(..over);
        }
        Ok(told(&self.keep_offer(t, Offer { at: now, ..o })))
    }

    fn keep_offer(&self, t: &str, o: Offer) -> Offer {
        let mut all = self.offers.lock().unwrap();
        if all.len() >= OFFERS {
            all.retain(|_, x| o.at < x.at + DAY.as_secs());
        }
        all.insert(t.into(), o.clone());
        store::write(&self.offers_file, &*all);
        o
    }

    // ---- An artist's page ----

    /// The artists called this who made something that's saved, by id.
    pub fn artists(&self, name: &str) -> Vec<String> {
        let (k, name) = (self.kept.lock().unwrap(), plain(name));
        let mut l: Vec<String> = k.people.iter().filter(|(_, p)| plain(&p.n) == name).map(|(id, _)| id.clone()).collect();
        l.sort();
        l
    }

    /// An artist's songs, the most popular first. TIDAL doesn't say in which order it gives them. If
    /// it's by popularity, a page or two will do; if not, more are read, to put them in that order.
    pub async fn top(&self, id: &str, artist: &str) -> Result<Vec<Hit>, String> {
        if let Some((at, l)) = self.stars.lock().unwrap().songs.get(artist)
            && at.elapsed() < DAY
        {
            return Ok(l.clone());
        }
        let _wants = self.wants();
        let path = format!("/artists/{artist}/relationships/tracks");
        let read = async |include: &str| {
            let (mut out, mut art, mut n) = (Vec::new(), Vec::new(), 0);
            let ask = [("collapseBy", "FINGERPRINT"), ("include", include)];
            self.pages(id, &path, &ask, |p| {
                out.extend(hits(p, &mut art));
                n += 1;
                n < if out.is_sorted_by(|a: &Hit, b: &Hit| a.pop >= b.pop) { 2 } else { SONG_PAGES }
            })
            .await
            .map(|()| (out, art))
        };
        // Without the albums and pictures, if it won't say those along with the songs.
        let (mut l, art) = match read("tracks.artists,tracks.albums.coverArt").await {
            Err(e) if e == REFUSED => read("tracks").await?,
            r => r?,
        };
        l.sort_by(|a, b| b.pop.total_cmp(&a.pop));
        // One song can be on a single, an album and its longer edition.
        let mut seen = HashSet::new();
        l.retain(|x| seen.insert(base(&x.t)));
        self.remember(art, |s| drop(s.songs.insert(artist.into(), (Instant::now(), l.clone()))))?;
        Ok(l)
    }

    /// Their albums and singles, the most popular first, and who else is played by the same people.
    pub async fn works(&self, id: &str, artist: &str) -> Result<Works, String> {
        if let Some((at, w)) = self.stars.lock().unwrap().works.get(artist)
            && at.elapsed() < DAY
        {
            return Ok(w.clone());
        }
        let _wants = self.wants();
        let (mut albums, mut art) = (Vec::new(), Vec::new());
        for include in ["albums.artists,albums.coverArt", "albums"] {
            let (mut n, path) = (0, format!("/artists/{artist}/relationships/albums"));
            let r = self
                .pages(id, &path, &[("include", include)], |p| {
                    albums.extend(hits(p, &mut art));
                    n += 1;
                    n < ALBUM_PAGES
                })
                .await;
            match r {
                Err(e) if e == REFUSED && include != "albums" => {}
                r => {
                    r?;
                    break;
                }
            }
        }
        albums.sort_by(|a, b| b.pop.total_cmp(&a.pop));
        let mut seen = HashSet::new();
        albums.retain(|x| seen.insert((base(&x.t), x.kind == "SINGLE")));
        // It's an extra, so nothing is lost without it.
        let mut like = Vec::new();
        for include in ["similarArtists.profileArt", "similarArtists"] {
            let path = format!("/artists/{artist}/relationships/similarArtists");
            let r = self
                .pages(id, &path, &[("include", include)], |p| {
                    like = faces(p, &mut art);
                    false
                })
                .await;
            if !r.is_err_and(|e| e == REFUSED) {
                break;
            }
        }
        let w = Works { albums, like };
        self.remember(art, |s| drop(s.works.insert(artist.into(), (Instant::now(), w.clone()))))?;
        Ok(w)
    }

    /// Keeps what was read for an artist's page, unless hum was disconnected in the meantime.
    fn remember(&self, art: Vec<Art>, keep: impl FnOnce(&mut Stars)) -> Result<(), String> {
        let mut s = self.stars.lock().unwrap();
        if !self.on() {
            return Err(OFF.into());
        }
        if s.songs.len().max(s.works.len()) >= STARS {
            *s = Stars::default();
        }
        s.art.extend(art.into_iter().map(|a| (a.0.clone(), a)));
        keep(&mut s);
        Ok(())
    }

    // ---- Matching to Roon ----

    /// When each of these was added, for those TIDAL knows.
    pub fn dates(&self, kind: &str, items: &[(&str, Option<&str>)]) -> Vec<Option<u64>> {
        let k = self.kept.lock().unwrap();
        match kind {
            "albums" => dates(&k.all_albums(), items),
            "tracks" => dates(&k.tracks, items),
            "playlists" => items.iter().map(|(t, s)| find(&k.playlists, t, *s).map(|p| p.at)).collect(),
            _ => vec![None; items.len()],
        }
    }

    /// What was saved in the last days and isn't among these, all that Roon has: the newest first.
    pub fn coming(&self, kind: &str, items: &[(&str, Option<&str>)], now: u64) -> Vec<Coming> {
        let k = self.kept.lock().unwrap();
        let ones = if kind == "albums" { &k.albums } else { &k.tracks };
        let art = |o: &One| o.art.as_ref().map(|a| format!("tidal_album_{}", a.0));
        let show = |o: &One| {
            let home = o.of.iter().find_map(|id| k.homes.get(id).or_else(|| k.albums.iter().find(|a| a.id == *id)));
            let best = Some(o.q.join(" ")).filter(|q| !q.is_empty());
            Coming { t: o.t.clone(), s: o.a.join(", "), al: home.map(|h| h.t.clone()), k: art(o).or_else(|| art(home?)), best, out: home.map_or(o.out, |h| h.out), at: o.at }
        };
        missing(ones, items, now.saturating_sub(ON_ITS_WAY)).into_iter().map(show).collect()
    }

    /// The day each album came out, or the album each saved song is on: of several, the earliest.
    pub fn released(&self, kind: &str, items: &[(&str, Option<&str>)]) -> Vec<u32> {
        let k = self.kept.lock().unwrap();
        let of = |ones: &[One], items: &[_]| -> Vec<u32> { matched(ones, items).into_iter().map(|n| n.map_or(0, |n| ones[n].out)).collect() };
        if kind == "albums" {
            return of(&k.all_albums(), items);
        }
        let saved: HashMap<&str, u32> = k.albums.iter().filter(|o| o.out > 0).map(|o| (o.id.as_str(), o.out)).collect();
        let day = |o: &One| o.of.iter().filter_map(|id| saved.get(id.as_str()).copied()).chain(Some(k.day(o)).filter(|d| *d > 0)).min().unwrap_or(0);
        let mut ones: Vec<One> = k.tracks.iter().map(|o| One { out: day(o), ..o.clone() }).collect();
        let mut out = of(&ones, items);
        // A song can be there more than once, and only one of them with a day.
        ones.extend(k.others());
        ones.retain(|o| o.out > 0);
        let left: Vec<usize> = (0..items.len()).filter(|i| out[*i] == 0).collect();
        let ask: Vec<_> = left.iter().map(|i| items[*i]).collect();
        for (i, d) in left.into_iter().zip(of(&ones, &ask)) {
            out[i] = d;
        }
        out
    }

    /// Asks TIDAL for the day these songs came out, which are all that's still without one: many at a time,
    /// and each of them once. Nobody waits for it. Says whether it found any.
    pub async fn read_days(&self, id: &str, items: &[(&str, Option<&str>)], now: u64) -> Result<bool, String> {
        let todo: Vec<String> = {
            let k = self.kept.lock().unwrap();
            let ones: Vec<One> = k.tracks.iter().cloned().chain(k.others()).collect();
            let found = matched(&ones, items);
            let mut had = HashSet::new();
            let ids: Vec<String> = found.iter().flatten().map(|n| ones[*n].id.clone()).filter(|id| had.insert(id.clone())).collect();
            *self.undated.lock().unwrap() = json!({ "songs": items.len(), "unknown": found.iter().filter(|n| n.is_none()).count() });
            ids.into_iter().filter(|id| k.days.get(id).is_none_or(|(d, at)| *d == 0 && now > at + ASK_AGAIN)).collect()
        };
        if todo.is_empty() {
            return Ok(false);
        }
        let (mut found, mut again, mut by_one) = (0, HashMap::<String, Vec<String>>::new(), false);
        let mut r = Ok(());
        for some in todo.chunks(AT_ONCE) {
            let query: Vec<_> = some.iter().map(|id| ("filter[id]", id.as_str())).chain([("include", "albums.artists")]).collect();
            self.give_way().await;
            match self.get(id, "/tracks", &query).await {
                Ok(page) => {
                    found += self.learn(some, &page, now);
                    for (song, code) in codes(&page).into_iter().filter(|(song, _)| self.kept.lock().unwrap().days.get(song).is_some_and(|d| d.0 == 0)) {
                        again.entry(code).or_default().push(song);
                    }
                }
                Err(e) if e == SHUT || e.starts_with("TIDAL said no (4") => {
                    by_one = true;
                    break;
                }
                Err(e) => {
                    r = Err(e);
                    break;
                }
            }
        }
        if by_one {
            for song in todo.iter().take(ONE_BY_ONE) {
                self.give_way().await;
                match self.get(id, &format!("/tracks/{song}"), &[("include", "albums.artists")]).await {
                    Ok(page) => found += self.learn(std::slice::from_ref(song), &page, now),
                    // One that's gone needn't be asked for every time.
                    Err(e) if e.starts_with("TIDAL said no (4") => found += self.learn(std::slice::from_ref(song), &Value::Null, now),
                    Err(e) => {
                        r = Err(e);
                        break;
                    }
                }
                tokio::time::sleep(self.apart * 2).await;
            }
        }
        // The same recording mostly is on TIDAL again, where the one that was saved has no album any more.
        let left: Vec<&String> = again.keys().collect();
        for some in left.chunks(AT_ONCE).take_while(|_| r.is_ok()) {
            let query: Vec<_> = some.iter().map(|c| ("filter[isrc]", c.as_str())).chain([("include", "albums.artists")]).collect();
            self.give_way().await;
            let Ok(page) = self.get(id, "/tracks", &query).await else { break };
            let (days, mut k) = (days_of(&page), self.kept.lock().unwrap());
            for (song, code) in codes(&page) {
                let Some(day) = days.get(&song).filter(|d| **d > 0) else { continue };
                for mine in again.get(&code).into_iter().flatten() {
                    let had = k.days.insert(mine.clone(), (*day, now));
                    found += had.is_none_or(|d| d.0 == 0) as usize;
                }
            }
        }
        if !self.on() {
            return Err(OFF.into());
        }
        let mut u = self.undated.lock().unwrap();
        (u["asked"], u["found"], u["by_one"]) = (json!(todo.len()), json!(found), json!(by_one));
        drop(u);
        store::write(&self.file, &*self.kept.lock().unwrap());
        r.map(|_| found > 0)
    }

    /// Keeps the day of each of these songs, as far as the page has it, and says how many it had. An album
    /// that should have come along with the saved songs is kept as well.
    fn learn(&self, asked: &[String], page: &Value, now: u64) -> usize {
        let days = days_of(page);
        let mut k = self.kept.lock().unwrap();
        let on: HashSet<String> = k.tracks.iter().filter(|o| asked.contains(&o.id)).flat_map(|o| o.of.iter().cloned()).collect();
        for (id, album) in albums_of(page).into_iter().filter(|(id, _)| on.contains(id)) {
            k.homes.entry(id).or_insert(album);
        }
        for song in asked {
            k.days.insert(song.clone(), (days.get(song).copied().unwrap_or(0), now));
        }
        asked.iter().filter(|s| days.get(*s).is_some_and(|d| *d > 0)).count()
    }

    /// How many seconds each of these albums takes, or 0.
    pub fn lengths(&self, items: &[(&str, Option<&str>)]) -> Vec<u32> {
        let ones = self.kept.lock().unwrap().all_albums();
        matched(&ones, items).into_iter().map(|n| n.map_or(0, |n| ones[n].len)).collect()
    }

    /// When each of these playlists was last edited, for those TIDAL knows.
    pub fn edited(&self, items: &[(&str, Option<&str>)]) -> Vec<Option<u64>> {
        let k = self.kept.lock().unwrap();
        items.iter().map(|(t, s)| find(&k.playlists, t, *s).and_then(|p| seconds(&p.changed))).collect()
    }

    pub fn has_playlist(&self, t: &str, s: Option<&str>) -> bool {
        find(&self.kept.lock().unwrap().playlists, t, s).is_some()
    }

    /// When each song of a playlist was added to it and the best it comes in, from what's been read
    /// so far, and how far that is. Until all of it is, `about` has when the others were saved in the
    /// library, which is quick and often close.
    pub fn inside(&self, t: &str, s: Option<&str>, items: &[(&str, Option<&str>)]) -> Option<Inside> {
        let (ones, far, about) = {
            let k = self.kept.lock().unwrap();
            let l = find(&k.playlists, t, s)?;
            // Oldest first, as in most playlists: a song that's in it twice gets the right date each time.
            (k.lists.get(&l.id).map(|x| x.known().iter().rev().cloned().collect::<Vec<_>>()).unwrap_or_default(), far(&k, l), if far(&k, l).whole { vec![] } else { dates(&k.tracks, items) })
        };
        let n = matched(&ones, items);
        let dates = n.iter().map(|n| n.map(|n| ones[n].at).filter(|d| *d > 0)).collect();
        let best = n.iter().map(|n| n.map(|n| ones[n].q.join(" ")).filter(|q| !q.is_empty())).collect();
        Some(Inside { dates, about, best, out: self.released("tracks", items), far })
    }

    /// Reads all of a playlist someone is looking at. `step` hears about each page.
    pub async fn read_list(&self, id: &str, t: &str, s: Option<&str>, now: u64, step: impl Fn(Far)) -> Result<Far, String> {
        let list = find(&self.kept.lock().unwrap().playlists, t, s).map(|l| l.id.clone()).ok_or("TIDAL has no playlist with this name.")?;
        *self.latest.lock().unwrap() = list.clone();
        let _wants = self.wants();
        self.songs_of(id, &list, now, step, || *self.latest.lock().unwrap() == list).await
    }

    /// Reads what's new in every playlist, slowly, and only while nobody is waiting for one.
    pub async fn read_lists(&self, id: &str, now: u64) -> Result<(), String> {
        let mut all: Vec<(String, String)> = self.kept.lock().unwrap().playlists.iter().map(|l| (l.changed.clone(), l.id.clone())).collect();
        all.sort_by(|a, b| b.cmp(a));
        for (_, list) in all {
            if let Some(s) = self.kept.lock().unwrap().lists.get_mut(&list)
                && s.loose
                && now > s.read + WEEK
            {
                *s = Songs::default();
            }
            loop {
                self.give_way().await;
                if self.songs_of(id, &list, now, |_| {}, || self.wanted.load(Ordering::SeqCst) == 0).await?.whole {
                    break;
                }
                tokio::time::sleep(Duration::from_secs(1)).await;
            }
        }
        Ok(())
    }

    /// Reads which songs the saved albums have, each album once, and slowly: nobody waits for it.
    /// Says whether there was anything to read.
    pub async fn read_albums(&self, id: &str) -> Result<bool, String> {
        let todo: Vec<String> = {
            let mut k = self.kept.lock().unwrap();
            let saved: HashSet<String> = k.albums.iter().map(|o| o.id.clone()).collect();
            k.inside.retain(|id, _| saved.contains(id));
            k.albums.iter().map(|o| o.id.clone()).filter(|id| !k.inside.contains_key(id)).collect()
        };
        let mut r = Ok(());
        for (n, album) in todo.iter().enumerate() {
            let mut l = Vec::new();
            r = self
                .pages_of(id, &format!("/albums/{album}/relationships/items"), &[("include", "items.artists")], true, |p| {
                    l.extend(ones(p));
                    true
                })
                .await;
            // One that's gone from TIDAL needn't be asked for every time, nor hold up the others.
            if r.as_ref().is_err_and(|e| e.starts_with("TIDAL said no (4")) {
                r = Ok(());
            }
            if r.is_err() || !self.on() {
                break;
            }
            {
                let mut k = self.kept.lock().unwrap();
                k.inside.insert(album.clone(), l);
                if n % 25 == 24 {
                    store::write(&self.file, &*k);
                }
            }
            tokio::time::sleep(self.apart * 2).await;
        }
        if !todo.is_empty() && self.on() {
            store::write(&self.file, &*self.kept.lock().unwrap());
        }
        r.map(|_| !todo.is_empty())
    }

    /// Brings the songs of a playlist up to date, newest first, for as long as `go_on` says. Every
    /// page is kept as it comes, so the next reading goes on where this one stopped.
    async fn songs_of(&self, id: &str, list: &str, now: u64, step: impl Fn(Far), go_on: impl Fn() -> bool) -> Result<Far, String> {
        let _one = self.reading.lock().await;
        let path = format!("/playlists/{list}/relationships/items");
        let (mut pages, mut unsaved, mut again) = (0, 0, false);
        let r = loop {
            let (l, had, cursor, began) = {
                let k = self.kept.lock().unwrap();
                let Some(l) = k.playlists.iter().find(|l| l.id == list).cloned() else { return Ok(Far { done: 0, total: 0, whole: true }) };
                let far = far(&k, &l);
                if far.whole || !go_on() {
                    break Ok(far);
                }
                let s = k.lists.get(list);
                let had: Option<HashSet<(String, u64)>> = s.filter(|s| s.read > 0).map(|s| s.all.iter().map(|o| (o.id.clone(), o.at)).collect());
                (l, had, s.and_then(|s| s.cursor.clone()), s.map(|s| s.began.clone()).unwrap_or_default())
            };
            if let Some(known) = had {
                let is_new = |o: &One| !known.contains(&(o.id.clone(), o.at));
                let (mut new, mut stopped) = (Vec::new(), false);
                let r = self
                    .pages(id, &path, &[("include", "items.artists"), ("sort", "-addedAt")], |p| {
                        let some = ones(p);
                        let more = some.is_empty() || some.iter().any(is_new);
                        new.extend(some.into_iter().filter(is_new));
                        stopped = more && !go_on();
                        more && !stopped
                    })
                    .await;
                // Without the page where the known ones begin, there could be a gap.
                if stopped {
                    continue;
                }
                if r.is_ok()
                    && self.on()
                    && let Some(s) = self.kept.lock().unwrap().lists.get_mut(list)
                {
                    pages += 1;
                    s.add(new, &l);
                }
                match r {
                    Ok(()) if self.on() => continue,
                    Ok(()) => break Err(OFF.into()),
                    Err(e) => break Err(e),
                }
            }
            let mut q = vec![("include", "items.artists"), ("sort", "-addedAt")];
            if let Some(c) = &cursor {
                q.push(("page[cursor]", c));
            }
            let ask = self.get(id, &path, &q);
            tokio::pin!(ask);
            // A long wait is no time to have something that isn't saved: hum may be closed.
            let got = tokio::select! {
                biased;
                r = &mut ask => r,
                _ = tokio::time::sleep(Duration::from_secs(2)), if unsaved > 0 => {
                    unsaved = 0;
                    store::write(&self.file, &*self.kept.lock().unwrap());
                    ask.await
                }
            };
            let page = match got {
                Ok(p) => p,
                // The place it stopped at isn't good for ever.
                Err(e) if e == REFUSED && cursor.is_some() && !again => {
                    again = true;
                    if let Some(s) = self.kept.lock().unwrap().lists.get_mut(list) {
                        (s.cursor, s.part) = (None, vec![]);
                    }
                    continue;
                }
                Err(e) => break Err(e),
            };
            if !self.on() {
                break Err(OFF.into());
            }
            (pages, unsaved) = (pages + 1, unsaved + 1);
            let next = next(&page).filter(|n| Some(n) != cursor.as_ref());
            let far = {
                let mut k = self.kept.lock().unwrap();
                let s = k.lists.entry(list.into()).or_default();
                if cursor.is_none() {
                    (s.part, s.began) = (vec![], l.changed.clone());
                }
                s.part.extend(ones(&page));
                s.cursor = next;
                if s.cursor.is_none() {
                    // Edited halfway, it's still the old one until what's new is read too.
                    s.changed = if cursor.is_none() { l.changed.clone() } else { began };
                    (s.all, s.n, s.read) = (std::mem::take(&mut s.part), l.n, now);
                }
                // Not after every page: with everything in it, the file is some megabytes.
                if unsaved >= 25 {
                    unsaved = 0;
                    store::write(&self.file, &*k);
                }
                far(&k, &l)
            };
            step(far);
        };
        if pages > 0 && self.on() {
            store::write(&self.file, &*self.kept.lock().unwrap());
        }
        r
    }

    // ---- Pictures ----

    /// The name of a playlist's cover, to ask `cover` for it by.
    pub fn covers(&self, items: &[(&str, Option<&str>)]) -> Vec<Option<String>> {
        let k = self.kept.lock().unwrap();
        items.iter().map(|(t, s)| find(&k.playlists, t, *s).and_then(cover_key)).collect()
    }

    /// Which of these playlists were made by a person, rather than by TIDAL.
    pub fn homemade(&self, items: &[(&str, Option<&str>)]) -> Vec<bool> {
        let k = self.kept.lock().unwrap();
        items.iter().map(|(t, s)| find(&k.playlists, t, *s).is_some_and(|l| l.mine)).collect()
    }

    /// The names of these albums' covers.
    pub fn album_covers(&self, items: &[(&str, Option<&str>)]) -> Vec<Option<String>> {
        let all = self.kept.lock().unwrap().all_albums();
        matched(&all, items).into_iter().map(|n| all[n?].art.as_ref().map(|a| format!("tidal_album_{}", a.0))).collect()
    }

    /// The names of these artists' pictures. They're artists of something that's saved, so it's them;
    /// but where two of those share a name, there's no telling which one is meant.
    pub fn faces(&self, wanted: &[&str]) -> Vec<Option<String>> {
        let k = self.kept.lock().unwrap();
        let mut by: HashMap<String, Vec<&Person>> = HashMap::new();
        for p in k.people.values() {
            by.entry(plain(&p.n)).or_default().push(p);
        }
        let one = |n: &&str| match by.get(&plain(n))?.as_slice() {
            [p] => p.art.as_ref().map(|a| format!("tidal_artist_{}", a.0)),
            _ => None,
        };
        wanted.iter().map(one).collect()
    }

    /// A picture in the size that fits best, kept on disk for as long as TIDAL uses it.
    pub async fn cover(&self, key: &str, size: u32) -> Option<(Vec<u8>, String)> {
        let (width, url) = {
            let k = self.kept.lock().unwrap();
            let id = key.rsplit_once('_')?.1;
            let s = self.stars.lock().unwrap();
            let (_, sizes) = k.pictures().find(|a| a.0 == id).or_else(|| s.art.get(id)).cloned().or_else(|| self.offers.lock().unwrap().values().filter_map(|o| o.art.as_ref()).find(|a| a.0 == id).cloned())?;
            sizes.iter().filter(|s| s.0 >= size).min_by_key(|s| s.0).or(sizes.iter().max_by_key(|s| s.0))?.clone()
        };
        // Only the id, which is known by now: the rest of the key is anyone's.
        let key = key.rsplit_once('_')?.1;
        let file = self.covers.join(format!("{key}_{width}"));
        if let Ok(b) = tokio::fs::read(&file).await
            && let t = art::kind(&b)
            && t.starts_with("image/")
        {
            return Some((b, t));
        }
        let _slot = self.few.acquire().await.ok()?;
        // The pictures are open to all, so the sign-in stays out of it.
        let r = self.http.get(url).send().await.ok().filter(|r| r.status().is_success())?;
        let b = r.bytes().await.ok()?.to_vec();
        let t = art::kind(&b);
        if !t.starts_with("image/") {
            return None;
        }
        if self.on() && tokio::fs::create_dir_all(&self.covers).await.is_ok() {
            let part = self.covers.join(format!("{key}_{width}.{}", uuid::Uuid::new_v4()));
            if tokio::fs::write(&part, &b).await.is_ok() {
                let _ = tokio::fs::rename(&part, &file).await;
            }
        }
        Some((b, t))
    }

    /// Drops pictures nothing has any more.
    fn sweep(&self, k: &Kept) {
        let s = self.stars.lock().unwrap();
        let o = self.offers.lock().unwrap();
        let now: HashSet<&str> = k.pictures().chain(s.art.values()).chain(o.values().filter_map(|o| o.art.as_ref())).map(|a| a.0.as_str()).collect();
        for f in std::fs::read_dir(&self.covers).into_iter().flatten().flatten() {
            if !f.file_name().to_string_lossy().rsplit_once('_').is_some_and(|(key, _)| now.contains(key)) {
                let _ = std::fs::remove_file(f.path());
            }
        }
    }

    /// The best each song of an album comes in on TIDAL, in its own words, such as
    /// "HIRES_LOSSLESS DOLBY_ATMOS". Of an album that's there more than once, the best one counts.
    pub async fn best(&self, id: &str, t: &str, s: Option<&str>, items: &[(&str, Option<&str>)]) -> Result<Vec<Option<String>>, String> {
        let found = {
            let k = self.kept.lock().unwrap();
            let (t, by) = (base(t), names(s.unwrap_or("")));
            let all = k.all_albums();
            let same = all.iter().filter(|o| base(&o.t) == t && o.a.iter().any(|a| by.contains(&plain(a))));
            same.max_by_key(|o| o.q.iter().any(|q| q.starts_with("HI"))).map(|o| o.id.clone())
        };
        let Some(album) = found else { return Ok(vec![None; items.len()]) };
        let known = self.songs.lock().unwrap().get(&album).cloned();
        let songs = match known {
            Some(l) => l,
            None => {
                let mut l = Vec::new();
                self.pages(id, &format!("/albums/{album}/relationships/items"), &[("include", "items.artists")], |p| {
                    l.extend(ones(p));
                    true
                })
                .await?;
                if !self.on() {
                    return Err(OFF.into());
                }
                let mut all = self.songs.lock().unwrap();
                if all.len() > 300 {
                    all.clear();
                }
                all.insert(album, l.clone());
                l
            }
        };
        Ok(best(&songs, items))
    }

    /// The same for the lists of the library.
    pub fn best_of(&self, kind: &str, items: &[(&str, Option<&str>)]) -> Vec<Option<String>> {
        let k = self.kept.lock().unwrap();
        if kind == "albums" { best(&k.all_albums(), items) } else { best(&k.tracks, items) }
    }

    /// Who's on each of these songs. TIDAL names only the artists, where Roon's line has the writers and
    /// producers in it too. From what was read already; nothing for a song that isn't in there.
    pub fn artists_of(&self, items: &[(&str, Option<&str>)]) -> Vec<Vec<String>> {
        let k = self.kept.lock().unwrap();
        let mut out = vec![vec![]; items.len()];
        let mut fill = |ones: &[One]| {
            let left: Vec<usize> = (0..items.len()).filter(|i| out[*i].is_empty()).collect();
            let ask: Vec<_> = left.iter().map(|i| items[*i]).collect();
            for (i, n) in left.into_iter().zip(matched(ones, &ask)) {
                if let Some(n) = n {
                    out[i] = ones[n].a.clone();
                }
            }
        };
        fill(&k.tracks);
        fill(&k.inside.values().flatten().cloned().collect::<Vec<_>>());
        fill(&k.lists.values().flat_map(|l| l.known()).cloned().collect::<Vec<_>>());
        out
    }

    /// The same for songs from anywhere, each with its artists and the album it's on, if known: from
    /// whatever was read already. A song that isn't saved by itself has what its album has.
    pub fn best_songs(&self, items: &[(&str, Option<&str>, Option<&str>)]) -> Vec<Option<String>> {
        let (k, read) = (self.kept.lock().unwrap(), self.songs.lock().unwrap());
        let mut out = vec![None; items.len()];
        let mut fill = |ones: &[One], by_album: bool| {
            let left: Vec<_> = (0..items.len()).filter(|i| out[*i].is_none() && (!by_album || items[*i].2.is_some())).collect();
            if left.is_empty() {
                return;
            }
            let ask: Vec<_> = left.iter().map(|i| (if by_album { items[*i].2.unwrap() } else { items[*i].0 }, items[*i].1)).collect();
            for (i, q) in left.into_iter().zip(best(ones, &ask)) {
                out[i] = q;
            }
        };
        fill(&k.tracks, false);
        fill(&k.all_albums(), true);
        k.lists.values().for_each(|l| fill(l.known(), false));
        read.values().for_each(|l| fill(l, false));
        out
    }
}

/// The one of these playlists that's called `t`: with as many songs, or else the only one that isn't a listener's.
fn named<'a>(l: &'a [Playlist], t: &str, n: u64) -> Option<&'a Playlist> {
    let same: Vec<&Playlist> = l.iter().filter(|l| plain(&l.t) == plain(t)).collect();
    let fits = same.iter().find(|l| l.n == n && !l.mine).or_else(|| same.iter().find(|l| l.n == n));
    let mut theirs = same.iter().filter(|l| !l.mine);
    fits.or_else(|| theirs.next().filter(|_| theirs.next().is_none())).copied()
}

/// Whether a sign-in for `scope` covers all of `wanted`.
fn allows(scope: &str, wanted: &str) -> bool {
    wanted.split(' ').all(|w| scope.split(' ').any(|s| s == w))
}

enum Refused {
    /// The sign-in itself is no good.
    No,
    Later(String),
}

/// The browser coming back from TIDAL. Anything else that knocks is turned away.
async fn answer(l: &TcpListener, state: &str, pages: &mut VecDeque<(String, String)>) -> Result<String, String> {
    loop {
        let Ok((mut s, _)) = l.accept().await else { continue };
        let Ok(Some(path)) = tokio::time::timeout(Duration::from_secs(3), request(&mut s)).await else { continue };
        let url = reqwest::Url::parse(&format!("http://127.0.0.1{path}")).ok().filter(|u| u.path() == "/tidal");
        let of = |k: &str| url.as_ref().and_then(|u| u.query_pairs().find(|p| p.0 == k).map(|p| p.1.into_owned()));
        if of("state").as_deref() != Some(state) {
            say(&mut s, "404 Not Found", "There's nothing here.").await;
            continue;
        }
        if let Some(code) = of("code") {
            say(&mut s, "200 OK", "TIDAL is connected. You can close this page and go back to hum.").await;
            return Ok(code);
        }
        if of("error").as_deref() != Some("access_denied")
            && pages.len() > 1
        {
            pages.pop_front();
            let url = &pages[0].1;
            let _ = s.write_all(format!("HTTP/1.1 302 Found\r\nLocation: {url}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").as_bytes()).await;
            let _ = s.shutdown().await;
            continue;
        }
        say(&mut s, "200 OK", "TIDAL wasn't connected. You can close this page and go back to hum.").await;
        return Err(match of("error").as_deref() {
            Some("access_denied") => "TIDAL wasn't connected, because the sign-in was turned down.".into(),
            _ => "TIDAL didn't allow the sign-in. Check the Client ID, and that the redirect address and the scopes are saved in your app.".into(),
        });
    }
}

async fn request(s: &mut TcpStream) -> Option<String> {
    let mut b = Vec::new();
    while !b.windows(2).any(|w| w == b"\r\n") {
        let mut part = [0; 2048];
        let n = s.read(&mut part).await.ok()?;
        if n == 0 || b.len() > 16_000 {
            return None;
        }
        b.extend_from_slice(&part[..n]);
    }
    let line = String::from_utf8_lossy(&b);
    line.strip_prefix("GET ")?.split(' ').next().map(str::to_string)
}

async fn say(s: &mut TcpStream, code: &str, text: &str) {
    let page = format!("<!doctype html><meta charset=utf-8><title>hum</title><body style=\"background:#14161b;color:#f2c48d;font:600 20px system-ui;display:grid;place-items:center;height:95vh\"><p>{text}</p>");
    let head = format!("HTTP/1.1 {code}\r\nContent-Type: text/html\r\nContent-Length: {}\r\nReferrer-Policy: no-referrer\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n", page.len());
    let _ = s.write_all(format!("{head}{page}").as_bytes()).await;
    let _ = s.shutdown().await;
}

/// The cursor of the page after this one.
fn next(page: &Value) -> Option<String> {
    let l = &page["links"];
    if let Some(c) = l["meta"]["nextCursor"].as_str() {
        return Some(c.into());
    }
    let u = reqwest::Url::parse("http://x").ok()?.join(l["next"].as_str()?).ok()?;
    u.query_pairs().find(|p| p.0 == "page[cursor]").map(|p| p.1.into_owned())
}

type About<'a> = HashMap<(&'a str, &'a str), &'a Value>;
/// What came along with a page, by type and id.
fn about(page: &Value) -> About<'_> {
    page["included"].as_array().into_iter().flatten().filter_map(|x| Some(((x["type"].as_str()?, x["id"].as_str()?), x))).collect()
}
fn one(about: &About, x: &Value, at: u64) -> Option<One> {
    let t = x["attributes"]["title"].as_str()?;
    let t = match x["attributes"]["version"].as_str().filter(|v| !v.is_empty() && !plain(t).contains(&plain(v))) {
        Some(v) => format!("{t} ({v})"),
        None => t.to_string(),
    };
    let ids = |of: &str| x["relationships"][of]["data"].as_array().into_iter().flatten().filter_map(|a| a["id"].as_str()).collect::<Vec<_>>();
    let a = ids("artists").into_iter().filter_map(|a| about.get(&("artists", a))?["attributes"]["name"].as_str().map(str::to_string)).collect();
    let q = x["attributes"]["mediaTags"].as_array().into_iter().flatten().filter_map(|q| q.as_str().map(str::to_string)).collect();
    // To be replaced by its `usageRules` one day; once it's gone nothing is said, and nothing marked.
    let on = x["attributes"]["availability"].as_array().map(|l| l.iter().any(|u| u == "STREAM"));
    Some(One { on, id: x["id"].as_str()?.into(), t, a, at, q, of: ids("albums").into_iter().map(str::to_string).collect(), art: cover_of(about, x, "coverArt"), out: x["attributes"]["releaseDate"].as_str().map_or(0, day_out), len: if x["type"] == "albums" { x["attributes"]["duration"].as_str().map_or(0, lasts) } else { 0 } })
}

/// "PT1H14M23S" in seconds, or 0.
fn lasts(s: &str) -> u32 {
    let (mut all, mut n) = (0u32, 0u32);
    for c in s.trim_start_matches("PT").chars() {
        let by = match c {
            '0'..='9' => {
                n = n.saturating_mul(10).saturating_add(c as u32 - '0' as u32);
                continue;
            }
            'H' => 3600,
            'M' => 60,
            'S' => 1,
            // Parts of a second.
            '.' => 1,
            _ => return 0,
        };
        all = all.saturating_add(n.saturating_mul(by));
        n = 0;
        if c == '.' {
            break;
        }
    }
    all
}

/// "2024-05-31" as 20240531. Some only have a year.
fn day_out(s: &str) -> u32 {
    let n = |a: usize, b: usize| s.get(a..b).and_then(|x| x.parse::<u32>().ok()).unwrap_or(0);
    let y = n(0, 4);
    if y < 1000 { 0 } else { y * 10_000 + n(5, 7) * 100 + n(8, 10) }
}

/// The albums or songs of a page, in its order, with 0 for no date. What TIDAL no longer has comes without a name, and is left out.
fn ones(page: &Value) -> Vec<One> {
    let about = about(page);
    let of = |d: &Value| {
        let x = about.get(&(d["type"].as_str().filter(|k| *k != "videos")?, d["id"].as_str()?))?;
        one(&about, x, d["meta"]["addedAt"].as_str().and_then(seconds).unwrap_or(0))
    };
    page["data"].as_array().into_iter().flatten().filter_map(of).collect()
}

/// The artists that came along with a page, by id.
fn people_of(page: &Value) -> HashMap<String, Person> {
    let about = about(page);
    let one = |x: &Value| Some(Person { n: x["attributes"]["name"].as_str()?.into(), art: cover_of(&about, x, "profileArt") });
    about.iter().filter(|((kind, _), _)| *kind == "artists").filter_map(|((_, id), x)| Some((id.to_string(), one(x)?))).collect()
}

/// The albums that came along with a page of songs, by id.
fn albums_of(page: &Value) -> HashMap<String, One> {
    let about = about(page);
    about.iter().filter(|((kind, _), _)| *kind == "albums").filter_map(|((_, id), x)| Some((id.to_string(), one(&about, x, 0)?))).collect()
}

/// The songs a page is about, and not only what came along: one, or a list of them.
fn songs(page: &Value) -> impl Iterator<Item = &Value> {
    let d = &page["data"];
    d.as_array().map_or(std::slice::from_ref(d), |l| l).iter().filter(|x| x["type"] == "tracks")
}
/// The day each of them came out, by id: of its albums, the earliest.
fn days_of(page: &Value) -> HashMap<String, u32> {
    let about = about(page);
    songs(page).filter_map(|x| one(&about, x, 0)).map(|o| {
        let on = o.of.iter().filter_map(|id| about.get(&("albums", id.as_str()))?["attributes"]["releaseDate"].as_str().map(day_out));
        (o.id, on.filter(|d| *d > 0).min().unwrap_or(0))
    }).collect()
}
/// By which code each recording goes everywhere, by the song's id.
fn codes(page: &Value) -> Vec<(String, String)> {
    let code = |x: &Value| Some((x["id"].as_str()?.to_string(), x["attributes"]["isrc"].as_str().filter(|c| !c.is_empty())?.replace('-', "").to_uppercase()));
    songs(page).filter_map(code).collect()
}

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn far(k: &Kept, l: &Playlist) -> Far {
    let s = k.lists.get(&l.id);
    let whole = s.is_some_and(|s| s.read > 0 && s.changed == l.changed && s.cursor.is_none());
    Far { done: s.map_or(0, |s| if s.cursor.is_some() { s.part.len() } else { s.known().len() }), total: l.n, whole }
}

fn cover_key(l: &Playlist) -> Option<String> {
    let plain: String = l.id.chars().filter(char::is_ascii_alphanumeric).collect();
    Some(format!("tidal_{plain}_{}", l.art.as_ref()?.0))
}

/// The first still picture of something, under "coverArt" or "profileArt"; some also have one that moves.
fn cover_of(about: &About, x: &Value, what: &str) -> Option<Art> {
    let ids = x["relationships"][what]["data"].as_array()?;
    ids.iter().find_map(|d| {
        let id = d["id"].as_str()?;
        let a = &about.get(&("artworks", id))?["attributes"];
        let files = a["files"].as_array().filter(|_| a["mediaType"] != "VIDEO")?;
        let sizes: Vec<(u32, String)> = files.iter().filter_map(|f| Some((f["meta"]["width"].as_u64().unwrap_or(0) as u32, f["href"].as_str()?.into()))).collect();
        // There can be ten of them, and thousands of pictures: a small, a middling and a large one do.
        let near = |w: u32| sizes.iter().filter(|s| s.0 >= w).min_by_key(|s| s.0).or(sizes.iter().max_by_key(|s| s.0)).cloned();
        let mut sizes: Vec<_> = [150, 450, 1000].into_iter().filter_map(near).collect();
        sizes.dedup();
        // Ids can have any sign in them, and this ends up in a file's name.
        let short = Sha256::digest(id.as_bytes()).iter().take(6).map(|b| format!("{b:02x}")).collect();
        (!sizes.is_empty()).then_some((short, sizes))
    })
}

/// The playlists of a page: saved ones come with a date beside them, one's own with the day they were made.
fn lists(page: &Value, own: bool) -> Vec<Playlist> {
    let about = about(page);
    let of = |x: &Value, at: Option<u64>| {
        let a = &x["attributes"];
        let n = a["numberOfTrackItems"].as_u64().or_else(|| a["numberOfItems"].as_u64()).unwrap_or(0);
        Some(Playlist { id: x["id"].as_str()?.into(), t: a["name"].as_str()?.into(), n, at: at?, changed: a["lastModifiedAt"].as_str().unwrap_or("").into(), art: cover_of(&about, x, "coverArt"), mine: a["playlistType"] == "USER" })
    };
    let data = page["data"].as_array().into_iter().flatten();
    if own {
        return data.filter_map(|x| of(x, x["attributes"]["createdAt"].as_str().and_then(seconds))).collect();
    }
    data.filter_map(|d| of(about.get(&("playlists", d["id"].as_str()?))?, d["meta"]["addedAt"].as_str().and_then(seconds))).collect()
}

/// "2024-05-01T12:00:00.000Z", or with an offset such as +0200, as seconds since 1970.
fn seconds(s: &str) -> Option<u64> {
    let n = |a: usize, b: usize| s.get(a..b)?.parse::<i64>().ok();
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let (h, min, sec) = (n(11, 13)?, n(14, 16)?, n(17, 19)?);
    if !(1..=12).contains(&m) {
        return None;
    }
    let zone = s.get(19..)?.trim_start_matches(|c: char| c == '.' || c.is_ascii_digit());
    let off = match zone.as_bytes().first() {
        Some(sign @ (b'+' | b'-')) => {
            let z: String = zone[1..].chars().filter(char::is_ascii_digit).collect();
            let v = z.get(0..2)?.parse::<i64>().ok()? * 3600 + z.get(2..4).and_then(|m| m.parse::<i64>().ok()).unwrap_or(0) * 60;
            if *sign == b'+' { v } else { -v }
        }
        _ => 0,
    };
    // Days since 1970, counting years from March so that a leap day comes last.
    let (y, m) = if m > 2 { (y, m - 3) } else { (y - 1, m + 9) };
    let days = y * 365 + y / 4 - y / 100 + y / 400 + (m * 153 + 2) / 5 + d - 1 - 719_468;
    u64::try_from(days * 86_400 + h * 3600 + min * 60 + sec - off).ok()
}

/// Without accents, capitals or punctuation: "Björk & Co." and "bjork and co" are the same.
pub fn plain(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for c in s.nfd().filter(|c| !is_combining_mark(*c)).flat_map(char::to_lowercase) {
        if c.is_alphanumeric() {
            out.push(c);
        } else if c == '&' {
            out.push_str(" and ");
        } else if c != '\'' && c != '\u{2019}' {
            out.push(' ');
        }
    }
    let out = out.split_whitespace().collect::<Vec<_>>().join(" ");
    // Some titles are nothing but signs.
    if out.is_empty() { s.trim().to_lowercase() } else { out }
}

/// Whether these words only say which pressing it is, not that it's another recording.
fn pressing(s: &str) -> bool {
    const SAME: [&str; 15] = ["deluxe", "edition", "remaster", "remastered", "expanded", "anniversary", "bonus", "explicit", "reissue", "mono", "stereo", "feat", "ft", "featuring", "with"];
    const OTHER: [&str; 8] = ["live", "acoustic", "demo", "demos", "remix", "remixes", "instrumental", "session"];
    let s = plain(s);
    s.split(' ').any(|w| SAME.contains(&w)) && !s.split(' ').any(|w| OTHER.contains(&w))
}

/// A title without "(Deluxe Edition)", "[2011 Remaster]" or " - Remastered".
fn base(t: &str) -> String {
    let mut out = t.to_string();
    let mut from = 0;
    while let Some(a) = out[from..].find(['(', '[']).map(|a| a + from) {
        let Some(b) = out[a..].find([')', ']']).map(|b| a + b) else { break };
        if a > 0 && pressing(&out[a + 1..b]) {
            out.replace_range(a..=b, " ");
            from = a;
        } else {
            from = b + 1;
        }
    }
    if let Some(i) = out.rfind(" - ").filter(|i| *i > 0 && pressing(&out[i + 3..])) {
        out.truncate(i);
    }
    plain(&out)
}

/// Roon puts several artists on one line; any of them will do.
pub fn names(s: &str) -> Vec<String> {
    let mut out = vec![plain(s)];
    for p in s.split(" / ").flat_map(|p| p.split(", ")).flat_map(|p| p.split(" & ")).flat_map(|p| p.split(" feat. ")) {
        let p = plain(p);
        if !out.contains(&p) {
            out.push(p);
        }
    }
    // Some names have a comma in them: "Tyler, The Creator, Kali Uchis".
    let parts: Vec<&str> = s.split(" / ").flat_map(|p| p.split(", ")).collect();
    out.extend(parts.windows(2).map(|p| plain(&p.join(" "))).filter(|_| parts.len() > 2));
    out
}

/// First by the whole title, then what's left by the title without its pressing. A song that's
/// there twice gets TIDAL's dates in turn, and the last one again when TIDAL has fewer.
fn matched(ones: &[One], items: &[(&str, Option<&str>)]) -> Vec<Option<usize>> {
    let mut out = vec![None; items.len()];
    let mut used = vec![false; ones.len()];
    let mut taken = vec![false; ones.len()];
    for title in [plain as fn(&str) -> String, base] {
        let mut by: HashMap<(String, String), Vec<usize>> = HashMap::new();
        for (n, o) in ones.iter().enumerate().filter(|(n, _)| !used[*n]) {
            let t = title(&o.t);
            for a in &o.a {
                by.entry((t.clone(), plain(a))).or_default().push(n);
            }
        }
        for (i, (t, s)) in items.iter().enumerate() {
            if out[i].is_some() {
                continue;
            }
            let Some(s) = s else { continue };
            let t = title(t);
            let Some(l) = names(s).into_iter().find_map(|a| by.get(&(t.clone(), a))) else { continue };
            let n = l.iter().copied().find(|n| !taken[*n]).unwrap_or(l[l.len() - 1]);
            taken[n] = true;
            out[i] = Some(n);
        }
        used.clone_from(&taken);
    }
    out
}
fn dates(ones: &[One], items: &[(&str, Option<&str>)]) -> Vec<Option<u64>> {
    matched(ones, items).into_iter().map(|n| n.map(|n| ones[n].at).filter(|d| *d > 0)).collect()
}
/// Those saved after `since` that aren't among the items by title and any of their artists. What can't
/// be streamed isn't waited for.
fn missing<'a>(ones: &'a [One], items: &[(&str, Option<&str>)], since: u64) -> Vec<&'a One> {
    let mut new: Vec<&One> = ones.iter().filter(|o| o.at > since && o.on != Some(false)).collect();
    if new.is_empty() {
        return new;
    }
    let titles: HashSet<String> = new.iter().map(|o| base(&o.t)).collect();
    let mut there: HashMap<String, HashSet<String>> = HashMap::new();
    for (t, s) in items {
        let t = base(t);
        if titles.contains(&t) {
            there.entry(t).or_default().extend(names(s.unwrap_or("")));
        }
    }
    new.retain(|o| !there.get(&base(&o.t)).is_some_and(|l| o.a.is_empty() || o.a.iter().any(|a| l.contains(&plain(a)))));
    new.sort_by_key(|o| std::cmp::Reverse(o.at));
    new
}
/// Roon gives only names, so a song that's also there in a version that plays isn't counted. If it's
/// a lot of them, something else is the matter.
fn unplayable(ones: &[One]) -> Vec<(String, String)> {
    let key = |o: &One, a: &String| (plain(&o.t), plain(a));
    let plays: HashSet<_> = ones.iter().filter(|o| o.on != Some(false)).flat_map(|o| o.a.iter().map(|a| key(o, a))).collect();
    let off: Vec<_> = ones.iter().filter(|o| o.on == Some(false) && !o.a.is_empty() && !o.a.iter().any(|a| plays.contains(&key(o, a)))).collect();
    if off.len() > 10.max(ones.len() / 10) {
        return vec![];
    }
    off.into_iter().map(|o| (o.t.clone(), o.a.join(" / "))).collect()
}
fn best(ones: &[One], items: &[(&str, Option<&str>)]) -> Vec<Option<String>> {
    matched(ones, items).into_iter().map(|n| n.map(|n| ones[n].q.join(" ")).filter(|q| !q.is_empty())).collect()
}

fn mixes(page: &Value, kind: &'static str) -> Vec<Mix> {
    let about: HashMap<&str, &Value> = page["included"].as_array().into_iter().flatten().filter(|x| x["type"] == "playlists").filter_map(|x| Some((x["id"].as_str()?, x))).collect();
    let one = |d: &Value| {
        let id = d["id"].as_str()?;
        let a = &about.get(id)?["attributes"];
        let songs = a["numberOfTrackItems"].as_u64().or_else(|| a["numberOfItems"].as_u64()).unwrap_or(0);
        Some(Mix { id: id.into(), title: a["name"].as_str()?.into(), sub: a["description"].as_str().unwrap_or("").into(), kind, songs })
    };
    page["data"].as_array().into_iter().flatten().filter_map(one).collect()
}

/// The songs or albums on a page of an artist's, with their pictures added to `art`.
fn hits(page: &Value, art: &mut Vec<Art>) -> Vec<Hit> {
    let about = about(page);
    let mut of = |d: &Value| {
        let x = *about.get(&(d["type"].as_str()?, d["id"].as_str()?))?;
        let o = one(&about, x, 0)?;
        let home = x["relationships"]["albums"]["data"].as_array().into_iter().flatten().find_map(|a| about.get(&("albums", a["id"].as_str()?)));
        let pic = o.art.or_else(|| cover_of(&about, home?, "coverArt"));
        let a = &x["attributes"];
        let hit = Hit {
            al: home.and_then(|h| h["attributes"]["title"].as_str()).map(str::to_string),
            k: pic.as_ref().map(|p| format!("tidal_top_{}", p.0)),
            best: (!o.q.is_empty()).then(|| o.q.join(" ")),
            kind: a["albumType"].as_str().or_else(|| a["type"].as_str()).unwrap_or("").into(),
            pop: a["popularity"].as_f64().unwrap_or(0.0),
            s: o.a.join(", "),
            out: o.out,
            t: o.t,
        };
        art.extend(pic);
        // What can't be streamed is of no use here.
        (o.on != Some(false)).then_some(hit)
    };
    page["data"].as_array().into_iter().flatten().filter_map(&mut of).collect()
}

/// The artists on a page, in its order, with their pictures added to `art`.
fn faces(page: &Value, art: &mut Vec<Art>) -> Vec<Face> {
    let about = about(page);
    let mut of = |d: &Value| {
        let x = *about.get(&("artists", d["id"].as_str()?))?;
        let pic = cover_of(&about, x, "profileArt");
        let face = Face { t: x["attributes"]["name"].as_str()?.into(), k: pic.as_ref().map(|p| format!("tidal_artist_{}", p.0)) };
        art.extend(pic);
        Some(face)
    };
    page["data"].as_array().into_iter().flatten().filter_map(&mut of).collect()
}

/// What to type into Roon's search for a song: the title without its pressing, and one artist.
pub fn words(t: &str, s: &str) -> String {
    let l = names(s);
    format!("{} {}", base(t), l.get(1).or(l.first()).map_or("", |a| a)).trim().to_string()
}

/// Which of Roon's songs this is, if any: the same title and an artist in common. Another pressing
/// will do when that one isn't there, another recording won't.
pub fn same(t: &str, s: &str, found: &[(&str, Option<&str>)]) -> Option<usize> {
    let who = names(s);
    let by = |x: Option<&str>| x.is_some_and(|x| names(x).iter().any(|n| who.contains(n)));
    [plain as fn(&str) -> String, base].iter().find_map(|title| {
        let t = title(t);
        found.iter().position(|(ft, fs)| title(ft) == t && by(*fs))
    })
}

/// By name; between two with the same name, the one with as many songs.
fn find<'a>(all: &'a [Playlist], t: &str, s: Option<&str>) -> Option<&'a Playlist> {
    let name = plain(t);
    let n: Option<u64> = s.and_then(|s| s.split(' ').next()).and_then(|w| w.replace([',', '.'], "").parse().ok());
    let mut same = all.iter().filter(|p| plain(&p.t) == name);
    let first = same.next()?;
    if Some(first.n) == n {
        return Some(first);
    }
    Some(same.find(|p| Some(p.n) == n).unwrap_or(first))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(t: &str, a: &str, at: u64) -> One {
        One { id: format!("{t}{at}"), t: t.into(), a: a.split('|').map(str::to_string).collect(), at, q: vec![], of: vec![], art: None, out: 0, len: 0, on: None }
    }

    #[test]
    fn dates_as_seconds() {
        assert_eq!(seconds("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(seconds("2024-02-29T12:30:15.123Z"), Some(1_709_209_815));
        assert_eq!(seconds("2024-02-29T14:30:15.123+0200"), Some(1_709_209_815));
        assert_eq!(seconds("2024-02-29T07:00:15-05:30"), Some(1_709_209_815));
        assert_eq!(seconds("2026-12-23T00:00:00.000+00:00"), Some(1_797_984_000));
        assert_eq!(seconds("yesterday"), None);
    }

    #[test]
    fn names_that_mean_the_same() {
        let all = [
            one("Homogenic", "Björk", 1),
            one("Kind of Blue (Legacy Edition)", "Miles Davis", 2),
            one("Rumours", "Fleetwood Mac", 3),
            one("Rumours (Live)", "Fleetwood Mac", 4),
            one("Red (Taylor's Version)", "Taylor Swift", 5),
            one("Collab", "A One|B Two", 6),
            one("Bridge Over Troubled Water", "Simon & Garfunkel", 7),
            one("Let It Be - Remastered 2009", "The Beatles", 8),
            one("???", "Q", 9),
        ];
        let ask = |t: &str, s: &str| dates(&all, &[(t, Some(s))])[0];
        assert_eq!(ask("HOMOGENIC", "Bjork"), Some(1));
        assert_eq!(ask("Kind of Blue", "Miles Davis"), Some(2));
        assert_eq!(ask("Rumours (Super Deluxe)", "Fleetwood Mac"), Some(3));
        assert_eq!(ask("Rumours (Live)", "Fleetwood Mac"), Some(4));
        assert_eq!(dates(&[one("See You Again", "Tyler, The Creator", 3)], &[("See You Again", Some("Someone, Tyler, The Creator, Kali Uchis"))]), [Some(3)]);
        // Another recording isn't the same album, nor is another artist's.
        assert_eq!(ask("Red", "Taylor Swift"), None);
        assert_eq!(ask("Homogenic", "Someone Else"), None);
        assert_eq!(ask("Homogenic", ""), None);
        assert_eq!(ask("Collab", "B Two / C Three"), Some(6));
        assert_eq!(ask("Bridge over Troubled Water", "Simon & Garfunkel"), Some(7));
        assert_eq!(ask("Let It Be", "The Beatles"), Some(8));
        assert_eq!(ask("???", "Q"), Some(9));
    }

    #[test]
    fn what_a_song_comes_in_by_itself_or_by_its_album() {
        let with = |t: &str, a: &str, q: &str| One { q: vec![q.into()], ..one(t, a, 1) };
        let t = Tidal::new(&std::env::temp_dir().join("hum-test-best-songs"));
        {
            let mut k = t.kept.lock().unwrap();
            k.tracks = vec![with("Undertow", "Low Tide", "HIRES_LOSSLESS")];
            k.albums = vec![with("Salt", "Low Tide", "LOSSLESS")];
            k.lists.insert("x".into(), Songs { part: vec![with("Fuse", "Someone", "DOLBY_ATMOS")], ..Songs::default() });
        }
        let l = [("Undertow", Some("Low Tide, A Writer"), Some("Salt")), ("Carousel", Some("A Writer, Low Tide"), Some("Salt")), ("Fuse", Some("Someone"), None), ("Fuse", Some("Nobody"), Some("Salt"))];
        assert_eq!(t.best_songs(&l), [Some("HIRES_LOSSLESS".into()), Some("LOSSLESS".into()), Some("DOLBY_ATMOS".into()), None]);
    }

    #[test]
    fn albums_with_only_saved_songs() {
        let song = |t: &str, at, of: &str| One { of: vec![of.into()], ..one(t, "J", at) };
        let home = |id: &str, t: &str| (id.to_string(), One { id: id.into(), ..one(t, "J", 0) });
        let k = Kept {
            albums: vec![One { id: "x".into(), ..one("Saved", "J", 5) }],
            tracks: vec![song("a", 30, "y"), song("b", 90, "x"), song("c", 70, "y"), song("d", 80, "gone")],
            homes: HashMap::from([home("x", "Saved"), home("y", "Blue (Deluxe Edition)")]),
            ..Kept::default()
        };
        // The newest song counts, but not over the day the album itself was saved.
        assert_eq!(dates(&k.all_albums(), &[("Saved", Some("J")), ("Blue", Some("J")), ("Other", Some("J"))]), [Some(5), Some(70), None]);
    }

    #[test]
    fn what_roon_doesnt_have_yet() {
        let off = One { on: Some(false), ..one("Gone", "Ann", 90) };
        let ones = [one("Old", "Ann", 10), one("Early", "Ann", 60), one("Late (feat. Cy)", "Ann|Cy", 80), one("Here (Remastered)", "Ann|Bo", 70), one("Fuse", "Bo", 75), off];
        let there = [("Here", Some("Bo, Producer X")), ("Fuse", Some("Somebody Else")), ("Fuse (Live)", Some("Bo"))];
        let names = |since| missing(&ones, &there, since).into_iter().map(|o| o.t.as_str()).collect::<Vec<_>>();
        assert_eq!(names(50), ["Late (feat. Cy)", "Fuse", "Early"]);
        assert!(names(100).is_empty());
    }

    #[test]
    fn who_is_on_a_song() {
        let t = Tidal::new(&std::env::temp_dir().join(format!("hum-artists-{}", std::process::id())));
        *t.kept.lock().unwrap() = Kept {
            tracks: vec![one("Duet", "Night Ferry|Ida Lund", 5)],
            inside: HashMap::from([("x".into(), vec![one("On the Album", "Ida Lund", 0)])]),
            lists: HashMap::from([("y".into(), Songs { read: 1, all: vec![one("In a List", "Rafe Moss", 1)], ..Songs::default() })]),
            ..Kept::default()
        };
        // Roon's line begins with the producer as often as not.
        let ask = [("Duet", Some("Rafe Moss, Night Ferry")), ("On the Album", Some("Ida Lund")), ("In a List", Some("Rafe Moss, Ida Lund")), ("Unknown", Some("Ida Lund"))];
        assert_eq!(t.artists_of(&ask), [vec!["Night Ferry", "Ida Lund"], vec!["Ida Lund"], vec!["Rafe Moss"], vec![]]);
    }

    #[test]
    fn songs_that_cant_be_streamed() {
        let song = |t: &str, on| One { on, ..one(t, "J|K", 1) };
        let mut l = vec![song("Gone", Some(false)), song("Here", Some(true)), song("Both", Some(false)), song("Both", Some(true)), song("Unsaid", None)];
        assert_eq!(unplayable(&l), [("Gone".to_string(), "J / K".to_string())]);
        // Not all at once.
        l.extend((0..20).map(|n| song(&n.to_string(), Some(false))));
        assert!(unplayable(&l).is_empty());
        let about = HashMap::new();
        let on = |a: Value| super::one(&about, &json!({ "id": "1", "attributes": { "title": "T", "availability": a } }), 0).unwrap().on;
        assert_eq!([on(json!(["DJ", "STREAM"])), on(json!([])), on(Value::Null)], [Some(true), Some(false), None]);
    }

    #[test]
    fn the_day_it_came_out() {
        assert_eq!([day_out("2024-05-31"), day_out("1969"), day_out("")], [20_240_531, 19_690_000, 0]);
        let t = Tidal::new(&std::env::temp_dir().join("hum-test-released"));
        let album = |id: &str, t: &str, out| One { id: id.into(), out, ..one(t, "J", 1) };
        let song = |t: &str, of: &[&str]| One { of: of.iter().map(|x| x.to_string()).collect(), ..one(t, "J", 1) };
        *t.kept.lock().unwrap() = Kept { albums: vec![album("x", "Saved", 20_010_203)], homes: HashMap::from([("y".into(), album("y", "Home", 19_990_101))]), tracks: vec![song("a", &["x", "y"]), song("b", &["x"]), song("c", &["gone"])], ..Kept::default() };
        let j = Some("J");
        assert_eq!(t.released("tracks", &[("a", j), ("b", j), ("c", j), ("d", j)]), [19_990_101, 20_010_203, 0, 0]);
        assert_eq!(t.released("albums", &[("Saved", j), ("Home", j)]), [20_010_203, 19_990_101]);
    }

    #[test]
    fn a_day_from_wherever_there_is_one() {
        let t = Tidal::new(&std::env::temp_dir().join("hum-test-days"));
        let song = |t: &str, id: &str, of: &[&str]| One { id: id.into(), of: of.iter().map(|x| x.to_string()).collect(), ..one(t, "J", 1) };
        let album = |id: &str, out| One { id: id.into(), out, ..one(id, "J", 1) };
        *t.kept.lock().unwrap() = Kept {
            albums: vec![album("x", 20_010_203)],
            homes: HashMap::from([("y".into(), album("y", 19_990_101))]),
            tracks: vec![song("Twice", "1", &[]), song("Twice", "2", &["y"]), song("Asked", "3", &["gone"]), song("Never", "4", &[])],
            inside: HashMap::from([("x".into(), vec![song("On It", "5", &[])])]),
            lists: HashMap::from([("l".into(), Songs { read: 1, all: vec![song("Listed", "6", &[])], ..Songs::default() })]),
            days: HashMap::from([("3".into(), (20_200_202, 1)), ("4".into(), (0, 1)), ("6".into(), (20_210_303, 1))]),
            ..Kept::default()
        };
        let ask = ["Twice", "Asked", "Never", "On It", "Listed"].map(|t| (t, Some("J")));
        assert_eq!(t.released("tracks", &ask), [19_990_101, 20_200_202, 0, 20_010_203, 20_210_303]);

        let page = json!({ "data": [
            { "type": "tracks", "id": "4", "attributes": { "title": "Never", "isrc": "us-abc-20-12345" }, "relationships": { "albums": { "data": [{ "type": "albums", "id": "p" }, { "type": "albums", "id": "q" }] } } },
            { "type": "tracks", "id": "7", "attributes": { "title": "Bare" } },
        ], "included": [{ "type": "albums", "id": "p", "attributes": { "title": "P", "releaseDate": "2016-11-25" } }, { "type": "albums", "id": "q", "attributes": { "title": "Q" } }] });
        assert_eq!(codes(&page), [("4".to_string(), "USABC2012345".to_string())]);
        assert_eq!(days_of(&page), HashMap::from([("4".into(), 20_161_125), ("7".into(), 0)]));
        assert_eq!(t.learn(&["4".into(), "7".into()], &page, 9), 1);
        assert_eq!(t.released("tracks", &[("Never", Some("J"))]), [20_161_125]);
    }

    #[test]
    fn how_long_an_album_takes() {
        assert_eq!(["PT46M17S", "PT1H14M23S", "PT2H", "PT59.7S", "", "soon"].map(lasts), [2777, 4463, 7200, 59, 0, 0]);
    }

    #[test]
    fn whose_face_it_is() {
        let t = Tidal::new(&std::env::temp_dir().join("hum-test-faces"));
        let p = |n: &str, id: &str| Person { n: n.into(), art: (!id.is_empty()).then(|| (id.into(), vec![(100, "x".into())])) };
        t.kept.lock().unwrap().people = HashMap::from([("1".into(), p("Björk", "aa")), ("2".into(), p("Abby", "bb")), ("3".into(), p("Abby", "")), ("4".into(), p("Aeble", ""))]);
        // Two called Abby: neither, even though only one has a picture.
        assert_eq!(t.faces(&["Bjork", "Abby", "Aeble", "Nobody"]), [Some("tidal_artist_aa".into()), None, None, None]);
    }

    #[test]
    fn the_library_helps_until_a_playlist_is_read() {
        let dir = std::env::temp_dir().join(format!("hum-inside-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let tidal = Tidal::new(&dir);
        let list: Playlist = serde_json::from_value(json!({ "id": "x", "t": "Long", "at": 1, "n": 3, "changed": "c" })).unwrap();
        {
            let mut k = tidal.kept.lock().unwrap();
            k.tracks = vec![one("New", "A", 90), one("Old", "A", 10)];
            k.playlists = vec![list];
            k.lists.insert("x".into(), Songs { part: vec![one("New", "A", 95)], cursor: Some("on".into()), ..Default::default() });
        }
        let items = [("Old", Some("A")), ("New", Some("A")), ("Other", Some("A"))];
        let got = tidal.inside("Long", None, &items).unwrap();
        assert_eq!((got.dates, got.about, got.far.whole), (vec![None, Some(95), None], vec![Some(10), Some(90), None], false));
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn several_refused_at_once_count_as_one() {
        let (now, usual, s) = (Instant::now(), Duration::from_millis(400), Duration::from_secs(1));
        let mut p = Pace { last: Some(now), apart: usual, until: None, slowed: None };
        assert_eq!(p.next(), Some(now + usual));
        p.refused(now, now + 9 * s);
        p.refused(now, now + 8 * s);
        assert_eq!((p.apart, p.next()), (usual * 2, Some(now + 9 * s)));
        // One that was on its way before that changes nothing.
        assert!(!p.answered(now, usual) && p.next() == Some(now + 9 * s));
        assert!(p.answered(now + 9 * s, usual) && p.until.is_none() && p.apart < usual * 2);
    }

    #[test]
    fn the_playlist_roon_means() {
        let list = |id: &str, t: &str, n: u64, mine: bool| Playlist { id: id.into(), t: t.into(), n, at: 1, changed: String::new(), art: None, mine };
        let l = [list("a", "Paper Lanterns", 30, true), list("b", "Paper Lanterns", 31, false), list("c", "Paper Lantern", 30, false)];
        let id = |n| named(&l, "Paper Lanterns", n).map(|l| l.id.as_str());
        assert_eq!((id(30), id(31), id(99)), (Some("a"), Some("b"), Some("b")));
        assert!(named(&l, "Sun Songs", 30).is_none());
    }

    #[test]
    fn what_changed_in_a_playlist() {
        let l = |n| Playlist { id: "a".into(), t: "Late".into(), n, at: 1, changed: "b".into(), art: None, mine: false };
        let song = |id: &str, at| One { id: id.into(), ..one("Song", "J", at) };
        let was = Songs { n: 2, read: 1, all: vec![song("x", 20), song("y", 10)], ..Songs::default() };
        let at = |s: &Songs| s.all.iter().map(|o| o.at).collect::<Vec<_>>();
        // Added a second time, and there twice from then on.
        let mut twice = was.clone();
        twice.add(vec![song("y", 30)], &l(3));
        assert_eq!((at(&twice), twice.n, twice.changed.as_str()), (vec![30, 20, 10], 3, "b"));
        // Taken out and put back.
        let mut moved = was;
        moved.add(vec![song("y", 30)], &l(2));
        assert_eq!(at(&moved), [30, 20]);
    }

    #[test]
    fn finds_a_song_in_roon() {
        let found = [("Undertow", Some("Someone Else")), ("Undertow (Live)", Some("Low Tide")), ("Undertow (2011 Remaster)", Some("Low Tide / Guest")), ("Undertow", None)];
        assert_eq!(same("Undertow", "Low Tide", &found), Some(2));
        assert_eq!(same("Undertow (Live)", "Low Tide", &found), Some(1));
        assert_eq!(same("Undertow", "Nobody", &found), None);
        assert_eq!(words("Undertow (2011 Remaster)", "Low Tide, Guest"), "undertow low tide");
        assert_eq!(words("Undertow", "Low Tide"), "undertow low tide");
    }

    #[test]
    fn the_right_edition_first_and_repeats_in_turn() {
        let all = [one("Blue", "J", 10), one("Blue (Deluxe Edition)", "J", 20)];
        assert_eq!(dates(&all, &[("Blue (Deluxe Edition)", Some("J")), ("Blue", Some("J"))]), [Some(20), Some(10)]);
        let all = [one("Song", "J", 10), one("Other", "J", 15), one("Song", "J", 30)];
        assert_eq!(dates(&all, &[("Song", Some("J")), ("Song", Some("J")), ("Song", Some("J")), ("Song", None)]), [Some(10), Some(30), Some(30), None]);
    }

    #[test]
    fn the_playlist_with_as_many_songs() {
        let l = |id: &str, n| Playlist { id: id.into(), t: "Late".into(), n, at: 1, changed: "".into(), art: None, mine: false };
        let all = [l("a", 3), l("b", 1200)];
        assert_eq!(find(&all, "late", Some("1,200 Tracks")).unwrap().id, "b");
        assert_eq!(find(&all, "Late", Some("4 Tracks")).unwrap().id, "a");
        assert!(find(&all, "Later", None).is_none());
    }

    #[test]
    fn reads_tidals_pages() {
        let p = json!({
            "data": [
                { "id": "1", "type": "tracks", "meta": { "addedAt": "2026-01-01T00:00:00Z" } },
                { "id": "2", "type": "videos", "meta": { "addedAt": "2026-01-01T00:00:00Z" } },
                { "id": "3", "type": "tracks", "meta": { "addedAt": "2026-01-01T00:00:00Z" } } ],
            "included": [
                { "id": "1", "type": "tracks", "attributes": { "title": "Song", "version": "2011 Remaster" }, "relationships": { "artists": { "data": [{ "id": "9", "type": "artists" }] } } },
                { "id": "2", "type": "videos", "attributes": { "title": "Film" } },
                { "id": "9", "type": "artists", "attributes": { "name": "Someone" } } ],
            "links": { "next": "/playlists/x/relationships/items?page%5Bcursor%5D=abc%3D&include=items" }
        });
        let l = ones(&p);
        assert_eq!((l.len(), l[0].t.as_str(), &l[0].a[..]), (1, "Song (2011 Remaster)", &["Someone".to_string()][..]));
        assert_eq!(next(&p).as_deref(), Some("abc="));
        assert_eq!(next(&json!({ "links": { "self": "/x" } })), None);
    }
}
