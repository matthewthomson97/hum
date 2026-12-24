//! The words of the song that's playing, timed line by line where Roon has that.
//!
//! Roon's extension API has no lyrics, so this asks over the connection Roon's own apps use, like
//! quality.rs. It changes nothing: it finds the song in the room and calls one method. A connection is
//! opened for each song, only while the words are on screen, and closed as soon as they're in.

use std::time::Duration;

use serde_json::{Map, Value, json};
use tokio::io::AsyncWriteExt;

use crate::lineup::{Fail, Link, Song, same_song};
use crate::quality::{Bad, Fields, Graph, R, Reader, Val, put_long};

const GET: &str = "Sooloos.Broker.Api.Library::GetLyrics(Sooloos.Broker.Api.TrackBase, Base.ResultCallback<Sooloos.Broker.Api.Lyrics>)";
/// Far more than any song has.
const LONGEST: usize = 256 * 1024;

/// What Roon has for `song`, which plays on these outputs: null for nothing, or its words as "lrc",
/// "text" or both, and who they're from.
pub async fn fetch(host: &str, port: u16, core: &str, outs: &[String], song: &Song) -> Result<Value, Fail> {
    let mut l = Link::open(host, port, core).await?;
    let r = ask(&mut l, outs, song).await;
    // A proper goodbye, so the server lets go straight away.
    let _ = l.s.shutdown().await;
    r
}

async fn ask(l: &mut Link, outs: &[String], song: &Song) -> Result<Value, Fail> {
    let found = l.until(Duration::from_secs(12), |l| Some((l.graph.library()?, playing(&l.graph, outs, song)?))).await?;
    let (library, track) = found.ok_or_else(|| Fail::now("hum can't find this song in what Roon sends."))?;
    let mut args = Vec::new();
    put_long(&mut args, track);
    let got = match l.call(library, GET, &args, true).await {
        // How Roon says it has no words for a song.
        Err(f) if f.status.as_deref() == Some("NotFound") => return Ok(Value::Null),
        Err(f) if f.broken => return Err(Fail::now("This version of Roon doesn't let hum read lyrics.")),
        r => r?,
    };
    if got.is_empty() {
        return Ok(Value::Null);
    }
    let odd = |_: Bad| Fail::now("hum can't read the lyrics Roon sends.");
    Ok(match l.graph.value(&mut Reader::new(&got)).map_err(odd)? {
        Val::Null => Value::Null,
        // Only where it is: the words themselves come apart from the answer, before or after it.
        v @ Val::Ref(_) => l.until(Duration::from_secs(5), |l| l.graph.get(Some(&v)).map(words)).await?.ok_or_else(|| Fail::now("Roon didn't answer in time."))?,
        v => l.graph.get(Some(&v)).map_or(Value::Null, words),
    })
}

/// The song a room is on, if it's this one. Of a piece in several parts, it's the part that's playing.
fn playing(g: &Graph, outs: &[String], song: &Song) -> Option<u64> {
    let mut rooms = g.of_type("Endpoint").filter(|(_, e)| matches!(e.get("Name"), Some(Val::Text(n)) if outs.contains(n)));
    rooms.find_map(|(_, e)| {
        let item = g.get(g.get(e.get("Zone"))?.get("NowPlaying"))?;
        let parts: Vec<&Fields> = g.list(item.get("Tracks")).iter().filter_map(|t| g.get(Some(t))).collect();
        let part = match parts[..] {
            [one] => one,
            _ => parts.iter().find(|p| p.get("IsCurrent") == Some(&Val::Bool(true)))?,
        };
        let track = part.get("Track")?;
        let Val::Ref(id) = track else { return None };
        same_song(g.get(Some(track))?, song)?.then_some(*id)
    })
}

fn words(f: &Fields) -> Value {
    let mut out = Map::new();
    for (name, key) in [("LRC", "lrc"), ("Text", "text"), ("Author", "author"), ("Publisher", "publisher")] {
        if let Some(Val::Text(s)) = f.get(name)
            && !s.trim().is_empty()
            && s.len() <= LONGEST
        {
            out.insert(key.into(), json!(s));
        }
    }
    if out.contains_key("lrc") || out.contains_key("text") { Value::Object(out) } else { Value::Null }
}

impl Graph {
    /// A value as answers have it.
    fn value(&self, r: &mut Reader) -> R<Val> {
        self.read(r, 23, 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_words_count() {
        let f = |l: &[(&str, &str)]| l.iter().map(|(k, v)| (k.to_string(), Val::Text(v.to_string()))).collect::<Fields>();
        assert_eq!(words(&f(&[("LRC", "[00:01.00]Hello"), ("Author", "Me"), ("Text", " ")])), json!({ "lrc": "[00:01.00]Hello", "author": "Me" }));
        assert_eq!(words(&f(&[("Text", "Hello")])), json!({ "text": "Hello" }));
        // Names without words are nothing to show.
        assert_eq!(words(&f(&[("Publisher", "Them")])), Value::Null);
    }
}
