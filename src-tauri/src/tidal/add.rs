//! Adding songs and albums to the library or a playlist, on TIDAL. Roon's extension API can't, but
//! Roon takes over what's in the TIDAL account it's signed in to.
//!
//! Roon gives only names, so each song is first looked up on TIDAL. What isn't surely the same one is
//! left out and said, rather than adding something else.

use super::*;

/// How many go in one request. TIDAL doesn't say how many it takes; this is what it gives at a time.
const AT_ONCE: usize = 20;
const FRESH: Duration = Duration::from_secs(5 * 60);
const NOT_ALLOWED: &str = "hum may only look at your TIDAL library, not add to it. You can change that in Settings, Library.";

/// A song or album by name: its title, who it's by, and for a song the album it's on.
#[derive(Clone, Deserialize)]
pub struct Wish {
    t: String,
    #[serde(default)]
    s: String,
    #[serde(default)]
    al: Option<String>,
}
#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum To {
    Library,
    /// A playlist by its id.
    List(String),
    /// A new one by this name.
    New(String),
}
/// What came of it, in songs or albums: how many are in now, how many were already, and the names of
/// those TIDAL doesn't have.
#[derive(Default, Serialize, PartialEq, Debug)]
pub struct Added {
    added: usize,
    already: usize,
    missing: Vec<String>,
}
/// A playlist to choose.
#[derive(Serialize)]
pub struct Choice {
    id: String,
    t: String,
    n: u64,
}

impl Tidal {
    fn may_add(&self) -> Result<(), String> {
        if !self.on() {
            return Err(OFF.into());
        }
        if allows(&self.kept.lock().unwrap().scope, ADDS) { Ok(()) } else { Err(NOT_ALLOWED.into()) }
    }

    /// The listener's own playlists, the one changed last first.
    pub async fn own_lists(&self, id: &str) -> Result<Vec<Choice>, String> {
        self.may_add()?;
        let known = self.own.lock().unwrap().as_ref().filter(|(at, _)| at.elapsed() < FRESH).map(|(_, l)| l.clone());
        let mut l = match known {
            Some(l) => l,
            None => {
                let _wants = self.wants();
                let mut l = Vec::new();
                self.pages(id, "/playlists", &[("filter[owners.id]", "me")], |p| {
                    l.extend(lists(p, true).into_iter().filter(|l| l.mine));
                    true
                })
                .await?;
                if !self.on() {
                    return Err(OFF.into());
                }
                *self.own.lock().unwrap() = Some((Instant::now(), l.clone()));
                l
            }
        };
        l.sort_by_key(|l| std::cmp::Reverse(seconds(&l.changed)));
        Ok(l.into_iter().map(|l| Choice { id: l.id, t: l.t, n: l.n }).collect())
    }

    /// Adds them in this order. `step` hears how many have been looked up.
    pub async fn add(&self, id: &str, items: &[Wish], albums: bool, to: To, step: impl Fn(usize, usize)) -> Result<Added, String> {
        self.may_add()?;
        match &to {
            To::List(l) => drop(list_path(l)?),
            To::New(name) if name.trim().is_empty() => return Err("The playlist needs a name.".into()),
            _ => {}
        }
        let _wants = self.wants();
        let library = matches!(to, To::Library);
        let (mut out, mut found, mut seen) = (Added::default(), Vec::new(), HashSet::new());
        for (n, w) in items.iter().enumerate() {
            step(n, items.len());
            match self.look_up(id, w, albums, library).await? {
                Some(x) if !seen.insert(x.clone()) => {}
                Some(x) if albums && !library => found.extend(self.songs_on(id, &x).await?),
                Some(x) => found.push(x),
                None => out.missing.push(w.t.clone()),
            }
        }
        step(items.len(), items.len());
        // Not an empty playlist, when none of them are there.
        if found.is_empty() {
            return Ok(out);
        }
        let (path, kind, skip) = match to {
            To::Library if albums => ("/userCollectionAlbums/me/relationships/items".to_string(), "albums", false),
            To::Library => ("/userCollectionTracks/me/relationships/items".to_string(), "tracks", false),
            To::List(l) => (list_path(&l)?, "tracks", true),
            To::New(name) => (list_path(&self.new_list(id, &name).await?)?, "tracks", true),
        };
        for some in found.chunks(AT_ONCE) {
            let r = self.put(id, &path, kind, some, skip).await;
            let (added, already, gone) = r.map_err(|e| if out.added > 0 { format!("{} went in, but not the rest. {e}", out.added) } else { e })?;
            out.added += added;
            out.already += already;
            // Found a moment ago, and still not to be had.
            out.missing.extend((0..gone).map(|_| String::new()));
        }
        *self.own.lock().unwrap() = None;
        Ok(out)
    }

    async fn new_list(&self, id: &str, name: &str) -> Result<String, String> {
        // TIDAL has no private ones for apps. Unlisted is the closest: only those with the link see it.
        let body = json!({ "data": { "type": "playlists", "attributes": { "name": name.trim(), "accessType": "UNLISTED" } } });
        match self.post(id, "/playlists", &body).await? {
            (200..=299, v) => v["data"]["id"].as_str().map(str::to_string).ok_or_else(|| "TIDAL gave an answer hum can't read.".into()),
            (c, _) => Err(refusal(c)),
        }
    }

    async fn post(&self, id: &str, path: &str, body: &Value) -> Result<(u16, Value), String> {
        let url = reqwest::Url::parse(&format!("{}/v2{path}", self.api)).map_err(|e| e.to_string())?;
        self.send(id, url, Some(body)).await
    }

    /// How many were added, were there already, and aren't on TIDAL.
    async fn put(&self, id: &str, path: &str, kind: &str, some: &[String], skip: bool) -> Result<(usize, usize, usize), String> {
        let mut body = json!({ "data": some.iter().map(|x| json!({ "type": kind, "id": x })).collect::<Vec<_>>() });
        if skip {
            body["meta"] = json!({ "onDuplicates": "SKIP" });
        }
        let (code, v) = self.post(id, path, &body).await?;
        match code {
            200..=299 => {
                let left_out = |why: &str| v["meta"]["skipped"].as_array().into_iter().flatten().filter(|x| x["reason"] == why).count();
                let (already, gone) = (left_out("ALREADY_PRESENT"), left_out("NOT_FOUND"));
                Ok((some.len().saturating_sub(already + gone), already, gone))
            }
            409 => match v["errors"][0]["code"].as_str().unwrap_or("") {
                c if c.starts_with("DUPLICATE") && some.len() == 1 => Ok((0, 1, 0)),
                // It's one of them, and doesn't say which.
                c if c.starts_with("DUPLICATE") => {
                    let mut sum = (0, 0, 0);
                    for x in some {
                        let (a, b, c) = Box::pin(self.put(id, path, kind, std::slice::from_ref(x), skip)).await?;
                        sum = (sum.0 + a, sum.1 + b, sum.2 + c);
                    }
                    Ok(sum)
                }
                "QUOTA_EXCEEDED" => Err("TIDAL says it's full.".into()),
                _ => Err(refusal(code)),
            },
            _ => Err(refusal(code)),
        }
    }

    /// The songs of an album, in its order.
    async fn songs_on(&self, id: &str, album: &str) -> Result<Vec<String>, String> {
        if let Some(l) = self.songs.lock().unwrap().get(album) {
            return Ok(l.iter().map(|o| o.id.clone()).collect());
        }
        let mut l = Vec::new();
        self.pages(id, &format!("/albums/{album}/relationships/items"), &[("include", "items.artists")], |p| {
            l.extend(ones(p).into_iter().map(|o| o.id));
            true
        })
        .await?;
        Ok(l)
    }

    /// Which one on TIDAL this is. For a playlist, a song that's known already will do from any album;
    /// for the library it should be the one from the album that was asked for, if that can be found.
    async fn look_up(&self, id: &str, w: &Wish, albums: bool, library: bool) -> Result<Option<String>, String> {
        if !albums && !library {
            let k = self.kept.lock().unwrap();
            let known = std::iter::once(k.tracks.as_slice()).chain(k.lists.values().map(Songs::known)).find_map(|l| pick(l, &k.homes, w));
            if known.is_some() {
                return Ok(known);
            }
        }
        let kind = if albums { "albums" } else { "tracks" };
        for include in if albums { ["albums.artists", "albums"] } else { ["tracks.artists,tracks.albums", "tracks.artists"] } {
            let page = match self.get(id, "/searchResults", &[("filter[query]", &words(&w.t, &w.s)), ("include", include)]).await {
                Err(e) if e == REFUSED => continue,
                r => r?,
            };
            // The songs hang under the one result, and are named beside it.
            let hits = json!({ "data": page["data"][0]["relationships"][kind]["data"], "included": page["included"] });
            return Ok(pick(&ones(&hits), &albums_of(&hits), w));
        }
        Err(REFUSED.into())
    }
}

/// The one that's meant, of those that can be played: from the right album before the others.
fn pick(l: &[One], homes: &HashMap<String, One>, w: &Wish) -> Option<String> {
    let l: Vec<&One> = l.iter().filter(|o| o.on != Some(false)).collect();
    let on = |o: &One, title: &str| o.of.iter().filter_map(|id| homes.get(id)).any(|h| base(&h.t) == base(title));
    let of = |l: &[&One]| {
        let by: Vec<String> = l.iter().map(|o| o.a.join(" / ")).collect();
        let names: Vec<_> = l.iter().zip(&by).map(|(o, a)| (o.t.as_str(), Some(a.as_str()))).collect();
        same(&w.t, &w.s, &names).map(|n| l[n].id.clone())
    };
    let there: Vec<&One> = w.al.as_ref().map(|al| l.iter().filter(|o| on(o, al)).copied().collect()).unwrap_or_default();
    of(&there).or_else(|| of(&l))
}

/// An id comes from the screens, and ends up in an address.
fn list_path(list: &str) -> Result<String, String> {
    if list.is_empty() || !list.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_') {
        return Err("TIDAL has no such playlist.".into());
    }
    Ok(format!("/playlists/{list}/relationships/items"))
}

fn refusal(code: u16) -> String {
    match code {
        401 | 403 => "TIDAL won't let hum add that. Check that collection.write and playlists.write are switched on for your app, then allow it again in Settings, Library.".into(),
        404 => "That playlist isn't on TIDAL any more.".into(),
        c => format!("TIDAL said no ({c})."),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_song_from_the_right_album() {
        let one = |id: &str, t: &str, a: &str, of: &str| One { id: id.into(), t: t.into(), a: vec![a.into()], at: 0, q: vec![], of: vec![of.into()], art: None, out: 0, len: 0, on: None };
        let homes = HashMap::from([("x".to_string(), one("x", "Best Of", "J", "")), ("y".to_string(), one("y", "Blue (Deluxe Edition)", "J", ""))]);
        let mut l = vec![one("1", "Song", "J", "x"), one("2", "Song", "J", "y"), one("3", "Song (Live)", "J", "y"), one("4", "Song", "K", "y")];
        let wish = |t: &str, s: &str, al: Option<&str>| Wish { t: t.into(), s: s.into(), al: al.map(str::to_string) };
        assert_eq!(pick(&l, &homes, &wish("Song", "J", Some("Blue"))).as_deref(), Some("2"));
        assert_eq!(pick(&l, &homes, &wish("Song", "J", None)).as_deref(), Some("1"));
        assert_eq!(pick(&l, &homes, &wish("Song", "J", Some("Gone"))).as_deref(), Some("1"));
        assert_eq!(pick(&l, &homes, &wish("Song (Live)", "J", Some("Best Of"))).as_deref(), Some("3"));
        // Another artist's song of that name is never the one.
        assert_eq!(pick(&l, &homes, &wish("Song", "Z", Some("Blue"))), None);
        l[1].on = Some(false);
        assert_eq!(pick(&l, &homes, &wish("Song", "J", Some("Blue"))).as_deref(), Some("1"));
    }

    #[test]
    fn only_ids_in_addresses() {
        assert!(list_path("550e8400-e29b-41d4").is_ok());
        assert!(list_path("../me").is_err() && list_path("").is_err());
    }
}
