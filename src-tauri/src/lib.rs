pub mod art;
pub mod bio;
pub mod browse;
mod desktop;
#[cfg(target_os = "macos")]
mod flight;
pub mod hub;
pub mod lineup;
pub mod log;
#[cfg(feature = "look")]
mod look;
mod lyrics;
#[cfg(target_os = "macos")]
mod mac;
pub mod moo;
mod mood;
mod nearby;
pub mod outside;
mod past;
pub mod quality;
mod screens;
pub mod sood;
mod store;
pub mod tidal;
mod usage;
mod vault;
#[cfg(windows)]
mod win;

use std::sync::Arc;

use serde_json::Value;
use tauri::{Emitter, Manager};

use hub::Hub;

/// Everything the screens ask goes through here (see `Hub::call`).
#[tauri::command]
async fn call(hub: tauri::State<'_, Arc<Hub>>, cmd: String, args: Value) -> Result<Value, String> {
    let hub = hub.inner().clone();
    hub.call(&cmd, args).await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // First, so a second start only brings the open window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| desktop::show(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--minimized"])))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                // Whether to show the window is decided here, not by how it was left.
                .with_state_flags(tauri_plugin_window_state::StateFlags::all() & !tauri_plugin_window_state::StateFlags::VISIBLE & !tauri_plugin_window_state::StateFlags::DECORATIONS)
                // The popout belongs beside the clock, wherever that is.
                .with_denylist(&["popout"])
                .build(),
        )
        .register_asynchronous_uri_scheme_protocol("art", |ctx, req, respond| {
            // art://localhost/<key>/<size>, or http://art.localhost/… on Windows.
            let path = req.uri().path().trim_start_matches('/').to_string();
            let hub = ctx.app_handle().try_state::<Arc<Hub>>().map(|h| h.inner().clone());
            tauri::async_runtime::spawn(async move {
                let (key, size) = path.split_once('/').unwrap_or((&path, "300"));
                let got = match hub {
                    Some(h) => h.cover(key, size.parse().unwrap_or(300)).await,
                    None => None,
                };
                let b = tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
                let r = match got {
                    Some((body, kind)) => b.header("Content-Type", kind).header("Cache-Control", if key.starts_with("tidal_") { "no-store" } else { "max-age=604800" }).body(body),
                    // It may be there the next time.
                    None => b.status(404).header("Cache-Control", "no-store").body(vec![]),
                };
                if let Ok(r) = r {
                    respond.respond(r);
                }
            });
        })
        .invoke_handler(tauri::generate_handler![call, desktop::mini, desktop::asleep, desktop::popout, desktop::bridge_installed, desktop::idle, desktop::lights, desktop::by_lights, desktop::reopen, desktop::keep_on, desktop::cover_screen, desktop::fly, screens::screens])
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            let h = app.handle().clone();
            let hub = Hub::new(
                dir,
                Box::new(move |name, v| {
                    desktop::heard(&h, name, &v);
                    let _ = h.emit(name, v);
                }),
            );
            app.manage(hub.clone());
            hub.log.note(&format!("hum {} on {}", app.package_info().version, std::env::consts::OS));
            #[cfg(target_os = "macos")]
            {
                hub.log.note(&format!("the chip is {}", mac::chip()));
                mac::stay_awake();
            }
            let (log, usual) = (hub.log.clone(), std::panic::take_hook());
            std::panic::set_hook(Box::new(move |p| {
                log.note(&format!("hum itself went wrong: {p}"));
                usual(p);
            }));
            // Made here rather than by Tauri, which would open it before there's a hub to answer it.
            if let Some(main) = app.config().app.windows.first() {
                tauri::WebviewWindowBuilder::from_config(app.handle(), main)?.build()?;
            }
            desktop::setup(app)?;
            #[cfg(feature = "look")]
            look::open(app.handle());
            tauri::async_runtime::spawn(hub.run());
            Ok(())
        })
        .on_window_event(|w, e| {
            desktop::window_event(w, e);
            screens::window_event(w, e);
        })
        .build(tauri::generate_context!())
        .expect("Hum couldn't start")
        .run(|app, e| match e {
            tauri::RunEvent::Exit => {
                if let Some(hub) = app.try_state::<Arc<Hub>>() {
                    hub.past.save();
                }
            }
            // A click on the icon in the Dock, with none of the windows showing.
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen { has_visible_windows: false, .. } => desktop::show(app),
            _ => {}
        });
}
