//! The whole back end against the pretend Roon Server in tools/fake-core.mjs (needs Node).

use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use hum_lib::hub::Hub;
use serde_json::{Value, json};
use tokio::sync::mpsc;

/// The song the pretend server on port 19395 says yes to and never adds.
const DROPPED: &str = "Cavity";

struct Core(Child);
impl Drop for Core {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn core(port: u16, speed: &str) -> Core {
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/fake-core.mjs");
    Core(
        Command::new("node")
            .arg(script)
            .env("FAKE_OFF_AT", "tr4")
            .envs((port == 19399).then_some(("FAKE_SLOW", "change_settings:21000,pause_all:2200")))
            .envs(if port == 19386 { vec![("FAKE_DEAF", "1"), ("FAKE_WAKE", "2000")] } else { vec![] })
            .env("FAKE_DROP", if port == 19395 { DROPPED } else { "" })
            .envs([("FAKE_PORT", port.to_string()), ("FAKE_ALBUMS", "250".into()), ("FAKE_SPEED", speed.into()), ("FAKE_APPROVE", "50".into()), ("FAKE_LONG", if port == 19360 { "6475" } else { "0" }.into()), ("FAKE_BARE", if port == 19360 { "1" } else { "" }.into()), ("FAKE_NO_EDIT", if port > 19400 { (port - 19400).to_string() } else { String::new() })])
            .stdout(Stdio::null())
            .spawn()
            .expect("Node starts"),
    )
}

type Events = mpsc::UnboundedReceiver<(String, Value)>;

async fn until(rx: &mut Events, what: &str, ok: impl Fn(&str, &Value) -> bool) -> Value {
    tokio::time::timeout(Duration::from_secs(20), async {
        loop {
            let (n, v) = rx.recv().await.expect("still running");
            if ok(&n, &v) {
                return v;
            }
        }
    })
    .await
    .unwrap_or_else(|_| panic!("waited too long for: {what}"))
}

async fn start(port: u16) -> (Core, Arc<Hub>, Events, std::path::PathBuf) {
    start_at(port, "40").await
}

/// With time going by at another speed.
async fn start_at(port: u16, speed: &str) -> (Core, Arc<Hub>, Events, std::path::PathBuf) {
    let core = core(port, speed);
    let dir = std::env::temp_dir().join(format!("hum-test-{port}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let (tx, rx) = mpsc::unbounded_channel();
    // Asks back from inside an event, as the tray does.
    let me: Arc<std::sync::OnceLock<Arc<Hub>>> = Arc::default();
    let hub = Hub::new(dir.clone(), {
        let me = me.clone();
        Box::new(move |n, v| {
            me.get().and_then(|h| h.current());
            drop(tx.send((n.to_string(), v)));
        })
    });
    let _ = me.set(hub.clone());
    hub.call("set", json!({ "key": "host", "value": format!("127.0.0.1:{port}") })).await.unwrap();
    tokio::spawn(hub.clone().run());
    (core, hub, rx, dir)
}

fn step(i: &Value) -> Value {
    json!({ "i": i["i"], "t": i["t"], "s": i["s"] })
}

#[tokio::test(flavor = "multi_thread")]
async fn library_and_playing() {
    let (core, hub, mut rx, dir) = start(19330).await;
    until(&mut rx, "connected", |n, v| n == "status" && v["status"] == "connected").await;
    until(&mut rx, "radio index", |n, v| n == "library" && v["kind"] == "radio").await;

    let albums = hub.call("list", json!({ "kind": "albums" })).await.unwrap();
    let items = albums["items"].as_array().unwrap();
    assert_eq!(items.len(), 250);
    assert_eq!(albums["seen"].as_array().unwrap().len(), 250);

    // An album opens, and links in names are cleaned up.
    let at = json!({ "h": "albums", "path": [step(&items[201])] });
    let page = hub.call("open", json!({ "ref": at })).await.unwrap();
    assert_eq!(page["title"], items[201]["t"]);
    assert_eq!(page["items"][0]["t"], "Play Album");
    assert_eq!(page["items"][1]["s"], items[201]["s"]);

    // Playing it shows up in the zone and the queue.
    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [at] })).await.unwrap();
    let tracks = page["items"].as_array().unwrap().len() - 1;
    let q = until(&mut rx, "queue", |n, v| n == "queue" && v["zone"] == "z1" && !v["items"].as_array().unwrap().is_empty()).await;
    assert_eq!(q["items"].as_array().unwrap().len(), tracks);

    // A wrong place in the list still finds the right album.
    let moved = json!({ "h": "albums", "path": [{ "i": 3, "t": items[201]["t"], "s": items[201]["s"] }] });
    assert_eq!(hub.call("open", json!({ "ref": moved })).await.unwrap()["title"], items[201]["t"]);
    let gone = json!({ "h": "albums", "path": [{ "i": 3, "t": "No Such Album" }] });
    assert!(hub.call("open", json!({ "ref": gone })).await.unwrap_err().contains("No Such Album"));

    // A playlist in an order of our own: first one plays, the others follow in order.
    let lists = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
    let p = json!({ "h": "playlists", "path": [step(&lists["items"][0])] });
    let songs = hub.call("open", json!({ "ref": p })).await.unwrap();
    let mut order: Vec<Value> = songs["items"].as_array().unwrap()[1..].to_vec();
    order.reverse();
    let refs: Vec<Value> = order.iter().map(|s| json!({ "h": "playlists", "path": [step(&lists["items"][0]), step(s)] })).collect();
    let r = hub.call("play", json!({ "zone": "z2", "act": "now", "refs": refs })).await.unwrap();
    assert_eq!(r, json!({ "played": order.len(), "missed": 0 }));
    hub.call("follow", json!({ "zone": "z2" })).await.unwrap();
    let q = until(&mut rx, "second queue", |n, v| n == "queue" && v["zone"] == "z2" && !v["items"].as_array().unwrap().is_empty()).await;
    let got: Vec<&Value> = q["items"].as_array().unwrap().iter().map(|i| &i["two_line"]["line1"]).collect();
    let want: Vec<&Value> = order.iter().map(|i| &i["t"]).collect();
    // Time passes quickly there, so the first songs may be over already.
    assert_eq!(got, want[want.len() - got.len()..]);

    // Several to play next keep their order, more of them wait their turn, and names are looked up.
    let known = json!({ "h": "named", "path": [{ "t": order[0]["t"], "s": order[0]["s"] }] });
    let gone = json!({ "h": "named", "path": [{ "t": "No Such Song", "s": "Nobody" }] });
    hub.call("transport", json!({ "method": "control", "body": { "zone_or_output_id": "z2", "control": "pause" } })).await.unwrap();
    let some = [&refs[3..6], &[gone]].concat();
    let next = json!({ "zone": "z2", "act": "next", "refs": some });
    let last = json!({ "zone": "z2", "act": "queue", "refs": [refs[1], known] });
    let (a, b) = tokio::join!(hub.call("play", next), hub.call("play", last));
    assert_eq!((a.unwrap(), b.unwrap()), (json!({ "played": 3, "missed": 1 }), json!({ "played": 2, "missed": 0 })));
    let ends = |v: &Value| v["items"].as_array().is_some_and(|l| l.last().is_some_and(|i| i["two_line"]["line1"] == order[0]["t"]) && l.len() > 5);
    let q = until(&mut rx, "third queue", |n, v| n == "queue" && v["zone"] == "z2" && ends(v)).await;
    let got: Vec<&Value> = q["items"].as_array().unwrap().iter().map(|i| &i["two_line"]["line1"]).collect();
    assert_eq!(got[1..4], want[3..6]);
    assert_eq!(got[got.len() - 2], want[1]);

    // Search, and playing an album from it (Roon nests those one deeper).
    let s = hub.call("search", json!({ "q": items[0]["t"] })).await.unwrap();
    let g = s["groups"].as_array().unwrap().iter().find(|g| g["title"] == "Albums").unwrap();
    let hit = json!({ "h": "search", "input": items[0]["t"], "path": [g["step"], step(&g["items"][0])] });
    let page = hub.call("open", json!({ "ref": hit })).await.unwrap();
    assert_eq!(page["items"][0]["t"], "Play Album");
    assert_eq!(page["ref"]["path"].as_array().unwrap().len(), 3);
    hub.call("play", json!({ "zone": "z1", "act": "shuffle", "refs": [hit] })).await.unwrap();

    // Radio starts without a list of actions. All songs, on request.
    hub.call("play", json!({ "zone": "z3", "act": "now", "refs": [{ "h": "internet_radio", "path": [{ "i": 1, "t": "FIP" }] }] })).await.unwrap();
    hub.call("refresh", json!({ "kind": "tracks" })).await.unwrap();
    assert!(hub.call("list", json!({ "kind": "tracks" })).await.unwrap()["total"].as_u64().unwrap() > 1000);

    // What was played is remembered.
    until(&mut rx, "history", |n, _| n == "history").await;
    assert!(!hub.call("history", json!({})).await.unwrap().as_array().unwrap().is_empty());

    // Bad zones and methods are refused.
    assert!(hub.call("play", json!({ "zone": "nope", "act": "now", "refs": [at] })).await.is_err());
    assert!(hub.call("transport", json!({ "method": "mute_all", "body": {} })).await.is_err());

    // The server goes away, and comes back.
    drop(core);
    until(&mut rx, "lost", |n, v| n == "status" && v["status"] == "searching").await;
    let _again = self::core(19330, "40");
    until(&mut rx, "back", |n, v| n == "status" && v["status"] == "connected").await;
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn grouping_and_quality() {
    unsafe { std::env::set_var("HUM_FAKE", "1") };
    let (_core, hub, mut rx, dir) = start(19340).await;
    until(&mut rx, "connected", |n, v| n == "status" && v["status"] == "connected").await;
    until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    let album = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][0].clone();
    let at = json!({ "h": "albums", "path": [step(&album)] });
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [at] })).await.unwrap();

    hub.call("transport", json!({ "method": "group_outputs", "body": { "output_ids": ["o1", "o2"] } })).await.unwrap();
    let z = until(&mut rx, "group", |n, v| n == "zones" && v.as_array().unwrap().iter().any(|z| z["outputs"].as_array().unwrap().len() == 2)).await;
    assert_eq!(z.as_array().unwrap().len(), 3);

    // Off by default; once on, the path of what's playing arrives.
    hub.call("set", json!({ "key": "quality", "value": true })).await.unwrap();
    let q = until(&mut rx, "quality", |n, v| n == "quality" && v["paths"]["This PC"].is_object()).await;
    let p = &q["paths"]["This PC"];
    assert_eq!(p["steps"][0]["kind"], "Source");
    assert!(p["steps"][0]["details"]["Format"].as_str().unwrap().contains("kHz"));
    assert_eq!(q["paths"]["Living Room"], *p);
    let w = until(&mut rx, "waves", |n, v| n == "waves" && v["This PC"].is_array()).await;
    assert_eq!(w["This PC"].as_array().unwrap().len(), 1000);
    hub.call("set", json!({ "key": "quality", "value": false })).await.unwrap();
    until(&mut rx, "waves off", |n, v| n == "waves" && *v == json!({})).await;
    until(&mut rx, "quality off", |n, v| n == "quality" && v["paths"] == json!({}) && v["note"].is_null()).await;
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn genres_time_heard_and_new_music() {
    for k in ["HUM_MUSICBRAINZ", "HUM_LABS", "HUM_LISTENBRAINZ", "HUM_WIKIDATA", "HUM_WIKIPEDIA"] {
        unsafe { std::env::set_var(k, "http://127.0.0.1:19350") };
    }
    let (_core, hub, mut rx, dir) = start(19350).await;
    until(&mut rx, "genres", |n, _| n == "genremap").await;
    let g = hub.call("genremap", json!({})).await.unwrap();
    let names: Vec<&str> = g["names"].as_array().unwrap().iter().map(|n| n.as_str().unwrap()).collect();
    assert_eq!(g["up"].as_array().unwrap().len(), names.len());
    let at = |n: &str| names.iter().position(|x| *x == n).unwrap();
    assert_eq!(g["up"].as_array().unwrap().iter().filter(|u| u.is_null()).count(), 8);
    assert_eq!(g["up"][at("Fusion")], at("Jazz"));
    let of = g["of"].as_array().unwrap();
    assert_eq!(of.len(), 250);
    assert!(of.iter().all(|a| !a.as_array().unwrap().is_empty()));
    let has = |a: &Value, n: &str| a.as_array().unwrap().contains(&json!(at(n)));
    assert!(of.iter().any(|a| has(a, "Fusion")) && of.iter().all(|a| !has(a, "Fusion") || has(a, "Jazz")));

    // How long a song was heard is known once the next one starts.
    let album = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][0].clone();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [{ "h": "albums", "path": [step(&album)] }] })).await.unwrap();
    until(&mut rx, "a play", |n, _| n == "history").await;
    until(&mut rx, "the next", |n, _| n == "history").await;
    let h = hub.call("history", json!({})).await.unwrap();
    assert!(h.as_array().unwrap().iter().all(|p| p["s"].is_u64()), "{h}");

    let artist = hub.call("list", json!({ "kind": "artists" })).await.unwrap()["items"][0]["t"].clone();
    let near = hub.call("near", json!({ "artist": artist })).await.unwrap();
    assert_eq!(near.as_array().unwrap().len(), 7);
    assert_eq!(near[0]["score"], 1.0);
    assert_eq!(hub.call("near", json!({ "artist": "Nobody At All" })).await.unwrap(), json!([]));
    // Who somebody is, by the same name; not everyone has an article, or is there at all.
    let bio = hub.call("bio", json!({ "artist": artist })).await.unwrap();
    assert_eq!(bio["facts"], json!(["From Paris, France", "1993 to 2021"]));
    let heads: Vec<_> = bio["text"].as_array().unwrap().iter().map(|p| p["h"].as_str().unwrap()).collect();
    assert_eq!((heads[0], heads.contains(&"Musical style"), heads.contains(&"Discography")), ("", true, false), "{bio}");
    assert!(bio["url"].as_str().unwrap().starts_with("https://en.wikipedia.org/wiki/"));
    assert!(hub.call("bio", json!({ "artist": "Nobody At All" })).await.unwrap().is_null());
    // Roon finds the album of each by name, but a namesake's isn't it.
    let l = near.as_array().unwrap();
    let whose = |x: &Value| hub.call("album_by", json!({ "name": x["name"], "id": x["id"] }));
    let some = l.iter().find(|x| x["name"] != "Dan Smith" && x["score"] != 1.0).unwrap();
    assert_eq!(whose(some).await.unwrap()["item"]["s"], some["name"]);
    let dan = l.iter().find(|x| x["name"] == "Dan Smith").unwrap();
    assert!(hub.call("search", json!({ "q": "Dan Smith" })).await.unwrap()["groups"].as_array().unwrap().iter().any(|g| g["title"] == "Albums"));
    assert!(whose(dan).await.unwrap().is_null());
    let fresh = hub.call("fresh", json!({})).await.unwrap();
    let n = fresh.as_array().unwrap().len();
    assert!(n > 0);
    // Names from outside the library can be asked for as well.
    let more = hub.call("fresh", json!({ "names": ["Paper Lions"] })).await.unwrap();
    assert!(more.as_array().unwrap().iter().any(|r| r["a"] == "Paper Lions") && more.as_array().unwrap().len() > n);
    let lions = more.as_array().unwrap().iter().find(|r| r["a"] == "Paper Lions").unwrap();
    assert_eq!(hub.call("release_by", json!({ "release": lions, "id": lions["by"][0] })).await.unwrap()["item"]["t"], lions["t"]);
    assert!(hub.call("release_by", json!({ "release": lions, "id": "another" })).await.unwrap().is_null());
    assert!(hub.call("release_by", json!({ "release": lions })).await.unwrap().is_null(), "not in the library, so nobody can tell");
    hub.call("set", json!({ "key": "newmusic", "value": false })).await.unwrap();
    assert!(hub.call("fresh", json!({})).await.unwrap_err().contains("switched off"));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn dates_from_tidal() {
    // Only this test asks TIDAL.
    for k in ["HUM_TIDAL_LOGIN", "HUM_TIDAL_AUTH", "HUM_TIDAL_API"] {
        unsafe { std::env::set_var(k, "http://127.0.0.1:19360") };
    }
    unsafe { std::env::set_var("HUM_TIDAL_APART", "5") };
    let (_core, hub, mut rx, dir) = start(19360).await;
    until(&mut rx, "radio index", |n, v| n == "library" && v["kind"] == "radio").await;
    assert!(hub.call("list", json!({ "kind": "albums" })).await.unwrap()["added"].is_null());
    assert_eq!(hub.call("tidal_has", json!({ "t": "Dinner" })).await.unwrap(), false);
    assert!(hub.call("tidal_connect", json!({ "id": "not an id" })).await.is_err());

    // Called off, and begun again; an answer with the wrong state is not for us.
    hub.call("tidal_connect", json!({ "id": "abc123" })).await.unwrap();
    hub.call("tidal_cancel", json!({})).await.unwrap();
    let url = hub.call("tidal_connect", json!({ "id": " abc123 " })).await.unwrap();
    let url = url.as_str().unwrap();
    assert!(url.contains("scope=collection.read%20playlists.read%20recommendations.read%20collection.write%20playlists.write%20search.read&") && url.contains("client_id=abc123&"));
    let web = reqwest::Client::new();
    let wrong = web.get("http://127.0.0.1:47863/tidal?code=x&state=y").send().await.unwrap();
    assert_eq!(wrong.status(), 404);
    let page = web.get(url).send().await.unwrap().text().await.unwrap();
    assert!(page.contains("TIDAL is connected"), "{page}");
    let done = until(&mut rx, "dates", |n, v| n == "tidal" && v["on"] == true && v["reading"].is_null() && v["playlists"] == 17).await;
    assert!(done["error"].is_null(), "{done}");

    let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap();
    assert!(l["length"].as_array().unwrap().iter().any(|s| *s == 2590), "how long an album takes");
    let (added, seen) = (l["added"].as_array().unwrap(), l["seen"].as_array().unwrap());
    // Every third album isn't saved on TIDAL. The first 30 have a saved song, two days apart, which
    // dates those that aren't saved. Of the ones that are, the last was added last.
    assert_eq!(added[0].as_u64().unwrap() - added[3].as_u64().unwrap(), 6 * 86400);
    assert_eq!((added[30].as_u64(), added[33].as_u64()), (Some(0), Some(0)));
    assert_eq!(done["albums"].as_u64().unwrap(), done["saved"].as_u64().unwrap() + 10);
    // One of the saved songs can't be streamed, and is marked.
    assert_eq!(done["streams"], json!({ "yes": 29, "no": 1, "unsaid": 0 }));
    let off = hub.call("unplayable", json!({})).await.unwrap();
    assert_eq!((off.as_array().unwrap().len(), &off[0]["at"]), (1, &json!(0)));
    let dated: Vec<u64> = added.iter().enumerate().filter(|(n, _)| n % 3 > 0).map(|(_, d)| d.as_u64().unwrap()).collect();
    assert!(dated.iter().all(|d| *d > 0) && dated.is_sorted(), "{dated:?}");
    assert!(seen.iter().all(|s| s == 0));

    // What the albums come in, and each song of one, whether the album is saved or a song on it.
    assert!(l["best"][30].is_null() && l["best"][0].is_string());
    assert!(l["best"][1].as_str().unwrap().ends_with("LOSSLESS") || l["best"][1].as_str().unwrap().contains("ATMOS"));
    let mut items = vec![];
    for a in [&l["items"][0], &l["items"][1]] {
        let songs = hub.call("open", json!({ "ref": { "h": "albums", "path": [step(a)] } })).await.unwrap();
        items = songs["items"].as_array().unwrap()[1..].iter().map(|i| json!({ "i": i["i"], "t": i["t"].as_str().unwrap().split_once(". ").unwrap().1, "s": a["s"] })).collect::<Vec<_>>();
        let best = hub.call("tidal_best", json!({ "kind": "albums", "t": a["t"], "s": a["s"], "items": items })).await.unwrap();
        assert!(best.as_array().unwrap().len() == items.len() && best.as_array().unwrap().iter().all(|b| b.as_str().unwrap().contains("LOSSLESS")), "{best}");
    }
    let none = hub.call("tidal_best", json!({ "kind": "albums", "t": "Not there", "s": "Nobody", "items": items })).await.unwrap();
    assert!(none.as_array().unwrap().iter().all(Value::is_null));

    // Inside a playlist, each song has its own day.
    let lists = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
    // When a playlist was last edited, for telling the current ones from the old.
    let edited = |t: &str| {
        let n = lists["items"].as_array().unwrap().iter().position(|x| x["t"] == t).unwrap();
        lists["edited"][n].as_u64().unwrap()
    };
    assert_eq!(edited("H2 2026") - edited("H1 2026"), 398 * 86400);
    let p = &lists["items"][3];
    assert!(lists["added"][3].as_u64().unwrap() > 0);
    assert_eq!(hub.call("tidal_has", json!({ "t": p["t"], "s": p["s"] })).await.unwrap(), true);
    let songs = hub.call("open", json!({ "ref": { "h": "playlists", "path": [step(p)] } })).await.unwrap();
    let items = &songs["items"].as_array().unwrap()[1..];
    assert_eq!(hub.call("tidal_read", json!({ "t": p["t"], "s": p["s"] })).await.unwrap(), json!({ "done": items.len(), "total": items.len(), "whole": true }));
    let got = hub.call("tidal_inside", json!({ "t": p["t"], "s": p["s"], "items": items })).await.unwrap();
    assert!(got["best"].as_array().unwrap().iter().all(|b| b.as_str().unwrap().contains("LOSSLESS")));
    let when = got["dates"].as_array().unwrap();
    assert_eq!(when.len(), items.len());
    assert!(items.len() > 20 && when.iter().all(|d| d.is_u64()));
    assert_eq!(when[0].as_u64().unwrap() - when[1].as_u64().unwrap(), 7 * 86400);

    // Albums and artists without a picture get TIDAL's, and artists it has none of an album cover.
    let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap();
    let k = |l: &Value, n: usize| l["items"][n]["k"].as_str().unwrap_or("").to_string();
    assert!(k(&l, 1).starts_with("tidal_album_") && k(&l, 2).starts_with('c'));
    assert!(String::from_utf8(hub.cover(&k(&l, 1), 300).await.unwrap().0).unwrap().contains("TIDAL 640"));
    let l = hub.call("list", json!({ "kind": "artists" })).await.unwrap();
    let all: Vec<String> = (0..l["items"].as_array().unwrap().len()).map(|n| k(&l, n)).collect();
    assert!(all.iter().all(|k| !k.is_empty()) && all.iter().any(|k| k.starts_with("tidal_artist_")));
    let lent: Vec<u64> = serde_json::from_value(l["lent"].clone()).unwrap();
    assert!(!lent.is_empty() && lent.iter().all(|n| !all[*n as usize].starts_with("tidal_artist_")));
    // Also on their own page, and in what's playing.
    let n = all.iter().position(|k| k.starts_with("tidal_artist_")).unwrap();
    let page = hub.call("open", json!({ "ref": { "h": "artists", "path": [step(&l["items"][n])] } })).await.unwrap();
    assert_eq!(page["image"], l["items"][n]["k"]);
    let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap();
    let state = hub.call("state", json!({})).await.unwrap();
    while rx.try_recv().is_ok() {}
    hub.call("play", json!({ "refs": [{ "h": "albums", "path": [step(&l["items"][1])] }], "act": "now", "zone": state["zones"][0]["zone_id"] })).await.unwrap();
    until(&mut rx, "a cover for what's playing", |n, v| n == "zones" && v[0]["now_playing"]["image_key"] == l["items"][1]["k"]).await;

    // Roon has no picture for this one, so it's TIDAL's.
    let k = p["k"].as_str().unwrap();
    assert!(k.starts_with("tidal_"), "{k}");
    let (small, large) = (hub.cover(k, 120).await.unwrap(), hub.cover(k, 1200).await.unwrap());
    assert!(String::from_utf8(small.0).unwrap().contains("TIDAL 160") && String::from_utf8(large.0).unwrap().contains("TIDAL 1080"));
    assert!(hub.cover("tidal_nope_1", 120).await.is_none());
    // Those that only have the default picture say what's in them, for hum to draw a cover from.
    let mut own = Value::Null;
    for _ in 0..50 {
        let l = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
        let of = |t: &str| l["own"][l["items"].as_array().unwrap().iter().position(|x| x["t"] == t).unwrap()].clone();
        own = json!([of("Late"), of(p["t"].as_str().unwrap()), of("Headphones only")]);
        if !own[0].is_null() && !own[1].is_null() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    assert!((0..2).all(|n| own[n].as_str().unwrap().split('+').count() == 4), "{own}");
    assert!(own[2].is_null(), "TIDAL made that one");

    // A very long one is there in two goes.
    let long = lists["items"].as_array().unwrap().last().unwrap();
    let about = json!({ "t": long["t"], "s": long["s"] });
    let page = hub.call("open", json!({ "ref": { "h": "playlists", "path": [step(long)] } })).await.unwrap();
    let rest = hub.call("rest", json!({ "ref": page["ref"], "from": 1000 })).await.unwrap();
    assert_eq!((page["items"].as_array().unwrap().len(), page["total"].as_u64(), rest["items"].as_array().unwrap().len()), (1000, Some(6476), 5476));
    assert_eq!(rest["items"][0]["i"], 1000);
    let all: Vec<Value> = [&page, &rest].iter().flat_map(|p| p["items"].as_array().unwrap().clone()).skip(1).collect();
    // Its dates come newest first. Broken off, the next reading goes on from there.
    let (me, ask) = (hub.clone(), about.clone());
    let reading = tokio::spawn(async move { me.call("tidal_read", ask).await });
    let far = until(&mut rx, "a part of it", |n, v| n == "tidallist" && v["t"] == "Everything" && v["far"]["done"].as_u64().unwrap() >= 700).await;
    reading.abort();
    assert_eq!((&far["far"]["total"], &far["far"]["whole"]), (&json!(6475), &json!(false)));
    let got = hub.call("tidal_inside", json!({ "t": long["t"], "s": long["s"], "items": all })).await.unwrap();
    assert!(got["dates"][6474].is_u64() && got["dates"][6000].is_u64() && got["dates"][0].is_null());
    let kept: Value = serde_json::from_slice(&std::fs::read(dir.join("tidal.json")).unwrap()).unwrap();
    assert!(kept["lists"].as_object().unwrap().values().any(|l| l["part"].as_array().unwrap().len() >= 500));
    while rx.try_recv().is_ok() {}
    let (me, ask) = (hub.clone(), about.clone());
    let reading = tokio::spawn(async move { me.call("tidal_read", ask).await });
    let on = until(&mut rx, "going on", |n, v| n == "tidallist" && v["t"] == "Everything").await;
    assert!(on["far"]["done"].as_u64() > far["far"]["done"].as_u64(), "{on} after {far}");
    assert_eq!(reading.await.unwrap().unwrap(), json!({ "done": 6475, "total": 6475, "whole": true }));
    let got = hub.call("tidal_inside", json!({ "t": long["t"], "s": long["s"], "items": all })).await.unwrap();
    assert!(got["dates"].as_array().unwrap().iter().all(Value::is_u64));
    // Told to wait, hum says until when, asks nothing meanwhile, and goes on by itself, also when it's
    // told so more often than it would try again after an error.
    let short = &lists["items"][0];
    let busy = |n: u32| reqwest::Client::new().post(format!("http://127.0.0.1:19360/fake/busy?n={n}&s=1")).send();
    while rx.try_recv().is_ok() {}
    busy(8).await.unwrap();
    let from = std::time::Instant::now();
    let items = hub.call("open", json!({ "ref": { "h": "albums", "path": [step(&l["items"][4])] } })).await.unwrap()["items"].as_array().unwrap()[1..].to_vec();
    let (me, ask) = (hub.clone(), json!({ "t": l["items"][4]["t"], "s": l["items"][4]["s"], "items": items }));
    let asking = tokio::spawn(async move { me.call("tidal_best", ask).await });
    until(&mut rx, "a break", |n, v| n == "tidal" && v["hold"].as_u64().unwrap() > 0).await;
    until(&mut rx, "the end of it", |n, v| n == "tidal" && v["hold"] == 0).await;
    assert!(from.elapsed() >= Duration::from_secs(8));
    assert!(asking.await.unwrap().is_ok());
    assert_eq!(hub.call("tidal_read", json!({ "t": short["t"], "s": short["s"] })).await.unwrap()["whole"], true);

    // Once it's changed, only what's new is read, a page of it.
    reqwest::Client::new().post("http://127.0.0.1:19360/fake/add").send().await.unwrap();
    while rx.try_recv().is_ok() {}
    hub.call("refresh", json!({ "kind": "genres" })).await.unwrap();
    until(&mut rx, "the change", |n, v| n == "tidal" && v["reading"].is_object()).await;
    until(&mut rx, "the change read", |n, v| n == "tidal" && v["reading"].is_null()).await;
    assert_eq!(hub.call("tidal_read", about).await.unwrap(), json!({ "done": 6476, "total": 6476, "whole": true }));

    // TIDAL's mixes: their names, then their songs, then where those are in Roon.
    assert_eq!(done["recommends"], true);
    let mixes = hub.call("tidal_mixes", json!({})).await.unwrap();
    let kinds: Vec<&str> = mixes.as_array().unwrap().iter().map(|m| m["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, ["mix", "mix", "mix", "discovery", "new"]);
    let songs = hub.call("tidal_mix", json!({ "id": mixes[0]["id"] })).await.unwrap();
    let songs = songs.as_array().unwrap();
    assert_eq!(songs.len() as u64, mixes[0]["songs"].as_u64().unwrap());
    assert!(hub.call("find_song", songs[1].clone()).await.unwrap().is_null());
    // The third is named after another pressing, and found all the same.
    let mut refs = vec![];
    for n in [0, 2] {
        let f = hub.call("find_song", songs[n].clone()).await.unwrap();
        assert_eq!(f["item"]["s"], songs[n]["s"]);
        assert!(songs[n]["t"].as_str().unwrap().starts_with(f["item"]["t"].as_str().unwrap()));
        refs.push(f["at"].clone());
    }
    assert_eq!(hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs })).await.unwrap(), json!({ "played": 2, "missed": 0 }));
    assert!(hub.call("tidal_mix", json!({ "id": "nope" })).await.is_err());

    // What's popular by an artist comes in that order, each song once, and leads to their albums too.
    let (artist, title) = l["items"].as_array().unwrap().iter().map(|a| (a["s"].as_str().unwrap(), a["t"].clone())).find(|(a, _)| !a.contains(", ")).unwrap();
    let top = hub.call("tidal_top", json!({ "artist": artist })).await.unwrap();
    let names: Vec<&str> = top.as_array().unwrap().iter().map(|x| x["t"].as_str().unwrap()).collect();
    let played = |t: &str| t.bytes().fold(7u32, |h, c| (h * 31 + c as u32) % 997);
    assert!(names.len() > 3 && names.is_sorted_by(|a, b| played(a) >= played(b)), "{names:?}");
    assert!(top[0]["al"].is_string() && top[0]["s"].as_str().unwrap().contains(artist) && top[0]["pop"].is_null());
    let works = hub.call("tidal_works", json!({ "artist": artist, "titles": [title] })).await.unwrap();
    assert!(works["albums"].as_array().unwrap().iter().any(|a| a["t"] == title && a["out"].as_u64().unwrap() > 19000000 && a["kind"].is_string()), "{works}");
    assert!(works["like"].as_array().unwrap().len() > 3);
    // The pictures are there for the asking, and a namesake who made something else is nobody.
    let k = top.as_array().unwrap().iter().find_map(|x| x["k"].as_str()).unwrap();
    assert!(hub.cover(k, 300).await.is_some());
    assert!(hub.call("tidal_top", json!({ "artist": artist, "titles": ["Never Made"] })).await.unwrap().is_null());

    // Adding. A song of a saved album, one that's nowhere, and the first once more.
    let own = hub.call("tidal_lists", json!({})).await.unwrap();
    let mine = own.as_array().unwrap().iter().find(|l| l["n"].as_u64().unwrap() < 200).unwrap().clone();
    let (song, albums) = (json!({ "t": top[0]["t"], "s": top[0]["s"] }), l["items"].as_array().unwrap());
    let wish = json!([song, { "t": "Never Made", "s": "Nobody" }, song]);
    let ask = json!({ "items": wish, "to": { "list": mine["id"] } });
    let r = hub.call("tidal_add", ask.clone()).await.unwrap();
    assert_eq!(r["missing"], json!(["Never Made"]), "{r}");
    assert_eq!(r["added"].as_u64().unwrap() + r["already"].as_u64().unwrap(), 1, "{r}");
    assert_eq!(hub.call("tidal_add", ask).await.unwrap()["already"], 1);
    // Saved in TIDAL's own app: it's on its way until Roon has it, and then in the list.
    hub.call("refresh", json!({ "kind": "tracks" })).await.unwrap();
    until(&mut rx, "the rest of TIDAL", |n, v| n == "tidal" && v["on"] == true && v["reading"].is_null()).await;
    let ours = |v: &Value| v["tracks"].as_array().unwrap().iter().filter(|c| c["t"] == "Quite New").cloned().collect::<Vec<_>>();
    assert!(ours(&hub.call("coming", json!({})).await.unwrap()).is_empty());
    web.get("http://127.0.0.1:19360/fake/save?t=Quite%20New&a=Night%20Ferry&al=Newer&roon=2").send().await.unwrap();
    let r = hub.call("look", json!({ "kind": "tracks" })).await.unwrap();
    assert_eq!(r, json!({ "new": 0, "error": null }));
    let way = ours(&hub.call("coming", json!({})).await.unwrap());
    assert!(way.len() == 1 && way[0]["al"] == "Newer" && way[0]["s"] == "Night Ferry" && way[0]["k"].is_string(), "{way:?}");
    let find = hub.call("find_album", json!({ "t": "Newer", "s": "Night Ferry" })).await.unwrap();
    assert_eq!((&find["item"]["t"], &find["at"]["h"]), (&json!("Newer"), &json!("search")));
    tokio::time::sleep(Duration::from_millis(2500)).await;
    // As when somebody comes back to hum.
    hub.call("look", json!({})).await.unwrap();
    assert!(ours(&hub.call("coming", json!({})).await.unwrap()).is_empty());
    let songs = hub.call("list", json!({ "kind": "tracks" })).await.unwrap();
    assert!(songs["items"].as_array().unwrap().iter().any(|i| i["t"] == "Quite New"));
    // A whole album on a new playlist, which is there from then on.
    let album = json!([{ "t": albums[3]["t"], "s": albums[3]["s"] }]);
    let r = hub.call("tidal_add", json!({ "items": album, "albums": true, "to": { "new": "Fresh" } })).await.unwrap();
    assert!(r["added"].as_u64().unwrap() > 1, "{r}");
    let own = hub.call("tidal_lists", json!({})).await.unwrap();
    assert!(own.as_array().unwrap().iter().any(|l| l["t"] == "Fresh" && l["n"] == r["added"]), "{own}");
    // Nothing found, nothing made.
    let r = hub.call("tidal_add", json!({ "items": [{ "t": "Never Made", "s": "Nobody" }], "to": { "new": "Empty" } })).await.unwrap();
    assert_eq!(r, json!({ "added": 0, "already": 0, "missing": ["Never Made"] }));
    assert!(!hub.call("tidal_lists", json!({})).await.unwrap().as_array().unwrap().iter().any(|l| l["t"] == "Empty"));
    // One of TIDAL's own that Roon gives no songs of: that's said, and TIDAL has its cover and songs.
    let at = |t: &str| {
        let path = ["TIDAL", "What's New", "Playlists", "Recommended", t].map(|t| json!({ "t": t }));
        json!({ "h": "browse", "path": path })
    };
    let page = hub.call("open", json!({ "ref": at("Open Door") })).await.unwrap();
    assert_eq!((page["missing"].as_u64(), page["items"].as_array().unwrap().len()), (Some(20), 1));
    // Glances go on from where the last one was, and find the same.
    for (t, n) in [("Paper Lanterns", 21), ("Rooftops", 21), ("Open Door", 1), ("Paper Lanterns", 21)] {
        let p = hub.call("peek", json!({ "ref": at(t), "most": 60, "lane": 1 })).await.unwrap();
        assert_eq!((p["title"].as_str(), p["items"].as_array().unwrap().len(), p["missing"].is_null()), (Some(t), n, n > 1));
    }
    assert!(hub.call("tidal_offer", json!({ "t": "Open Door", "n": 20, "known": true })).await.unwrap().is_null());
    let o = hub.call("tidal_offer", json!({ "t": "Open Door", "n": 20 })).await.unwrap();
    assert_eq!(hub.call("tidal_offer", json!({ "t": "Open Door", "n": 20, "known": true })).await.unwrap(), o);
    assert!(hub.cover(o[1].as_str().unwrap(), 300).await.is_some(), "{o}");
    assert_eq!(hub.call("tidal_mix", json!({ "id": o[0] })).await.unwrap().as_array().unwrap().len(), 20);
    assert!(hub.call("tidal_offer", json!({ "t": "Nothing Like It", "n": 20 })).await.unwrap().is_null());

    // To the library, and again: TIDAL turns down the lot when one of them is there already.
    let two = json!([{ "t": albums[5]["t"], "s": albums[5]["s"] }, { "t": albums[6]["t"], "s": albums[6]["s"] }]);
    let r = hub.call("tidal_add", json!({ "items": [two[0]], "albums": true, "to": "library" })).await.unwrap();
    assert_eq!(r["added"], 1);
    let r = hub.call("tidal_add", json!({ "items": two, "albums": true, "to": "library" })).await.unwrap();
    assert_eq!((&r["added"], &r["already"]), (&json!(1), &json!(1)));
    assert!(hub.call("tidal_add", json!({ "items": two, "to": { "list": "../me" } })).await.is_err());

    // Signing out takes everything with it.
    hub.call("tidal_disconnect", json!({})).await.unwrap();
    assert!(hub.call("tidal_lists", json!({})).await.is_err());
    assert!(hub.call("tidal_top", json!({ "artist": artist })).await.unwrap().is_null());
    assert!(hub.call("list", json!({ "kind": "albums" })).await.unwrap()["added"].is_null());
    assert!(!dir.join("tidal.json").exists() && !dir.join("tidal.key").exists());

    // An app without the permission for mixes still gets the dates: the browser is sent round once more.
    let _plain = Command::new("node")
        .arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/fake-core.mjs"))
        .envs([("FAKE_PORT", "19364"), ("FAKE_ALBUMS", "5"), ("FAKE_TIDAL_NO_MIXES", "1"), ("FAKE_TIDAL_LITTLE", "1")])
        .stdout(Stdio::null())
        .spawn()
        .map(Core)
        .unwrap();
    for k in ["HUM_TIDAL_LOGIN", "HUM_TIDAL_AUTH", "HUM_TIDAL_API"] {
        unsafe { std::env::set_var(k, "http://127.0.0.1:19364") };
    }
    // A busy machine can take a while to start it.
    for _ in 0..200 {
        if tokio::net::TcpStream::connect("127.0.0.1:19364").await.is_ok() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let t = hum_lib::tidal::Tidal::new(&dir);
    let w = t.begin("abc123", true, true).await.unwrap();
    let url = w.url.clone();
    let page = tokio::spawn(async move { web.get(url).send().await.unwrap().text().await.unwrap() });
    t.finish(w).await.unwrap();
    assert!(page.await.unwrap().contains("TIDAL is connected"));
    assert_eq!((&t.summary()["recommends"], &t.summary()["adds"]), (&json!(false), &json!(true)));
    t.sync("abc123", 1_800_000_000, |_, _| {}).await.unwrap();
    // It wouldn't say which albums the songs are on either, and the rest is still there.
    assert!(t.summary()["albums"].as_u64().unwrap() > 0 && t.summary()["albums"] == t.summary()["saved"] && t.summary()["tracks"] == 5);
    assert!(t.mixes("abc123").await.is_err());
    let _ = std::fs::remove_dir_all(dir);
}

/// With a stand-in for the model, which only Unix can start as a program.
#[cfg(unix)]
#[tokio::test(flavor = "multi_thread")]
async fn a_playlist_for_a_mood() {
    // Only this test reads it.
    unsafe { std::env::set_var("HUM_LLAMA", concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/fake-llama.mjs")) };
    let port = 19380;
    let model = std::env::temp_dir().join(format!("hum-test-{port}-{}", std::process::id())).join("mood");
    let (_core, hub, mut rx, dir) = start(port).await;
    // Without the model nothing is asked of it.
    until(&mut rx, "genres", |n, _| n == "genremap").await;
    assert_eq!(hub.call("mood_state", json!({})).await.unwrap()["stage"], "missing");
    assert!(hub.call("mood_make", json!({ "q": "calm" })).await.is_err());

    // A second start with the model in place rates every album.
    drop(hub);
    std::fs::create_dir_all(&model).unwrap();
    std::fs::write(model.join("gemma-4-26b.gguf"), "").unwrap();
    for k in ["HUM_MUSICBRAINZ", "HUM_LABS", "HUM_LISTENBRAINZ"] {
        unsafe { std::env::set_var(k, format!("http://127.0.0.1:{port}")) };
    }
    let (tx, mut rx) = mpsc::unbounded_channel();
    let hub = Hub::new(dir.clone(), Box::new(move |n, v| drop(tx.send((n.to_string(), v)))));
    // Something full-screen is in the way, so it waits for that.
    let game = dir.join("game");
    unsafe { std::env::set_var("HUM_GAME", &game) };
    std::fs::write(&game, "").unwrap();
    hub.call("set", json!({ "key": "mood", "value": true })).await.unwrap();
    tokio::spawn(hub.clone().run());
    let v = until(&mut rx, "waiting for the game", |n, v| n == "mood" && v["paused"] == "game").await;
    assert_eq!((&v["rated"], &v["loaded"]), (&json!(0), &json!(false)));
    // Pausing by hand stays, and frees the model at once.
    hub.call("set", json!({ "key": "mood.games", "value": false })).await.unwrap();
    until(&mut rx, "rating", |n, v| n == "mood" && v["rated"].as_u64() > Some(20)).await;
    hub.call("set", json!({ "key": "mood.pause", "value": true })).await.unwrap();
    let v = until(&mut rx, "paused", |n, v| n == "mood" && v["paused"] == "you" && v["loaded"] == false).await;
    assert!(v["rated"].as_u64() < Some(250), "{v}");
    let u = hub.call("usage", json!({ "disk": true })).await.unwrap();
    assert!(u["app"]["memory"].as_u64() > Some(100_000) && u["model"].is_null() && u["disk"]["rest"].as_u64() > Some(0), "{u}");
    hub.call("set", json!({ "key": "mood.pause", "value": false })).await.unwrap();
    // It's closed again once there's nothing left to rate.
    until(&mut rx, "rated", |n, v| n == "mood" && v["rated"] == 250 && v["rating"] == false && v["loaded"] == false).await;

    let l = hub.call("mood_make", json!({ "q": "calm, for reading", "n": 12 })).await.unwrap();
    let songs = l["songs"].as_array().unwrap();
    assert_eq!(songs.len(), 12);
    assert_ne!(songs[0]["of"], songs[1]["of"]);
    // They're real: Roon plays them.
    let refs: Vec<&Value> = songs.iter().map(|s| &s["ref"]).collect();
    assert_eq!(hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs })).await.unwrap(), json!({ "played": 12, "missed": 0 }));

    // A game that's opened halfway has the graphics card to itself, also behind other windows.
    let making = |q: &str| {
        let (hub, q) = (hub.clone(), q.to_string());
        tokio::spawn(async move { hub.call("mood_make", json!({ "q": q, "n": 12 })).await })
    };
    hub.call("set", json!({ "key": "mood.games", "value": true })).await.unwrap();
    std::fs::write(&game, "Tide Runner").unwrap();
    let made = making("calm");
    until(&mut rx, "waiting for Tide Runner", |n, v| n == "mood" && v["making"] == true && v["game"] == "Tide Runner" && v["loaded"] == false).await;
    tokio::time::sleep(std::time::Duration::from_millis(1500)).await;
    assert!(!made.is_finished());
    std::fs::remove_file(&game).unwrap();
    assert_eq!(made.await.unwrap().unwrap()["songs"].as_array().unwrap().len(), 12);
    assert!(hub.call("mood_state", json!({})).await.unwrap()["game"].is_null());
    // Or it's told to carry on, for as long as that game is open.
    std::fs::write(&game, "Tide Runner").unwrap();
    while rx.try_recv().is_ok() {}
    let made = making("calm");
    until(&mut rx, "waiting again", |n, v| n == "mood" && v["making"] == true && v["game"] == "Tide Runner").await;
    hub.call("mood_anyway", json!({ "on": true })).await.unwrap();
    assert!(made.await.unwrap().is_ok());
    assert_eq!(hub.call("mood_state", json!({})).await.unwrap()["anyway"], true);
    std::fs::remove_file(&game).unwrap();
    assert_eq!(hub.call("mood_state", json!({})).await.unwrap()["anyway"], false);
    // Called off while it waits, it doesn't start once the game is over.
    std::fs::write(&game, "Tide Runner").unwrap();
    while rx.try_recv().is_ok() {}
    let made = making("calm");
    until(&mut rx, "waiting once more", |n, v| n == "mood" && v["making"] == true && v["paused"] == "game").await;
    hub.call("mood_call_off", json!({})).await.unwrap();
    assert!(made.await.unwrap().is_err());
    std::fs::remove_file(&game).unwrap();

    // Asking for different songs leaves those albums out.
    let not: Vec<&Value> = songs.iter().map(|s| &s["of"]).collect();
    let more = hub.call("mood_make", json!({ "q": "calm, for reading", "n": 12, "not": not })).await.unwrap();
    assert!(more["songs"].as_array().unwrap().iter().all(|s| !not.contains(&&s["of"])));

    // Some by artists from outside the library, looked up by the names of those in it.
    let mixed = hub.call("mood_make", json!({ "q": "calm, for reading", "n": 10, "fresh": 2 })).await.unwrap();
    let l10 = mixed["songs"].as_array().unwrap();
    let new: Vec<&Value> = l10.iter().filter(|s| s["new"].is_string()).collect();
    assert_eq!((l10.len(), new.len(), &mixed["way"]), (10, 2, &json!("up")), "{mixed}");
    assert!(l10[0]["new"].is_null());
    let refs: Vec<&Value> = new.iter().map(|s| &s["ref"]).collect();
    assert_eq!(hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs })).await.unwrap()["missed"], 0);

    // A longer list gets songs of other albums, and says when there are no more.
    let had: Vec<&Value> = songs.iter().map(|s| &s["of"]).collect();
    let more = hub.call("mood_make", json!({ "q": "calm, for reading", "n": 12, "not": had, "add": true })).await.unwrap();
    assert_eq!((more["songs"].as_array().unwrap().len(), &more["all"]), (12, &json!(false)));
    assert!(more["songs"].as_array().unwrap().iter().all(|s| !had.contains(&&s["of"])));
    assert!(hub.call("usage", json!({})).await.unwrap()["model"]["memory"].as_u64() > Some(0));
    hub.call("mood_free", json!({})).await.unwrap();
    assert_eq!(hub.call("mood_state", json!({})).await.unwrap()["loaded"], false);

    hub.call("mood_keep", json!({ "put": [l], "gone": [] })).await.unwrap();
    hub.call("mood_remove", json!({})).await.unwrap();
    assert!(!model.exists());
    assert_eq!(hub.call("mood_kept", json!({})).await.unwrap().as_array().unwrap().len(), 1);
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn passed_over_songs() {
    let (_core, hub, mut rx, dir) = start_at(19390, "1").await;
    until(&mut rx, "albums", |n, _| n == "genremap").await;
    let album = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][0].clone();
    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [{ "h": "albums", "path": [step(&album)] }] })).await.unwrap();
    let wait = |s| tokio::time::sleep(std::time::Duration::from_secs(s));
    wait(4).await;
    // Whatever played before the album may have counted; the album's own first song is what's looked at.
    hub.control("next").await.unwrap();
    wait(1).await;
    let of = |l: Value| l.as_array().unwrap().iter().filter(|p| p["al"] == album["t"]).count();
    let skips = hub.call("skips", json!({})).await.unwrap();
    assert_eq!(of(skips.clone()), 1, "{skips}");
    assert_eq!(of(hub.call("history", json!({})).await.unwrap()), 0);
    // Clicking on straight away says nothing about the song in between.
    hub.control("next").await.unwrap();
    wait(1).await;
    assert_eq!(of(hub.call("skips", json!({})).await.unwrap()), 1);
    hub.call("clear_history", json!({})).await.unwrap();
    assert_eq!(hub.call("skips", json!({})).await.unwrap(), json!([]));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn changing_the_queue() {
    unsafe { std::env::set_var("HUM_FAKE", "1") };
    let (_core, hub, mut rx, dir) = start_at(19370, "1").await;
    until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"].clone();
    let refs: Vec<Value> = (0..3).map(|n| json!({ "h": "albums", "path": [step(&l[n])] })).collect();
    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs })).await.unwrap();
    let ids = |v: &Value| v["items"].as_array().unwrap().iter().map(|i| i["queue_item_id"].as_i64().unwrap()).collect::<Vec<_>>();
    let edit = |change: Value| hub.call("queue_edit", json!({ "zone": "z1", "change": change }));
    let state = async || ids(&hub.call("state", json!({})).await.unwrap()["queue"]);
    // What was played before is in Roon's own queue still.
    // Roon tells of the last ones a moment after they're added.
    let mut was = state().await;
    loop {
        tokio::time::sleep(Duration::from_millis(400)).await;
        let now = state().await;
        if now.len() > 6 && now == was {
            break;
        }
        was = now;
    }
    hub.call("transport", json!({ "method": "play_from_here", "body": { "zone_or_output_id": "z1", "queue_item_id": was[2] } })).await.unwrap();
    until(&mut rx, "two songs on", |n, v| n == "queue" && ids(v) == was[2..]).await;
    let q = was[2..].to_vec();

    // Nothing's changed until it's switched on, but whether it could be can be asked.
    assert!(edit(json!({ "remove": { "ids": [q[1]] } })).await.unwrap_err().contains("switched off"));
    let look = edit(json!("look")).await.unwrap();
    assert_eq!((&look["songs"], &look["known"], &look["played"]), (&json!(q.len()), &json!(q.len()), &json!(2)));
    assert_eq!(state().await, q);
    hub.call("set", json!({ "key": "queueedit", "value": true })).await.unwrap();

    // Several, to right after what's playing, in the order given.
    edit(json!({ "move": { "ids": [q[5], q[3]], "to": q[0], "before": false } })).await.unwrap();
    let want = [&[q[0], q[5], q[3], q[1], q[2], q[4]], &q[6..]].concat();
    until(&mut rx, "moved", |n, v| n == "queue" && ids(v) == want).await;
    edit(json!({ "move": { "ids": [q[1]], "to": q[5], "before": true } })).await.unwrap();
    let want = [&[q[0], q[1], q[5], q[3], q[2], q[4]], &q[6..]].concat();
    until(&mut rx, "moved in front", |n, v| n == "queue" && ids(v) == want).await;
    edit(json!({ "remove": { "ids": [q[5], q[2]] } })).await.unwrap();
    let want = [&[q[0], q[1], q[3], q[4]], &q[6..]].concat();
    until(&mut rx, "removed", |n, v| n == "queue" && ids(v) == want).await;

    // What's playing stays, and so does everything when something's off.
    for bad in [json!({ "remove": { "ids": [q[0]] } }), json!({ "remove": { "ids": [q[1], q[5]] } }), json!({ "move": { "ids": [q[1]], "to": q[0], "before": true } }), json!({ "move": { "ids": [q[1]], "to": q[1], "before": true } })] {
        assert!(edit(bad).await.is_err());
        assert_eq!(state().await, want);
    }
    assert!(hub.call("queue_edit", json!({ "zone": "z2", "change": "clear" })).await.is_err());

    // Emptying it is only for the last one: more can have come since it was asked for.
    assert!(edit(json!("empty")).await.unwrap_err().contains("More songs"));
    assert_eq!(state().await, want);
    edit(json!("clear")).await.unwrap();
    until(&mut rx, "cleared", |n, v| n == "queue" && ids(v) == q[..1]).await;
    // With only that one left, the queue can be emptied too. The music stops.
    edit(json!("empty")).await.unwrap();
    until(&mut rx, "emptied", |n, v| n == "queue" && ids(v).is_empty()).await;
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_words_of_a_song() {
    unsafe { std::env::set_var("HUM_FAKE", "1") };
    let (_core, hub, mut rx, dir) = start_at(19375, "1").await;
    until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    assert!(hub.call("lyrics", json!({ "zone": "nowhere" })).await.is_err());
    let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"].clone();
    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    // Songs with timed words, with plain ones and with none, until each has been seen.
    let (mut timed, mut plain, mut none) = (0, 0, 0);
    for n in 0..30 {
        hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [{ "h": "albums", "path": [step(&l[n])] }] })).await.unwrap();
        tokio::time::sleep(Duration::from_millis(300)).await;
        let w = hub.call("lyrics", json!({ "zone": "z1" })).await.unwrap();
        match (w["lrc"].as_str(), w["text"].as_str()) {
            (Some(l), Some(_)) => {
                assert!(l.contains("[00:09.00]") && w["author"] == "A. Nobody", "{w}");
                timed += 1;
            }
            (None, Some(_)) => plain += 1,
            _ => none += w.is_null() as u32,
        }
        if timed > 0 && plain > 0 && none > 0 {
            break;
        }
    }
    assert!(timed > 0 && plain > 0 && none > 0, "{timed} {plain} {none}");
    let _ = std::fs::remove_dir_all(dir);
}

/// A Roon that calls it something else, or doesn't do it. hum says so, and doesn't go on trying.
#[tokio::test(flavor = "multi_thread")]
async fn a_queue_that_cannot_be_changed() {
    unsafe { std::env::set_var("HUM_FAKE", "1") };
    for (port, says) in [(19401, "This version of Roon"), (19402, "didn't change the queue")] {
        let (_core, hub, mut rx, dir) = start_at(port, "1").await;
        until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
        let l = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"].clone();
        hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
        hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [{ "h": "albums", "path": [step(&l[0])] }] })).await.unwrap();
        until(&mut rx, "queue", |n, v| n == "queue" && !v["items"].as_array().unwrap().is_empty()).await;
        hub.call("set", json!({ "key": "queueedit", "value": true })).await.unwrap();
        let e = hub.call("queue_edit", json!({ "zone": "z1", "change": "clear" })).await.unwrap_err();
        assert!(e.contains(says) && e.contains("has switched this off"), "{e}");
        until(&mut rx, "off", |n, v| n == "setting" && *v == json!({ "key": "queueedit", "value": false })).await;
        let _ = std::fs::remove_dir_all(dir);
    }
}

/// Roon can say yes to a song and add nothing, as it does with one TIDAL no longer has.
#[tokio::test(flavor = "multi_thread")]
async fn songs_roon_leaves_out() {
    let (_core, hub, mut rx, dir) = start_at(19395, "1").await;
    until(&mut rx, "playlists", |n, v| n == "library" && v["kind"] == "playlists").await;
    let l = hub.call("list", json!({ "kind": "playlists" })).await.unwrap()["items"].clone();
    let list = json!({ "h": "playlists", "path": [step(&l[0])] });
    let page = hub.call("open", json!({ "ref": list })).await.unwrap();
    let songs: Vec<Value> = page["items"].as_array().unwrap()[1..].iter().map(|s| json!({ "h": "playlists", "path": [step(&l[0]), step(s)] })).collect();
    let title = |r: &Value| r["path"][1]["t"].as_str().unwrap().to_string();
    let bad = songs.iter().find(|r| title(r) == DROPPED).expect("one that's left out");
    let good: Vec<Value> = songs.iter().filter(|r| title(r) != DROPPED).take(3).cloned().collect();
    let play = |zone: &str, act: &str, refs: Value| hub.call("play", json!({ "zone": zone, "act": act, "refs": refs }));
    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    // The room on screen, and one that isn't.
    for zone in ["z1", "z2"] {
        play(zone, "now", json!([good[0]])).await.unwrap();
        for act in ["next", "queue"] {
            let e = play(zone, act, json!([bad])).await.unwrap_err();
            assert!(e.contains("didn't add") && e.contains(DROPPED), "{e}");
            play(zone, act, json!([good[1]])).await.unwrap();
        }
        assert_eq!(play(zone, "queue", json!([good[1], bad, good[2]])).await.unwrap(), json!({ "played": 2, "missed": 1 }));
    }
    // That could have been the connection, so it's marked once something else is heard, and unmarked
    // when it plays itself.
    play("z1", "now", json!([good[2]])).await.unwrap();
    let v = until(&mut rx, "marked", |n, v| n == "unplayable" && v != &json!([])).await;
    assert_eq!((v.as_array().unwrap().len(), &v[0]["t"]), (1, &json!(DROPPED)));
    // The same for one that's put on and only buffers.
    play("z3", "now", json!([bad])).await.unwrap();
    hub.call("not_started", json!({ "zone": "z3" })).await.unwrap();
    play("z3", "now", json!([good[0]])).await.unwrap();
    until(&mut rx, "marked again", |n, _| n == "unplayable").await;
    // What Roon answered is kept, for looking into it.
    let kept = hub.call("state", json!({})).await.unwrap()["settings"]["queue.missed"].clone();
    assert_eq!(kept.as_array().unwrap().len(), 5);
    assert_eq!((&kept[1]["roon"]["chose"], &kept[1]["roon"]["said"]["action"]), (&json!("Queue"), &json!("none")));
    let _ = std::fs::remove_dir_all(dir);
}

/// Waits for the state to be right. Unlike `until`, it doesn't matter which of two things came first.
async fn when(hub: &Arc<Hub>, what: &str, ok: impl Fn(&Value) -> bool) -> Value {
    for _ in 0..400 {
        let s = hub.call("state", json!({})).await.unwrap();
        if ok(&s) {
            return s;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let s = hub.call("state", json!({})).await.unwrap();
    panic!("waited too long for: {what}, with {} queued and {}", s["queue"]["items"].as_array().map_or(0, Vec::len), s["onward"])
}

/// While a song is still loading, Roon says yes to what's queued behind it and adds nothing.
#[tokio::test(flavor = "multi_thread")]
async fn queued_behind_a_song_that_loads() {
    let (_core, hub, mut rx, _) = start_at(19386, "1").await;
    until(&mut rx, "playlists", |n, v| n == "library" && v["kind"] == "playlists").await;
    let lists = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
    let p = lists["items"].as_array().unwrap().iter().find(|p| p["t"] == "Late").unwrap();
    let page = hub.call("open", json!({ "ref": { "h": "playlists", "path": [step(p)] } })).await.unwrap();
    let songs: Vec<Value> = page["items"].as_array().unwrap()[1..].to_vec();
    let refs: Vec<Value> = songs.iter().map(|s| json!({ "h": "playlists", "path": [step(p), step(s)] })).collect();
    let queue = |v: &Value| v["queue"]["items"].as_array().unwrap().iter().map(|i| i["two_line"]["line1"].clone()).collect::<Vec<_>>();
    let titles = |n: usize| songs[..n].iter().map(|s| s["t"].clone()).collect::<Vec<_>>();
    let left = songs.len() - 51;

    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs, "onward": "Late" })).await.unwrap();
    let q = when(&hub, "the next fifty", |v| queue(v).len() == 51 && v["onward"][0]["left"] == left).await;
    assert_eq!(queue(&q), titles(51));

    // The same for a few that were selected.
    hub.call("transport", json!({ "method": "control", "body": { "zone_or_output_id": "z1", "control": "stop" } })).await.unwrap();
    let r = hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs[..5] })).await.unwrap();
    assert_eq!(r["missed"], 0);
    let q = when(&hub, "all five", |v| queue(v).len() == 5).await;
    assert_eq!(queue(&q), titles(5));
}

/// Clicking a song plays the ones below it too: fifty ahead, and one more whenever one is over.
#[tokio::test(flavor = "multi_thread")]
async fn playing_on_from_a_song() {
    let (_core, hub, mut rx, dir) = start_at(19385, "1").await;
    until(&mut rx, "playlists", |n, v| n == "library" && v["kind"] == "playlists").await;
    let lists = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
    let p = lists["items"].as_array().unwrap().iter().find(|p| p["t"] == "Late").unwrap();
    let page = hub.call("open", json!({ "ref": { "h": "playlists", "path": [step(p)] } })).await.unwrap();
    // Backwards, as a sorted list would be, from the song after the first ten.
    let songs: Vec<Value> = page["items"].as_array().unwrap()[1..].iter().rev().skip(10).cloned().collect();
    let refs: Vec<Value> = songs.iter().map(|s| json!({ "h": "playlists", "path": [step(p), step(s)] })).collect();
    let want: Vec<&Value> = songs.iter().map(|s| &s["t"]).collect();
    assert_eq!(want.len(), 141);
    let names = |v: &Value| v["queue"]["items"].as_array().unwrap().iter().map(|i| i["two_line"]["line1"].clone()).collect::<Vec<_>>();
    let is = |n: usize, left: usize| move |v: &Value| v["queue"]["items"].as_array().unwrap().len() == n && v["onward"][0]["left"] == left;
    let left = |n: usize| move |v: &Value| v["onward"][0]["left"] == n;
    let next = |hub: &Arc<Hub>, z: &'static str| { let hub = hub.clone(); async move { hub.call("transport", json!({ "method": "control", "body": { "zone_or_output_id": z, "control": "next" } })).await.unwrap() } };
    let album = |hub: &Arc<Hub>, z: &'static str| { let hub = hub.clone(); async move {
        let a = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][7].clone();
        hub.call("play", json!({ "zone": z, "act": "now", "refs": [{ "h": "albums", "path": [step(&a)] }] })).await.unwrap()
    } };
    let on = json!({ "zone": "z1", "act": "now", "refs": refs, "onward": "Late" });

    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    // Three times in a row, which is what a double click comes down to.
    let (a, b, c) = tokio::join!(hub.call("play", on.clone()), hub.call("play", on.clone()), hub.call("play", on.clone()));
    assert!(a.is_ok() && b.is_ok() && c.is_ok());
    let q = when(&hub, "fifty more", is(51, 90)).await;
    assert!(names(&q).iter().eq(want[..51].iter().copied()));

    // Something added by hand is played in its place, and the list goes on after it.
    hub.call("play", json!({ "zone": "z1", "act": "queue", "refs": [refs[0]] })).await.unwrap();
    when(&hub, "by hand", is(52, 90)).await;
    next(&hub, "z1").await;
    when(&hub, "one less", is(51, 90)).await;
    next(&hub, "z1").await;
    let q = when(&hub, "filled up", is(51, 89)).await;
    assert_eq!(names(&q)[48..], [want[50].clone(), want[0].clone(), want[51].clone()]);

    // Another room is another matter.
    album(&hub, "z2").await;
    next(&hub, "z1").await;
    when(&hub, "still going", left(88)).await;

    // hum is closed for a while and goes on when it's back. By then it has written down where it was.
    tokio::time::sleep(Duration::from_millis(500)).await;
    let again = |n: u8| {
        let (tx, rx) = mpsc::unbounded_channel();
        let at = if n == 0 { dir.clone() } else { dir.with_extension(n.to_string()) };
        (Hub::new(at, Box::new(move |n, v| drop(tx.send((n.to_string(), v))))), rx)
    };
    let old = hub;
    let (hub, mut rx) = again(0);
    old.call("onward_stop", json!({ "zone": "z1" })).await.unwrap();
    let run = tokio::spawn(hub.clone().run());
    until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    assert_eq!(hub.call("state", json!({})).await.unwrap()["onward"], json!([{ "output": "o1", "from": "Late", "left": 88 }]));
    next(&hub, "z1").await;
    when(&hub, "on again", left(87)).await;

    // The music moves to another room, and the rest with it.
    hub.call("transport", json!({ "method": "transfer_zone", "body": { "from_zone_or_output_id": "z1", "to_zone_or_output_id": "z3" } })).await.unwrap();
    when(&hub, "moved", |v| v["onward"][0]["output"] == "o3").await;
    tokio::time::sleep(Duration::from_secs(3)).await;
    next(&hub, "z3").await;
    when(&hub, "on over there", left(86)).await;

    // Put on something else in another of Roon's apps, and it's over.
    let (other, mut heard) = again(1);
    other.call("set", json!({ "key": "host", "value": "127.0.0.1:19385" })).await.unwrap();
    tokio::spawn(other.clone().run());
    until(&mut heard, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    album(&other, "z3").await;
    when(&hub, "over", |v| v["onward"] == json!([])).await;

    // The same when it's switched off, and what's queued stays.
    hub.call("play", on).await.unwrap();
    when(&hub, "once more", left(90)).await;
    hub.call("set", json!({ "key": "playon", "value": false })).await.unwrap();
    when(&hub, "off", |v| v["onward"] == json!([])).await;
    // And a list that's shorter just ends.
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs[100..], "onward": "Late" })).await.unwrap();
    when(&hub, "all of it", |v| v["onward"] == json!([])).await;
    run.abort();
    let _ = std::fs::remove_dir_all(dir.with_extension("1"));
    let _ = std::fs::remove_dir_all(dir);
}

#[tokio::test(flavor = "multi_thread")]
async fn the_log_says_what_was_slow_and_no_names() {
    let (core, hub, mut rx, dir) = start(19399).await;
    until(&mut rx, "connected", |n, v| n == "status" && v["status"] == "connected").await;
    until(&mut rx, "albums", |n, v| n == "library" && v["kind"] == "albums").await;
    let album = hub.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][0].clone();
    let name = album["t"].as_str().unwrap().to_string();
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [{ "h": "albums", "path": [step(&album)] }] })).await.unwrap();
    let gone = json!({ "h": "named", "path": [{ "i": 0, "t": "Nowhere To Be Found", "s": "Nobody" }] });
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": [gone] })).await.unwrap_err();
    hub.call("transport", json!({ "method": "pause_all", "body": {} })).await.unwrap();
    // Twenty seconds is all it gets; the answer comes a second after that.
    hub.call("transport", json!({ "method": "change_settings", "body": { "zone_or_output_id": "z1", "shuffle": true } })).await.unwrap_err();
    hub.call("note", json!({ "text": format!("Couldn't find \u{201c}{name}\u{201d} in Roon.") })).await.unwrap();
    tokio::time::sleep(Duration::from_millis(1500)).await;
    drop(core);
    until(&mut rx, "lost", |n, v| n == "status" && v["status"] == "searching").await;

    let log = hub.call("log", json!({})).await.unwrap().as_str().unwrap().to_string();
    for part in [
        " started on ",
        "Connection: connected",
        "play now (1 from albums) in room z1: done",
        "Room z1: playing",
        "play now (1 from named) in room z1: failed",
        "transport:2/pause_all took 2.",
        "transport:2/change_settings had no answer in 20.0 s. Last heard from Roon",
        "transport:2/change_settings was answered after all, 21.",
        "change_settings in room z1: failed, after 20.0 s. Roon is slow to answer.",
        "On screen: Couldn't find \u{201c}…\u{201d} in Roon.",
        "Connection: searching. Lost the connection to Roon.",
    ] {
        assert!(log.contains(part), "no {part:?} in\n{log}");
    }
    for private in [name.as_str(), "Nowhere", "Nobody", "127.0.0.1", "t0k3n"] {
        assert!(!log.contains(private), "{private:?} in\n{log}");
    }
    assert!(log.lines().all(|l| l.split(' ').next().unwrap().parse::<u64>().is_ok()));
    let _ = std::fs::remove_dir_all(dir);
}
