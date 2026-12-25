//! hum on two computers, both connected to one pretend Roon Server, and to each other (needs Node).

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use hum_lib::hub::Hub;
use serde_json::{Value, json};

struct Core(Child);
impl Drop for Core {
    fn drop(&mut self) {
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}
fn core(port: u16) -> Core {
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/fake-core.mjs");
    Core(Command::new("node").arg(script).envs([("FAKE_PORT", port.to_string()), ("FAKE_ALBUMS", "20".into()), ("FAKE_SPEED", "40".into()), ("FAKE_APPROVE", "20".into())]).stdout(Stdio::null()).spawn().expect("Node starts"))
}

fn dir(name: &str) -> PathBuf {
    let d = std::env::temp_dir().join(format!("hum-two-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}
/// The one that listens stands for the Mac, the other for the PC.
async fn hum(d: &PathBuf, near: u16, listens: bool, core: u16) -> Arc<Hub> {
    let hub = Hub::new(d.clone(), Box::new(|_, _| {}));
    set(&hub, "nearby", json!({ "port": near, "listens": listens })).await;
    set(&hub, "host", json!(format!("127.0.0.1:{core}"))).await;
    tokio::spawn(hub.clone().run());
    hub
}
async fn set(h: &Arc<Hub>, k: &str, v: Value) {
    h.call("set", json!({ "key": k, "value": v })).await.unwrap();
}
async fn ask(h: &Arc<Hub>, cmd: &str) -> Value {
    h.call(cmd, json!({})).await.unwrap()
}
async fn lists(h: &Arc<Hub>) -> Vec<String> {
    ask(h, "mood_kept").await.as_array().unwrap().iter().map(|l| format!("{} {}", l["id"].as_str().unwrap(), l["q"].as_str().unwrap())).collect()
}
async fn change(h: &Arc<Hub>, put: Value, gone: Value) {
    h.call("mood_keep", json!({ "put": put, "gone": gone })).await.unwrap();
}
async fn setting(h: &Arc<Hub>, k: &str) -> Value {
    ask(h, "state").await["settings"][k].clone()
}
macro_rules! until {
    ($what:expr, $e:expr) => {{
        let since = std::time::Instant::now();
        loop {
            if $e {
                break;
            }
            assert!(since.elapsed() < Duration::from_secs(20), "waited too long for: {}", $what);
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    }};
}
fn plays(l: &[(&str, u64)]) -> String {
    json!(l.iter().map(|(t, at)| json!({ "t": t, "a": "A", "al": "L", "z": "Den", "at": at, "s": 200 })).collect::<Vec<_>>()).to_string()
}
fn titles(v: &Value) -> Vec<&str> {
    v.as_array().unwrap().iter().map(|p| p["t"].as_str().unwrap()).collect()
}
async fn pair(shows: &Arc<Hub>, types: &Arc<Hub>) {
    ask(shows, "together_show").await;
    let code = ask(shows, "together").await["pairing"]["code"].clone();
    // It's read out in two halves.
    let c = code.as_str().unwrap();
    types.call("together_type", json!({ "code": format!("{} {}", &c[..3], &c[3..]) })).await.unwrap();
    until!("both in step", ask(shows, "together").await["on"] == true && ask(types, "together").await["on"] == true);
}

#[tokio::test(flavor = "multi_thread")]
async fn two_become_one_and_part_again() {
    let _core = core(19610);
    let (p, m) = (dir("pc"), dir("mac"));
    std::fs::write(p.join("history.json"), plays(&[("one", 1000), ("two", 1300), ("only pc", 5000)])).unwrap();
    std::fs::write(m.join("history.json"), plays(&[("two", 1302), ("only mac", 9000)])).unwrap();
    std::fs::write(p.join("skips.json"), plays(&[("skipped", 700)])).unwrap();
    let (pc, mac) = (hum(&p, 19611, false, 19610).await, hum(&m, 19611, true, 19610).await);
    set(&pc, "menu.order", json!(["genres", "albums"])).await;
    set(&pc, "genres.own", json!([{ "id": "1", "name": "Loud", "of": ["Rock"] }])).await;
    set(&pc, "tiles", json!(200)).await;
    set(&mac, "menu.order", json!(["radio"])).await;
    set(&mac, "genres.own", json!([{ "id": "2", "name": "Soft", "of": ["Folk"] }])).await;
    set(&mac, "tiles", json!(300)).await;

    // The PC shows the code, though it's also the one that calls.
    pair(&pc, &mac).await;
    let all = ["one", "two", "only pc", "only mac"];
    until!("one history", titles(&ask(&pc, "history").await) == all && titles(&ask(&mac, "history").await) == all);
    until!("the skips", titles(&ask(&mac, "skips").await) == ["skipped"]);
    // The PC has been in use for longer, so its settings count, and nobody's categories get lost.
    for h in [&pc, &mac] {
        until!("the menu", setting(h, "menu.order").await == json!(["genres", "albums"]));
        assert_eq!(setting(h, "genres.own").await.as_array().unwrap().len(), 2);
    }
    assert_eq!((setting(&pc, "tiles").await, setting(&mac, "tiles").await), (json!(200), json!(300)));

    // From here on it's the last change that counts, whoever makes it.
    set(&mac, "menu.order", json!(["albums"])).await;
    until!("a change on the Mac", setting(&pc, "menu.order").await == json!(["albums"]));
    set(&pc, "sort.albums", json!("year")).await;
    until!("a change on the PC", setting(&mac, "sort.albums").await == "year");

    // Both watch the same rooms. What plays there counts once.
    for h in [&pc, &mac] {
        until!("Roon", ask(h, "state").await["status"]["status"] == "connected");
        until!("the albums", !h.call("list", json!({ "kind": "albums" })).await.unwrap()["items"].as_array().unwrap().is_empty());
    }
    let a = pc.call("list", json!({ "kind": "albums" })).await.unwrap()["items"][3].clone();
    let at = json!({ "h": "albums", "path": [{ "i": a["i"], "t": a["t"], "s": a["s"] }] });
    pc.call("play", json!({ "zone": "z1", "act": "now", "refs": [at] })).await.unwrap();
    until!("a few plays", ask(&pc, "history").await.as_array().unwrap().len() >= 7);
    pc.call("transport", json!({ "method": "pause_all", "body": {} })).await.unwrap();
    until!("the same on both", ask(&pc, "history").await == ask(&mac, "history").await);
    // Each noted all of them by itself.
    let own = |d: &PathBuf| serde_json::from_slice::<Vec<Value>>(&std::fs::read(d.join("history.json")).unwrap()).unwrap().iter().filter(|p| p["at"].as_u64() > Some(9000)).count();
    let all = ask(&pc, "history").await.as_array().unwrap().len() - 4;
    assert_eq!((own(&p), own(&m)), (all, all));

    // Cleared on one is cleared on both.
    ask(&mac, "clear_history").await;
    until!("nothing left", ask(&pc, "history").await == json!([]) && ask(&mac, "history").await == json!([]) && ask(&pc, "skips").await == json!([]));

    ask(&pc, "together_end").await;
    until!("no pair", ask(&mac, "together").await["peer"].is_null() && ask(&pc, "together").await["peer"].is_null());
    set(&mac, "menu.order", json!(["home"])).await;
    tokio::time::sleep(Duration::from_millis(300)).await;
    assert_eq!(setting(&pc, "menu.order").await, json!(["albums"]));
}

#[tokio::test(flavor = "multi_thread")]
async fn a_wrong_code_and_what_stays_after_parting() {
    let (p, m) = (dir("pc2"), dir("mac2"));
    std::fs::write(p.join("history.json"), plays(&[("one", 1000), ("two", 1300)])).unwrap();
    std::fs::write(m.join("history.json"), plays(&[("two", 1302), ("three", 9000)])).unwrap();
    // No Roon there: the two don't need it for this.
    let (pc, mac) = (hum(&p, 19621, false, 19620).await, hum(&m, 19621, true, 19620).await);
    let shown = |v: Value| v["pairing"]["code"].as_str().unwrap_or("").to_string();
    ask(&mac, "together_show").await;
    let first = shown(ask(&mac, "together").await);
    let wrong = if first == "111111" { "222222" } else { "111111" };
    assert!(pc.call("together_type", json!({ "code": "12 34" })).await.is_err());
    for _ in 0..3 {
        assert_eq!(shown(ask(&mac, "together").await), first);
        pc.call("together_type", json!({ "code": wrong })).await.unwrap();
        until!("a no", ask(&pc, "together").await["error"].as_str().is_some_and(|e| e.contains("didn't match")));
        assert!(ask(&mac, "together").await["peer"].is_null());
    }
    // After a few wrong ones there's a new code, and the old one is no use.
    until!("a new code", shown(ask(&mac, "together").await) != first);

    pair(&mac, &pc).await;
    until!("one history", titles(&ask(&mac, "history").await) == ["one", "two", "three"]);
    // What came from the other one stays when they part, also after a restart.
    ask(&mac, "together_end").await;
    until!("no pair", ask(&pc, "together").await["peer"].is_null());
    for (h, d) in [(&pc, &p), (&mac, &m)] {
        assert_eq!(titles(&ask(h, "history").await), ["one", "two", "three"]);
        let again = Hub::new((*d).clone(), Box::new(|_, _| {}));
        assert_eq!(titles(&ask(&again, "history").await), ["one", "two", "three"]);
        assert!(!d.join("history.other.json").exists());
    }
    // And doesn't count twice if they become a pair again.
    pair(&pc, &mac).await;
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(titles(&ask(&pc, "history").await), ["one", "two", "three"]);
}

#[tokio::test(flavor = "multi_thread")]
async fn mood_playlists_on_both() {
    let (p, m) = (dir("pc3"), dir("mac3"));
    let list = |id: &str, q: &str, at: u64| json!({ "id": id, "q": q, "at": at, "n": 1, "songs": [{ "t": "one", "k": "tidal_x", "ref": { "h": "albums", "path": [] } }, { "t": "two", "k": "c1" }] });
    // Made before hum kept track of changes, one of them before they had a number.
    let old = json!([list("a", "rain", 300), { "q": "old", "songs": [] }]);
    std::fs::write(p.join("moods.json"), old.to_string()).unwrap();
    std::fs::write(m.join("moods.json"), json!([list("b", "sun", 200)]).to_string()).unwrap();
    let (pc, mac) = (hum(&p, 19631, false, 19630).await, hum(&m, 19631, true, 19630).await);
    let number = ask(&pc, "mood_kept").await[1]["id"].as_str().unwrap().to_string();
    // Deleted before they're a pair: nothing to do with the other one.
    change(&mac, json!([list("c", "gone", 100)]), json!([])).await;
    change(&mac, json!([]), json!(["c"])).await;
    pair(&mac, &pc).await;
    let all = [String::from("a rain"), "b sun".into(), format!("{number} old")];
    until!("all of them", lists(&pc).await == all && lists(&mac).await == all);
    // Covers from TIDAL stay where they are.
    assert_eq!(ask(&pc, "mood_kept").await[0]["songs"][0]["k"], "tidal_x");
    let there = ask(&mac, "mood_kept").await[0]["songs"].clone();
    assert!(there[0]["k"].is_null() && there[0]["t"] == "one" && there[1]["k"] == "c1");

    change(&mac, json!([list("a", "more rain", 300)]), json!(["b"])).await;
    until!("a change and one deleted", lists(&pc).await == ["a more rain".to_string(), format!("{number} old")]);
    change(&pc, json!([list("d", "new", 900)]), json!([])).await;
    until!("a new one first", lists(&mac).await.first().is_some_and(|l| l == "d new"));

    // While they're apart, both go on. What was deleted doesn't come back, and nothing is lost.
    ask(&pc, "together_end").await;
    until!("no pair", ask(&mac, "together").await["peer"].is_null());
    change(&mac, json!([list("e", "alone", 950)]), json!(["d"])).await;
    change(&pc, json!([list("a", "last word", 300)]), json!([])).await;
    pair(&pc, &mac).await;
    let all = ["e alone".to_string(), "a last word".into(), format!("{number} old")];
    until!("the same again", lists(&pc).await == all && lists(&mac).await == all);
}
