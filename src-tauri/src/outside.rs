//! Music Hum's owner might not know. Two open databases answer without an account: MusicBrainz
//! gives an artist's id, and ListenBrainz says who else is played by the people who play them.
//! The only thing sent is the name of an artist, and new releases are fetched for everybody and
//! picked through here. What was played, when and where never leaves this PC.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::store;

const DAY: u64 = 24 * 60 * 60;
const KEEP: u64 = 30 * DAY;
/// Both ask for no more than one question a second.
const APART: Duration = Duration::from_millis(1100);
/// The one way of working out who is alike that ListenBrainz keeps up to date.
const ALIKE: &str = "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30";

#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Near {
    pub name: String,
    pub score: f64,
}
#[derive(Clone, Serialize, Deserialize, PartialEq, Debug)]
pub struct Release {
    pub t: String,
    pub a: String,
    /// "2026-12-19"
    pub on: String,
}

#[derive(Default, Serialize, Deserialize)]
struct Kept {
    #[serde(default)]
    near: HashMap<String, (u64, Vec<Near>)>,
    #[serde(default)]
    fresh: (u64, Vec<Release>),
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
}

/// Names are matched without capitals.
fn plain(s: &str) -> String {
    s.trim().to_lowercase()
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
        }
    }

    /// They turn questions away for a moment when they're busy, so it asks again before giving up.
    async fn get(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, String> {
        for wait in [2, 5] {
            match self.get_once(url, query).await {
                Err((true, _)) => tokio::time::sleep(Duration::from_secs(wait)).await,
                r => return r.map_err(|e| e.1),
            }
        }
        self.get_once(url, query).await.map_err(|e| e.1)
    }

    /// What went wrong comes with whether it's worth asking again.
    async fn get_once(&self, url: &str, query: &[(&str, &str)]) -> Result<Value, (bool, String)> {
        let mut last = self.last.lock().await;
        if let Some(t) = *last {
            tokio::time::sleep_until(t + APART).await;
        }
        let mut u = reqwest::Url::parse(url).map_err(|e| (false, e.to_string()))?;
        u.query_pairs_mut().extend_pairs(query);
        let r = self.http.get(u).send().await;
        *last = Some(Instant::now());
        let r = r.map_err(|_| (false, "Couldn't reach the music databases. Check the internet connection.".to_string()))?;
        if !r.status().is_success() {
            let code = r.status().as_u16();
            return Err(match code {
                429 | 503 => (true, "The music databases are busy. Try again later.".into()),
                _ => (false, format!("The music database said no ({code}). Try again later.")),
            });
        }
        let b = r.bytes().await.map_err(|_| (true, "The music database's answer broke off.".to_string()))?;
        serde_json::from_slice(&b).map_err(|_| (false, "The music database gave an answer hum. can't read.".into()))
    }

    /// Who is played by the same people as `name`, closest first. Empty when nobody knows them.
    pub async fn near(&self, name: &str, now: u64) -> Result<Vec<Near>, String> {
        let key = plain(name);
        if let Some((at, l)) = self.kept.lock().unwrap().near.get(&key)
            && now < at + KEEP
        {
            return Ok(l.clone());
        }
        let ask = format!("artist:\"{}\"", name.replace(['"', '\\'], " "));
        let found = self.get(&format!("{}/ws/2/artist", self.musicbrainz), &[("query", &ask), ("limit", "5"), ("fmt", "json")]).await?;
        let near = match artist_id(&found, name) {
            Some(id) => {
                let r = self.get(&format!("{}/similar-artists/json", self.labs), &[("artist_mbids", &id), ("algorithm", ALIKE)]).await?;
                alike(&r, name)
            }
            None => vec![],
        };
        let mut k = self.kept.lock().unwrap();
        k.near.retain(|_, (at, _)| now < *at + KEEP);
        k.near.insert(key, (now, near.clone()));
        store::write(&self.file, &*k);
        Ok(near)
    }

    /// Albums that came out in the last 30 days by any of `mine`, newest first.
    pub async fn fresh(&self, mine: &[String], now: u64) -> Result<Vec<Release>, String> {
        let kept = {
            let k = self.kept.lock().unwrap();
            (now < k.fresh.0 + DAY).then(|| k.fresh.1.clone())
        };
        let all = match kept {
            Some(l) => l,
            None => {
                let url = format!("{}/1/explore/fresh-releases/", self.listenbrainz);
                let l = releases(&self.get(&url, &[("days", "30"), ("past", "true"), ("future", "false")]).await?);
                let mut k = self.kept.lock().unwrap();
                k.fresh = (now, l.clone());
                store::write(&self.file, &*k);
                l
            }
        };
        let mine: std::collections::HashSet<String> = mine.iter().map(|a| plain(a)).collect();
        Ok(all.into_iter().filter(|r| mine.contains(&plain(&r.a))).collect())
    }
}

/// Only an artist with exactly this name will do: a near miss would suggest music for someone else.
fn artist_id(found: &Value, name: &str) -> Option<String> {
    let l = found["artists"].as_array()?;
    l.iter().find(|a| a["name"].as_str().is_some_and(|n| plain(n) == plain(name))).and_then(|a| a["id"].as_str()).map(str::to_string)
}

fn alike(r: &Value, name: &str) -> Vec<Near> {
    let mut l: Vec<Near> = r
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|a| Some(Near { name: a["name"].as_str()?.to_string(), score: a["score"].as_f64()? }))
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
        .filter_map(|x| Some(Release { t: x["release_name"].as_str()?.into(), a: x["artist_credit_name"].as_str()?.into(), on: x["release_date"].as_str()?.into() }))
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
        let r = json!({ "artists": [{ "id": "1", "name": "Low Tide" }, { "id": "2", "name": "LOW" }] });
        assert_eq!(artist_id(&r, "Low").as_deref(), Some("2"));
        assert_eq!(artist_id(&r, "Lo"), None);
        assert_eq!(artist_id(&json!({}), "Low"), None);
    }

    #[test]
    fn closeness_is_a_share_of_the_closest() {
        let r = json!([{ "name": "B", "score": 50 }, { "name": "A", "score": 200 }, { "name": "Me", "score": 900 }, { "score": 3 }]);
        assert_eq!(alike(&r, "me"), [Near { name: "A".into(), score: 1.0 }, Near { name: "B".into(), score: 0.25 }]);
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
        let near = o.near("Radiohead", 1).await.unwrap();
        println!("{:?}", &near[..5.min(near.len())]);
        assert!(near.len() > 10 && near[0].score == 1.0);
        o.fresh(&[], 100 * DAY).await.unwrap();
        let all = o.kept.lock().unwrap().fresh.1.clone();
        println!("{} new, {:?}", all.len(), all.first());
        assert!(all.len() > 100);
        let _ = std::fs::remove_dir_all(dir);
    }
}
