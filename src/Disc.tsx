// The queue as a record. The vinyl is drawn once per song, with its light standing still the way
// it does on a real one; only the label turns, which the graphics card does by itself.
import { useEffect, useLayoutEffect, useRef } from "react";
import { Cover, useSize } from "./bits";
import { usePlayhead } from "./playhead";
import { playFrom, seek, use } from "./store";
import type { QueueItem } from "./types";

/** Sizes are out of 600, the record's width. */
const EDGE = 298, OUTER = 287, INNER = 122, LABEL = 102, MOST = 14, GAP = 3;
type Band = { s: QueueItem; from: number; w: number };

/** Every song is a band, as wide as it is long; the first is playing. */
function bandsOf(queue: QueueItem[]): Band[] {
  const songs = queue.slice(0, MOST), lens = songs.map((s) => Math.max(40, s.length || 200)), all = lens.reduce((a, b) => a + b, 0) || 1;
  let r = OUTER;
  return songs.map((s, i) => {
    const w = (lens[i] / all) * (OUTER - INNER), band = { s, from: r, w };
    r -= w;
    return band;
  });
}

export function Disc({ queue, len, k, spinning }: { queue: QueueItem[]; len?: number; k?: string; spinning: boolean }) {
  const bands = bandsOf(queue), box = useRef<HTMLDivElement>(null), vinyl = useRef<HTMLCanvasElement>(null), lit = useRef<HTMLDivElement>(null);
  const { w } = useSize(box), glow = use((s) => s.glow), edges = bands.map((b) => (b.from - b.w).toFixed(1)).join();
  const drawn = useRef("");
  useEffect(() => {
    if (!w) return;
    const draw = () => {
      drawn.current = `${edges} ${glow}`;
      press(vinyl.current!, Math.min(1500, Math.round(w * devicePixelRatio)), edges.split(",").map(Number), rgb(glow));
    };
    // Another song shows at once; while the window is being resized the old drawing just stretches.
    if (drawn.current !== `${edges} ${glow}`) return draw();
    const t = setTimeout(draw, 180);
    return () => clearTimeout(t);
  }, [w, edges, glow]);
  const first = bands[0], seen = useRef(-1);
  const show = (at: number) => {
    if (!first || !len || !lit.current) return;
    // Only when it has got a noticeable bit further, about once a second.
    const inner = Math.round((first.from - Math.max(0.8, (first.w - GAP / 2) * Math.min(1, at / len))) * 4) / 4;
    if (inner !== seen.current) lit.current.style.setProperty("--in", `${((seen.current = inner) / 300) * 50}%`);
  };
  usePlayhead(show);
  useLayoutEffect(() => void (seen.current = -1), [edges]);
  return (
    <div className="vinyl" ref={box}>
      <canvas ref={vinyl} />
      {first && !!len && <div className="lit" ref={lit} style={{ "--out": `${(first.from / 300) * 50}%` } as React.CSSProperties} />}
      <svg viewBox="0 0 600 600" role="group" aria-label="The queue as a record">
        {bands.map(({ s, from, w }, i) => (
          <circle key={s.queue_item_id} className="band" cx="300" cy="300" r={from - w / 2} fill="none" strokeWidth={Math.max(1, w - GAP)}
            onClick={(e) => {
              if (i) return playFrom(s.queue_item_id);
              // On the song that's playing, how far in from the edge is how far into the song.
              const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect(), d = Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) * (600 / b.width);
              if (len) seek(Math.max(0, Math.min(1, (from - d) / w)) * len);
            }}>
            <title>{i ? `Play from ${s.two_line.line1}` : s.two_line.line1}</title>
          </circle>
        ))}
      </svg>
      <div className={`label ${spinning ? "" : "still"}`} style={{ inset: `${(1 - LABEL / 300) * 50}%` }}><Cover k={k} size={300} /></div>
      <div className="paper" style={{ inset: `${(1 - LABEL / 300) * 50}%` }} />
    </div>
  );
}

const rgb = (c: string) => {
  const hex = /^#(..)(..)(..)$/.exec(c);
  return hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (c.match(/\d+/g) ?? [223, 230, 242]).slice(0, 3).map(Number);
};

/** Draws the vinyl: near black, with grooves too fine to count that catch two lights. */
function press(canvas: HTMLCanvasElement, size: number, edges: number[], glow: number[]) {
  const half = size / 2, unit = half / 300, x = canvas.getContext("2d")!, img = x.createImageData(size, size), px = img.data;
  canvas.width = canvas.height = size;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // What each distance from the middle is like: how much light it catches, how wide it spreads
  // it, and how far to the side.
  const n = Math.ceil(half) + 2, shine = new Float32Array(n), dull = new Float32Array(n), lean = new Float32Array(n);
  let loud = 0.7, goal = 0.7;
  for (let i = 0; i < n; i++) {
    const r = i / unit;
    // Loud and quiet passages leave slightly different grooves.
    if (random() < 0.05 / unit) goal = 0.45 + random() * 0.5;
    loud += (goal - loud) * 0.18;
    const groove = r < OUTER && r > INNER, gap = groove && edges.some((e) => Math.abs(r - e) < GAP / 2);
    if (!groove || gap) [shine[i], dull[i], lean[i]] = [gap ? 0.5 : 0.42, gap ? 0.9 : 0.8, 0];
    else [shine[i], dull[i], lean[i]] = [loud * (0.62 + random() * 0.38), 0, (loud - 0.7) * 0.22 + (random() - 0.5) * 0.05];
    if (Math.abs(r - 295.5) < 1.1) [shine[i], dull[i]] = [1.5, 1];
  }
  // The lights, by angle. Grooves throw each one back as a streak on both sides of the middle.
  const TURN = 4096, sharp = new Float32Array(TURN), soft = new Float32Array(TURN);
  const lobe = (a: number, at: number, tight: number) => Math.exp(tight * (Math.cos(2 * (a - at)) - 1));
  for (let i = 0; i < TURN; i++) {
    const a = (i / TURN) * 2 * Math.PI;
    sharp[i] = 0.62 * lobe(a, -0.86, 9) + 0.3 * lobe(a, -0.62, 60) + 0.26 * lobe(a, 0.42, 22);
    soft[i] = 0.4 * lobe(a, -0.86, 2.2) + 0.12 * lobe(a, 0.42, 4);
  }
  const tint = glow.map((c) => 0.55 * 255 + 0.45 * c);
  for (let j = 0, o = 0; j < size; j++)
    for (let i = 0; i < size; i++, o += 4) {
      const dx = i + 0.5 - half, dy = j + 0.5 - half, d = Math.sqrt(dx * dx + dy * dy), over = EDGE * unit - d;
      if (over < -0.5) continue;
      const q = d | 0, f = d - q, s = shine[q] + (shine[q + 1] - shine[q]) * f, m = dull[q];
      const t = ((Math.atan2(dy, dx) + lean[q]) / (2 * Math.PI) + 2) * TURN & (TURN - 1);
      // Streaks fade a little towards the middle, where the grooves bend more.
      const light = s * (sharp[t] * (1 - m) + soft[t] * m) * (0.62 + 0.38 * (d / half)) * 0.62, base = 9 + 7 * s * (1 - m);
      px[o] = base + tint[0] * light;
      px[o + 1] = base + tint[1] * light;
      px[o + 2] = base + 2 + tint[2] * light;
      px[o + 3] = 255 * Math.min(1, over + 0.5);
    }
  x.putImageData(img, 0, 0);
}
