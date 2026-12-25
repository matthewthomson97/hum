//! Development only: the app's core without its window, served to a browser.
//! ws://127.0.0.1:1422 takes {id, cmd, args} and sends {id, ok|err} and {event, data}.
//! HUM_BRIDGE is another port than 1422, for a second hum beside the first.
//! http covers come over the same socket as data URLs would be slow, so they get their own port, 1423.

use std::sync::Arc;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::TcpListener;
use tokio::sync::broadcast;
use tokio_tungstenite::tungstenite::Message;

#[tokio::main]
async fn main() {
    let dir = std::env::args().nth(1).unwrap_or(".dev-data".into());
    let (tx, _) = broadcast::channel::<String>(1000);
    let t = tx.clone();
    let hub = hum_lib::hub::Hub::new(dir.into(), Box::new(move |e, d| drop(t.send(json!({ "event": e, "data": d }).to_string()))));
    if let Ok(h) = std::env::var("HUM_HOST") {
        hub.call("set", json!({ "key": "host", "value": h })).await.unwrap();
    }
    tokio::spawn(hub.clone().run());

    let port: u16 = std::env::var("HUM_BRIDGE").ok().and_then(|p| p.parse().ok()).unwrap_or(1422);
    let covers = TcpListener::bind(("127.0.0.1", port + 1)).await.unwrap();
    let h = hub.clone();
    tokio::spawn(async move {
        while let Ok((s, _)) = covers.accept().await {
            tokio::spawn(cover(h.clone(), s));
        }
    });

    let l = TcpListener::bind(("127.0.0.1", port)).await.unwrap();
    println!("bridge ready");
    while let Ok((s, _)) = l.accept().await {
        let (hub, mut events) = (hub.clone(), tx.subscribe());
        tokio::spawn(async move {
            let Ok(ws) = tokio_tungstenite::accept_async(s).await else { return };
            let (mut out, mut inp) = ws.split();
            let (rtx, mut rrx) = tokio::sync::mpsc::unbounded_channel::<String>();
            loop {
                tokio::select! {
                    Ok(e) = events.recv() => if out.send(Message::text(e)).await.is_err() { return },
                    Some(r) = rrx.recv() => if out.send(Message::text(r)).await.is_err() { return },
                    m = inp.next() => {
                        let Some(Ok(m)) = m else { return };
                        let Ok(v) = serde_json::from_slice::<Value>(&m.into_data()) else { continue };
                        let (hub, rtx) = (hub.clone(), rtx.clone());
                        tokio::spawn(async move {
                            let r = hub.call(v["cmd"].as_str().unwrap_or(""), v["args"].clone()).await;
                            let _ = rtx.send(match r {
                                Ok(d) => json!({ "id": v["id"], "ok": d }),
                                Err(e) => json!({ "id": v["id"], "err": e }),
                            }.to_string());
                        });
                    }
                }
            }
        });
    }
}

async fn cover(hub: Arc<hum_lib::hub::Hub>, s: tokio::net::TcpStream) {
    let mut s = BufReader::new(s);
    let mut line = String::new();
    if s.read_line(&mut line).await.is_err() {
        return;
    }
    let path = line.split(' ').nth(1).unwrap_or("").trim_start_matches('/').to_string();
    loop {
        let mut l = String::new();
        if s.read_line(&mut l).await.unwrap_or(0) == 0 || l == "\r\n" {
            break;
        }
    }
    let (key, size) = path.split_once('/').unwrap_or((&path, "300"));
    let (code, body, kind) = match hub.cover(key, size.parse().unwrap_or(300)).await {
        Some((b, k)) => ("200 OK", b, k),
        None => ("404 Not Found", vec![], "text/plain".into()),
    };
    let head = format!("HTTP/1.1 {code}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n", body.len());
    let _ = s.write_all(head.as_bytes()).await;
    let _ = s.write_all(&body).await;
}
