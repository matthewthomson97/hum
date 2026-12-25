# hum

A player for [Roon](https://roon.app), for Windows and the Mac. Rust and [Tauri](https://tauri.app) underneath, React on top.
It controls a Roon Server on the same network through Roon's extension API.

## How it fits together

- `src-tauri/src/hub.rs` is the app without its window: the connection, zones, library, history, and the one `call` the screens use.
- `moo.rs` and `sood.rs` speak Roon's websocket protocol and find servers on the network.
- `browse.rs` walks Roon's lists. Roon's item keys expire, so the app keeps the way to an item instead and walks there again.
- `quality.rs` reads the signal path from the connection Roon's own apps use. It's unofficial, read-only, and off until switched on in Settings.
- `lineup.rs` moves songs in the queue, takes them out and clears it, over that same connection. The extension API can't. Off until switched on in Settings, and it changes nothing if the queue it reads there isn't the one hum shows.
- `lyrics.rs` asks for the words of the playing song over the same unofficial connection. It opens one per song, only while the Lyrics view is up.
- `tidal.rs` reads when things were added on TIDAL, through its official API, and matches them to Roon's lists by name. With permission, `tidal/add.rs` adds songs and albums to the library and playlists there, as the extension API can't; Roon follows when it next syncs. What was saved on TIDAL and isn't in Roon yet is in the lists all the same, found through Roon's search (`src/coming.ts`; `coming`, `look` and `catch_up` in `hub.rs`). TIDAL's developer terms don't allow using any of it with AI, or keeping it for good. `vault.rs` locks the sign-in to the account on the computer.
- `mood.rs` fetches, checks and runs the language model behind mood playlists, and `hub/moods.rs` asks it things. It's off until switched on in Settings, runs on the computer itself, and gets only names and genres as Roon lists them.
- `desktop.rs` has the tray, the mini player and the system's media controls.
- `mac.rs` is what only macOS can say or do. Windows' side of each is in the file that uses it.
- `log.rs` notes what somebody did, what Roon was slow with and what went wrong, in `log.txt` in the data folder, for Copy details in Settings. Names in quotes, addresses and keys are taken out before anything is written, so put names in “quotes” in any error text.
- `nearby.rs` is the line between hum on several computers: it finds the others, pairs with a short code (SPAKE2) and locks each connection (Noise). `hub/together.rs` keeps history, skips, mood playlists and the settings listed there alike over it, and `hub/twice.rs` counts a play that several noted once. Each writes only its own list of plays and keeps a copy of everybody else's. A new one is paired with any of the others, which then introduces it to the rest with keys made up for them; what can't connect directly gets everything passed on. Nothing listens or looks around until a code is shown or typed. hum on Windows only calls, as listening brings up the firewall's question, except after "Show a code for a PC", which is how two PCs pair. Nothing from TIDAL goes along. A new setting stays on its computer unless it's added to `shared`.
- `src/` holds the screens. `store.ts` is everything they show; `logic.ts` the sorting and sums.

Sound on the computer itself comes from Roon Bridge, Roon's own program, because the extension API only controls playback.

## One app, two systems

Windows and the Mac share all of this code, so a change is made once and reaches both.

- Words that differ ("PC", "Ctrl", "by the clock") come from `src/platform.ts`. A test fails when a screen says one of them outright.
- For a key with a letter or an arrow, ask `held(e)`, which is Ctrl on Windows and Cmd on a Mac.
- Rust that needs one system goes behind `#[cfg(windows)]` or `#[cfg(target_os = "macos")]`, with an answer for the other one too.
- What the Mac's window and app need differently is in `src-tauri/tauri.macos.conf.json`. It replaces the whole list of windows, so a change to the one in `tauri.conf.json` goes in both.
- What's new (`src/releaseNotes.ts`) shows each system only its own changes. A note is a text for both, or `{ windows: "…" }` or `{ mac: "…" }` for what changed on one.
- The build tests both with the same checks (`tools/look-inside.mjs`), and only publishes when both pass.

## Working on it

```
npm install
npm test                                # screens' logic
cargo test --manifest-path src-tauri/Cargo.toml   # the rest, against a pretend Roon Server
npm run tauri dev
```

Without a Roon Server, or on Linux: `npm run fake-core`, then in `src-tauri`
`HUM_FAKE=1 HUM_HOST=127.0.0.1:9330 cargo run --example bridge`, then `npm run dev` and open http://localhost:1420.

The mood playlists need a model. Tests use a stand-in, `tools/fake-llama.mjs`. To try the real one on Linux, point `HUM_LLAMA` at
llama.cpp's `llama-server`, and give the pretend server real names with `FAKE_LIBRARY` (see `tools/fake-core.mjs`).

## Releases

Pushing builds nothing. To make a release, run "Build hum" by hand on `main` (Actions, then Run workflow). It builds, tests, signs and publishes both versions under one number, and installed copies offer to update themselves. From any other branch it only builds and tests, and `only` picks one of the two.
The Mac version isn't signed with an Apple developer account, so macOS has to be told once that it may open: System Settings, Privacy & Security, Open Anyway.
This needs one repository secret, `TAURI_SIGNING_PRIVATE_KEY`. If that key is lost, installed copies can't update any more
and have to be installed again by hand.
