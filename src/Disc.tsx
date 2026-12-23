// The album that's playing, as a record. The vinyl is drawn once, with its light standing still the
// way it does on a real one. Its wear is a second drawing that turns with the label: dust, hairlines
// and grooves that aren't quite even or in the middle. The graphics card turns them by itself.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Cover, useSize } from "./bits";
import { song } from "./logic";
import { still } from "./motion";
import { usePlayhead } from "./playhead";
import { playKeeping } from "./record";
import { play, seek, set, use } from "./store";
import type { Item } from "./types";

/** Sizes are out of 600, the record's width. A single has a large label and room for a song or three. */
const EDGE = 298, OUTER = 287, INNER = 122, LABEL = 102, GAP = 3, INNER7 = 172, LABEL7 = 150;

/** `tracks` are the album's, all bands alike since Roon doesn't say how long they are; `on` is the
 *  one playing, if it's among them. Without any the record is plain: one band, for the song. */
export function Disc({ tracks, on, title, len, k, spinning, small, album }: { tracks: Item[]; on: number; title: string; len?: number; k?: string; spinning: boolean; small: boolean; /** Tells records apart: each is worn in its own way. */ album: string }) {
  const box = useRef<HTMLDivElement>(null), vinyl = useRef<HTMLCanvasElement>(null), lit = useRef<HTMLDivElement>(null), said = useRef<HTMLDivElement>(null);
  const inner = small ? INNER7 : INNER, label = small ? LABEL7 : LABEL;
  const count = Math.max(1, tracks.length), wide = (OUTER - inner) / count, gap = Math.min(GAP, wide * 0.25);
  const bands = Array.from({ length: count }, (_, i) => OUTER - i * wide);
  const { w } = useSize(box), glow = use((s) => s.glow), looks = `${count} ${small} ${glow}`, drawn = useRef("");
  const worn = useRef<HTMLCanvasElement>(null), shone = useRef<HTMLCanvasElement>(null);
  useTurning(box, spinning);
  useEffect(() => {
    if (!w) return;
    const t = setTimeout(() => {
      wear(worn.current!, Math.min(1200, Math.round(w * devicePixelRatio)), album, inner);
      const c = shone.current!;
      c.width = c.height = worn.current!.width;
      c.getContext("2d")!.drawImage(worn.current!, 0, 0);
    }, drawn.current ? 60 : 0);
    return () => clearTimeout(t);
  }, [w, album, inner]);
  const [over, setOver] = useState(-1);
  useEffect(() => {
    if (!w) return;
    const draw = () => {
      drawn.current = looks;
      press(vinyl.current!, Math.min(1500, Math.round(w * devicePixelRatio)), bands.map((r) => r - wide), gap, inner, rgb(glow));
    };
    // Another record shows at once; while the window is being resized the old drawing just stretches.
    if (drawn.current !== looks) return draw();
    const t = setTimeout(draw, 180);
    return () => clearTimeout(t);
  }, [w, looks]);
  const playing = tracks.length ? on : 0, from = bands[playing], seen = useRef(-1);
  const show = (at: number) => {
    if (from == null || !len || !lit.current) return;
    // Only when it has got a noticeable bit further, about once a second.
    const to = Math.round((from - Math.max(0.8, (wide - gap / 2) * Math.min(1, at / len))) * 4) / 4;
    if (to !== seen.current) lit.current.style.setProperty("--in", `${((seen.current = to) / 300) * 50}%`);
  };
  usePlayhead(show);
  useLayoutEffect(() => void (seen.current = -1), [looks, playing]);
  useEffect(() => setOver(-1), [tracks]);

  const name = (i: number) => (tracks[i] ? song(tracks[i].t).t : title);
  const pick = (e: MouseEvent<SVGCircleElement>, i: number) => {
    // On the song that's playing, how far in from the edge is how far into the song.
    if (i === playing && e.type === "click") {
      const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect(), d = Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) * (600 / b.width);
      if (len) seek(Math.max(0, Math.min(1, (bands[i] - d) / wide)) * len);
      return;
    }
    const at = tracks[i]?.at;
    if (!at) return;
    e.preventDefault();
    e.stopPropagation();
    set({ menu: { x: e.clientX, y: e.clientY, items: [
      { label: "Play now", run: () => void playKeeping(at, tracks[i].t) },
      { label: "Add next", run: () => void play([at], "next") },
      { label: "Add to end of queue", run: () => void play([at], "queue") },
    ] } });
  };
  const follow = (e: MouseEvent) => {
    const b = box.current!.getBoundingClientRect();
    if (said.current) said.current.style.transform = `translate(${e.clientX - b.left + 16}px, ${e.clientY - b.top + 14}px)`;
  };
  return (
    <div className="vinyl" ref={box} onMouseMove={follow} onMouseLeave={() => setOver(-1)}>
      <canvas ref={vinyl} />
      <canvas ref={worn} className="worn turns" />
      <div className="shine"><canvas ref={shone} className="turns" /></div>
      {from != null && !!len && <div className="lit" ref={lit} style={{ "--out": `${(from / 300) * 50}%` } as React.CSSProperties} />}
      <svg viewBox="0 0 600 600" role="group" aria-label={tracks.length ? "The album as a record" : "The song as a record"}>
        {bands.map((r, i) => (
          <circle key={i} className={`band ${i === playing ? "on" : ""}`} cx="300" cy="300" r={r - wide / 2} fill="none" strokeWidth={Math.max(1, wide - gap)} aria-label={name(i)}
            onMouseEnter={() => setOver(i)} onClick={(e) => pick(e, i)} onContextMenu={(e) => pick(e, i)} />
        ))}
      </svg>
      <div className="label turns" style={{ inset: `${(1 - label / 300) * 50}%` }}><Cover k={k} size={300} /></div>
      <div className="paper" style={{ inset: `${(1 - label / 300) * 50}%` }} />
      <div className={`said ${over >= 0 ? "seen" : ""}`} ref={said} aria-hidden="true">
        {over >= 0 && <><b>{tracks.length > 0 && <i>{over + 1}</i>}{name(over)}</b>{over === playing && <small>Playing. Click to jump to a part of it</small>}</>}
      </div>
    </div>
  );
}

/** Turns everything marked `turns` as one, and lets it get up to speed and run down. */
function useTurning(box: React.RefObject<HTMLDivElement | null>, spinning: boolean) {
  const all = useRef<Animation[]>([]), rate = useRef(0);
  useEffect(() => {
    all.current = [...box.current!.querySelectorAll(".turns")].map((el) => {
      const a = el.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 7000, iterations: Infinity });
      a.pause();
      a.currentTime = 0;
      return a;
    });
    rate.current = 0;
    return () => all.current.forEach((a) => a.cancel());
  }, []);
  useEffect(() => {
    const goal = spinning && !still() ? 1 : 0, from = rate.current, t0 = performance.now();
    if (goal === from) return;
    const place = Number(all.current[0]?.currentTime ?? 0);
    all.current.forEach((a) => (a.currentTime = place, a.play()));
    let id = requestAnimationFrame(function frame(t) {
      const p = Math.min(1, (t - t0) / 1400);
      rate.current = from + (goal - from) * p * (2 - p);
      all.current.forEach((a) => (a.playbackRate = Math.max(0.001, rate.current)));
      if (p < 1) id = requestAnimationFrame(frame);
      else if (!goal) {
        const end = all.current[0]?.currentTime ?? 0;
        all.current.forEach((a) => (a.pause(), (a.currentTime = end)));
      }
    });
    return () => cancelAnimationFrame(id);
  }, [spinning]);
}

/** Draws what makes one record different from the next. */
function wear(canvas: HTMLCanvasElement, size: number, album: string, inner: number) {
  canvas.width = canvas.height = size;
  const x = canvas.getContext("2d")!, unit = size / 600, TAU = 2 * Math.PI;
  let seed = [...album].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647, between = (a: number, b: number) => a + random() * (b - a);
  x.setTransform(unit, 0, 0, unit, size / 2, size / 2);
  x.beginPath();
  x.arc(0, 0, EDGE - 1, 0, TAU);
  x.arc(0, 0, inner - 14, 0, TAU, true);
  x.clip();
  // Pressed a hair off the middle, so the grooves sway as it turns.
  const off = between(1.4, 2.4), way = random() * TAU;
  x.save();
  x.translate(off * Math.cos(way), off * Math.sin(way));
  for (let r = inner; r < OUTER; r += between(2.2, 6.5)) {
    x.lineWidth = between(0.35, 1);
    x.strokeStyle = random() < 0.5 ? `rgba(255,255,255,${between(0.03, 0.1)})` : `rgba(0,0,0,${between(0.15, 0.4)})`;
    x.beginPath();
    x.arc(0, 0, r, 0, TAU);
    x.stroke();
  }
  // Louder and quieter stretches, fading in and out along the groove.
  for (let i = 0; i < 70; i++) {
    const r = between(inner + 4, OUTER - 3), at = random() * TAU, span = between(0.08, 0.34), bright = random() < 0.62, high = bright ? between(0.05, 0.17) : between(0.2, 0.5), c = bright ? "255,255,255" : "0,0,0";
    const g = x.createConicGradient(at, 0, 0);
    g.addColorStop(0, `rgba(${c},0)`);
    g.addColorStop(span / 2, `rgba(${c},${high})`);
    g.addColorStop(span, `rgba(${c},0)`);
    x.strokeStyle = g;
    x.lineWidth = between(0.8, 7);
    x.beginPath();
    x.arc(0, 0, r, 0, TAU);
    x.stroke();
  }
  x.restore();
  // Hairlines from sleeves: long, nearly straight, and only just there.
  x.lineCap = "round";
  for (let i = 0, n = Math.round(between(7, 13)); i < n; i++) {
    const a = random() * TAU, r = between(inner + 10, OUTER), long = between(18, 120), lean = a + Math.PI / 2 + between(-0.7, 0.7), px = r * Math.cos(a), py = r * Math.sin(a), bend = between(-7, 7);
    const ex = px + long * Math.cos(lean), ey = py + long * Math.sin(lean), g = x.createLinearGradient(px, py, ex, ey), c = between(0.14, 0.42);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.4, `rgba(255,255,255,${c})`);
    g.addColorStop(1, "rgba(255,255,255,0)");
    x.strokeStyle = g;
    x.lineWidth = between(0.3, 0.7);
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo((px + ex) / 2 + bend, (py + ey) / 2 - bend, ex, ey);
    x.stroke();
  }
  // Dust, and a fibre or two.
  for (let i = 0, n = Math.round(between(70, 130)); i < n; i++) {
    const a = random() * TAU, r = Math.sqrt(between(inner * inner, OUTER * OUTER));
    x.fillStyle = `rgba(236,232,224,${between(0.12, 0.5)})`;
    x.beginPath();
    x.ellipse(r * Math.cos(a), r * Math.sin(a), between(0.3, 1), between(0.25, 0.6), random() * TAU, 0, TAU);
    x.fill();
  }
  for (let i = 0; i < 3; i++) {
    const a = random() * TAU, r = between(inner + 12, OUTER - 12), px = r * Math.cos(a), py = r * Math.sin(a);
    x.strokeStyle = `rgba(236,232,224,${between(0.2, 0.36)})`;
    x.lineWidth = 0.5;
    x.beginPath();
    x.moveTo(px, py);
    x.bezierCurveTo(px + between(-6, 6), py + between(-6, 6), px + between(-9, 9), py + between(-9, 9), px + between(-10, 10), py + between(-10, 10));
    x.stroke();
  }
}

const rgb = (c: string) => {
  const hex = /^#(..)(..)(..)$/.exec(c);
  return hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (c.match(/\d+/g) ?? [223, 230, 242]).slice(0, 3).map(Number);
};

/** Draws the vinyl: near black, with grooves too fine to count that catch two lights. */
function press(canvas: HTMLCanvasElement, size: number, edges: number[], GAP: number, INNER: number, glow: number[]) {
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
