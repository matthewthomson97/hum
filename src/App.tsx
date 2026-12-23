import { useEffect, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Cover, Dot, Field, Leaving, Menu, useGlide } from "./bits";
import { closeDrift, Drift, openDrift } from "./Drift";
import { Dig, Discover } from "./Discover";
import { Mixer } from "./Genres";
import { NewToYou, PlaylistPicker } from "./Outside";
import { Icon, type IconName } from "./Icon";
import { Library, TITLES } from "./Library";
import { backdrop, PLAIN, type Backdrop } from "./logic";
import { alone, idle, pixels, win } from "./look";
import { across } from "./motion";
import { MoodPage } from "./Mood";
import { Now } from "./Now";
import { History, Page, Search } from "./Pages";
import { Footer, Quality, Queue, Rooms, Sleep } from "./Player";
import { Settings } from "./Settings";
import { Stats } from "./Stats";
import { ahead, ask, back, control, get, go, nudge, save, seek, set, setting, showNow, use, useRoute, useSetting } from "./store";
import { Credits, lineMenu } from "./things";
import type { Kind } from "./types";
import { checkIfDue, installUpdate, useUpdates } from "./updates";

export function App() {
  const route = useRoute();
  const popup = use((s) => s.popup), now = use((s) => s.now), queueOpen = use((s) => s.queueOpen), status = use((s) => s.status.status), some = use((s) => !!s.lists.albums?.items.length);
  const moves = useSetting("moves", true), looks = useSetting("updates", true), ready = use((s) => s.ready);
  const drift = use((s) => !!s.drift);
  useKeys();
  useAlone();
  useEffect(() => void (document.documentElement.dataset.still = moves ? "" : "yes"), [moves]);
  useEffect(() => {
    // Not before the settings are in, or it would look even when it's been told not to.
    if (!ready || !looks) return;
    checkIfDue();
    addEventListener("focus", checkIfDue);
    const t = setInterval(checkIfDue, 60 * 60 * 1000);
    return () => (removeEventListener("focus", checkIfDue), clearInterval(t));
  }, [ready, looks]);
  // With a library already read once, a lost connection doesn't take it off the screen.
  const waiting = status === "approve" || (status !== "connected" && !some);
  return (
    <>
      <Glass />
      <TitleBar />
      <div className={`app ${now ? "isnow" : ""} ${queueOpen ? "withqueue" : ""}`}>
        {!now && <Side />}
        {waiting && !(route.at === "settings") ? <Welcome /> : now ? <Now /> : (
          <main className="panel lib">
            {route.at === "list" ? <Library key={route.kind} kind={route.kind} /> : route.at === "page" ? <Page key={JSON.stringify(route.ref)} route={route} /> : route.at === "search" ? <Search q={route.q} /> : route.at === "discover" ? <Discover /> : route.at === "dig" ? <Dig /> : route.at === "mix" ? <Mixer /> : route.at === "new" ? <NewToYou /> : route.at === "mood" ? <MoodPage /> : route.at === "stats" ? <Stats /> : route.at === "history" ? <History /> : <Settings />}
          </main>
        )}
        <Leaving>{queueOpen && <Queue />}</Leaving>
        <Footer />
      </div>
      <Leaving>{popup === "rooms" ? <Rooms /> : popup === "quality" ? <Quality /> : popup === "sleep" ? <Sleep /> : popup === "sources" ? <PlaylistPicker /> : null}</Leaving>
      <Menu />
      <Notices />
      {drift && <Drift />}
    </>
  );
}

/** The cover of what's playing, blurred across the whole window. */
export function Glass() {
  const plain = useSetting<string>("glass", "cover") === "plain", key = use((s) => (plain ? undefined : s.zone?.now_playing?.image_key));
  const [layers, setLayers] = useState<{ key: string; url: string; b: Backdrop }[]>([]);
  useEffect(() => {
    if (!key) return setLayers([]);
    let stop = false;
    pixels(key).then(({ url, px }) => !stop && setLayers((l) => [...l.filter((y) => y.key !== key).slice(-1), { key, url, b: px ? backdrop(px) : PLAIN }]), () => !stop && setLayers([]));
    return () => void (stop = true);
  }, [key]);
  const top = layers[layers.length - 1]?.b ?? PLAIN;
  useEffect(() => {
    document.documentElement.style.setProperty("--glow", top.glow);
    set({ glow: top.glow });
  }, [top.glow]);
  return (
    <div className="glass" aria-hidden="true">
      {layers.map((l) => <div key={l.key} className="wash"><i style={{ backgroundImage: `url("${l.url}")`, filter: `blur(100px) saturate(1.25) brightness(${l.b.dim})` }} /><i style={{ background: l.b.tint }} /></div>)}
      {!layers.length && <div className="wash"><i className="nothing" /></div>}
    </div>
  );
}

type Win = Awaited<ReturnType<typeof win>>;
export function TitleBar() {
  const [w, setW] = useState<Win>();
  const [max, setMax] = useState(false);
  const canBack = use((s) => s.now || s.routes.length > 1), canGo = use((s) => s.forward.length > 0);
  const u = useUpdates();
  useEffect(() => {
    if (!inApp) return;
    let off: (() => void) | undefined;
    win().then(async (x) => {
      setW(x);
      setMax(await x.isMaximized());
      off = await x.onResized(async () => setMax(await x.isMaximized()));
    }).catch(() => {});
    return () => off?.();
  }, []);
  return (
    <div className="titlebar" data-tauri-drag-region>
      <span className="brand" aria-label="Hum" data-tauri-drag-region>hum<i /></span>
      <button className="tb nav" aria-label="Back" title="Back" disabled={!canBack} onClick={back}><Icon name="back" size={16} /></button>
      <button className="tb nav" aria-label="Forward" title="Forward" disabled={!canGo} onClick={ahead}><Icon name="ahead" size={16} /></button>
      <span className="grow" data-tauri-drag-region />
      {(u.kind === "ready" || u.kind === "downloading") && <button className="btn small update" onClick={() => u.kind === "ready" && installUpdate(u.update)}>{u.kind === "ready" ? `Update to ${u.update.version}` : `Updating ${u.pct ?? 0}%`}</button>}
      <button className="tb" aria-label="Mini player" title="Mini player" onClick={() => inApp && invoke("mini", { on: true })}><Icon name="mini" size={16} /></button>
      <button className="tb" aria-label="Minimise" title="Minimise" onClick={() => w?.minimize()}><svg width="10" height="10"><path d="M0 5.5h10" /></svg></button>
      <button className="tb" aria-label={max ? "Restore" : "Maximise"} title={max ? "Restore" : "Maximise"} onClick={() => w?.toggleMaximize()}><svg width="10" height="10"><path d={max ? "M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" : "M.5.5h9v9h-9z"} /></svg></button>
      <button className="tb close" aria-label="Close" title="Close" onClick={() => w?.close()}><svg width="10" height="10"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg></button>
    </div>
  );
}

const NAV: [Kind, IconName][] = [["albums", "disc"], ["artists", "person"], ["playlists", "list"], ["tracks", "note"], ["genres", "tag"], ["radio", "radio"]];
function Nav({ on, icon, children, to }: { on: boolean; icon: IconName; children: ReactNode; to: () => void }) {
  return <button className={`navb ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={to}><Icon name={icon} size={18} />{children}</button>;
}
function Side() {
  const route = useRoute(), n = use((s) => s.zone?.now_playing), mood = useSetting("mood", false);
  const [q, setQ] = useState("");
  const inPage = route.at === "page" ? route.ref.h : "";
  const nav = useGlide<HTMLElement>(`${route.at} ${route.at === "list" ? route.kind : inPage}`);
  return (
    <aside className="panel side">
      <Field value={route.at === "search" ? "" : q} onChange={setQ} label="Search Roon" onEnter={() => q.trim() && (go({ at: "search", q: q.trim() }), setQ(""))} id="find" />
      <nav aria-label="Library" ref={nav}>
        <i className="glide" />
        <Nav icon="compass" on={["discover", "dig", "mix", "new"].includes(route.at)} to={() => go({ at: "discover" })}>Discover</Nav>
        {mood && <Nav icon="mood" on={route.at === "mood"} to={() => go({ at: "mood" })}>Mood</Nav>}
        {NAV.map(([k, icon]) => <Nav key={k} icon={icon} on={(route.at === "list" && route.kind === k) || inPage === (k === "radio" ? "internet_radio" : k)} to={() => go({ at: "list", kind: k })}>{TITLES[k]}</Nav>)}
        <Nav icon="folder" on={inPage === "browse"} to={() => go({ at: "page", ref: { h: "browse", path: [] }, title: "Everything in Roon" })}>Browse</Nav>
        <Nav icon="clock" on={route.at === "history"} to={() => go({ at: "history" })}>History</Nav>
        <Nav icon="bars" on={route.at === "stats"} to={() => go({ at: "stats" })}>Stats</Nav>
        <Nav icon="settings" on={route.at === "settings"} to={() => go({ at: "settings" })}>Settings</Nav>
      </nav>
      {n && (
        <div className="playingnow" onContextMenu={(e) => lineMenu(e, n.three_line)}>
          <button className="big" aria-label="Open now playing" title="Open now playing" onClick={() => showNow(true)}><Cover k={n.image_key} size={300} /></button>
          <div key={n.three_line.line1}>
            <h2 title={n.three_line.line1}>{n.three_line.line1}</h2>
            <Credits artist={n.three_line.line2} album={n.three_line.line3} />
          </div>
        </div>
      )}
    </aside>
  );
}

function Welcome() {
  const s = use((x) => x.status);
  const [host, setHost] = useState("");
  return (
    <main className="panel welcome">
      {s.status === "approve" ? (
        <>
          <h1>Let hum. in<Dot /></h1>
          <p>Found <b>{s.core?.name}</b>. Roon asks you to approve each new player once:</p>
          <ol className="guide"><li>Open Roon's own app, on this PC, a phone or a tablet.</li><li>Go to <b>Settings</b>, then <b>Extensions</b>.</li><li>Press <b>Enable</b> next to <b>Hum</b>.</li></ol>
          <p>This screen moves on by itself.</p>
        </>
      ) : (
        <>
          <h1>Looking for Roon<Dot /></h1>
          <p>{s.note ?? "Searching your network for a Roon Server…"}</p>
          {s.note && (
            <>
              <p>Check that the server is on and on the same network as this PC. If Windows asked about network access, choose Allow. You can also type the server's address:</p>
              <form className="acts" onSubmit={(e) => (e.preventDefault(), save("host", host.trim()))}><span className="field"><input aria-label="Server address" value={host} placeholder="192.168.1.20" onChange={(e) => setHost(e.target.value)} /></span><button className="btn main">Connect</button></form>
            </>
          )}
        </>
      )}
    </main>
  );
}

function Notices() {
  const toast = use((s) => s.toast), job = use((s) => s.job), status = use((s) => s.status), some = use((s) => !!s.lists.albums?.items.length);
  const lost = status.status !== "connected" && status.status !== "approve" && some;
  return (
    <div className="notices" role="status">
      {lost && <p className="solid">Not connected to Roon. Trying again…</p>}
      {job && <p className="solid">Adding {job.done} of {job.total} <button className="link" onClick={() => ask("stop_job")}>Stop</button></p>}
      {toast && <p key={toast.n} className={`solid ${toast.bad ? "bad" : ""}`}>{toast.text}</p>}
    </div>
  );
}

/** Small steps round the middle, so that no edge stays on the same pixels. */
const STEPS = [[0, 0], [3, 1], [4, 4], [1, 3], [-2, 4], [-4, 1], [-3, -3], [0, -4], [3, -2]];
/** Looks after the screen when nobody touches Hum: in now playing the controls fade, everything
 *  moves over by a few pixels each minute, and Drift can open by itself. */
function useAlone() {
  const guard = useSetting("guard", true), after = Number(useSetting("drift.after", "0"));
  useEffect(() => {
    const root = document.documentElement;
    const look = async () => {
      const s = get(), long = guard && alone() >= 60 && !s.drift && !s.popup && !s.menu;
      root.dataset.alone = long ? "yes" : "";
      const [x, y] = long ? STEPS[Math.floor(alone() / 60) % STEPS.length] : [0, 0];
      root.style.setProperty("--shift", `${x}px ${y}px`);
      // Only over Hum itself: someone at work in another window shouldn't lose it.
      if (after && !s.drift && s.zone?.state === "playing" && document.hasFocus() && !s.popup && !s.menu && alone() > after * 60 && (await idle()) > after * 60) openDrift("itself");
    };
    const back = () => root.dataset.alone && look();
    const t = setInterval(look, 5000);
    for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) addEventListener(e, back);
    look();
    return () => {
      clearInterval(t);
      for (const e of ["pointermove", "pointerdown", "keydown", "wheel"]) removeEventListener(e, back);
    };
  }, [guard, after]);
}

function useKeys() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = get(), el = e.target as HTMLElement;
      if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && !e.ctrlKey && !e.altKey && !e.shiftKey || e.key === "Tab") document.documentElement.dataset.keys = "";
      const focus = (id: string) => (e.preventDefault(), setTimeout(() => (document.getElementById(id) as HTMLInputElement | null)?.select()));
      if (s.drift && (s.drift === "itself" || ["Escape", "F11", "n", "d"].includes(e.key))) return e.preventDefault(), closeDrift();
      if (e.key === "Escape") {
        if (s.menu) set({ menu: null });
        else if (s.popup) set({ popup: null });
        else if (s.now) showNow(false);
        return;
      }
      if (e.key === "F11") return e.preventDefault(), void (inApp && win().then((w) => across(async () => w.setFullscreen(!(await w.isFullscreen())))));
      // Only the keys for the music work in Drift.
      if (s.drift && !(e.key === " " || ((e.ctrlKey || e.shiftKey) && e.key.startsWith("Arrow")))) return;
      if (e.ctrlKey && e.key.toLowerCase() === "k") return go({ at: "search", q: "" }), focus("search");
      if (e.ctrlKey && e.key.toLowerCase() === "f") return focus("filter");
      if (e.altKey && e.key === "ArrowLeft") return e.preventDefault(), back();
      if (e.altKey && e.key === "ArrowRight") return e.preventDefault(), ahead();
      const typing = el.matches?.("input:not([type=range]):not([type=checkbox]),select,textarea");
      if (typing) return;
      if (e.ctrlKey) {
        const f = { ArrowRight: () => control("next"), ArrowLeft: () => control("previous"), ArrowUp: () => nudge(1), ArrowDown: () => nudge(-1) }[e.key];
        if (f) e.preventDefault(), f();
        return;
      }
      if (e.altKey || e.metaKey || s.menu || s.popup) return;
      if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return e.preventDefault(), void seek(Number(setting("skip", "10")) * (e.key === "ArrowLeft" ? -1 : 1), "relative");
      // A button that has the focus keeps its own use of the space bar only when reached by Tab.
      if (e.key === " " && !el.matches?.(":focus-visible:is(button,input)")) return e.preventDefault(), control("playpause");
      if (e.key === "/") return focus("filter");
      if (e.key === "n") return showNow(!s.now);
      if (e.key === "d") return openDrift();
      if (e.key === "q") return set({ queueOpen: !s.queueOpen });
      const k = NAV[Number(e.key) - 1]?.[0];
      if (k) go({ at: "list", kind: k });
    };
    const mouse = (e: MouseEvent) => {
      if (e.button === 3 || e.button === 4) e.preventDefault(), e.button === 3 ? back() : ahead();
    };
    const press = () => delete document.documentElement.dataset.keys;
    addEventListener("pointerdown", press, true);
    addEventListener("keydown", key);
    addEventListener("mouseup", mouse);
    return () => (removeEventListener("keydown", key), removeEventListener("mouseup", mouse), removeEventListener("pointerdown", press, true));
  }, []);
}
