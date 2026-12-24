//! Music Hum's owner might not know. Two open databases answer without an account: MusicBrainz
//! gives an artist's id, and ListenBrainz says who else is played by the people who play them.
//! The only thing sent is the name of an artist, or the id one of the databases gave for it, and new
//! releases are fetched for everybody and picked through here. What was played, when and where never
//! leaves this PC. Many artists share a name, so who is meant is checked by what they made.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::bio::{self, Bio};
use crate::store;

const DAY: u64 = 24 * 60 * 60;
const KEEP: u64 = 30 * DAY;
/// Both ask for no more than one question a second.
const APART: Duration = Duration::from_millis(1100);
/// The one way of working out who is alike that ListenBrainz keeps up to date.
const ALIKE: &str = "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30";

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Near {
    /// Which of the artists with this name, at MusicBrainz.
    pub id: String,
    pub name: String,
    pub score: f64,
}
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Release {
    pub t: String,
    pub a: String,
    /// "2026-12-19"
    pub on: String,
    /// Who made it, at MusicBrainz.
    pub by: Vec<String>,
}
/// Something an artist put out under their own name.
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Work {
    pub t: String,
    /// An album or an EP, not a single song.
    pub long: bool,
}

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    // Older versions kept "near" and "fresh", without saying which artist of that name it was.
    #[serde(default)]
    close: HashMap<String, (u64, Vec<Near>)>,
    #[serde(default)]
    recent: (u64, Vec<Release>),
    #[serde(default)]
    works: HashMap<String, (u64, Vec<Work>)>,
    /// The numbers of artists at TIDAL.
    #[serde(default)]
    tidal: HashMap<String, (u64, Option<String>)>,
}

pub struct Outside {
    file: PathBuf,
    http: reqwest::Client,
    kept: std::sync::Mutex<Kept>,
    /// When the last question went out. Holding it is what keeps them one at a time.
    last: Mutex<Option<Instant>>,
    musicbrainz: String,
    listenbrainz: String,
    labs: String,
    wikidata: String,
    wikipedia: String,
    /// What's been read about artists, a file for each.
    bios: PathBuf,
}

/// Names are matched without capitals.
fn plain(s: &str) -> String {
    s.trim().to_lowercase()
}

/// A title without what's in brackets, capitals and punctuation, as those differ between sources.
fn title(s: &str) -> String {
    let mut depth = 0;
    let bare: String = s
        .chars()
        .filter(|c| {
            match c {
                '(' | '[' => depth += 1,
                ')' | ']' => depth -= 1,
                _ => return depth <= 0,
            }
            false
        })
        .collect();
    let squeeze = |s: &str| s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect::<String>();
    let t = squeeze(&bare);
    if t.is_empty() { squeeze(s) } else { t }
}

/// Whether one of `titles` is by the artist called `name` who made `works`. An album named after
/// its artist proves nothing: the others with that name have one too.
pub fn made(works: &[Work], name: &str, titles: &[String]) -> bool {
    let (name, theirs) = (title(name), works.iter().map(|w| title(&w.t)).collect::<std::collections::HashSet<_>>());
    titles.iter().map(|t| title(t)).any(|t| t != name && !t.is_empty() && theirs.contains(&t))
}

impl Outside {
    pub fn new(dir: &Path) -> Outside {
        let file = dir.join("outside.json");
        let base = |k: &str, or: &str| std::env::var(k).unwrap_or(or.into());
        Outside {
            http: reqwest::Client::builder()
                .user_agent(concat!("hum-player/", env!("CARGO_PKG_VERSION")))
                .timeout(Duration::from_secs(40))
                .build()
                .unwrap_or_default(),
            kept: std::sync::Mutex::new(store::read(&file)),
            file,
            last: Mutex::default(),
            // Tests point these at the pretend server.
            musicbrainz: base("HUM_MUSICBRAINZ", "https://musicbrainz.org"),
            listenbrainz: base("HUM_LISTENBRAINZ", "https://api.listenbrainz.org"),
            labs: base("HUM_LABS", "https://labs.api.listenbrainz.org"),
            wikidata: base("HUM_WIKIDATA", "https://www.wikidata.org"),
            wikipedia: base("HUM_WIKIPEDIA", "https://en.wikipedia.org"),
            bios: dir.join("bios"),
        }
    }

    /// They turn questions away for a moment when they're busy, so it asks again before giving up.
    async fn get(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
        for wait in [2, 5] {
            match self.get_once(url, query).await {
                Err((Some(_), _)) => tokio::time::sleep(Duration::from_secs(wait)).await,
                r => return r.map_err(|e| e.1),
            }
        }
        self.get_once(url, query).await.map_err(|e| e.1)
    }

    /// The same for Wikipedia and Wikidata, which say how long to wait. Somebody is, so not for long.
    async fn wiki(&self, base: &str, query: &[(&str, &str)]) -> Result<Value, String> {
        let url = format!("{base}/w/api.php");
        for _ in 0..2 {
            match self.ask(&url, query).await {
                Err((Some(wait), _)) if wait <= 10 => tokio::time::sleep(Duration::from_secs(wait.max(1))).await,
                r => return r.map_err(|e| e.1),
            }
        }
        self.ask(&url, query).await.map_err(|e| e.1)
    }

    /// What went wrong comes with after how many seconds it's worth asking again, if it is.
    async fn get_once(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, (Option<u64>, String)> {
        let mut last = self.last.lock().await;
        if let Some(t) = *last {
            tokio::time::sleep_until(t + APART).await;
        }
        let r = self.ask(url, query).await;
        *last = Some(Instant::now());
        drop(last);
        r
    }

    /// Without waiting for a turn, for who doesn't ask for that.
    async fn ask(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, (Option<u64>, String)> {
        let mut u = reqwest::Url::parse(url).map_err(|e| (None, e.to_string()))?;
        u.query_pairs_mut().extend_pairs(query);
        let r = self.http.get(u).send().await.map_err(|_| (None, "Couldn't reach the music databases. Check the internet connection.".to_string()))?;
        if !r.status().is_success() {
            let code = r.status().as_u16();
            let wait = r.headers().get("retry-after").and_then(|v| v.to_str().ok()?.parse().ok()).unwrap_or(3);
            return Err(match code {
                429 | 503 => (Some(wait), "The music databases are busy. Try again later.".into()),
                _ => (None, format!("The music database said no ({code}). Try again later.")),
            });
        }
        let b = r.bytes().await.map_err(|_| (Some(1), "The music database's answer broke off.".to_string()))?;
        serde_json::from_slice(&b).map_err(|_| (None, "The music database gave an answer hum can't read.".into()))
    }

    /// Who is played by the same people as `name`, closest first. Empty when nobody knows them, or
    /// when several have that name and none of them made any of `titles`, the albums known to be theirs.
    pub async fn near(&self, name: &str, titles: &[String], now: u64) -> Result<Vec<Near>, String> {
        let key = plain(name);
        if let Some((at, l)) = self.kept.lock().unwrap().close.get(&key)
            && now < at + KEEP
        {
            return Ok(l.clone());
        }
        let who = self.who(name, titles, now).await?;
        let near = match who {
            Some(id) => {
                let r = self.get(&format!("{}/similar-artists/json", self.labs), &[("artist_mbids", &id), ("algorithm", ALIKE)]).await?;
                alike(&r, name)
            }
            None => vec![],
        };
        let mut k = self.kept.lock().unwrap();
        k.close.retain(|_, (at, _)| now < *at + KEEP);
        k.close.insert(key, (now, near.clone()));
        store::write(&self.file, &*k);
        Ok(near)
    }

    /// Which artist at MusicBrainz this is. Nobody, when several have that name and none of them made
    /// any of `titles`.
    async fn who(&self, name: &str, titles: &[String], now: u64) -> Result<Option<String>, String> {
        let ask = format!("artist:\"{}\"", name.replace(['"', '\\'], " "));
        let found = self.get(&format!("{}/ws/2/artist", self.musicbrainz), &[("query", &ask), ("limit", "10"), ("fmt", "json")]).await?;
        let ids = artist_ids(&found, name);
        let mut who = (ids.len() == 1).then(|| ids[0].clone());
        if ids.len() > 1 && !titles.is_empty() {
            for id in ids.iter().take(5) {
                if made(&self.works(id, now).await?, name, titles) {
                    who = Some(id.clone());
                    break;
                }
            }
        }
        Ok(who)
    }

    /// The number an artist has at TIDAL, from the links MusicBrainz keeps. Nothing when it has none, or
    /// can't tell who is meant.
    pub async fn at_tidal(&self, name: &str, titles: &[String], now: u64) -> Result<Option<String>, String> {
        let mut parts: Vec<&str> = titles.iter().map(String::as_str).collect();
        parts.sort_unstable();
        // Those who share a name are told apart by what they made.
        let key = format!("{}\u{1}{}", plain(name), parts.join("\u{1}"));
        if let Some((at, id)) = self.kept.lock().unwrap().tidal.get(&key)
            && now < at + if id.is_some() { KEEP } else { KEEP / 4 }
        {
            return Ok(id.clone());
        }
        let id = match self.who(name, titles, now).await? {
            Some(who) => tidal_id(&self.get(&format!("{}/ws/2/artist/{who}", self.musicbrainz), &[("inc", "url-rels"), ("fmt", "json")]).await?),
            None => None,
        };
        let mut k = self.kept.lock().unwrap();
        k.tidal.retain(|_, (at, _)| now < *at + KEEP);
        k.tidal.insert(key, (now, id.clone()));
        store::write(&self.file, &*k);
        Ok(id)
    }

    /// What there is to say about an artist, or nothing. Asked again once it's a month old.
    pub async fn bio(&self, name: &str, titles: &[String], now: u64) -> Result<Option<Bio>, String> {
        let short: String = Sha256::digest(plain(name).as_bytes()).iter().take(12).map(|b| format!("{b:02x}")).collect();
        let file = self.bios.join(format!("{short}.json"));
        let kept: Option<(u64, Option<Bio>)> = store::read(&file);
        if let Some((at, b)) = &kept
            && now < at + if b.is_some() { KEEP } else { KEEP / 4 }
        {
            return Ok(b.clone());
        }
        let b = match self.read_bio(name, titles, now).await {
            Ok(b) => b,
            // What it said a month ago is better than nothing.
            Err(e) => return kept.and_then(|k| k.1).map(Some).ok_or(e),
        };
        let _ = std::fs::create_dir_all(&self.bios);
        store::write(&file, &Some((now, &b)));
        Ok(b)
    }
    async fn read_bio(&self, name: &str, titles: &[String], now: u64) -> Result<Option<Bio>, String> {
        let Some(id) = self.who(name, titles, now).await? else { return Ok(None) };
        let a = self.get(&format!("{}/ws/2/artist/{id}", self.musicbrainz), &[("inc", "url-rels"), ("fmt", "json")]).await?;
        let mut out = Bio { facts: bio::facts(&a), ..Bio::default() };
        if let Some(q) = bio::wikidata(&a) {
            let ask = [("action", "wbgetentities"), ("ids", &q), ("props", "sitelinks"), ("sitefilter", "enwiki"), ("format", "json")];
            let r = self.wiki(&self.wikidata, &ask).await?;
            if let Some(t) = bio::article(&r, &q) {
                let ask = [("action", "query"), ("prop", "extracts"), ("explaintext", "1"), ("redirects", "1"), ("titles", &t), ("format", "json"), ("formatversion", "2")];
                let r = self.wiki(&self.wikipedia, &ask).await?;
                (out.text, out.more) = bio::parts(r["query"]["pages"][0]["extract"].as_str().unwrap_or(""));
                out.url = bio::address(&t);
            }
        }
        Ok((!out.facts.is_empty() || !out.text.is_empty()).then_some(out))
    }

    /// What the artist with this id put out under their own name. Someone who only sings on other
    /// people's songs has nothing here.
    pub async fn works(&self, id: &str, now: u64) -> Result<Vec<Work>, String> {
        if let Some((at, l)) = self.kept.lock().unwrap().works.get(id)
            && now < at + KEEP
        {
            return Ok(l.clone());
        }
        let mut l = Vec::new();
        // The longest careers don't fit on one page.
        for page in 0..3 {
            let from = (page * 100).to_string();
            let ask = [("artist", id), ("type", "album|ep|single"), ("release-group-status", "website-default"), ("limit", "100"), ("offset", &from), ("fmt", "json")];
            let r = self.get(&format!("{}/ws/2/release-group", self.musicbrainz), &ask).await?;
            l.extend(works(&r));
            if r["release-group-count"].as_u64().unwrap_or(0) <= (page + 1) * 100 {
                break;
            }
        }
        let mut k = self.kept.lock().unwrap();
        k.works.retain(|_, (at, _)| now < *at + KEEP);
        k.works.insert(id.into(), (now, l.clone()));
        store::write(&self.file, &*k);
        Ok(l)
    }

    /// Albums that came out in the last 30 days by any of `mine`, newest first.
    pub async fn fresh(&self, mine: &[String], now: u64) -> Result<Vec<Release>, String> {
        let kept = {
            let k = self.kept.lock().unwrap();
            (now < k.recent.0 + DAY).then(|| k.recent.1.clone())
        };
        let all = match kept {
            Some(l) => l,
            None => {
                let url = format!("{}/1/explore/fresh-releases/", self.listenbrainz);
                let l = releases(&self.get(&url, &[("days", "30"), ("past", "true"), ("future", "false")]).await?);
                let mut k = self.kept.lock().unwrap();
                k.recent = (now, l.clone());
                store::write(&self.file, &*k);
                l
            }
        };
        let mine: std::collections::HashSet<String> = mine.iter().map(|a| plain(a)).collect();
        Ok(all.into_iter().filter(|r| mine.contains(&plain(&r.a))).collect())
    }
}

/// Only artists with exactly this name will do: a near miss would suggest music for someone else.
fn artist_ids(found: &Value, name: &str) -> Vec<String> {
    let l = found["artists"].as_array().into_iter().flatten();
    l.filter(|a| a["name"].as_str().is_some_and(|n| plain(n) == plain(name))).filter_map(|a| a["id"].as_str()).map(str::to_string).collect()
}

/// "https://tidal.com/browse/artist/123" among an artist's links gives "123".
fn tidal_id(a: &Value) -> Option<String> {
    a["relations"].as_array()?.iter().find_map(|r| {
        let u = reqwest::Url::parse(r["url"]["resource"].as_str()?).ok()?;
        let host = u.host_str()?;
        if host != "tidal.com" && !host.ends_with(".tidal.com") {
            return None;
        }
        let id = u.path().split_once("/artist/")?.1.split('/').next()?;
        (!id.is_empty() && id.bytes().all(|b| b.is_ascii_digit())).then(|| id.to_string())
    })
}

fn works(r: &Value) -> Vec<Work> {
    let l = r["release-groups"].as_array().into_iter().flatten();
    l.filter_map(|w| Some(Work { t: w["title"].as_str()?.into(), long: matches!(w["primary-type"].as_str(), Some("Album" | "EP")) })).collect()
}

fn alike(r: &Value, name: &str) -> Vec<Near> {
    let mut l: Vec<Near> = r
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some(Near { id: a["artist_mbid"].as_str()?.to_string(), name: a["name"].as_str()?.to_string(), score: a["score"].as_f64()? }))
        .filter(|n| n.score > 0.0 && plain(&n.name) != plain(name) && plain(&n.name) != "various artists")
        .collect();
    l.sort_by(|a, b| b.score.total_cmp(&a.score));
    // Scores are counts, bigger for famous artists; as a share of the closest they can be compared.
    let top = l.first().map_or(1.0, |n| n.score);
    l.iter_mut().for_each(|n| n.score /= top);
    l
}

fn releases(r: &Value) -> Vec<Release> {
    let mut seen = std::collections::HashSet::new();
    let mut l: Vec<Release> = r["payload"]["releases"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|x| matches!(x["release_group_primary_type"].as_str(), Some("Album" | "EP")))
        .filter_map(|x| Some(Release { t: x["release_name"].as_str()?.into(), a: x["artist_credit_name"].as_str()?.into(), on: x["release_date"].as_str()?.into(), by: x["artist_mbids"].as_array().into_iter().flatten().filter_map(|i| i.as_str().map(str::to_string)).collect() }))
        .filter(|x| seen.insert((plain(&x.t), plain(&x.a))))
        .collect();
    l.sort_by(|a, b| b.on.cmp(&a.on));
    l
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_the_same_name_will_do() {
        let r = json!({ "artists": [{ "id": "1", "name": "Low Tide" }, { "id": "2", "name": "LOW" }, { "id": "3", "name": "Low" }] });
        assert_eq!(artist_ids(&r, "Low"), ["2", "3"]);
        assert!(artist_ids(&r, "Lo").is_empty() && artist_ids(&json!({}), "Low").is_empty());
    }

    #[test]
    fn who_is_meant_shows_in_what_they_made() {
        let w = works(&json!({ "release-groups": [{ "title": "Worlds (Remixed)", "primary-type": "Album" }, { "title": "Dan Smith", "primary-type": "EP" }, { "title": "No One’s Here to Sleep", "primary-type": "Single" }] }));
        assert_eq!(w.iter().map(|x| x.long).collect::<Vec<_>>(), [true, true, false]);
        let by = |t: &str| made(&w, "Dan Smith", &[t.to_string()]);
        assert!(by("worlds") && by("No One's Here To Sleep [Deluxe]"));
        assert!(!by("Nature") && !by("Dan Smith") && !by(""));
        assert_eq!(title("(What's the Story) Morning Glory?"), "morningglory");
        assert_eq!(title("(untitled)"), "untitled");
    }

    #[test]
    fn their_number_at_tidal() {
        let at = |u: &str| tidal_id(&json!({ "relations": [{ "url": { "resource": "https://www.discogs.com/artist/1" } }, { "url": { "resource": u } }] }));
        assert_eq!(at("https://tidal.com/artist/9566166").as_deref(), Some("9566166"));
        assert_eq!(at("https://listen.tidal.com/browse/artist/12/").as_deref(), Some("12"));
        assert_eq!((at("https://tidal.com/album/5"), at("https://nottidal.com/artist/5"), at("https://tidal.com/artist/5x")), (None, None, None));
        assert_eq!(tidal_id(&json!({})), None);
    }

    #[test]
    fn closeness_is_a_share_of_the_closest() {
        let x = |n: &str, s: u32| json!({ "artist_mbid": n, "name": n, "score": s });
        let r = json!([x("B", 50), x("A", 200), x("Me", 900), { "score": 3 }]);
        let n = |n: &str, score| Near { id: n.into(), name: n.into(), score };
        assert_eq!(alike(&r, "me"), [n("A", 1.0), n("B", 0.25)]);
        assert!(alike(&json!({ "error": "no" }), "me").is_empty());
    }

    #[test]
    fn new_albums_once_each_newest_first() {
        let x = |t: &str, on: &str, kind: &str| json!({ "release_name": t, "artist_credit_name": "Low", "release_date": on, "release_group_primary_type": kind });
        let l = releases(&json!({ "payload": { "releases": [x("One", "2026-12-01", "Album"), x("Song", "2026-12-02", "Single"), x("Two", "2026-12-09", "EP"), x("one", "2026-12-03", "Album")] } }));
        assert_eq!(l.iter().map(|r| r.t.as_str()).collect::<Vec<_>>(), ["Two", "One"]);
    }

    /// Asks the real databases: `cargo test --lib real_databases -- --ignored --nocapture`.
    #[tokio::test]
    #[ignore = "needs the internet"]
    async fn the_real_databases() {
        let dir = std::env::temp_dir().join(format!("hum-outside-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let o = Outside::new(&dir);
        let near = o.near("Radiohead", &["OK Computer".into()], 1).await.unwrap();
        println!("{:?}", &near[..5.min(near.len())]);
        assert!(near.len() > 10 && near[0].score == 1.0);
        // Seen on a real page: "Nature" by some Dan Smith, because the singer of Bastille is on a Madeon song.
        let dan = o.near("Madeon", &[], 1).await.unwrap().into_iter().find(|n| n.name == "Dan Smith").unwrap();
        let made_by = o.works(&dan.id, 1).await.unwrap();
        println!("{dan:?} {made_by:?}");
        assert!(!made(&made_by, "Dan Smith", &["Nature".into()]));
        // And First Aid Kit "like Tyla", who is also an English rock musician.
        assert!(o.near("Tyla", &["TYLA".into(), "Nobody's album".into()], 1).await.unwrap().is_empty());
        o.fresh(&[], 100 * DAY).await.unwrap();
        let all = o.kept.lock().unwrap().recent.1.clone();
        println!("{} new, {:?}", all.len(), all.first());
        assert!(all.len() > 100);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[tokio::test]
    #[ignore = "needs the internet"]
    async fn the_real_article() {
        let dir = std::env::temp_dir().join(format!("hum-article-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let o = Outside::new(&dir);
        let punk = o.bio("Daft Punk", &["Discovery".into()], 1).await.unwrap().unwrap();
        println!("{:?} {} {:?}", punk.facts, punk.url, punk.text.iter().map(|x| (&x.h, x.p.len())).collect::<Vec<_>>());
        assert!(punk.facts[0].contains("France") && punk.text[0].p[0].starts_with("Daft Punk"));
        let _ = std::fs::remove_dir_all(dir);
    }
}
