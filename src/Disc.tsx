// The album that's playing, as a record. The vinyl is drawn once, with its light standing still the
// way it does on a real one. Its wear is a second drawing that turns with the label: dust, hairlines
// and grooves that aren't quite even or in the middle. The graphics card turns them by itself.
import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { Cover, useSize } from "./bits";
import { colourful, colours, song } from "./logic";
import { pixels } from "./look";
import { EASE, still } from "./motion";
import { Melting } from "./melt";
import { settled } from "./scene";
import { usePlayhead } from "./usePlayhead";
import { albumKey, GAP, INNER, INNER7, KINDS, LABEL, LABEL7, OUTER, EDGE, paleness, pour, press, pressingOf, print, rgb, type Chosen } from "./pressing";
import { useAsleep } from "./awake";
import { openAlbum, playKeeping, SINGLE } from "./record";
import { play, seek, set, use, useSetting } from "./store";
import type { Item } from "./types";

const NONE = {}, LABELLED = -2;
type Dye = { k?: string; tints: number[][]; colourful: boolean };
const dyes = new Map<string, Dye>();
/** The colours of a cover, for vinyl and labels to match. Undefined until they're there. */
export function useDye(k?: string): Dye | undefined {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!k || dyes.has(k)) return;
    let stop = false;
    dyed(k).then(() => !stop && redraw((n) => n + 1));
    return () => void (stop = true);
  }, [k]);
  return k ? dyes.get(k) : GREY;
}
/** Has them looked up already. */
export async function dyed(k: string) {
  if (dyes.has(k)) return;
  const px = await pixels(k).then((p) => p.px, () => undefined);
  if (dyes.size > 300) dyes.clear();
  dyes.set(k, { k, tints: colours(px ?? []), colourful: !!px && colourful(px) });
}
const GREY: Dye = { tints: colours([]), colourful: false };

/** `tracks` are the album's, all bands alike since Roon doesn't say how long they are; `on` is the
 *  one playing, if it's among them. Without any the record is plain: one band, for the song. */
export function Disc({ tracks, have, on, title, len, k, spinning, small, album, artist }: { tracks: Item[]; /** Which of them are in the library, if any are. */ have?: boolean[]; on: number; title: string; len?: number; k?: string; spinning: boolean; small: boolean; album: string; artist: string }) {
  const box = useRef<HTMLDivElement>(null), vinyl = useRef<HTMLCanvasElement>(null), lit = useRef<HTMLDivElement>(null), said = useRef<HTMLDivElement>(null);
  const inner = small ? INNER7 : INNER, label = small ? LABEL7 : LABEL;
  const count = Math.max(1, tracks.length), wide = (OUTER - inner) / count, gap = Math.min(GAP, wide * 0.25);
  const bands = Array.from({ length: count }, (_, i) => OUTER - i * wide);
  const { w } = useSize(box), glow = use((s) => s.glow),  drawn = useRef("");
  // Which record it is. Until the cover's colours are in, the one before stays on.
  const key = albumKey(album, title), dye = useDye(k), chosen = useSetting<Record<string, Chosen>>("pressings", NONE)[key], mixed = useSetting("records", "mixed") === "mixed";
  const { kind, paper } = pressingOf(key, !!dye?.colourful, chosen, mixed), tints = dye?.tints ?? GREY.tints, pale = paleness(kind, tints);
  const side = tracks.length > SINGLE && on >= Math.ceil(tracks.length / 2) ? "B" : "A";
  const glides = useRef("");
  // The edges of a band, as a dark line with a light one inside it, so they show on any vinyl.
  const edges = (i: number, as: string) => i >= 0 && i < count && (
    <g key={as === "now" ? `now ${looks}` : `${as} ${i}`} className={`edges ${as}`}>
      {[bands[i] - gap / 2, bands[i] - wide + gap / 2].map((r, n) => [<circle key={n} cx="300" cy="300" style={{ r }} />, <circle key={`${n} in`} cx="300" cy="300" style={{ r }} />])}
    </g>
  );
  const missing = (i: number) => !!have?.includes(true) && have[i] === false;
  const looks = `${key} ${paper} ${count} ${small} ${glow} ${kind} ${dye?.k}`, body = useRef<HTMLCanvasElement>(null), printed = useRef<HTMLCanvasElement>(null);
  const worn = useRef<HTMLCanvasElement>(null), shone = useRef<HTMLCanvasElement>(null);
  useTurning(box, spinning);
  const wore = useRef("");
  useEffect(() => {
    if (!w) return;
    // At once for another record, but not at every step of the window being resized.
    const first = wore.current !== key;
    wore.current = key;
    const t = setTimeout(() => {
      wear(worn.current!, Math.min(1200, Math.round(w * devicePixelRatio)), key, inner);
      const c = shone.current!;
      c.width = c.height = worn.current!.width;
      c.getContext("2d")!.drawImage(worn.current!, 0, 0);
    }, drawn.current && !first ? 60 : 0);
    return () => clearTimeout(t);
  }, [w, key, inner]);
  useEffect(() => {
    if (!w || !dye || !printed.current) return;
    const c = printed.current, draw = () => print(c, Math.min(640, Math.round((w * devicePixelRatio * label) / 300)), key, paper, tints, { title: album || title, artist, side, small });
    draw();
    // Its typefaces can still be on their way the first time.
    let stop = false;
    document.fonts.load('800 14px "DM Sans"').then(() => !stop && draw(), () => {});
    return () => void (stop = true);
  }, [w, key, paper, dye, side, small, artist]);
  const [over, setOver] = useState(-1);
  useEffect(() => {
    if (!w || !dye) return;
    const draw = () => {
      drawn.current = looks;
      const size = Math.min(1500, Math.round(w * devicePixelRatio));
      pour(body.current!, Math.min(1200, size), key, kind, tints);
      press(vinyl.current!, size, bands.map((r) => r - wide), gap, inner, rgb(glow), kind === "black" ? undefined : pale);
      box.current!.style.setProperty("--pale", String(pale));
    };
    // Another record shows at once; while the window is being resized the old drawing just stretches.
    if (drawn.current !== looks) return draw();
    const t = setTimeout(draw, 180);
    return () => clearTimeout(t);
  }, [w, looks]);
  const playing = tracks.length ? on : 0, from = bands[playing], seen = useRef(-1);
  const show = (at: number) => {
    if (from == null || !len || !lit.current || !settled()) return;
    // Only when it has got a noticeable bit further, about once a second.
    const to = Math.round((from - Math.max(0.8, (wide - gap / 2) * Math.min(1, at / len))) * 4) / 4;
    if (to !== seen.current) lit.current.style.setProperty("--in", `${((seen.current = to) / 300) * 50}%`);
  };
  usePlayhead(show);
  // On to another song of the same record: the mark moves over to it.
  useLayoutEffect(() => {
    const el = lit.current, [was, out] = glides.current.split("\u0001"), start = `${(from / 300) * 50}%`, begin = `${((from - 0.8) / 300) * 50}%`;
    seen.current = -1;
    glides.current = [looks, start].join("\u0001");
    if (!el || was !== looks || !out || out === start || still()) return;
    el.animate({ "--out": [out, start], "--in": [`${(parseFloat(out) - ((wide - gap) / 300) * 50 * 0.5).toFixed(2)}%`, begin] }, { duration: 460, easing: EASE });
  }, [looks, playing]);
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
      ...(album ? [null, { label: "Go to album", more: album, run: () => void openAlbum({ t: tracks[i].t, a: artist, al: album, k }) }] : []),
    ] } });
  };
  const follow = (e: MouseEvent) => {
    const b = box.current!.getBoundingClientRect();
    if (said.current) said.current.style.transform = `translate(${e.clientX - b.left + 16}px, ${e.clientY - b.top + 14}px)`;
  };
  return (
    <div className={`vinyl ${pale > 0.6 || kind === "marble" || kind === "halves" ? "light" : ""}`} ref={box} data-melt={looks} data-of={k} onMouseMove={follow} onMouseLeave={() => setOver(-1)}>
      <Melting k={looks} box={() => box.current?.parentElement} of=".vinyl:not(.ghost)" />
      <canvas ref={body} className="turns" />
      <canvas ref={vinyl} />
      <canvas ref={worn} className="worn turns" />
      <div className="shine"><canvas ref={shone} className="turns" /></div>
      {from != null && !!len && <div className="lit" ref={lit} style={{ "--out": `${(from / 300) * 50}%` } as React.CSSProperties} />}
      <svg viewBox="0 0 600 600" role="group" aria-label={tracks.length ? "The album as a record" : "The song as a record"}>
        {bands.map((r, i) => (
          <circle key={i} className={`band ${i === playing ? "on" : missing(i) ? "away" : ""}`} cx="300" cy="300" r={r - wide / 2} fill="none" strokeWidth={Math.max(1, wide - gap)} aria-label={name(i)}
            onMouseEnter={() => setOver(i)} onClick={(e) => pick(e, i)} onContextMenu={(e) => pick(e, i)} />
        ))}
        {edges(playing, "now")}
        {over !== playing && edges(over, "over")}
      </svg>
      <div className="label turns" style={{ inset: `${(1 - label / 300) * 50}%` }}>{paper === "cover" ? <Cover k={k} size={300} /> : <canvas ref={printed} />}</div>
      <button className="paper" style={{ inset: `${(1 - label / 300) * 50}%` }} aria-label="Pick another record" onMouseEnter={() => setOver(LABELLED)} onClick={() => set({ popup: "records" })} />
      <div className={`said ${over !== -1 ? "seen" : ""}`} ref={said} aria-hidden="true">
        {over === LABELLED && <><b>{KINDS.find(([v]) => v === kind)![1]}</b><small>Click for another record</small></>}
        {over >= 0 && <><b>{tracks.length > 0 && <i>{over + 1}</i>}{name(over)}</b>{over !== playing && missing(over) && <small>Not in your library</small>}{over === playing && <small>Playing. Click to jump to a part of it</small>}</>}
      </div>
    </div>
  );
}

/** Turns everything marked `turns` as one, and lets it get up to speed and run down when the music
 *  starts and stops. It opens at any angle, the way a record would be found. */
function useTurning(box: React.RefObject<HTMLDivElement | null>, spinning: boolean) {
  const all = useRef<Animation[]>([]), rate = useRef(0);
  useLayoutEffect(() => {
    const place = Math.random() * 7000;
    all.current = [...box.current!.querySelectorAll(".turns")].map((el) => {
      const a = el.animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 7000, iterations: Infinity, easing: `steps(${Math.round(7 * 60)})` });
      a.pause();
      a.currentTime = place;
      return a;
    });
    // With music on it has been turning all along, as far as anyone can tell.
    rate.current = spinning && !still() ? 1 : 0;
    if (rate.current) all.current.forEach((a) => a.play());
    // A fast screen would have the whole window put together up to 240 times a second. About 60 look
    // the same on a record, as long as each of its steps lasts a whole number of the screen's.
    let id = 0, seen = 0, first = 0;
    id = requestAnimationFrame(function count(t) {
      if (!seen++) first = t;
      if (seen <= 30) return void (id = requestAnimationFrame(count));
      const hz = (30 * 1000) / (t - first), each = hz / Math.max(1, Math.round(hz / 60));
      all.current.forEach((a) => a.effect?.updateTiming({ easing: `steps(${Math.max(210, Math.round(7 * each))})` }));
    });
    return () => (cancelAnimationFrame(id), all.current.forEach((a) => a.cancel()));
  }, []);
  const away = useAsleep();
  useEffect(() => {
    if (!away) return;
    const l = all.current, ran = l.filter((a) => a.playState === "running");
    ran.forEach((a) => a.pause());
    return () => ran.forEach((a) => l === all.current && a.play());
  }, [away]);
  useEffect(() => {
    const goal = spinning && !still() ? 1 : 0, from = rate.current, t0 = performance.now();
    if (goal === from) return;
    // By hand until it's up to speed: an animation whose speed keeps being changed doesn't get going.
    let place = Number(all.current[0]?.currentTime ?? 0), last = t0;
    all.current.forEach((a) => (a.pause(), (a.currentTime = place)));
    let id = requestAnimationFrame(function frame(t) {
      const p = Math.max(0, Math.min(1, (t - t0) / 1400));
      rate.current = from + (goal - from) * p * (2 - p);
      place = (place + Math.max(0, t - last) * rate.current) % 7000;
      last = t;
      all.current.forEach((a) => (a.currentTime = place));
      if (p < 1) id = requestAnimationFrame(frame);
      else if (goal) all.current.forEach((a) => a.play());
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
