//! Roon's browse service. A Roon browse session is a stack of lists kept on the server, and the
//! keys in it stop working once the session moves on. So the app never stores keys: it stores the
//! way to an item (`Ref`), and walks there again when it's needed.

use std::collections::HashMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};
use tokio::sync::Mutex;

use crate::moo::Conn;

const SVC: &str = "com.roonlabs.browse:1";
const PAGE: u64 = 100;

/// One step down: the place in the list, and what should be there. If the list has changed, the
/// item is looked for by name.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Step {
    #[serde(default)]
    pub i: Option<u64>,
    pub t: String,
    #[serde(default)]
    pub s: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Ref {
    pub h: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input: Option<String>,
    #[serde(default)]
    pub path: Vec<Step>,
}

/// An item as the screens get it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Item {
    pub i: u64,
    pub t: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub s: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub k: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub h: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Page {
    #[serde(rename = "ref")]
    pub at: Ref,
    pub title: String,
    pub subtitle: Option<String>,
    pub image: Option<String>,
    pub total: u64,
    pub items: Vec<Item>,
    /// How many songs Roon says are in here while it gives none of them, as it does with some of a
    /// streaming service's playlists.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing: Option<u64>,
}

/// The number in "20 Tracks".
fn songs_said(s: &str) -> Option<u64> {
    let (n, what) = s.trim().split_once(' ')?;
    if !matches!(what.to_lowercase().as_str(), "track" | "tracks") {
        return None;
    }
    n.replace([',', '.'], "").parse().ok()
}

fn text(v: &Value, k: &str) -> Option<String> {
    v[k].as_str().filter(|s| !s.is_empty()).map(clean)
}

/// Roon marks up names that link to something, as "[[123|Miles Davis]]".
pub fn clean(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(a) = rest.find("[[") {
        let tail = &rest[a + 2..];
        let (Some(bar), Some(end)) = (tail.find('|'), tail.find("]]")) else { break };
        if bar > end || !tail[..bar].bytes().all(|b| b.is_ascii_digit() || b == b'/') {
            break;
        }
        out.push_str(&rest[..a]);
        out.push_str(&tail[bar + 1..end]);
        rest = &tail[end + 2..];
    }
    out.push_str(rest);
    out
}

fn item(v: &Value, i: u64) -> Item {
    Item {
        i,
        t: text(v, "title").unwrap_or_default(),
        s: text(v, "subtitle"),
        k: v["image_key"].as_str().map(str::to_string),
        h: v["hint"].as_str().map(str::to_string),
        prompt: v["input_prompt"]["prompt"].as_str().map(str::to_string),
    }
}

/// One browse session on the server. Only one walk at a time may use it, hence the lock in `Browser`.
struct Session<'a> {
    conn: &'a Conn,
    key: &'a str,
    hierarchy: String,
}

impl Session<'_> {
    async fn send(&self, method: &str, extra: Value) -> Result<Value, String> {
        let mut b: Map<String, Value> = match extra {
            Value::Object(m) => m,
            _ => Map::new(),
        };
        b.insert("hierarchy".into(), json!(self.hierarchy));
        b.insert("multi_session_key".into(), json!(self.key));
        self.conn.call(&format!("{SVC}/{method}"), Value::Object(b)).await
    }

    async fn browse(&self, extra: Value) -> Result<Value, String> {
        let r = self.send("browse", extra).await?;
        if r["action"] == "message" && r["is_error"] == true {
            return Err(r["message"].as_str().unwrap_or("Roon couldn't do that.").to_string());
        }
        Ok(r)
    }

    async fn load(&self, offset: u64, count: u64) -> Result<Vec<Value>, String> {
        let r = self.send("load", json!({ "offset": offset, "count": count })).await?;
        Ok(r["items"].as_array().cloned().unwrap_or_default())
    }

    async fn all(&self, total: u64, cap: u64) -> Result<Vec<Value>, String> {
        let mut out = Vec::new();
        while (out.len() as u64) < total.min(cap) {
            let more = self.load(out.len() as u64, PAGE).await?;
            if more.is_empty() {
                break;
            }
            out.extend(more);
        }
        Ok(out)
    }

    async fn root(&self, input: Option<&str>) -> Result<Value, String> {
        let mut b = json!({ "pop_all": true });
        if let Some(i) = input {
            b["input"] = json!(i);
        }
        Ok(self.browse(b).await?["list"].clone())
    }

    /// The raw item for a step in the current list.
    async fn find(&self, step: &Step, total: u64) -> Result<(u64, Value), String> {
        let same = |v: &Value| {
            text(v, "title").unwrap_or_default() == step.t && (step.s.is_none() || text(v, "subtitle") == step.s)
        };
        if let Some(i) = step.i
            && let Some(v) = self.load(i, 1).await?.into_iter().next()
            && same(&v)
        {
            return Ok((i, v));
        }
        let mut near = None;
        let mut at = 0;
        while at < total {
            let page = self.load(at, PAGE).await?;
            if page.is_empty() {
                break;
            }
            for (n, v) in page.iter().enumerate() {
                if same(v) {
                    return Ok((at + n as u64, v.clone()));
                }
                // The subtitle can change on its own ("12 Tracks" becoming "13 Tracks").
                if near.is_none() && text(v, "title").as_deref() == Some(step.t.as_str()) {
                    near = Some((at + n as u64, v.clone()));
                }
            }
            at += page.len() as u64;
        }
        near.ok_or_else(|| format!("\u{201c}{}\u{201d} isn't in Roon any more. Refresh the library and try again.", step.t))
    }

    async fn enter(&self, v: &Value, zone: Option<&str>) -> Result<Value, String> {
        let Some(key) = v["item_key"].as_str() else { return Err("That can't be opened.".into()) };
        let mut b = json!({ "item_key": key });
        if let Some(z) = zone {
            b["zone_or_output_id"] = json!(z);
        }
        self.browse(b).await
    }

    /// The same, going back only as far as needed from where this session already is.
    async fn walk_from(&self, was: &[Step], path: &[Step]) -> Result<(Value, Value), String> {
        // The last step is always taken again, or a list would never be read anew.
        let same = was.iter().zip(path).take_while(|(a, b)| a == b).count().min(path.len().saturating_sub(1));
        let up = was.len() - same;
        if same == 0 || up == 0 {
            return Err("Nothing to go on from.".into());
        }
        let list = self.browse(json!({ "pop_levels": up })).await?["list"].clone();
        if list["level"] != json!(same) {
            return Err("Roon is somewhere else.".into());
        }
        self.down(list, &path[same..]).await
    }

    /// Walks to the list a Ref points at. Returns the list, and the item that led into it.
    async fn walk(&self, at: &Ref, path: &[Step]) -> Result<(Value, Value), String> {
        let list = self.root(at.input.as_deref()).await?;
        self.down(list, path).await
    }

    async fn down(&self, mut list: Value, path: &[Step]) -> Result<(Value, Value), String> {
        let mut from = Value::Null;
        for step in path {
            let total = list["count"].as_u64().unwrap_or(0);
            let (_, v) = self.find(step, total).await?;
            let r = self.enter(&v, None).await?;
            if r["action"] != "list" {
                return Err("That can't be opened.".into());
            }
            list = r["list"].clone();
            from = v;
        }
        Ok((list, from))
    }
}

/// What to do with music.
#[derive(Debug, Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Act {
    Now,
    Next,
    Queue,
    Shuffle,
    Radio,
}

/// Picks the action in one of Roon's action lists. Roon's own wording, first match wins.
fn choose(items: &[Value], act: Act) -> Option<&Value> {
    let names: &[&str] = match act {
        Act::Now => &["play now", "play from here", "play"],
        Act::Next => &["add next", "play next"],
        Act::Queue => &["queue", "add to queue"],
        Act::Shuffle => &["shuffle"],
        Act::Radio => &["start radio"],
    };
    names.iter().find_map(|n| {
        items.iter().find(|v| v["title"].as_str().is_some_and(|t| t.trim().to_lowercase() == *n))
    })
}

#[derive(Default)]
pub struct Browser {
    locks: std::sync::Mutex<HashMap<String, Arc<Mutex<()>>>>,
    /// Where the sessions for a glance are, as those go from one thing to the next beside it.
    places: std::sync::Mutex<HashMap<String, Ref>>,
}

impl Browser {
    async fn lock(&self, key: &str) -> tokio::sync::OwnedMutexGuard<()> {
        let l = self.locks.lock().unwrap().entry(key.to_string()).or_default().clone();
        l.lock_owned().await
    }

    /// Everything in the list at `at`, from the item `from` and up to the item `cap`. `step` hears about each page.
    pub async fn open(&self, conn: &Conn, session: &str, mut at: Ref, (from_item, cap): (u64, u64), step: impl Fn(u64, u64)) -> Result<Page, String> {
        let _one = self.lock(session).await;
        let s = Session { conn, key: session, hierarchy: at.h.clone() };
        let glance = session.starts_with("hum-glance");
        // Taken out, so that nothing goes on from a place where something went wrong.
        let was = self.places.lock().unwrap().remove(session).filter(|w| glance && w.h == at.h && w.input == at.input);
        let near = match &was {
            Some(w) => s.walk_from(&w.path, &at.path).await.ok(),
            None => None,
        };
        let (mut list, mut from) = match near {
            Some(l) => l,
            None => s.walk(&at, &at.path).await?,
        };
        // Search and artist pages put a page with only the album itself in between.
        for _ in 0..2 {
            if list["count"] != 1 || at.path.is_empty() {
                break;
            }
            let only = s.load(0, 1).await?;
            let Some(v) = only.first() else { break };
            let it = item(v, 0);
            if it.h.as_deref() != Some("list") || at.path.last().is_none_or(|p| p.t != it.t) {
                break;
            }
            let r = s.enter(v, None).await?;
            if r["action"] != "list" {
                break;
            }
            at.path.push(Step { i: Some(0), t: it.t, s: it.s });
            list = r["list"].clone();
            from = v.clone();
        }
        let total = list["count"].as_u64().unwrap_or(0);
        let mut items = Vec::new();
        while from_item + (items.len() as u64) < total.min(cap) {
            let base = from_item + items.len() as u64;
            let page = s.load(base, PAGE).await?;
            if page.is_empty() {
                break;
            }
            items.extend(page.iter().enumerate().map(|(n, v)| item(v, base + n as u64)));
            step(base + page.len() as u64, total);
        }
        let image = |v: &Value| v["image_key"].as_str().map(str::to_string);
        if glance {
            self.places.lock().unwrap().insert(session.into(), at.clone());
        }
        let said = |v: &Value| text(v, "subtitle").and_then(|s| songs_said(&s)).filter(|n| *n > 0);
        let none = from_item == 0 && items.iter().all(|i| i.h.as_deref() == Some("action_list") && i.t.starts_with("Play "));
        Ok(Page {
            missing: said(&list).or_else(|| said(&from)).filter(|_| none && total < 2),
            title: text(&list, "title").or_else(|| text(&from, "title")).unwrap_or_default(),
            subtitle: text(&list, "subtitle").or_else(|| text(&from, "subtitle")),
            image: image(&list).or_else(|| image(&from)),
            total,
            items,
            at,
        })
    }

    /// Plays, queues… whatever `at` points at. Gives back what Roon offered and answered: it can
    /// say yes and still do nothing. `ready` is called right before Roon is asked to do it.
    pub async fn act(&self, conn: &Conn, at: &Ref, act: Act, zone: &str, ready: &(dyn Fn() + Sync)) -> Result<Value, String> {
        let _one = self.lock("hum-act").await;
        let s = Session { conn, key: "hum-act", hierarchy: at.h.clone() };
        let Some((last, before)) = at.path.split_last() else { return Err("Nothing to play.".into()) };
        let (list, _) = s.walk(at, before).await?;
        let (_, v) = s.find(last, list["count"].as_u64().unwrap_or(0)).await?;
        // Which song this is about, if it's one: also that of an album with nothing else on it.
        let one = |v: &Value| json!({ "t": text(v, "title"), "a": text(v, "subtitle") });
        let head = |v: &Value| v["hint"] == "action_list" && text(v, "title").is_some_and(|t| t.starts_with("Play "));
        let mut song = if v["hint"] == "action_list" && !head(&v) { one(&v) } else { Value::Null };
        if head(&v) && list["count"] == 2 {
            song = s.load(0, 2).await?.iter().find(|x| x["hint"] == "action_list" && !head(x)).map_or(Value::Null, one);
        }
        let mut r = s.enter(&v, Some(zone)).await?;
        for _ in 0..5 {
            // A radio station starts as soon as it's picked, with no list of actions.
            if r["action"] != "list" {
                return Ok(json!({ "said": r }));
            }
            let l = &r["list"];
            let items = s.all(l["count"].as_u64().unwrap_or(0), 200).await?;
            if song.is_null() && items.len() == 2 && head(&items[0]) && items[1]["hint"] == "action_list" {
                song = one(&items[1]);
            }
            let actions = l["hint"] == "action_list" || (!items.is_empty() && items.iter().all(|v| v["hint"] == "action"));
            let pick = if actions {
                choose(&items, act)
            } else {
                // An album or playlist: its first line is "Play Album" and holds the actions.
                let head = items.iter().find(|v| v["hint"] == "action_list");
                head.or_else(|| items.iter().find(|v| items.len() == 1 && v["hint"] == "list"))
            };
            let Some(pick) = pick else {
                return Err(match act {
                    Act::Radio => "Roon can't start radio from this.",
                    Act::Shuffle => "Roon can't shuffle this.",
                    _ => "Roon has no way to play this.",
                }
                .into());
            };
            let done = actions && pick["hint"] == "action";
            if done {
                ready();
            }
            r = s.enter(pick, Some(zone)).await?;
            if done {
                let offered: Vec<&Value> = items.iter().map(|v| &v["title"]).collect();
                return Ok(json!({ "chose": pick["title"], "of": offered, "said": r, "song": song }));
            }
        }
        Err("Roon has no way to play this.".into())
    }

    /// Only the songs Roon's search finds, and the way to that list.
    async fn found(&self, conn: &Conn, q: &str, kind: &str, most: u64) -> Result<Option<(Ref, Vec<Item>)>, String> {
        let _one = self.lock("hum-find").await;
        let s = Session { conn, key: "hum-find", hierarchy: "search".into() };
        let list = s.root(Some(q)).await?;
        let tops = s.all(list["count"].as_u64().unwrap_or(0), 40).await?;
        let Some((n, v)) = tops.iter().enumerate().find(|(_, v)| v["title"] == kind && v["hint"] == "list") else { return Ok(None) };
        let r = s.enter(v, None).await?;
        let mut l = s.all(r["list"]["count"].as_u64().unwrap_or(0), most).await?;
        l.truncate(most as usize);
        let it = item(v, n as u64);
        let at = Ref { h: "search".into(), input: Some(q.into()), path: vec![Step { i: Some(it.i), t: it.t, s: it.s }] };
        Ok(Some((at, l.iter().enumerate().map(|(n, v)| item(v, n as u64)).collect())))
    }

    /// The albums Roon finds for a few words, for looking things up while nobody waits. A session of
    /// its own keeps it out of the way of somebody's search.
    pub async fn albums(&self, conn: &Conn, q: &str, most: u64) -> Result<Option<(Ref, Vec<Item>)>, String> {
        self.found(conn, q, "Albums", most).await
    }
    pub async fn songs(&self, conn: &Conn, q: &str, most: u64) -> Result<Option<(Ref, Vec<Item>)>, String> {
        self.found(conn, q, "Tracks", most).await
    }

    /// Roon's own search: the best match, then each kind of result.
    pub async fn search(&self, conn: &Conn, q: &str, each: u64) -> Result<Value, String> {
        let _one = self.lock("hum-search").await;
        let s = Session { conn, key: "hum-search", hierarchy: "search".into() };
        let list = s.root(Some(q)).await?;
        let tops = s.all(list["count"].as_u64().unwrap_or(0), 40).await?;
        let mut groups = Vec::new();
        let mut best = None;
        for (n, v) in tops.iter().enumerate() {
            let it = item(v, n as u64);
            const KINDS: [&str; 7] = ["Artists", "Albums", "Tracks", "Composers", "Works", "Playlists", "Genres"];
            if !KINDS.contains(&it.t.as_str()) {
                if best.is_none() && it.h.as_deref() != Some("header") {
                    best = Some(it);
                }
                continue;
            }
            let r = s.enter(v, None).await?;
            if r["action"] != "list" {
                continue;
            }
            let total = r["list"]["count"].as_u64().unwrap_or(0);
            let items = s.all(total, each).await?;
            let items: Vec<Item> = items.iter().take(each as usize).enumerate().map(|(n, v)| item(v, n as u64)).collect();
            groups.push(json!({ "title": it.t, "step": Step { i: Some(it.i), t: it.t.clone(), s: it.s.clone() }, "total": total, "items": items }));
            s.browse(json!({ "pop_levels": 1 })).await?;
        }
        Ok(json!({ "q": q, "best": best, "groups": groups }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_markup_is_removed() {
        assert_eq!(clean("[[12|Miles Davis]] / [[9/|John Coltrane]]"), "Miles Davis / John Coltrane");
        assert_eq!(clean("[[Untitled]] | B-sides"), "[[Untitled]] | B-sides");
        assert_eq!(clean("Plain"), "Plain");
    }

    #[test]
    fn picks_roons_actions() {
        let l: Vec<Value> = ["Play Now", "Add Next", "Queue", "Start Radio"].iter().map(|t| json!({ "title": t })).collect();
        assert_eq!(choose(&l, Act::Now).unwrap()["title"], "Play Now");
        assert_eq!(choose(&l, Act::Queue).unwrap()["title"], "Queue");
        assert!(choose(&l, Act::Shuffle).is_none());
    }
}
