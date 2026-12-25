// Drift: a view to leave running, made for OLED screens. Everything on it keeps moving, nothing
// bright stays anywhere for long, and most of the screen is close to black.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Cover, IconButton } from "./bits";
import { colours } from "./logic";
import { useGone } from "./awake";
import { groundOf } from "./grounds";
import { eachDot, fillScreen, fillsScreen, pattern, pixels, reach } from "./look";
import { night, plainNight, sway, type Night } from "./night";
import { playhead } from "./playhead";
import { useGuard } from "./screens";
import { control, get, set, use, useSetting } from "./store";
import { mac } from "./platform";
import { whoOf } from "./things";

/** Steps a second for the words and cover; the colours behind them change half as often. */
const RATE = 30;
/** Seconds between changes of arrangement, and before a pause dims it and then turns it dark. */
const SHUFFLE = 100, DIM = 10, DARK = 300;

let leave: (() => void) | null = null;
export const openDrift = (how: "asked" | "itself" = "asked") => get().drift || set({ drift: how, menu: null, popup: null });
export const closeDrift = () => leave?.();

/** Whether it closed a moment ago. Clicks and keys meant for Drift must not reach what comes up from under it. */
let quiet = 0;
export const justLeft = () => performance.now() < quiet;
const hush = () => {
  const eat = (e: Event) => {
    if (!justLeft()) return stop();
    e.preventDefault();
    e.stopImmediatePropagation();
    // Someone who's still clicking hasn't seen yet that it's gone.
    if (e.type === "pointerdown") quiet = Math.max(quiet, performance.now() + 400);
  };
  const ALL = ["pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "keydown"];
  const stop = () => ALL.forEach((t) => removeEventListener(t, eat, true));
  quiet = performance.now() + 500;
  ALL.forEach((t) => addEventListener(t, eat, true));
  setTimeout(() => justLeft() || stop(), 4000);
};
/** Waits for something, but not for ever: Windows could be slow to answer about the window. */
const within = (ms: number, p: Promise<unknown>) => Promise.race([p.catch(() => {}), new Promise((r) => setTimeout(r, ms))]);

export function Drift() {
  const how = use((s) => s.drift), z = use((s) => s.zone), n = z?.now_playing, playing = z?.state === "playing";
  const root = useRef<HTMLDivElement>(null), group = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), bar = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(false), [leaving, setLeaving] = useState(false), [touched, setTouched] = useState(false), [rest, setRest] = useState<"" | "dim" | "dark">("");
  const awake = useSetting("drift.awake", true);
  // With burn-in protection off for this monitor, the cover and words stay in the middle and only the colours move.
  const roams = useGuard().on, roam = useRef(roams);
  roam.current = roams;

  // In: the window goes black first, so its jump to full screen can't be seen. Out: the same back.
  useEffect(() => {
    let mine = false, going = false;
    const veil = root.current!;
    const full = async (on: boolean) => {
      if (!inApp) return;
      if (on) mine = !(await fillsScreen());
      if (mine) await fillScreen(on);
    };
    const black = veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-in", fill: "backwards" });
    const ready = black.finished.then(() => (going ? undefined : full(true))).catch(() => {});
    within(2500, ready).then(() => going || setLit(true));
    const end = () => (hush(), set({ drift: "" }));
    leave = () => {
      if (going) return;
      going = true;
      setLeaving(true);
      if (black.playState === "running") return black.reverse(), void black.finished.then(end, end);
      // Even if it answers too late to wait for, it's put back.
      const back = ready.then(() => full(false));
      Promise.all([new Promise((r) => setTimeout(r, 200)), within(900, back)]).then(() => {
        veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, easing: "ease-out", fill: "forwards" }).finished.then(end, end);
      });
    };
    return () => void (leave = null);
  }, []);

  // The mouse brings up a few buttons. If Drift opened by itself, whoever is back wants their app.
  useEffect(() => {
    let t = 0, from: [number, number] | null = null;
    const born = performance.now();
    const show = () => {
      setTouched(true);
      clearTimeout(t);
      // Longer while the mouse is on them.
      t = window.setTimeout(() => setTouched(false), root.current?.querySelector(".driftbar:hover") ? 8000 : 2500);
    };
    const press = () => (how === "itself" ? closeDrift() : show());
    const move = (e: PointerEvent) => {
      from ??= [e.screenX, e.screenY];
      if (Math.hypot(e.screenX - from[0], e.screenY - from[1]) < 6 || performance.now() - born < 1500) return;
      from = [e.screenX, e.screenY];
      if (how === "itself") return closeDrift();
      show();
    };
    addEventListener("pointermove", move);
    addEventListener("pointerdown", press);
    return () => (removeEventListener("pointermove", move), removeEventListener("pointerdown", press), clearTimeout(t));
  }, [how]);

  useEffect(() => {
    if (playing || touched) return setRest("");
    const a = setTimeout(() => setRest("dim"), DIM * 1000), b = setTimeout(() => setRest("dark"), DARK * 1000);
    return () => (clearTimeout(a), clearTimeout(b));
  }, [playing, touched]);

  // Windows would turn the screen off after a while with nobody touching anything. Only while
  // music plays: after that, a screen that's off is the best rest there is.
  useEffect(() => {
    if (!awake || !playing) return;
    // A Mac's window doesn't grant the page this, so hum asks macOS itself.
    if (mac && inApp) {
      void invoke("keep_on", { on: true });
      return () => void invoke("keep_on", { on: false });
    }
    if (!navigator.wakeLock) return;
    let lock: WakeLockSentinel | undefined, over = false;
    const hold = () => document.visibilityState === "visible" && navigator.wakeLock.request("screen").then((l) => (over ? void l.release() : (lock = l)), () => {});
    hold();
    document.addEventListener("visibilitychange", hold);
    return () => ((over = true), document.removeEventListener("visibilitychange", hold), void lock?.release());
  }, [awake, playing]);

  // What's shown changes only while it's faded out, and comes back somewhere else.
  const key = `${n?.image_key} ${n?.three_line.line1}`, [shown, setShown] = useState({ n, key, turn: Math.floor(Math.random() * 4) }), [here, setHere] = useState(true);
  const latest = useRef({ n, key });
  latest.current = { n, key };
  const place = useRef([Math.random(), Math.random()]);
  useEffect(() => {
    const swap = () => {
      setHere(false);
      return setTimeout(() => {
        place.current = [Math.random(), Math.random()];
        setShown((s) => ({ ...latest.current, turn: s.turn + 1 }));
        setHere(true);
      }, 1300);
    };
    let t = key !== shown.key ? swap() : undefined;
    const every = roams ? setInterval(() => (t = swap()), SHUFFLE * 1000) : undefined;
    return () => (clearInterval(every), clearTimeout(t), setHere(true));
  }, [key, shown.key, roams]);

  const ground = groundOf(useSetting<string>("glass", "cover")), tints = useRef(ground?.drift ?? colours([]));
  useEffect(() => {
    let old = false;
    if (ground) tints.current = ground.drift;
    else if (n?.image_key) pixels(n.image_key).then(({ px }) => !old && px && (tints.current = colours(px)), () => {});
    return () => void (old = true);
  }, [n?.image_key, ground]);

  // The canvas has a dot for each of the screen's. The graphics card can lose what it was given, and says when it's back.
  const painter = useRef<Night>(undefined), level = useRef(1), [plain, setPlain] = useState(false);
  useLayoutEffect(() => {
    const c = canvas.current!;
    let over = false, sizes = () => {};
    const start = () => pattern().then((fine) => {
      if (over) return;
      const by = plain ? undefined : night(c, fine, reach);
      // The graphics card took it on and let go of it again. What it had can't be painted on in another way.
      if (!by && !plain && c.getContext("webgl2")) return setPlain(true);
      sizes();
      if (by) sizes = eachDot(c, (w, h) => ([c.width, c.height] = [w, h]));
      painter.current = by ?? plainNight(c);
    }, () => over || (painter.current = plainNight(c)));
    const lost = (e: Event) => (e.preventDefault(), (painter.current = undefined));
    start();
    c.addEventListener("webglcontextlost", lost);
    c.addEventListener("webglcontextrestored", start);
    return () => ((over = true), sizes(), c.removeEventListener("webglcontextlost", lost), c.removeEventListener("webglcontextrestored", start));
  }, [plain]);
  const goal = useRef(1);
  goal.current = rest ? 0.35 : 1;

  // One slow clock moves everything, and stops when there's nothing to see.
  const away = useGone(), dark = rest === "dark" || away;
  useLayoutEffect(() => {
    if (dark) return;
    const now = tints.current.map((c) => [...c]);
    let id = 0, last = 0, odd = false;
    const step = (t: number) => {
      id = requestAnimationFrame(step);
      if (t - last < 1000 / RATE - 4) return;
      last = t;
      const s = t / 1000, el = group.current, w = innerWidth, h = innerHeight;
      if (el) {
        const [a, b] = place.current, edge = 0.04 * Math.min(w, h);
        const left = edge + (roam.current ? sway(s, 390, a) : 0.5) * Math.max(0, w - el.offsetWidth - 2 * edge), top = edge + (roam.current ? sway(s, 270, b) : 0.5) * Math.max(0, h - el.offsetHeight - 2 * edge);
        el.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
        const len = get().zone?.now_playing?.length;
        if (bar.current && len) bar.current.style.transform = `scaleX(${Math.min(1, playhead.at(t) / len).toFixed(4)})`;
      }
      if (bar.current) bar.current.parentElement!.style.visibility = get().zone?.now_playing?.length ? "" : "hidden";
      if ((odd = !odd)) return;
      now.forEach((c, i) => c.forEach((v, j) => (c[j] = v + (tints.current[i][j] - v) * 0.02)));
      level.current += (goal.current - level.current) * (goal.current < level.current ? 0.05 : 0.15);
      painter.current?.(s, now, level.current);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [dark]);

  const line = shown.n?.three_line;
  return (
    <div ref={root} className={`drift ${touched ? "touched" : ""} ${lit && !dark && !leaving ? "lit" : ""} ${rest} ${leaving ? "leaving-now" : ""}`} role="dialog" aria-label="Drift" onDoubleClick={closeDrift}>
      <canvas key={String(plain)} ref={canvas} />
      <div className="adrift" ref={group}>
        <div className={`mate turn${roams ? shown.turn % 4 : 0} ${here ? "" : "away"}`}>
          {line ? (
            <>
              <Cover k={shown.n!.image_key} size={700} />
              <div className="words"><b>{line.line1}</b><span>{line.line2 && whoOf({ t: line.line1, a: line.line2, al: line.line3, k: shown.n!.image_key })}</span><i className="so-far"><i ref={bar} /></i></div>
            </>
          ) : <b className="brand">hum<i /></b>}
        </div>
      </div>
      <div className="driftbar" inert={!touched || leaving} onDoubleClick={(e) => e.stopPropagation()}>
        <IconButton icon="prev" label="Previous" onClick={() => control("previous")} />
        <IconButton icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={() => control("playpause")} />
        <IconButton icon="next" label="Next" onClick={() => control("next")} />
        <button className="btn small" onClick={closeDrift}>Leave Drift</button>
      </div>
    </div>
  );
}
