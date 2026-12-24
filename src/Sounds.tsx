// The mark on the song that's playing, wherever it turns up in a list: small bars after its name, that
// rise and fall with how loud it is there. Paused they're a row of dots.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { asleep, onWake } from "./awake";
import { BARS, heights, loudness, nearer } from "./beat";
import { still } from "./motion";
import { playhead } from "./playhead";
import { get, use } from "./store";

const WIDE = 2.5, GAP = 2, HIGH = 15, W = BARS * WIDE + (BARS - 1) * GAP;
/** Times a second, which is plenty for something this small. */
const RATE = 30;

/** All of them and whether each is on screen, in step and by one clock, which stands still when there's nothing to move. */
const shown = new Map<HTMLCanvasElement, boolean>();
const now = Array<number>(BARS).fill(0);
let clock = 0, last = 0, seen: IntersectionObserver | undefined, of: number[] | undefined, loud: ReturnType<typeof loudness> | undefined;

function draw(c: HTMLCanvasElement) {
  const d = devicePixelRatio, x = c.getContext("2d")!, w = Math.round(W * d), h = Math.round(HIGH * d);
  if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
  x.setTransform(d, 0, 0, d, 0, 0);
  x.clearRect(0, 0, W, HIGH);
  x.fillStyle = "#fff";
  x.beginPath();
  now.forEach((v, i) => {
    const tall = WIDE + v * (HIGH - WIDE);
    x.roundRect(i * (WIDE + GAP), (HIGH - tall) / 2, WIDE, tall, WIDE / 2);
  });
  x.fill();
}
function step() {
  clock = 0;
  const s = get(), z = s.zone, song = z?.now_playing, t = performance.now(), plays = z?.state === "playing", ms = Math.min(100, t - last);
  last = t;
  const those = asleep() || s.drift ? [] : [...shown].filter(([c, on]) => on && c.checkVisibility({ visibilityProperty: true })).map(([c]) => c);
  const levels = s.waves[z?.outputs[0]?.display_name ?? ""];
  if (levels !== of) (of = levels), (loud = levels?.some((l) => l > 0) ? loudness(levels) : undefined);
  const calm = still(), to = !plays ? now.map(() => 0) : calm ? [0.4, 0.75, 1, 0.65, 0.35] : heights(playhead.at(t) || t / 1000, song?.length ?? 0, loud);
  let moves = plays && !calm;
  now.forEach((v, i) => {
    now[i] = calm ? to[i] : nearer(v, to[i], ms);
    if (Math.abs(now[i] - to[i]) > 0.01) moves = true;
    else if (!plays) now[i] = to[i];
  });
  those.forEach(draw);
  // Out of sight it only looks again now and then.
  if (moves && shown.size) clock = window.setTimeout(step, those.length ? 1000 / RATE : asleep() ? 5000 : 500);
}
const go = () => (clearTimeout(clock), step());
onWake(() => shown.size && go());

function Mark({ on }: { on: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null), plays = use((s) => s.zone?.state === "playing"), drift = use((s) => !!s.drift);
  useEffect(() => {
    const c = ref.current!;
    seen ??= new IntersectionObserver((l) => {
      for (const e of l) if (shown.has(e.target as HTMLCanvasElement)) shown.set(e.target as HTMLCanvasElement, e.isIntersecting);
      go();
    });
    shown.set(c, false);
    seen.observe(c);
    return () => (seen!.unobserve(c), void shown.delete(c));
  }, []);
  useEffect(go, [plays, drift]);
  return <i className={`sounds ${on ? "" : "gone"}`} aria-hidden="true"><canvas ref={ref} style={{ width: W, height: HIGH }} /></i>;
}
/** The name of a song, or of what it's on, with the bars after it while it plays. */
export function Named({ on, children }: { on: boolean; children: ReactNode }) {
  const [kept, setKept] = useState(on);
  if (on && !kept) setKept(true);
  useEffect(() => {
    if (on || !kept) return;
    const t = setTimeout(() => setKept(false), 350);
    return () => clearTimeout(t);
  }, [on, kept]);
  return <span className="named">{children}{kept && <Mark on={on} />}</span>;
}
