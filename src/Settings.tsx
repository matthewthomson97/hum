// Settings, laid out like Kal's: pages down the side, the version and updates at their foot.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { disable, enable, isEnabled } from "@tauri-apps/plugin-autostart";
import { openUrl } from "@tauri-apps/plugin-opener";
import { call, inApp } from "./api";
import { Allow } from "./Adding";
import { Lined } from "./Lined";
import { Icon } from "./Icon";
import { span, useHold } from "./listed";
import { useGuard } from "./screens";
import { RAISED, type Raised } from "./raised";
import { useRaised } from "./Backing";
import { Dot, Fold, Segments, Slider, Toggle, useGlide } from "./bits";
import { QualityMark } from "./Mark";
import { TITLES } from "./Library";
import { MenuPage } from "./MenuPage";
import { MoodSettings } from "./Mood";
import { UsagePage } from "./Usage";
import { GROUNDS, laid } from "./grounds";
import { backdrop, MEANS, qualityName } from "./logic";
import { pixels, wash } from "./look";
import { nothing, type Grid } from "./wash";
import { LOOKS, type Look } from "./Now";
import { ABOUT_QUALITY } from "./Player";
import { RELEASES, type Release } from "./releaseNotes";
import type { Kind } from "./types";
import { useRooms } from "./Speaker";
import { ask, clearHistory, get, pick, refresh, save, say, set, use, useSetting, useTiles } from "./store";
import { checkForUpdates, clearAnswer, installUpdate, useUpdates, type UpdateState } from "./updates";
import { visit as thisVisit } from "./visit";

export const visit = (url: string) => (inApp ? openUrl(url).catch((e) => say(String(e), true)) : void window.open(url));

type Tab = "general" | "look" | "menu" | "play" | "sound" | "library" | "mood" | "pc" | "server" | "usage" | "keys" | "notes";
const TABS: [Tab, string, string][] = [
  ["general", "General", "How hum starts, closes and stays up to date."],
  ["look", "Look", "How hum looks and moves."],
  ["menu", "Left menu", "What's in the menu on the left, and in which order."],
  ["play", "Playing", "What happens when you press things."],
  ["sound", "Stream quality", "What Roon sends, from the file to the speaker."],
  ["library", "Library", "What hum knows about your music."],
  ["mood", "Mood playlists", "Playlists from your own library, made for the moment."],
  ["pc", "Sound on this PC", "Hear Roon through this PC, at full quality."],
  ["server", "Roon Server", "The server hum talks to."],
  ["usage", "Usage", "What hum is doing now, and what it takes from this PC."],
  ["keys", "Shortcuts", "Quicker ways to get around."],
  ["notes", "What's new", "What each version brought."],
];
/** Which page Settings opens on. */
export const showSettings = (t: Tab) => set({ settingsTab: t });

export function Settings() {
  const tab = use((s) => s.settingsTab) as Tab;
  // Back and forward return to the page it was on then. While it's open, others can send it to another.
  useLayoutEffect(() => {
    const was = thisVisit().get("tab") as Tab | undefined;
    if (was) showSettings(was);
  }, []);
  useEffect(() => void thisVisit().set("tab", tab), [tab]);
  const [version, setVersion] = useState("");
  const seen = useSetting("seen.notes", ""), list = useGlide(tab);
  const [, name, lead] = TABS.find(([t]) => t === tab)!;
  useEffect(() => {
    if (inApp) getVersion().then(setVersion);
  }, []);
  const choose = (t: Tab) => {
    showSettings(t);
    if (t === "notes" && seen !== RELEASES[0].version) save("seen.notes", RELEASES[0].version);
  };
  const Page = PAGES[tab];
  return (
    <div className="settings">
      <div className="setside">
        <h1>Settings<Dot /></h1>
        <div role="tablist" aria-label="Settings" aria-orientation="vertical" ref={list} className="settabs"
          onKeyDown={(e) => {
            const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
            if (!by) return;
            e.preventDefault();
            const n = (TABS.findIndex(([t]) => t === tab) + by + TABS.length) % TABS.length;
            choose(TABS[n][0]);
            e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]")[n].focus();
          }}>
          <i className="glide" />
          {TABS.map(([t, label]) => (
            <button key={t} role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} className={`navb ${t === tab ? "on" : ""}`} onClick={() => choose(t)}>
              {label}{t === "notes" && seen !== RELEASES[0].version && <span className="fresh" title="Not read yet" />}
            </button>
          ))}
        </div>
        <Updates version={version} />
      </div>
      <div className="setbody" role="tabpanel" aria-label={name} key={tab}>
        <Lined />
        <h2>{name}<Dot /></h2>
        <p className="lead-in">{lead}</p>
        <div className="setpage"><Page /></div>
      </div>
    </div>
  );
}

const PAGES: Record<Tab, () => ReactNode> = { general: General, look: LookPage, menu: MenuPage, play: Playing, sound: Sound, library: LibraryPage, mood: MoodSettings, pc: ThisPc, server: Server, usage: UsagePage, keys: Keys, notes: Notes };

const NONE: string[] = [];
function Part({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  // Folded headings stay folded, here and the next time.
  const folded = useSetting<string[]>("folded", NONE), open = !folded.includes(title);
  return (
    <section className={`part folds ${open ? "" : "shut"}`}>
      <h3><button aria-expanded={open} onClick={() => save("folded", open ? [...folded, title] : folded.filter((t) => t !== title))}>{title}<Icon name="collapse" size={14} /></button></h3>
      <Fold open={open}><div className="inpart">{note && <p className="note">{note}</p>}{children}</div></Fold>
    </section>
  );
}
function Line({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return <div className="line"><span><b>{title}</b>{note && <small>{note}</small>}</span>{children}</div>;
}

// ---- General ----

function General() {
  const tray = useSetting("tray", false), top = useSetting("mini.top", true), look = useSetting("updates", true), first = useSetting("room.first", ""), page = useSetting("page.first", "home");
  const rooms = use((s) => s.zones).flatMap((z) => z.outputs), names = useRooms();
  const [auto, setAuto] = useState<boolean>();
  useEffect(() => {
    if (inApp) isEnabled().then(setAuto).catch(() => {});
  }, []);
  return (
    <>
      <Part title="When hum opens">
        <Line title="Page">
          <select aria-label="Page to open on" value={page} onChange={(e) => save("page.first", e.target.value)}>
            {["home", "discover", "albums", "artists", "playlists", "tracks", "genres", "radio", "history", "stats"].map((k) => <option key={k} value={k}>{TITLES[k as Kind] ?? k[0].toUpperCase() + k.slice(1)}</option>)}
          </select>
        </Line>
        <Line title="Room">
          <select aria-label="Room to open with" value={first} onChange={(e) => save("room.first", e.target.value)}>
            <option value="">The one used last</option>
            {rooms.map((o) => <option key={o.output_id} value={o.output_id}>{names.out(o)}</option>)}
            {first && !rooms.some((o) => o.output_id === first) && <option value={first}>A room that's off now</option>}
          </select>
        </Line>
      </Part>
      <Part title="Starting and closing">
        {auto !== undefined && <Toggle on={auto} label="Start with Windows" note="Waits by the clock until you open it" onChange={(v) => (v ? enable() : disable()).then(() => setAuto(v), (e) => say(String(e), true))} />}
        <Toggle on={tray} label="Keep running when closed" note="hum stays by the clock, so history, the sleep timer and a list that keeps playing carry on" onChange={(v) => save("tray", v)} />
      </Part>
      <Part title="Mini player">
        <Toggle on={top} label="Stays on top" note="Above other windows, from the next time it opens" onChange={(v) => save("mini.top", v)} />
      </Part>
      <Part title="Updates">
        <Toggle on={look} label="Look for updates by itself" note="A button appears at the top when there's a new version. Nothing installs until you press it" onChange={(v) => save("updates", v)} />
      </Part>
    </>
  );
}

// ---- Look ----

/** Small drawings of each choice, so there's no need to try them all to know them. */
const PICTURES: Record<string, ReactNode> = {
  grid: [0, 1, 2, 3, 4, 5].map((n) => <rect key={n} x={14 + (n % 3) * 32} y={9 + Math.floor(n / 3) * 29} width="26" height="23" rx="2" opacity={0.85 - (n % 4) * 0.17} />),
  shelf: <>{[0, 1, 2, 3, 4, 5, 6].map((n) => <rect key={n} x={n < 3 ? 10 + n * 10 : 33 + n * 10} y="10" width="8" height="48" rx="1" opacity={0.3 + (n % 3) * 0.15} />)}<rect x="41" y="10" width="20" height="48" rx="2" opacity="0.95" /></>,
  list: [0, 1, 2, 3].map((n) => <g key={n}><rect x="12" y={9 + n * 14} width="10" height="10" rx="1.5" opacity="0.85" /><rect x="28" y={11 + n * 14} width={64 - n * 9} height="3" rx="1.5" opacity="0.7" /><rect x="28" y={16 + n * 14} width="26" height="2" rx="1" opacity="0.35" /></g>),
  record: <><circle cx="68" cy="34" r="24" opacity="0.28" /><circle cx="68" cy="34" r="17" fill="none" stroke="currentColor" opacity="0.5" /><circle cx="68" cy="34" r="8" opacity="0.8" /><rect x="18" y="10" width="48" height="48" rx="2" opacity="0.92" /></>,
  title: <><rect x="12" y="14" width="86" height="13" rx="2" opacity="0.92" /><rect x="12" y="32" width="38" height="13" rx="2" opacity="0.92" /><rect x="50" y="32" width="30" height="13" rx="2" opacity="0.35" /><rect x="12" y="52" width="9" height="9" rx="1" opacity="0.6" /><rect x="25" y="55" width="30" height="3" rx="1.5" opacity="0.5" /></>,
  cover: <><rect x="12" y="9" width="50" height="50" rx="2" opacity="0.92" /><rect x="70" y="26" width="30" height="7" rx="1.5" opacity="0.8" /><rect x="70" y="38" width="20" height="3" rx="1.5" opacity="0.45" /></>,
  lyrics: <><rect x="10" y="20" width="28" height="28" rx="2" opacity="0.92" /><rect x="48" y="11" width="40" height="5" rx="2" opacity="0.3" /><rect x="48" y="23" width="52" height="8" rx="2" opacity="0.92" /><rect x="48" y="38" width="44" height="5" rx="2" opacity="0.45" /><rect x="48" y="50" width="32" height="5" rx="2" opacity="0.3" /></>,
  tint: <>{[0, 1, 2].map((n) => <rect key={n} x={12 + n * 30} y="9" width="25" height="22" rx="2" opacity="0.3" />)}<rect x="12" y="37" width="25" height="22" rx="2" opacity="0.3" /><rect x="50" y="21" width="50" height="38" rx="5" opacity="0.92" /></>,
  fade: <>{[0, 1, 2].map((n) => <rect key={n} x={12 + n * 30} y="9" width="25" height="22" rx="2" opacity={n ? 0.14 : 0.3} />)}<rect x="12" y="37" width="25" height="22" rx="2" opacity="0.3" /><rect x="52" y="24" width="26" height="6" rx="2" opacity="0.92" /><rect x="52" y="37" width="44" height="4" rx="2" opacity="0.7" /><rect x="52" y="46" width="36" height="4" rx="2" opacity="0.7" /><rect x="52" y="55" width="40" height="4" rx="2" opacity="0.7" /></>,
  side: <>{[0, 1, 2, 3].map((n) => <rect key={n} x={12 + (n % 2) * 28} y={9 + Math.floor(n / 2) * 28} width="23" height="22" rx="2" opacity="0.3" />)}<rect x="72" y="10" width="20" height="6" rx="2" opacity="0.92" />{[0, 1, 2, 3].map((n) => <rect key={n} x="72" y={23 + n * 10} width={28 - (n % 2) * 8} height="4" rx="2" opacity="0.7" />)}</>,
};
function Pictured<T extends string>({ label, value, options, onChange, picture }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void; picture?: (v: T) => ReactNode }) {
  return (
    <div className="pictured" role="radiogroup" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} role="radio" aria-checked={v === value} className={v === value ? "on" : ""} onClick={() => onChange(v)}>
          {picture ? picture(v) : <svg viewBox="0 0 110 68" fill="currentColor" aria-hidden="true">{PICTURES[v]}</svg>}{text}
        </button>
      ))}
    </div>
  );
}

/** A background in small, the one from the cover with the colours it has now. */
function Ground({ id }: { id: string }) {
  const ref = useRef<HTMLCanvasElement>(null), key = use((s) => (id === "cover" ? s.shown?.image_key : undefined));
  useEffect(() => {
    let old = false;
    const draw = ({ n, v }: Grid) => {
      const x = ref.current?.getContext("2d"), px = new ImageData(n, n);
      if (old || !x) return;
      for (let i = 0; i < n * n; i++) px.data.set([v[i * 3], v[i * 3 + 1], v[i * 3 + 2], 255], i * 4);
      x.putImageData(px, -Math.round((n - 40) / 2), -Math.round((n - 25) / 2));
    };
    if (id !== "cover") draw(laid(id));
    else if (!key) draw(nothing());
    else pixels(key).then(({ img, px }) => draw((px && wash(img, backdrop(px))) || nothing()), () => draw(nothing()));
    return () => void (old = true);
  }, [id, key]);
  return <canvas ref={ref} width={40} height={25} aria-hidden="true" />;
}

function LookPage() {
  const look = useSetting<Look>("look", "record"), albums = useSetting("view.albums", "grid"), tiles = useTiles();
  const records = useSetting("records", "mixed"), glass = useSetting("glass", "cover"), moves = useSetting("moves", true), pull = useSetting("pull", true), raised = useRaised();
  return (
    <>
      <Part title="Albums">
        <Pictured label="Albums" value={albums} options={[["grid", "Covers"], ["shelf", "Shelf"], ["list", "List"]]} onChange={(v) => save("view.albums", v)} />
        <Line title="Cover size" note="Of artists, playlists and songs too. They grow or shrink a little to fill the window"><Slider label="Cover size" value={tiles} min={120} max={340} step={10} text={(v) => `${v} pixels`} onChange={(v) => save("tiles", v)} onDone={(v) => save("tiles", v)} /></Line>
      </Part>
      <Part title="Now playing" note="Click the big cover, or press N, to open it.">
        <Pictured label="Now playing" value={look} options={LOOKS} onChange={(v) => save("look", v)} />
        <Line title="Records" note="Coloured, marbled and see-through vinyl in the colours of the cover, always the same for an album. Click the label of a record to pick another"><Segments label="Records" value={records} options={[["mixed", "All kinds"], ["black", "Always black"]]} onChange={(v) => save("records", v)} /></Line>
      </Part>
      <Part title="Pop-outs" note="Rooms, stream quality, the sleep timer and the lyrics, when you open them from the bar. At the side they take turns with the queue, and on an ultrawide window both fit.">
        <Pictured<Raised> label="Pop-outs" value={raised} options={RAISED} onChange={(v) => save("raised", v)} />
      </Part>
      <Part title="Background" note="Takes its colours from the cover that's playing, or always stays the same. Black is fully black, which on an OLED screen means off.">
        <Pictured label="Background" value={glass} options={[["cover", "From the cover"], ...Object.entries(GROUNDS).map(([k, g]): [string, string] => [k, g.name])]} onChange={(v) => save("glass", v)} picture={(v) => <Ground id={v} />} />
      </Part>
      <Part title="Movement">
        <Toggle on={moves} label="Move smoothly" note="Pages, covers and buttons ease from one place to the next. Always off when Windows' animation effects are off" onChange={(v) => save("moves", v)} />
        <Toggle on={pull} label="The wave follows the mouse" note="It bends a little where the mouse rests on it. Clicking and dragging to move through the song work either way" onChange={(v) => save("pull", v)} />
      </Part>
      <Resting />
    </>
  );
}

const PROTECTS = "For OLED screens. After a minute alone in now playing, the controls fade and the rest moves over by a pixel now and then. The other pages stay still. In Drift the cover and title wander; with this off they stay in the middle. The small screen at the top of now playing turns it on and off too";
/** For screens that remember what stood still on them. */
function Resting() {
  const guard = useGuard(), after = useSetting("drift.after", "0"), awake = useSetting("drift.awake", true);
  return (
    <Part title="Drift, and looking after the screen" note="Drift is a dark, full screen view to leave running, with the cover and title on the move as long as burn-in protection is on. Pick it in now playing, or press D. Esc leaves it.">
      <Line title="Open Drift by itself" note="When music plays, hum is in front and nobody has touched the PC for a while. Moving the mouse brings hum back">
        <select aria-label="Open Drift by itself" value={after} onChange={(e) => save("drift.after", e.target.value)}>
          {[["0", "Never"], ["2", "After 2 minutes"], ["5", "After 5 minutes"], ["10", "After 10 minutes"], ["20", "After 20 minutes"]].map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </Line>
      <Toggle on={awake} label="Keep the screen on in Drift" note="Only while music plays. Off, Windows turns the screen off when it always does" onChange={(v) => save("drift.awake", v)} />
      {guard.screens.length ? <Line title="Burn-in protection" note={`${PROTECTS}. Each monitor keeps its own choice`}>{null}</Line> : <Toggle on={guard.on} label="Burn-in protection" note={PROTECTS} onChange={(v) => guard.turn(v)} />}
      {guard.screens.map((s) => <Toggle key={s.id} on={guard.at(s)} label={s.name} note={s.here ? "hum is on this one" : undefined} onChange={(v) => guard.turn(v, s)} />)}
    </Part>
  );
}

// ---- Playing ----

/** Switching it on first looks whether hum understands this Roon's queue, which changes nothing. */
function EditQueue() {
  const on = useSetting("queueedit", false), [busy, setBusy] = useState(false), zone = use((s) => s.zone?.zone_id), some = use((s) => s.queue.length > 0);
  const turn = async (v: boolean) => {
    if (!v) return void save("queueedit", false);
    if (!zone || !some) return say("Queue some songs first, so hum can check that it reads Roon's queue right.", true);
    setBusy(true);
    const r = await ask<{ songs: number; known: number; played: number; number: string | null }>("queue_edit", { zone, change: "look" });
    setBusy(false);
    if (!r) return;
    save("queue.look", r);
    save("queueedit", true).then(() => say(`Checked against ${r.songs} song${r.songs === 1 ? "" : "s"}. You can move songs in the queue now`));
  };
  return <Toggle on={on || busy} label="Move songs and take them out" note={busy ? "Checking the queue. Nothing is changed…" : "Drag songs, remove them or clear the queue. Roon has no official way for this, so hum does it over the connection Roon's own apps use. It connects for the change and hangs up 20 seconds later. It checks the queue first and changes nothing else. A Roon update can break it, and then it switches itself off."} onChange={(v) => !busy && void turn(v)} />;
}

function Playing() {
  const tap = useSetting("tap", "now"), on = useSetting("playon", true), skip = useSetting("skip", "10");
  return (
    <>
      <Part title="Songs">
        <Line title="Clicking a song" note="The rest is always in its menu, under the three dots"><Segments label="Clicking a song" value={tap} options={[["now", "Plays it"], ["next", "Plays it next"], ["queue", "Adds it to the queue"]]} onChange={(v) => save("tap", v)} /></Line>
        {tap === "now" && <Toggle on={on} label="Keep playing" note="Clicking a song in a list also plays the songs below it, in the order they're shown. The next 50 go into the queue, and hum adds another each time one is over. The button above a list of songs switches this too" onChange={(v) => save("playon", v)} />}
        <Line title="Shift and the arrows" note="How far they skip in a song"><Segments label="How far to skip" value={skip} options={[["5", "5 s"], ["10", "10 s"], ["30", "30 s"]]} onChange={(v) => save("skip", v)} /></Line>
      </Part>
      <Part title="The queue">
        <EditQueue />
      </Part>
    </>
  );
}

// ---- Sound ----

function Sound() {
  const quality = useSetting("quality", false), marked = use((s) => s.mqa.length);
  return (
    <>
      <section className="part">
        <Toggle on={quality} label="Show what Roon is sending" note={ABOUT_QUALITY} onChange={(v) => save("quality", v)} />
      </section>
      <Part title="MQA" note="TIDAL no longer says which songs are MQA, and sends them as ordinary FLAC. Roon notices when one plays, so with the switch above on, hum gives those songs the label MQA from then on, and the rest of their album too until it has played.">
        <Line title="Songs you haven't played yet" note="Make a playlist named MQA in Roon and put the songs in that Roon lists as MQA. hum labels everything in it. Roon's list can be behind, so a song that plays without MQA loses the label">{marked > 0 ? `${marked.toLocaleString()} songs` : null}</Line>
      </Part>
      <Part title="The colours">
        <dl className="colours">{(["lossless", "enhanced", "high", "low"] as const).map((q) => <div key={q} className={`q-${q}`}><QualityMark q={q} /><dt>{qualityName(q)}</dt><dd>{MEANS[q]}</dd></div>)}</dl>
      </Part>
    </>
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
  const names = useRooms(), pc = zones.find((z) => z.outputs.some((o) => o.display_name === name));
  return (
    <section className="part">
      <p>Roon sends sound to this PC through its own free helper, Roon Bridge. It plays the original file bit for bit, up to what your sound card can take, and then this PC shows up under Rooms like any other speaker.</p>
      <ol className="guide">
        <li className={has ? "done" : ""}>
          <b>{has ? `${has} is installed` : "Install Roon Bridge"}</b>
          {!has && <p><button className="btn main" onClick={() => visit("https://roonlabs.com/downloads")}>Open Roon's download page</button> Choose Roon Bridge for Windows.</p>}
        </li>
        <li><b>Turn this PC on in Roon</b><p>In Roon's own app, open Settings, then Audio. Find this PC in the list, press Enable next to the WASAPI line for your headphones or speakers, and give it a name such as “This PC”. If there's an ASIO line for your sound card, that one works too.</p></li>
        <li><b>For full quality, turn on Exclusive Mode</b><p>On the same line, open Device setup and switch Exclusive Mode on. Without it, Windows mixes everything down to one sample rate. With it, other sounds on the PC stay quiet while music plays. <button className="link" onClick={() => visit("https://help.roonlabs.com/portal/en/kb/articles/exclusive-mode")}>Roon's page about it</button></p></li>
        <li><b>Pick it as the room</b>
          <p className="acts wrap">{zones.length ? zones.map((z) => <button key={z.zone_id} className={`btn small ${z.zone_id === zone?.zone_id ? "on" : ""}`} onClick={() => (setName(z.outputs[0].display_name), pick(z))}>{names.room(z)}</button>) : "No rooms yet."}</p>
          {pc && <p>hum now plays in {names.room(pc)}, and remembers it.</p>}
        </li>
      </ol>
    </section>
  );
}

// ---- Library ----

function LibraryPage() {
  const lists = use((s) => s.lists), busy = use((s) => s.indexing), n = use((s) => s.history.length), on = use((s) => s.status.status === "connected");
  const outside = useSetting("newmusic", true), hidden = useSetting<string[]>("notforme", []);
  const [sure, setSure] = useState(false);
  const KINDS = ["albums", "artists", "playlists"] as const, reading = KINDS.some((k) => busy[k]);
  const said = KINDS.filter((k) => lists[k]).map((k) => `${lists[k]!.total.toLocaleString()} ${k}`).join(", ");
  return (
    <>
      <Part title="Your music">
        <Line title={said || "Nothing read yet"} note="hum reads your library again each time it connects. Do it now if something new is missing">
          <button className="btn" disabled={reading || !on} onClick={() => Promise.all(KINDS.map(refresh)).then(() => say("Read again"))}>{reading ? "Reading…" : "Read again"}</button>
        </Line>
      </Part>
      <TidalDates />
      <Part title="New music">
        <Toggle on={outside} label="Look for artists you don't have" note="Sends the names of some of your artists to MusicBrainz and ListenBrainz, two open music databases. When and how often you play them isn't sent" onChange={(v) => save("newmusic", v)} />
        {hidden.length > 0 && <Line title={`${hidden.length} artist${hidden.length === 1 ? "" : "s"} marked not for me`}><button className="btn" onClick={() => save("notforme", [])}>Suggest them again</button></Line>}
      </Part>
      <Part title="History" note="Roon doesn't share what was played before, so hum keeps its own record on this PC. Stats, Discover and sorting by plays use it.">
        <Line title={`${n.toLocaleString()} play${n === 1 ? "" : "s"} remembered`} note={sure ? "This can't be undone." : undefined}>
          {sure ? <><button className="btn" onClick={() => setSure(false)}>Keep it</button><button className="btn main" onClick={() => clearHistory().then(() => setSure(false))}>Clear it</button></> : <button className="btn" disabled={!n} onClick={() => setSure(true)}>Clear history</button>}
        </Line>
      </Part>
    </>
  );
}

/** Where TIDAL sends the browser back to: the same as in tidal.rs. */
const BACK = "http://127.0.0.1:47863/tidal";
/** Roon knows when things were added but doesn't tell. TIDAL does, to an app of one's own. */
function TidalDates() {
  const t = use((s) => s.tidal), saved = useSetting("tidal.id", "");
  const [id, setId] = useState(saved), [mixes, setMixes] = useState(true), [adds, setAdds] = useState(true);
  const connect = () => call<string>("tidal_connect", { id, mixes, adds }).then(visit, (e) => say(String(e), true));
  const hold = useHold(), read = t && (hold ? `TIDAL asked for a break. hum goes on by itself in ${span(hold)}` : t.reading ? `Reading ${t.reading.kind}${t.reading.done ? `, ${t.reading.done.toLocaleString()} so far` : ""}…` : `Has dates for ${t.albums.toLocaleString()} albums${t.albums > t.saved ? ` (${t.saved.toLocaleString()} you saved, the rest from songs you saved)` : ""}, ${t.tracks.toLocaleString()} songs and ${t.playlists.toLocaleString()} playlists`);
  return (
    <Part title="TIDAL" note={<>Lets you sort albums, songs, playlists and what's in them by when you added them on <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button>, and adds TIDAL's own mixes to the TIDAL page and what's popular to the pages of artists. With your permission, hum can also add songs and albums to your library and playlists there. It never removes anything, and keeps the dates on this PC until you disconnect.</>}>
      {t?.on ? (
        <>
        <Line title="Connected to TIDAL" note={<>{t.error ?? read}{!t.recommends && !t.reading && !t.error && ". TIDAL's mixes aren't included. For those, disconnect and connect again with recommendations.read switched on in your app"}</>}>
          <button className="btn" disabled={!!t.reading} onClick={() => ask("refresh", { kind: "albums" })}>Check now</button>
          <button className="btn" onClick={() => ask("tidal_disconnect")}>Disconnect</button>
        </Line>
        {t.adds ? <Line title="Adding is allowed" note="Right-click a song or album, or select several, to add them to your library or a playlist. It happens on TIDAL, and Roon shows it after its next TIDAL sync. Roon has a button to sync right away, in its own Settings, under Services" /> : <><Line title="Add songs and albums from hum" note="To your library and playlists. hum may only look so far, and this lets it add as well" /><Allow /></>}
        </>
      ) : (
        <>
          <ol className="guide">
            <li><b>Make an app on TIDAL</b><p><button className="btn" onClick={() => visit("https://developer.tidal.com/dashboard")}>Open TIDAL's developer dashboard</button> Sign in with your usual account and create an app. It's free.</p></li>
            <li><b>Set it up</b><p>In the app's settings, add the redirect URI <code>{BACK}</code> <button className="link" onClick={() => navigator.clipboard.writeText(BACK).then(() => say("Copied"), () => say("Couldn't copy that.", true))}>Copy</button> and switch on the scopes <code>collection.read</code>, <code>playlists.read</code> and, for the mixes, <code>recommendations.read</code>. To add songs from hum, also <code>collection.write</code>, <code>playlists.write</code> and <code>search.read</code>. Save.</p></li>
            <li><b>Paste its Client ID here</b><p>Not the Client Secret, which hum doesn't need.</p></li>
          </ol>
          <Toggle on={mixes} label="Include TIDAL's mixes" note="Turn this off if you left out recommendations.read" onChange={setMixes} />
          <Toggle on={adds} label="Let hum add songs and albums" note="To your library and playlists. Turn this off if you left out the last three" onChange={setAdds} />
          <form className="line" onSubmit={(e) => (e.preventDefault(), connect())}>
            <span><b>Client ID</b><small role="status">{t?.waiting ? "Waiting for you to sign in, in your browser" : (t?.error ?? "Your browser opens, for you to sign in to TIDAL there")}</small></span>
            <span className="field"><input aria-label="TIDAL Client ID" value={id} spellCheck={false} autoComplete="off" onChange={(e) => setId(e.target.value)} /></span>
            {t?.waiting ? <button type="button" className="btn" onClick={() => ask("tidal_cancel")}>Cancel</button> : <button className="btn main" disabled={!id.trim()}>Connect</button>}
          </form>
        </>
      )}
    </Part>
  );
}

// ---- The server, and shortcuts ----

function Server() {
  const status = use((s) => s.status), host = useSetting("host", "");
  const [address, setAddress] = useState(host);
  const on = status.status === "connected";
  return (
    <Part title="Connection">
      <Line title={on ? (status.core?.name ?? "Connected") : "Not connected"} note={on ? `Connected at ${status.host}, version ${status.core?.version}` : status.note}><button className="btn" onClick={() => ask("reconnect")}>Reconnect</button></Line>
      <form className="line" onSubmit={(e) => (e.preventDefault(), save("host", address.trim())?.then(() => say("Saved")))}>
        <span><b>Address</b><small>Only needed if hum can't find the server by itself, for example 192.168.1.20</small></span>
        <span className="field"><input aria-label="Server address" value={address} placeholder="Found automatically" spellCheck={false} onChange={(e) => setAddress(e.target.value)} /></span>
        <button className="btn" disabled={address.trim() === host}>Save</button>
      </form>
    </Part>
  );
}

function Keys() {
  const skip = useSetting("skip", "10");
  const KEYS = [["Space", "Play or pause"], ["Ctrl + ← →", "Previous, next"], ["Shift + ← →", `Back or on ${skip} seconds`], ["Ctrl + ↑ ↓", "Louder, quieter"], ["Ctrl + K", "Search all of Roon"], ["Ctrl + F or /", "Filter this list"], ["N", "Now playing"], ["D", "Drift"], ["Q", "Queue"], ["L", "Lyrics"], ["Alt + ←", "Back"], ["1 to 6", "Albums, Artists, Playlists, Tracks, Genres, Radio"], ["F11", "Full screen"]];
  return <section className="part"><dl className="keys">{KEYS.map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}</dl></section>;
}

/** The newest version is open at its subjects, and older ones are a line each. Opening a subject
 *  shows its details. */
function Notes() {
  const [version, setVersion] = useState("");
  useEffect(() => {
    if (inApp) getVersion().then(setVersion);
  }, []);
  return RELEASES.map((r, i) => <ReleaseNotes key={r.version} r={r} latest={!i} mine={version.startsWith(`${r.version}.`)} />);
}
function ReleaseNotes({ r, latest, mine }: { r: Release; latest: boolean; mine: boolean }) {
  const [open, setOpen] = useState(latest), [shown, setShown] = useState("");
  const list = (notes: string[]) => <ul className="notes">{notes.map((n) => <li key={n}>{n}</li>)}</ul>;
  const head = <><b className="v">{r.version}</b><span><b>{r.headline}</b><small>{r.date}{mine && ", this version"}</small></span></>;
  const body = r.groups ? (
    <ul className="subjects">
      {r.groups.map((g) => (
        <li key={g.title}>
          <button className="opens" aria-expanded={shown === g.title} onClick={() => setShown(shown === g.title ? "" : g.title)}><span><b>{g.title}</b><small>{g.gist}</small></span><Icon name="collapse" size={14} /></button>
          <Fold open={shown === g.title}>{list(g.notes)}</Fold>
        </li>
      ))}
    </ul>
  ) : list(r.notes ?? []);
  return (
    <section className={`release ${latest ? "latest" : ""}`}>
      {latest ? <div className="opens">{head}</div> : <button className="opens" aria-expanded={open} onClick={() => setOpen(!open)}>{head}<Icon name="collapse" size={14} /></button>}
      {latest ? body : <Fold open={open}>{body}</Fold>}
    </section>
  );
}

// ---- Updates, at the foot of every page ----

function answer(u: UpdateState) {
  switch (u.kind) {
    case "idle": return "";
    case "checking": return "Checking…";
    case "current": return "This is the newest version.";
    case "unreachable": return "Couldn't check. Are you online?";
    case "ready": return `Version ${u.update.version} is ready.`;
    case "downloading": return `Downloading${u.pct != null ? ` ${u.pct}%` : "…"}`;
    case "failed": return `The update didn't install: ${u.message}`;
  }
}
async function copyDetails(version: string) {
  const slow = await call("slow").catch(() => null);
  const { status, zones, quality, settings, lists, tidal, marks } = get();
  type Missed = { what?: unknown; roon?: { song?: unknown } };
  const missed = ((settings["queue.missed"] ?? []) as Missed[]).map(({ what: _, roon, ...m }) => ({ ...m, roon: roon && { ...roon, song: undefined } }));
  // The server's address and the names of songs stay out of it.
  const details = { hum: version, roon: status.core?.version, status: status.status, albums: lists.albums?.total, rooms: zones.map((z) => ({ state: z.state, outputs: z.outputs.length })), quality: { note: quality.note, paths: Object.values(quality.paths) }, unplayable: { failed: marks.filter((m) => m.at).length, tidal: marks.filter((m) => !m.at).length }, tidal: tidal?.on ? { reading: tidal.reading, error: tidal.error, hold: tidal.hold, tracks: tidal.tracks, streams: tidal.streams } : null, slow, settings: { ...settings, "queue.missed": missed, host: settings.host ? "set" : "", "tidal.id": settings["tidal.id"] ? "set" : "" } };
  navigator.clipboard.writeText(JSON.stringify(details, null, 2)).then(() => say("Copied"), () => say("Couldn't copy that.", true));
}
function Updates({ version }: { version: string }) {
  const u = useUpdates();
  useEffect(() => clearAnswer, []);
  return (
    <div className="setfoot">
      <p role="status">{answer(u)}</p>
      {u.kind === "ready" || u.kind === "failed" ? (
        <button className="btn main" onClick={() => installUpdate(u.update)}>{u.kind === "failed" ? "Try again" : "Update and restart"}</button>
      ) : (
        <button className="btn" disabled={u.kind === "checking" || u.kind === "downloading" || !inApp} onClick={() => checkForUpdates(true)}>Check for updates</button>
      )}
      {version && <button className="link" title="Copies your versions and what is playing, to go with a question or a problem" onClick={() => copyDetails(version)}>hum {version} · Copy details</button>}
    </div>
  );
}
