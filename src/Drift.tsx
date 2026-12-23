// Drift: a view to leave running, made for OLED screens. Everything on it keeps moving, nothing
// bright stays anywhere for long, and most of the screen is close to black.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { inApp } from "./api";
import { Cover, IconButton } from "./bits";
import { colours } from "./logic";
import { useAsleep } from "./awake";
import { pixels, win } from "./look";
import { playhead } from "./playhead";
import { control, get, set, use, useSetting } from "./store";

/** Steps a second for the words and cover; the colours behind them change half as often. */
const RATE = 30;
/** Seconds between changes of arrangement, and before a pause dims it and then turns it dark. */
const SHUFFLE = 100, DIM = 10, DARK = 300;

let leave: (() => void) | null = null;
export const openDrift = (how: "asked" | "itself" = "asked") => get().drift || set({ drift: how, menu: null, popup: null });
export const closeDrift = () => leave?.();

/** From 0 to 1 and back at an even pace, turning gently: a sine would linger at the ends. */
const sway = (t: number, seconds: number, from: number) => 0.5 + Math.asin(0.985 * Math.sin((t / seconds + from) * 2 * Math.PI)) / (2 * Math.asin(0.985));

export function Drift() {
  const how = use((s) => s.drift), z = use((s) => s.zone), n = z?.now_playing, playing = z?.state === "playing";
  const root = useRef<HTMLDivElement>(null), group = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), bar = useRef<HTMLElement>(null);
  const [lit, setLit] = useState(false), [touched, setTouched] = useState(false), [rest, setRest] = useState<"" | "dim" | "dark">("");
  const awake = useSetting("drift.awake", true);

  // In: the window goes black first, so its jump to full screen can't be seen. Out: the same back.
  useEffect(() => {
    let mine = false, going = false;
    const veil = root.current!;
    const full = async (on: boolean) => {
      if (!inApp) return;
      const w = await win();
      if (on) mine = !(await w.isFullscreen());
      if (mine) await w.setFullscreen(on);
    };
    const black = veil.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-in", fill: "backwards" });
    const ready = black.finished.then(() => full(true)).catch(() => {}).then(() => going || setLit(true));
    leave = () => {
      if (going) return;
      going = true;
      setLit(false);
      ready.then(() => new Promise((r) => setTimeout(r, 420))).then(() => full(false)).catch(() => {}).then(() => {
        veil.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: "ease-out", fill: "forwards" }).onfinish = () => set({ drift: "" });
      });
    };
    return () => void (leave = null);
  }, []);

  // The mouse brings up a few buttons. If Drift opened by itself, whoever is back wants their app.
  useEffect(() => {
    let t = 0, from: [number, number] | null = null;
    const born = performance.now();
    const move = (e: PointerEvent) => {
      from ??= [e.screenX, e.screenY];
      if (Math.hypot(e.screenX - from[0], e.screenY - from[1]) < 6 || performance.now() - born < 1500) return;
      from = [e.screenX, e.screenY];
      if (how === "itself") return closeDrift();
      setTouched(true);
      clearTimeout(t);
      t = window.setTimeout(() => setTouched(false), 2500);
    };
    addEventListener("pointermove", move);
    return () => (removeEventListener("pointermove", move), clearTimeout(t));
  }, [how]);

  useEffect(() => {
    if (playing || touched) return setRest("");
    const a = setTimeout(() => setRest("dim"), DIM * 1000), b = setTimeout(() => setRest("dark"), DARK * 1000);
    return () => (clearTimeout(a), clearTimeout(b));
  }, [playing, touched]);

  // Windows would turn the screen off after a while with nobody touching anything. Only while
  // music plays: after that, a screen that's off is the best rest there is.
  useEffect(() => {
    if (!awake || !playing || !navigator.wakeLock) return;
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
    const every = setInterval(() => (t = swap()), SHUFFLE * 1000);
    return () => (clearInterval(every), clearTimeout(t), setHere(true));
  }, [key, shown.key]);

  const tints = useRef(colours([]));
  useEffect(() => {
    let old = false;
    if (n?.image_key) pixels(n.image_key).then(({ px }) => !old && px && (tints.current = colours(px)), () => {});
    return () => void (old = true);
  }, [n?.image_key]);

  // One slow clock moves everything, and stops when there's nothing to see.
  const away = useAsleep(), dark = rest === "dark" || away;
  useLayoutEffect(() => {
    if (dark) return;
    const now = tints.current.map((c) => [...c]), x = canvas.current!.getContext("2d")!;
    let id = 0, last = 0, odd = false;
    const step = (t: number) => {
      id = requestAnimationFrame(step);
      if (t - last < 1000 / RATE - 4) return;
      last = t;
      const s = t / 1000, el = group.current, w = innerWidth, h = innerHeight;
      if (el) {
        const [a, b] = place.current, edge = 0.04 * Math.min(w, h);
        const left = edge + sway(s, 390, a) * Math.max(0, w - el.offsetWidth - 2 * edge), top = edge + sway(s, 270, b) * Math.max(0, h - el.offsetHeight - 2 * edge);
        el.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
        const len = get().zone?.now_playing?.length;
        if (bar.current && len) bar.current.style.transform = `scaleX(${Math.min(1, playhead.at(t) / len).toFixed(4)})`;
      }
      if (bar.current) bar.current.parentElement!.style.visibility = get().zone?.now_playing?.length ? "" : "hidden";
      if ((odd = !odd)) paint(x, s, now, tints.current);
    };
    id = requestAnimationFrame(step);
    return () => cancelAnimationFrame(id);
  }, [dark]);

  const line = shown.n?.three_line;
  return (
    <div ref={root} className={`drift ${touched ? "touched" : ""} ${lit && !dark ? "lit" : ""} ${rest}`} role="dialog" aria-label="Drift" onDoubleClick={closeDrift}>
      <canvas ref={canvas} width={192} height={108} />
      <div className="adrift" ref={group}>
        <div className={`mate turn${shown.turn % 4} ${here ? "" : "away"}`}>
          {line ? (
            <>
              <Cover k={shown.n!.image_key} size={700} />
              <div className="words"><b>{line.line1}</b><span>{line.line2}</span><i className="so-far"><i ref={bar} /></i></div>
            </>
          ) : <b className="brand">hum<i /></b>}
        </div>
      </div>
      <div className="driftbar" inert={!touched}>
        <IconButton icon="prev" label="Previous" onClick={() => control("previous")} />
        <IconButton icon={playing ? "pause" : "play"} label={playing ? "Pause" : "Play"} onClick={() => control("playpause")} />
        <IconButton icon="next" label="Next" onClick={() => control("next")} />
        <button className="btn small" onClick={closeDrift}>Leave Drift</button>
      </div>
    </div>
  );
}

/** Pools of the cover's colours that wander across black, and a band of light that sweeps over. */
function paint(x: CanvasRenderingContext2D, s: number, now: number[][], goal: number[][]) {
  const { width: w, height: h } = x.canvas;
  now.forEach((c, i) => c.forEach((v, j) => (c[j] = v + (goal[i][j] - v) * 0.02)));
  const ink = (c: number[], a: number) => `rgba(${c.map(Math.round).join()},${a})`;
  x.globalCompositeOperation = "source-over";
  x.fillStyle = "#000";
  x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = "lighter";
  now.forEach((c, i) => {
    const px = (sway(s, 97 + i * 31, i * 0.37) * 1.3 - 0.15) * w, py = (sway(s, 71 + i * 23, i * 0.61) * 1.3 - 0.15) * h, r = w * (0.3 + 0.07 * i);
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, ink(c, 0.3));
    g.addColorStop(0.35, ink(c, 0.16));
    g.addColorStop(0.7, ink(c, 0.04));
    g.addColorStop(1, ink(c, 0));
    x.fillStyle = g;
    x.fillRect(0, 0, w, h);
  });
  const at = (((s / 46) % 1) * 1.8 - 0.4) * w, slope = h * 0.5, g = x.createLinearGradient(at - w * 0.16, slope - h * 0.12, at + w * 0.16, slope + h * 0.12);
  g.addColorStop(0, ink(now[0], 0));
  g.addColorStop(0.5, ink(now[0], 0.13));
  g.addColorStop(1, ink(now[0], 0));
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
}
