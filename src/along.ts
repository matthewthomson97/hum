// The other looks of the line that shows how far a song is. Each draws a piece of it as one path, so
// that while a song just plays only the piece around the dot is drawn again, as with the wave.
import { between, height, line, type Wave } from "./string";

export type Style = "wave" | "plain" | "bars" | "beads" | "braid";
/** From one place to another, around `mid`. `done` is for what has played. */
type Draw = (w: Wave, from: number, to: number, mid: number, done: boolean) => string;

/** Every place in a piece that's a whole number of steps along, so that pieces next to each other fit. */
function each(step: number, from: number, to: number, put: (x: number, i: number) => string) {
  let d = "";
  for (let i = Math.ceil((from - step / 2) / step); (i + 0.5) * step < to; i++) d += put((i + 0.5) * step, i);
  return d;
}
function curve(from: number, to: number, step: number, y: (x: number) => number) {
  let d = "";
  for (let x = from; x < to; x += step) d += `${d ? "L" : "M"}${x.toFixed(1)} ${y(x).toFixed(2)}`;
  return `${d}${d ? "L" : "M"}${to.toFixed(2)} ${y(to).toFixed(2)}`;
}
const ends = (w: Wave, x: number) => between(0, 1, Math.min(x, w.width - x) / 110);
const played = (w: Wave, x: number, far = 130) => between(0, 1, (w.at - x) / far);

/** How strongly each place answers, from 0 to about 1, where the wave would wobble: to a jump in the song,
 *  which runs out from the dot, to a room waking up, and to the mouse. */
function answer(w: Wave, x: number) {
  const d = Math.abs(x - w.at);
  let much = Math.min(1, Math.abs(w.pull.y) / 7) * Math.exp(-(((x - w.pull.x) / 60) ** 2));
  if (w.stir > 0.004) much += w.stir * Math.exp(-d / (w.width * 0.2)) * Math.max(0, Math.sin(d * 0.022 - w.t * 7)) ** 2;
  for (const age of w.ripples) much += (1 - Math.exp(-age * 9)) * Math.exp(-age * 1.1) * Math.exp(-(((d - age * w.width * 0.42) / 80) ** 2));
  return much;
}
/** How far the braid has turned: once around for each jump, starting at the dot. */
function twist(w: Wave, x: number) {
  const d = Math.abs(x - w.at);
  return w.stir * 1.1 * Math.sin(w.t * 5 - d * 0.004) + w.ripples.reduce((sum, age) => sum + 2 * Math.PI * between(0, 1, (age * w.width * 0.42 - d) / (w.width * 0.3)), 0);
}

const apart = (w: Wave, x: number) => Math.abs(x - w.at);
/** Half of how tall a bar is. */
const bar = (w: Wave, x: number, i: number) => 0.5 + w.high * 1.45 * w.tall(x / w.width, i) * (0.62 + 0.38 * played(w, x, 60)) + answer(w, x) * (5 + w.high * 0.35);

const DRAWS: Record<Style, Draw> = {
  wave: line,
  plain: (_, from, to, mid) => `M${from.toFixed(2)} ${mid}H${to.toFixed(2)}`,
  bars: (w, from, to, mid) => each(6, from, to, (x, i) => {
    // They duck as the marker comes by, and under it there's none.
    if (apart(w, x) < 4.5) return "";
    const high = bar(w, x, i) * between(0.2, 1, (apart(w, x) - 4) / 12);
    return `M${x} ${(mid - high).toFixed(1)}V${(mid + high).toFixed(1)}`;
  }),
  beads: (w, from, to, mid, done) => each(12, from, to, (x, i) => {
    // Each slips through the ring: small at its edge, and largest in the middle of it.
    const d = apart(w, x), own = Math.min(5.4, (done ? 2 + w.high * 0.17 * w.tall(x / w.width, i) : 1.6) + answer(w, x) * 3.4);
    const r = own + (1 - own) * Math.exp(-(((d - RING) / 4) ** 2)) + (4 - own) * Math.exp(-((d / 4) ** 2));
    return `M${(x - r).toFixed(2)} ${mid}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
  }),
  braid: (w, from, to, mid) => [0, 1, 2].map((k) => curve(from, to, 3, (x) =>
    mid + ends(w, x) * (1.5 + w.high * 0.75) * (0.35 + 0.65 * played(w, x)) * (1 + 0.55 * answer(w, x)) * (1 - 0.9 * Math.exp(-((apart(w, x) / 20) ** 2))) * Math.sin(x * 0.045 - twist(w, x) + (k * 2 * Math.PI) / 3))).join(""),
};
const RING = 8.5;
const round = (r: number) => `M${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
/** With round ends, `x` and `y` from its middle to its sides. */
const pill = (x: number, y: number) => {
  const r = Math.min(x, y), a = `a${r} ${r} 0 0 1`;
  return `M${(r - x).toFixed(2)} ${(-y).toFixed(2)}H${(x - r).toFixed(2)}${a} ${r} ${r}V${(y - r).toFixed(2)}${a} ${-r} ${r}H${(r - x).toFixed(2)}${a} ${-r} ${-r}V${(r - y).toFixed(2)}${a} ${r} ${-r}`;
};
const MARKS: Record<Style, (w: Wave) => string> = {
  wave: () => round(8),
  plain: () => pill(12, 5),
  // A bar of its own, taller than those around it: it rises and falls with them as it goes by.
  bars: (w) => {
    const at = w.at / 6 - 0.5, i = Math.max(0, Math.floor(at)), on = (n: number) => bar(w, (n + 0.5) * 6, n);
    return pill(2.5, Math.max(9, 5 + w.high * 0.35 + between(on(i), on(i + 1), at - i)));
  },
  beads: () => round(RING),
  // What holds the strands together.
  braid: (w) => pill(3.5, 8 + w.high * 0.15),
};
/** What shows the place in the song, around 0. */
export const mark = (style: Style, w: Wave) => MARKS[style](w);
export const STYLES: [Style, string][] = [["wave", "Wave"], ["plain", "Plain"], ["bars", "Bars"], ["beads", "Beads"], ["braid", "Braid"]];
export const drawn = (style: Style, ...of: Parameters<Draw>) => DRAWS[style](...of);
/** Whether it answers to a room waking up, a jump in the song and the mouse, each look in its own way. */
export const answers = (style: Style) => style !== "plain";
/** The look that was picked, or the wave for one this hum doesn't know. */
export const styleOf = (v: string): Style => (v in DRAWS ? (v as Style) : "wave");
/** Where the marker rides. */
export const rides = (style: Style, w: Wave) => (style === "wave" ? height(w, w.at) : 0);
