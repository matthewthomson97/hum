//! A pretend Roon Server that does what it's asked and never says so. On its own, because it cuts
//! short how long any answer is waited for.

use std::process::{Child, Command, Stdio};
use std::sync::Arc;
use std::sync::atomic::Ordering;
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

fn step(i: &Value) -> Value {
    json!({ "i": i["i"], "t": i["t"], "s": i["s"] })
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

/// Roon does what it's asked and never says so, as it can when a song is slow to load.
#[tokio::test(flavor = "multi_thread")]
async fn done_without_an_answer() {
    hum_lib::moo::PATIENCE.store(1500, Ordering::SeqCst);
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/../tools/fake-core.mjs");
    let _core = Core(Command::new("node").arg(script).envs([("FAKE_PORT", "19397"), ("FAKE_ALBUMS", "20"), ("FAKE_APPROVE", "50"), ("FAKE_MUTE", "play_from_here,control,add")]).stdout(Stdio::null()).spawn().expect("Node starts"));
    let dir = std::env::temp_dir().join(format!("hum-test-slow-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    let hub = Hub::new(dir.clone(), Box::new(|_, _| {}));
    hub.call("set", json!({ "key": "host", "value": "127.0.0.1:19397" })).await.unwrap();
    tokio::spawn(hub.clone().run());
    let mut lists = Value::Null;
    for _ in 0..200 {
        lists = hub.call("list", json!({ "kind": "playlists" })).await.unwrap();
        if lists["items"].as_array().is_some_and(|l| !l.is_empty()) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let p = lists["items"].as_array().unwrap().iter().find(|p| p["t"] == "Late").unwrap();
    let page = hub.call("open", json!({ "ref": { "h": "playlists", "path": [step(p)] } })).await.unwrap();
    let refs: Vec<Value> = page["items"].as_array().unwrap()[1..4].iter().map(|s| json!({ "h": "playlists", "path": [step(p), step(s)] })).collect();
    let queue = |v: &Value| v["queue"]["items"].as_array().unwrap().iter().map(|i| i["queue_item_id"].clone()).collect::<Vec<_>>();

    hub.call("follow", json!({ "zone": "z1" })).await.unwrap();
    // The list goes on although the first song's answer never came, and each song is there once.
    hub.call("play", json!({ "zone": "z1", "act": "now", "refs": refs, "onward": "Late" })).await.unwrap();
    let ids = queue(&when(&hub, "all three", |v| queue(v).len() == 3).await);

    let ask = |method: &str, body: Value| hub.call("transport", json!({ "method": method, "body": body }));
    ask("play_from_here", json!({ "zone_or_output_id": "z1", "queue_item_id": ids[1] })).await.unwrap();
    assert_eq!(queue(&when(&hub, "two left", |v| queue(v).len() == 2).await), ids[1..]);
    // Pausing twice changes nothing the second time, so that isn't known to have worked.
    let pause = json!({ "zone_or_output_id": "z1", "control": "pause" });
    ask("control", pause.clone()).await.unwrap();
    assert!(ask("control", pause).await.unwrap_err().contains("slow to answer"));
    let slow = hub.call("slow", json!({})).await.unwrap();
    assert!(slow.as_array().unwrap().iter().any(|s| s["what"].as_str().unwrap().ends_with("play_from_here")), "{slow}");
    let _ = std::fs::remove_dir_all(dir);
}
