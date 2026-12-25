import { Backs } from "./Backs";
import { toggleLyrics, toggleQueue, useColumns, washed } from "./Backing";
import { isOurs, type Raised } from "./raised";
import { AddPanel } from "./Adding";
import { AboutArtist } from "./Artist";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Dot, fetchAhead, Leaving, Menu, tryAgain } from "./bits";
import { closeDrift, Drift, openDrift } from "./Drift";
import { Dig, Discover } from "./Discover";
import { GenrePage, Maker, OwnPage } from "./GenrePage";
import { Mixer } from "./Genres";
import { readDiary, useNotDated } from "./diary";
import { watch } from "./background";
import { dealCuts } from "./cuts";
import { copyDetails } from "./details";
import { doing } from "./doing";
import { readMixes } from "./FromTidal";
import { lookAhead, PlaylistPicker } from "./Outside";
import { EraPicker } from "./Rediscover";
import { Duplicates } from "./Copies";
import { Records } from "./Records";
import { NamesakeList, SamePeople } from "./People";
import { Icon } from "./Icon";
import { Home } from "./Home";
import { Library } from "./Library";
import { backdrop, PLAIN } from "./logic";
import { gone } from "./awake";
import { alone, eachDot, idle, paint, pixels, roundButtons, wash, win } from "./look";
import { groundOf, laid } from "./grounds";
import { nothing, type Grid } from "./wash";
import { across } from "./motion";
import { useScene } from "./scene";
import { closeWhole, openWhole, Whole } from "./Whole";
import { Working, WorkingPanel } from "./Working";
import { MoodPage } from "./Mood";
import { LyricsPanel } from "./Lyrics";
import { Now } from "./Now";
import { History, Page, Search } from "./Pages";
import { Queue } from "./Queue";
import { Footer, Quality, Rooms, Sleep } from "./Player";
import { Service } from "./Service";
import { coversAhead, readRoon } from "./services";
import { Settings } from "./Settings";
import { NAV, Side } from "./Side";
import { Sliding } from "./slide";
import { Stats } from "./Stats";
import { clearPicked, pickAll, PickBar, picking } from "./select";
import { useGuard } from "./screens";
import { ahead, back, control, get, go, nudge, save, seek, set, setting, showNow, stopJob, use, useRoute, useSetting } from "./store";
import { PC, held, mac } from "./platform";
import { checkIfDue, installUpdate, useUpdates } from "./updates";

export function App() {
  const route = useRoute(), app = useRef<HTMLDivElement>(null);
  const popup = use((s) => s.popup), now = use((s) => s.now), lyricsOpen = use((s) => s.lyricsOpen), { panel, queue } = useColumns(), status = use((s) => s.status.status), some = use((s) => !!s.lists.albums?.items.length);
  const moves = useSetting("moves", true), looks = useSetting("updates", true), ready = use((s) => s.ready);
  const drift = use((s) => !!s.drift), whole = use((s) => s.whole), big = use((s) => s.now || !!s.drift);
  // For the graphs in Settings, Usage.
  useEffect(() => (big ? doing("full") : undefined), [big]);
  // What's selected is for as long as the page is open.
  useEffect(clearPicked, [route]);
  useKeys();
  useAlone();
  // The song playing, and the two after it.
  const covers = use((s) => [s.zone?.now_playing?.image_key, ...s.queue.slice(0, 3).map((i) => i.image_key)].join("|"));
  useEffect(() => fetchAhead(covers.split("|")), [covers]);
  useEffect(() => {
    if (status === "connected") tryAgain(), void readRoon();
  }, [status]);
  // Connected to TIDAL later on.
  const finds = use((s) => !!s.tidal?.finds);
  useEffect(() => void (finds && coversAhead()), [finds]);
  // What the playlists named after a time hold decides what Discover puts forward.
  const dates = use((s) => !!s.tidal?.on), playlists = use((s) => s.lists.playlists), notDated = useNotDated();
  useEffect(() => {
    if (status === "connected" && playlists) void readDiary();
  }, [status, playlists, notDated, dates]);
  // What takes long to find out is got ready bit by bit, before its page is opened.
  const mixes = use((s) => !!s.tidal?.on && s.tidal.recommends);
  useEffect(() => {
    if (!ready || status !== "connected" || !some) return;
    const go = () => (void readMixes(), void dealCuts(), lookAhead()), off = watch(), t = setInterval(go, 5 * 60000);
    go();
    return () => (off(), clearInterval(t));
  }, [ready, status, some, mixes]);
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
      <Sliding k={`${queue}|${panel}`} view={now ? "now" : "page"} app={() => app.current} />
      <div ref={app} className={`app ${now ? "isnow" : ""} ${queue ? "withqueue" : ""} ${panel ? "withpanel" : ""}`}>
        {!now && <Side />}
        {waiting && !(route.at === "settings") ? <Welcome /> : now ? <Now /> : (
          <main className="lib">
            <Backs />
            {route.at === "home" ? <Home /> : route.at === "list" && route.kind === "genres" ? <GenrePage /> : route.at === "list" ? <Library key={route.kind} kind={route.kind} /> : route.at === "page" ? <Page key={JSON.stringify(route.ref)} route={route} /> : route.at === "search" ? <Search q={route.q} /> : route.at === "discover" ? <Discover way={route.way} /> : route.at === "service" ? <Service key={route.t} t={route.t} mixes={route.mixes} /> : route.at === "dig" ? <Dig /> : route.at === "mix" ? <Mixer /> : route.at === "mood" ? <MoodPage /> : route.at === "copies" ? <Duplicates /> : route.at === "own" ? <OwnPage key={route.id} id={route.id} /> : route.at === "namesakes" ? <NamesakeList /> : route.at === "stats" ? <Stats key={JSON.stringify(route)} cuts={route.cuts} list={route.list} /> : route.at === "history" ? <History /> : <Settings />}
            <PickBar />
          </main>
        )}
        <Leaving>{queue && <Queue />}</Leaving>
        <Leaving>{lyricsOpen && !now && (!panel || panel === "lyrics") && <LyricsPanel />}</Leaving>
        <Leaving>{panel === "rooms" ? <Rooms /> : panel === "quality" ? <Quality /> : panel === "sleep" ? <Sleep /> : null}</Leaving>
        <Footer />
      </div>
      <Leaving>{panel && isOurs(popup) ? null : popup === "rooms" ? <Rooms /> : popup === "quality" ? <Quality /> : popup === "sleep" ? <Sleep /> : popup === "sources" ? <PlaylistPicker /> : popup === "eras" ? <EraPicker /> : popup === "records" ? <Records /> : popup === "people" ? <SamePeople /> : popup === "category" ? <Maker /> : popup === "about" ? <AboutArtist /> : popup === "adding" ? <AddPanel /> : popup === "working" ? <WorkingPanel /> : null}</Leaving>
      <Menu />
      <Notices />
      {whole && now && <Whole />}
      {drift && <Drift />}
    </>
  );
}

/** The cover of what's playing, blurred across the whole window. */
export function Glass() {
  const glass = useSetting<string>("glass", "cover"), ground = groundOf(glass);
  const box = useRef<HTMLDivElement>(null), size = useRef({ w: 0, h: 0 });
  const [layers, setLayers] = useState<{ key: string; grid: Grid; picture: ImageBitmap }[]>([]);
  const last = useRef(layers);
  last.current = layers;
  useLayoutEffect(() => {
    let later = 0;
    const stop = eachDot(box.current!, (w, h) => {
      const was = size.current;
      size.current = { w, h };
      clearTimeout(later);
      // While the window is being pulled, the picture stretches along.
      if (was.w && w && h) later = window.setTimeout(() => {
        const top = last.current[last.current.length - 1];
        if (top) paint(top.grid, w, h).then((picture) => setLayers((l) => l.map((y) => (y.grid === top.grid ? { ...y, picture } : y))), () => {});
      }, 180);
    });
    return () => (clearTimeout(later), stop());
  }, []);
  useScene(async (key) => {
    const got = key && !ground ? await pixels(key).catch(() => undefined) : undefined, b = got?.px ? backdrop(got.px) : PLAIN, on = got ? key! : ground ? `ground ${glass}` : "", top = last.current[last.current.length - 1];
    const grid = top?.key === on ? undefined : got ? wash(got.img, b) : ground ? laid(glass) : nothing(), { w, h } = size.current;
    const picture = grid && (await paint(grid, w || Math.round(innerWidth * devicePixelRatio) || 1, h || Math.round(innerHeight * devicePixelRatio) || 1).catch(() => undefined));
    return () => {
      if (grid && picture) setLayers((l) => [...l.filter((y) => y.key !== on).slice(-1), { key: on, grid, picture }]);
      else if (top?.key !== on) setLayers([]);
      set({ glow: ground?.glow ?? b.glow });
    };
  }, glass);
  // Once the new picture covers the old one, that's let go: at the size of the screen it takes a lot of memory.
  useEffect(() => {
    if (layers.length < 2) return;
    const t = setTimeout(() => setLayers((l) => l.slice(-1)), 1200);
    return () => clearTimeout(t);
  }, [layers]);
  // Along with the rest of the page, so that the old song's pictures keep their colour.
  const glow = use((x) => x.glow);
  useLayoutEffect(() => document.documentElement.style.setProperty("--glow", glow), [glow]);
  useLayoutEffect(() => void (document.documentElement.dataset.ground = ground ? glass : ""), [ground, glass]);
  return (
    <div className="glass" aria-hidden="true" ref={box}>
      {layers.map((l) => <Wash key={l.key} picture={l.picture} />)}
    </div>
  );
}
function Wash({ picture }: { picture: ImageBitmap }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current!;
    if (!picture.width) return;
    [c.width, c.height] = [picture.width, picture.height];
    c.getContext("bitmaprenderer", { alpha: false })!.transferFromImageBitmap(picture);
    washed(c);
  }, [picture]);
  // Its memory is given back at once, and not whenever the browser gets round to it.
  useEffect(() => {
    const c = ref.current!;
    return () => void setTimeout(() => c.isConnected || (c.width = c.height = 1));
  }, []);
  return <canvas ref={ref} className="wash" />;
}

type Win = Awaited<ReturnType<typeof win>>;
export function TitleBar() {
  const [w, setW] = useState<Win>();
  const [max, setMax] = useState(false), [full, setFull] = useState(false), [near, setNear] = useState(false);
  const u = useUpdates();
  useEffect(() => {
    if (!inApp) return;
    let off: (() => void) | undefined;
    win().then(async (x) => {
      setW(x);
      setMax(await x.isMaximized());
      off = await x.onResized(async () => mac ? setFull(await x.isFullscreen()) : setMax(await x.isMaximized()));
    }).catch(() => {});
    return () => off?.();
  }, []);
  useEffect(() => roundButtons(full, setNear), [full]);
  return (
    <div className={`titlebar ${near ? "near" : ""}`} data-tauri-drag-region>
      <span className="brand" aria-label="Hum" data-tauri-drag-region>hum<i /></span>
      <span className="grow" data-tauri-drag-region />
      {(u.kind === "ready" || u.kind === "downloading") && <button className="btn small update" onClick={() => u.kind === "ready" && installUpdate(u.update)}>{u.kind === "ready" ? `Update to ${u.update.version}` : `Updating ${u.pct ?? 0}%`}</button>}
      <Working />
      <button className="tb" aria-label="Mini player" title="Mini player" onClick={() => inApp && invoke("mini", { on: true })}><Icon name="mini" size={16} /></button>
      {/* A Mac has its own, at the other side. */}
      {!mac && <><button className="tb" aria-label="Minimise" title="Minimise" onClick={() => w?.minimize()}><svg width="10" height="10"><path d="M0 5.5h10" /></svg></button>
      <button className="tb" aria-label={max ? "Restore" : "Maximise"} title={max ? "Restore" : "Maximise"} onClick={() => w?.toggleMaximize()}><svg width="10" height="10"><path d={max ? "M2.5 2.5V.5h7v7h-2M.5 2.5h7v7h-7z" : "M.5.5h9v9h-9z"} /></svg></button>
      <button className="tb close" aria-label="Close" title="Close" onClick={() => w?.close()}><svg width="10" height="10"><path d="M.5.5l9 9M9.5.5l-9 9" /></svg></button></>}
    </div>
  );
}

function Welcome() {
  const s = use((x) => x.status);
  const [host, setHost] = useState("");
  return (
    <main className="panel welcome">
      {s.status === "approve" ? (
        <>
          <h1>Let hum in<Dot /></h1>
          <p>Found <b>{s.core?.name}</b>. Roon asks you to approve each new player once:</p>
          <ol className="guide"><li>Open Roon's own app, on this {PC}, a phone or a tablet.</li><li>Go to <b>Settings</b>, then <b>Extensions</b>.</li><li>Press <b>Enable</b> next to <b>Hum</b>.</li></ol>
          <p>This screen moves on by itself.</p>
        </>
      ) : (
        <>
          <h1>Looking for Roon<Dot /></h1>
          <p>{s.note ?? "Searching your network for a Roon Server…"}</p>
          {s.note && (
            <>
              <p>Check that the server is on and on the same network as this {PC}. If {mac ? "macOS asked whether hum may find devices on your network, choose Allow. You can change it in System Settings, under Privacy & Security, Local Network" : "Windows asked about network access, choose Allow"}. You can also type the server's address:</p>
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
      {job && <p className="solid">Adding {job.done} of {job.total} <button className="link" onClick={stopJob}>Stop</button></p>}
      {toast && <p key={toast.n} className={`solid ${toast.bad ? "bad" : ""}`}>{toast.text}{toast.bad && <> <button className="link" title="Copies what hum did and what went wrong lately, to send along" onClick={copyDetails}>Copy details</button></>}</p>}
    </div>
  );
}

/** Round the middle one pixel at a time, so that no edge stays on the same ones. Each step is too
 *  small to notice, and it stays where it is when someone comes back: it must never seem to jump. */
let steps = 0;
const place = (n: number) => {
  if (n < 3) return [n, 0];
  const at = (n - 3) % 24, side = Math.floor(((at + 3) % 24) / 6), along = ((at + 3) % 6) - 3;
  return [[3, along], [-along, 3], [-3, -along], [along, -3]][side];
};
/** Looks after the screen when nobody touches hum: in now playing the controls fade and what stays
 *  bright moves over by a pixel now and then. Nothing moves anywhere else. Drift can open by itself. */
function useAlone() {
  const now = use((s) => s.now), guard = useGuard().on, after = Number(useSetting("drift.after", "0"));
  useEffect(() => {
    const root = document.documentElement;
    let waited = 0;
    const look = async () => {
      const s = get(), long = guard && s.now && alone() >= 60 && !s.drift && !s.popup && !s.menu;
      root.dataset.alone = long ? "yes" : "";
      // Every 20 seconds, as this looks every 5.
      if (long && !gone() && ++waited % 4 === 0) {
        const [x, y] = place(++steps);
        root.style.setProperty("--shift", `${x}px ${y}px`);
      }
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
  // Back in the middle while one view makes way for the other, when it can't be seen to move. Turned off, it stays where it is.
  useLayoutEffect(() => {
    steps = 0;
    document.documentElement.style.removeProperty("--shift");
  }, [now]);
}

function useKeys() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const s = get(), el = e.target as HTMLElement;
      // Down the side, a panel leaves the page as it is.
      const covered = s.popup && !(isOurs(s.popup) && setting<Raised>("raised", "tint") === "side");
      if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey || e.key === "Tab") document.documentElement.dataset.keys = "";
      const focus = (id: string) => (e.preventDefault(), setTimeout(() => (document.getElementById(id) as HTMLInputElement | null)?.select()));
      if (s.drift && (s.drift === "itself" || ["Escape", "F11", "n", "d"].includes(e.key))) return e.preventDefault(), closeDrift();
      if (s.whole && !s.drift && ["Escape", "F11", "n", "c"].includes(e.key) && !e.ctrlKey && !e.metaKey) return e.preventDefault(), closeWhole();
      if (e.key === "Escape") {
        if (s.menu) set({ menu: null });
        else if (s.popup) set({ popup: null });
        else if (s.now) showNow(false);
        else if (picking()) clearPicked();
        return;
      }
      if (e.key === "F11") return e.preventDefault(), void (inApp && win().then((w) => across(async () => w.setFullscreen(!(await w.isFullscreen())))));
      // Only the keys for the music work in Drift, and with the cover on the whole screen.
      if ((s.drift || s.whole) && !(e.key === " " || ((held(e) || e.shiftKey) && e.key.startsWith("Arrow")))) return;
      if (held(e) && e.key.toLowerCase() === "k") return go({ at: "search", q: "" }), focus("search");
      if (held(e) && e.key.toLowerCase() === "f") return focus("filter");
      // As in every browser on a Mac.
      if (mac && held(e) && (e.key === "[" || e.key === "]")) return e.preventDefault(), e.key === "[" ? back() : ahead();
      if (e.altKey && e.key === "ArrowLeft") return e.preventDefault(), back();
      if (e.altKey && e.key === "ArrowRight") return e.preventDefault(), ahead();
      const typing = el.matches?.("input:not([type=range]):not([type=checkbox]),select,textarea");
      if (typing) return;
      if (held(e) && !e.altKey && e.key.toLowerCase() === "a") return void (!s.menu && !covered && !s.now && pickAll() && e.preventDefault());
      if (held(e)) {
        const f = { ArrowRight: () => control("next"), ArrowLeft: () => control("previous"), ArrowUp: () => nudge(1), ArrowDown: () => nudge(-1) }[e.key];
        if (f) e.preventDefault(), f();
        return;
      }
      if (e.altKey || e.metaKey || e.ctrlKey || s.menu || covered) return;
      if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return e.preventDefault(), void seek(Number(setting("skip", "10")) * (e.key === "ArrowLeft" ? -1 : 1), "relative");
      // A button that has the focus keeps its own use of the space bar only when reached by Tab.
      if (e.key === " " && !el.matches?.(":focus-visible:is(button,input)")) return e.preventDefault(), control("playpause");
      if (e.key === "/") return focus("filter");
      if (e.key === "n") return showNow(!s.now);
      if (e.key === "d") return openDrift();
      if (e.key === "c" && s.now) return openWhole();
      if (e.key === "q") return toggleQueue();
      if (e.key === "l") return s.now ? void save("look", "lyrics") : toggleLyrics();
      const k = NAV[Number(e.key) - 1]?.[0];
      if (k) go({ at: "list", kind: k });
    };
    const mouse = (e: MouseEvent) => {
      if (get().whole && (e.button === 3 || e.button === 4)) return e.preventDefault(), closeWhole();
      if (e.button === 3 || e.button === 4) e.preventDefault(), e.button === 3 ? back() : ahead();
    };
    const press = () => delete document.documentElement.dataset.keys;
    addEventListener("pointerdown", press, true);
    addEventListener("keydown", key);
    addEventListener("mouseup", mouse);
    return () => (removeEventListener("keydown", key), removeEventListener("mouseup", mouse), removeEventListener("pointerdown", press, true));
  }, []);
}
