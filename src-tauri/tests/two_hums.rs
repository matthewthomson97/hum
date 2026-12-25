//! hum on two computers or three, all connected to one pretend Roon Server, and to each other (needs Node).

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
/// The others that a hum knows, and how many of them it's connected to.
async fn others(h: &Arc<Hub>) -> (usize, usize) {
    let v = ask(h, "together").await;
    let l = v["peers"].as_array().unwrap();
    (l.len(), l.iter().filter(|p| p["on"] == true).count())
}
/// How many of the others' lists of plays there is a copy of.
fn copies(d: &PathBuf) -> usize {
    std::fs::read_dir(d).unwrap().filter(|f| f.as_ref().unwrap().file_name().to_string_lossy().strip_prefix("history.").is_some_and(|n| n != "json")).count()
}
fn kept(d: &PathBuf) -> Value {
    serde_json::from_slice(&std::fs::read(d.join("together.json")).unwrap()).unwrap()
}
async fn pair(shows: &Arc<Hub>, types: &Arc<Hub>) {
    ask(shows, "together_show").await;
    let code = ask(shows, "together").await["pairing"]["code"].clone();
    // It's read out in two halves.
    let c = code.as_str().unwrap();
    let n = (others(shows).await.1, others(types).await.1);
    types.call("together_type", json!({ "code": format!("{} {}", &c[..3], &c[3..]) })).await.unwrap();
    until!("both in step", others(shows).await.1 > n.0 && others(types).await.1 > n.1);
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
    until!("no pair", others(&mac).await.0 == 0 && others(&pc).await.0 == 0);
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
        assert!(others(&mac).await.0 == 0);
    }
    // After a few wrong ones there's a new code, and the old one is no use.
    until!("a new code", shown(ask(&mac, "together").await) != first);

    pair(&mac, &pc).await;
    until!("one history", titles(&ask(&mac, "history").await) == ["one", "two", "three"]);
    // What came from the other one stays when they part, also after a restart.
    ask(&mac, "together_end").await;
    until!("no pair", others(&pc).await.0 == 0);
    for (h, d) in [(&pc, &p), (&mac, &m)] {
        assert_eq!(titles(&ask(h, "history").await), ["one", "two", "three"]);
        let again = Hub::new((*d).clone(), Box::new(|_, _| {}));
        assert_eq!(titles(&ask(&again, "history").await), ["one", "two", "three"]);
        assert_eq!(copies(d), 0);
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
    until!("no pair", others(&mac).await.0 == 0);
    change(&mac, json!([list("e", "alone", 950)]), json!(["d"])).await;
    change(&pc, json!([list("a", "last word", 300)]), json!([])).await;
    pair(&pc, &mac).await;
    let all = ["e alone".to_string(), "a last word".into(), format!("{number} old")];
    until!("the same again", lists(&pc).await == all && lists(&mac).await == all);
}

#[tokio::test(flavor = "multi_thread")]
async fn three_of_them() {
    // Two Macs and a PC, each with something of its own.
    let (p, m, n) = (dir("pc4"), dir("mac4"), dir("mini4"));
    std::fs::write(p.join("history.json"), plays(&[("one", 1000), ("two", 1300), ("only pc", 5000)])).unwrap();
    std::fs::write(m.join("history.json"), plays(&[("two", 1302), ("only mac", 9000)])).unwrap();
    std::fs::write(n.join("history.json"), plays(&[("two", 1301), ("only mini", 7000)])).unwrap();
    let (pc, mac, mini) = (hum(&p, 19641, false, 19640).await, hum(&m, 19641, true, 19640).await, hum(&n, 19642, true, 19640).await);
    let all = [&pc, &mac, &mini];
    set(&pc, "genres.own", json!([{ "id": "1", "name": "Loud", "of": [] }])).await;
    set(&mini, "genres.own", json!([{ "id": "2", "name": "Soft", "of": [] }])).await;
    set(&pc, "menu.order", json!(["genres"])).await;
    set(&mini, "menu.order", json!(["radio"])).await;
    pair(&mac, &pc).await;
    until!("two alike", ask(&mac, "history").await.as_array().unwrap().len() == 4);

    // The third is on another port, so for now it only gets to the Mac: its news comes by way of that.
    set(&mac, "nearby", json!({ "port": 19642, "listens": false })).await;
    pair(&mini, &mac).await;
    let titled = ["one", "two", "only pc", "only mini", "only mac"];
    for h in all {
        until!("one history", titles(&ask(h, "history").await) == titled);
        until!("all three known", others(h).await.0 == 2);
        until!("nobody's categories lost", setting(h, "genres.own").await.as_array().unwrap().len() == 2);
        until!("the menu of those in use the longest", setting(h, "menu.order").await == json!(["genres"]));
    }
    assert_eq!((others(&pc).await, others(&mini).await), ((2, 1), (2, 1)));
    set(&mini, "menu.order", json!(["albums"])).await;
    until!("a change at the far end", setting(&pc, "menu.order").await == json!(["albums"]));
    let list = json!([{ "id": "a", "q": "rain", "at": 1, "n": 1, "songs": [] }]);
    change(&pc, list, json!([])).await;
    until!("a mood playlist at the far end", lists(&mini).await == ["a rain"]);

    // On one network the two get together by themselves, with a key the Mac made up for them.
    set(&pc, "nearby", json!({ "port": 19642, "listens": false })).await;
    for h in all {
        until!("everybody with everybody", others(h).await == (2, 2));
    }
    set(&pc, "menu.order", json!(["home"])).await;
    for h in all {
        until!("a change", setting(h, "menu.order").await == json!(["home"]));
        assert_eq!(titles(&ask(h, "history").await), titled);
    }

    // Taken out on one, it's out everywhere. All keep what they had, and go on.
    let gone = kept(&n)["id"].clone();
    pc.call("together_remove", json!({ "id": gone })).await.unwrap();
    until!("the third on its own", others(&mini).await == (0, 0));
    until!("two left", others(&mac).await == (1, 1) && others(&pc).await == (1, 1));
    set(&mini, "menu.order", json!(["stats"])).await;
    set(&mac, "sort.albums", json!("year")).await;
    until!("a change between the two", setting(&pc, "sort.albums").await == "year");
    for h in all {
        assert_eq!(titles(&ask(h, "history").await), titled);
    }
    assert_eq!((setting(&pc, "menu.order").await, copies(&n)), (json!(["home"]), 0));

    // It may come back, and nothing counts twice.
    pair(&mini, &pc).await;
    for h in all {
        until!("three again", others(h).await == (2, 2));
        until!("the same", titles(&ask(h, "history").await) == titled);
    }
    // Cleared on one is cleared on all, and one that leaves by itself is missed by both.
    ask(&mini, "clear_history").await;
    for h in all {
        until!("nothing left", ask(h, "history").await == json!([]));
    }
    ask(&mac, "together_end").await;
    until!("two left", others(&mini).await == (1, 1) && others(&pc).await == (1, 1) && others(&mac).await == (0, 0));
}

#[tokio::test(flavor = "multi_thread")]
async fn only_pcs() {
    let (a, b, c) = (dir("pc5"), dir("pc6"), dir("pc7"));
    std::fs::write(a.join("history.json"), plays(&[("one", 1000)])).unwrap();
    std::fs::write(c.join("history.json"), plays(&[("two", 2000)])).unwrap();
    let (x, y, z) = (hum(&a, 19651, false, 19650).await, hum(&b, 19651, false, 19650).await, hum(&c, 19651, false, 19650).await);
    let busy = || std::net::TcpListener::bind("0.0.0.0:19651").is_err();
    // Showing a code for a Mac doesn't open anything, and so nothing asks.
    ask(&x, "together_show").await;
    tokio::time::sleep(Duration::from_millis(1500)).await;
    assert!(!busy());
    for other in [&y, &z] {
        x.call("together_show", json!({ "pc": true })).await.unwrap();
        let code = ask(&x, "together").await["pairing"]["code"].clone();
        other.call("together_type", json!({ "code": code })).await.unwrap();
        until!("in step", others(other).await.1 == 1);
    }
    // The other two can't connect, and get everything through the first.
    for h in [&x, &y, &z] {
        until!("all of it", titles(&ask(h, "history").await) == ["one", "two"] && others(h).await.0 == 2);
    }
    let far = ask(&y, "together").await["peers"].as_array().unwrap().iter().find(|p| p["on"] == false).cloned().unwrap();
    assert_eq!(far["through"], true);
    set(&y, "menu.order", json!(["home"])).await;
    until!("from one end to the other", setting(&z, "menu.order").await == json!(["home"]));
    ask(&x, "together_end").await;
    // On its own again it's closed again.
    until!("closed", !busy());
}

/// What 0.10 left behind when it was paired.
#[test]
fn a_pair_from_before() {
    let d = dir("old");
    let old = json!({ "id": "me-1", "peer": { "id": "you-1", "name": "Mac", "listens": true, "at": "192.168.1.5:47864" }, "first": false, "marks": [{ "epoch": "e", "base": 0 }, { "epoch": "f", "base": 0 }], "cleared": 5, "stamps": { "look": 7 }, "looked": 9, "last": 1234 });
    std::fs::write(d.join("together.json"), old.to_string()).unwrap();
    std::fs::write(d.join("history.json"), plays(&[("mine", 1000)])).unwrap();
    std::fs::write(d.join("history.other.json"), json!({ "epoch": "x", "base": 0, "plays": serde_json::from_str::<Value>(&plays(&[("yours", 2000)])).unwrap() }).to_string()).unwrap();
    let run = tokio::runtime::Runtime::new().unwrap();
    // The second time it's from the new files.
    for _ in 0..2 {
        let h = Hub::new(d.clone(), Box::new(|_, _| {}));
        let v = run.block_on(ask(&h, "together"));
        assert_eq!((v["peers"].as_array().unwrap().len(), &v["peers"][0]["name"], &v["peers"][0]["last"]), (1, &json!("Mac"), &json!(1234)));
        assert_eq!(titles(&run.block_on(ask(&h, "history"))), ["mine", "yours"]);
        let k = kept(&d);
        assert_eq!((&k["id"], &k["marks"][0]["epoch"], &k["stamps"]["look"], &k["cleared"]), (&json!("me-1"), &json!("e"), &json!(7), &json!(5)));
    }
    assert!(d.join("history.you-1.json").exists() && !d.join("history.other.json").exists());
}
