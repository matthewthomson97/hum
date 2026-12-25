//! For tools/look-inside.mjs on a Mac, whose web view can't be looked into from outside. It runs what
//! it's sent in one of hum's windows, so it's only there with the `look` feature, for tests.

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};
use tokio_tungstenite::tungstenite::Message;

/// `{ id, place: [x, y, w, h] }` puts the main window there. Any other message is `{ id, window, js }`, and the answer `{ id, value }`: what the script came to, as JSON.
pub fn open(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let l = tokio::net::TcpListener::bind("127.0.0.1:9222").await.expect("the port for looking inside");
        while let Ok((s, _)) = l.accept().await {
            tauri::async_runtime::spawn(hear(app.clone(), s));
        }
    });
}

async fn hear(app: AppHandle, s: tokio::net::TcpStream) {
    let Ok(ws) = tokio_tungstenite::accept_async(s).await else { return };
    let (mut out, mut questions) = ws.split();
    while let Some(Ok(Message::Text(m))) = questions.next().await {
        let q: Value = serde_json::from_str(&m).unwrap_or_default();
        if let (Ok([x, y, w, h]), Some(main)) = (serde_json::from_value::<[f64; 4]>(q["place"].clone()), app.get_webview_window("main")) {
            let ok = main.set_size(tauri::LogicalSize::new(w, h)).and_then(|_| main.set_position(tauri::LogicalPosition::new(x, y))).is_ok();
            let _ = out.send(Message::text(json!({ "id": q["id"], "value": ok }).to_string())).await;
            continue;
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        let tx = std::sync::Mutex::new(Some(tx));
        let asked = app.get_webview_window(q["window"].as_str().unwrap_or("main")).map(|w| {
            w.eval_with_callback(q["js"].as_str().unwrap_or_default(), move |v| {
                if let Some(tx) = tx.lock().unwrap().take() {
                    let _ = tx.send(v);
                }
            })
        });
        let v = match asked {
            Some(Ok(())) => tokio::time::timeout(std::time::Duration::from_secs(5), rx).await.ok().and_then(|r| r.ok()),
            _ => None,
        };
        let v: Value = v.and_then(|v| serde_json::from_str(&v).ok()).unwrap_or_default();
        if out.send(Message::text(json!({ "id": q["id"], "value": v }).to_string())).await.is_err() {
            return;
        }
    }
}
