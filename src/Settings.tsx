import { useEffect, useState, type ReactNode } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { openUrl } from "@tauri-apps/plugin-opener";
import { inApp } from "./api";
import { Segments, Slider, Toggle } from "./bits";
import { LOOKS, type Look } from "./Now";
import { ask, pick, save, say, use, useSetting } from "./store";
import { checkForUpdates, clearAnswer, installUpdate, useUpdates } from "./updates";

const visit = (url: string) => (inApp ? openUrl(url).catch((e) => say(String(e), true)) : void window.open(url));

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="part"><h2>{title}</h2><div>{children}</div></section>;
}

export function Settings() {
  const look = useSetting<Look>("look", "record"), albums = useSetting("view.albums", "grid"), tiles = useSetting("tiles", 170);
  const quality = useSetting("quality", false), tray = useSetting("tray", false), host = useSetting("host", "");
  const status = use((s) => s.status);
  const [address, setAddress] = useState(host);
  const [auto, setAuto] = useState<boolean>();
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (!inApp) return;
    isEnabled().then(setAuto).catch(() => {});
    getVersion().then(setVersion);
    return clearAnswer;
  }, []);
  return (
    <div className="rows settings">
      <header className="tools"><h1>Settings</h1></header>
      <Part title="Look">
        <div className="line"><span><b>Albums</b><small>How the album library is laid out</small></span><Segments label="Albums" value={albums} options={[["grid", "Covers"], ["shelf", "Shelf"], ["list", "List"]]} onChange={(v) => save("view.albums", v)} /></div>
        <div className="line"><span><b>Now playing</b><small>Click the big cover, or press N, to open it</small></span><Segments label="Now playing" value={look} options={LOOKS} onChange={(v) => save("look", v)} /></div>
        <div className="line"><span><b>Cover size</b></span><Slider label="Cover size" value={tiles} min={120} max={280} step={10} text={(v) => `${v} pixels`} onChange={(v) => save("tiles", v)} onDone={(v) => save("tiles", v)} /></div>
      </Part>
      <Part title="Play on this PC"><ThisPc /></Part>
      <Part title="Stream quality">
        <Toggle on={quality} label="Show what Roon is sending" onChange={(v) => save("quality", v)}
          note="Format, sample rate, bit depth and every step on the way to the speaker. Roon has no official way to share this, so Hum reads it, and only reads it, from the connection Roon's own apps use. A Roon update can break it, and Roon Labs warn that connections like this could slow their server down if they misbehave. Turn it off if Roon ever acts up." />
      </Part>
      <Part title="Windows">
        {auto !== undefined && <Toggle on={auto} label="Start with Windows" note="Waits by the clock until you open it" onChange={(v) => (v ? enable() : disable()).then(() => setAuto(v), (e) => say(String(e), true))} />}
        <Toggle on={tray} label="Keep running when closed" note="Hum stays by the clock, so history and the sleep timer carry on" onChange={(v) => save("tray", v)} />
      </Part>
      <Part title="Roon Server">
        <p>{status.status === "connected" ? <>Connected to <b>{status.core?.name}</b> at {status.host}, version {status.core?.version}.</> : "Not connected."}</p>
        <form className="line" onSubmit={(e) => (e.preventDefault(), save("host", address.trim()))}>
          <span><b>Address</b><small>Only needed if Hum can't find the server by itself, for example 192.168.1.20</small></span>
          <span className="field"><input aria-label="Server address" value={address} placeholder="Found automatically" spellCheck={false} onChange={(e) => setAddress(e.target.value)} /></span>
          <button className="btn">Save</button>
        </form>
      </Part>
      <Part title="Keyboard"><Keys /></Part>
      <Part title="About"><Updates version={version} /></Part>
    </div>
  );
}

/** Roon's API can only steer. To be heard on this PC, Roon needs one of its own programs here. */
function ThisPc() {
  const zones = use((s) => s.zones), zone = use((s) => s.zone);
  const [has, setHas] = useState<string | null>();
  const [name, setName] = useState("");
  const look = () => (inApp ? invoke<string | null>("bridge_installed").then(setHas) : setHas(null));
  useEffect(() => {
    look();
    // Coming back from the installer.
    addEventListener("focus", look);
    return () => removeEventListener("focus", look);
  }, []);
  const pc = zones.find((z) => z.outputs.some((o) => o.display_name === name));
  return (
    <>
      <p>Roon sends sound to this PC through its own free helper, Roon Bridge. It plays the original file bit for bit, up to what your sound card can take, and then this PC shows up under Rooms like any other speaker.</p>
      <ol className="guide">
        <li className={has ? "done" : ""}>
          <b>{has ? `${has} is installed` : "Install Roon Bridge"}</b>
          {!has && <p><button className="btn main" onClick={() => visit("https://roonlabs.com/downloads")}>Open Roon's download page</button> Choose Roon Bridge for Windows.</p>}
        </li>
        <li><b>Turn this PC on in Roon</b><p>In Roon's own app, open Settings, then Audio. Find this PC in the list, press Enable next to the WASAPI line for your headphones or speakers, and give it a name such as “This PC”. If there's an ASIO line for your sound card, that one works too.</p></li>
        <li><b>For full quality, turn on Exclusive Mode</b><p>On the same line, open Device setup and switch Exclusive Mode on. Without it, Windows mixes everything down to one sample rate. With it, other sounds on the PC stay quiet while music plays. <button className="link" onClick={() => visit("https://help.roonlabs.com/portal/en/kb/articles/exclusive-mode")}>Roon's page about it</button></p></li>
        <li><b>Pick it as the room</b>
          <p className="acts wrap">{zones.length ? zones.map((z) => <button key={z.zone_id} className={`btn small ${z.zone_id === zone?.zone_id ? "on" : ""}`} onClick={() => (setName(z.outputs[0].display_name), pick(z))}>{z.display_name}</button>) : "No rooms yet."}</p>
          {pc && <p>Hum now plays in {pc.display_name}, and remembers it.</p>}
        </li>
      </ol>
    </>
  );
}

const KEYS = [["Space", "Play or pause"], ["Ctrl + ← →", "Previous, next"], ["Shift + ← →", "Back or on 10 seconds"], ["Ctrl + ↑ ↓", "Louder, quieter"], ["Ctrl + K", "Search all of Roon"], ["Ctrl + F or /", "Filter this list"], ["N", "Now playing"], ["Q", "Queue"], ["Alt + ←", "Back"], ["1 to 6", "Albums, Artists, Playlists, Tracks, Genres, Radio"], ["F11", "Full screen"]];
function Keys() {
  return <dl className="keys">{KEYS.map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl>;
}

function Updates({ version }: { version: string }) {
  const u = useUpdates();
  return (
    <div className="line">
      <span><b>Hum {version}</b><small>{
        u.kind === "checking" ? "Looking for a new version…" : u.kind === "current" ? "This is the newest version." : u.kind === "unreachable" ? "Couldn't look for updates. Hum tries again later."
          : u.kind === "ready" ? `Version ${u.update.version} is ready.` : u.kind === "downloading" ? `Downloading${u.pct != null ? ` ${u.pct}%` : "…"}` : u.kind === "failed" ? `The update didn't install: ${u.message}` : "Looks for new versions by itself"
      }</small></span>
      {u.kind === "ready" || u.kind === "failed" ? <button className="btn main" onClick={() => installUpdate(u.update)}>{u.kind === "failed" ? "Try again" : "Update and restart"}</button> : <button className="btn" disabled={u.kind === "checking" || u.kind === "downloading" || !inApp} onClick={() => checkForUpdates(true)}>Check now</button>}
      <button className="btn" onClick={() => ask("reconnect")}>Reconnect to Roon</button>
    </div>
  );
}
