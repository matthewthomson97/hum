// The other looks of the line that shows how far a song is. Each draws a piece of it as one path, so
// that while a song just plays only the piece around the dot is drawn again, as with the wave.
import { between, height, line, shake, type Wave } from "./string";

export type Style = "wave" | "plain" | "bars" | "beads" | "braid" | "coil";
/** From one place to another, around `mid`. `done` is for what has played. */
type Draw = (w: Wave, from: number, to: number, mid: number, done: boolean) => string;

/** Every place in a piece that's a whole number of steps along, so that pieces next to each other fit. */
function each(step: number, from: number, to: number, put: (x: number, i: number) => string) {
  let d = "";
  for (let i = Math.ceil((from - step / 2) / step); (i + 0.5) * step < to; i++) d += put((i + 0.5) * step, i);
  return d;
}
function curve(from: number, to: number, step: number, y: (x: number) => number, x2: (x: number) => number = (x) => x) {
  let d = "";
  for (let x = from; x < to; x += step) d += `${d ? "L" : "M"}${x2(x).toFixed(1)} ${y(x).toFixed(2)}`;
  return `${d}${d ? "L" : "M"}${x2(to).toFixed(2)} ${y(to).toFixed(2)}`;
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

const DRAWS: Record<Style, Draw> = {
  wave: line,
  plain: (_, from, to, mid) => `M${from.toFixed(2)} ${mid}H${to.toFixed(2)}`,
  bars: (w, from, to, mid) => each(6, from, to, (x, i) => {
    const high = 0.5 + w.high * 1.45 * w.tall(x / w.width, i) * (0.62 + 0.38 * played(w, x, 60)) + answer(w, x) * (5 + w.high * 0.35);
    return `M${x} ${(mid - high).toFixed(1)}V${(mid + high).toFixed(1)}`;
  }),
  beads: (w, from, to, mid, done) => each(12, from, to, (x, i) => {
    const gone = w.at - x, pop = done ? 2.6 * Math.exp(-(((gone - 14) / 26) ** 2)) : 0;
    const r = Math.min(5.6, (done ? 2 + w.high * 0.17 * w.tall(x / w.width, i) : 1.6) + pop + answer(w, x) * 3.4);
    return `M${(x - r).toFixed(2)} ${mid}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
  }),
  braid: (w, from, to, mid) => [0, 1, 2].map((k) => curve(from, to, 3, (x) =>
    mid + ends(w, x) * (1.5 + w.high * 0.75) * (0.35 + 0.65 * played(w, x)) * (1 + 0.55 * answer(w, x)) * Math.sin(x * 0.045 - twist(w, x) + (k * 2 * Math.PI) / 3))).join(""),
  coil: (w, from, to, mid) => {
    // A loop every 24 pixels, that flattens out to a line ahead of the dot.
    const round = (x: number) => (x / 24) * 2 * Math.PI, size = (x: number) => ends(w, x) * (0.12 + 0.88 * played(w, x, 90)) * (2 + w.high * 0.62);
    return curve(from, to, 1.5, (x) => mid + shake(w, x) - size(x) * Math.cos(round(x)), (x) => x + size(x) * 0.95 * Math.sin(round(x)));
  },
};
export const STYLES: [Style, string][] = [["wave", "Wave"], ["plain", "Plain"], ["bars", "Bars"], ["beads", "Beads"], ["braid", "Braid"], ["coil", "Coil"]];
export const isStyle = (v: string): v is Style => v in DRAWS;
export const drawn = (style: Style, ...of: Parameters<Draw>) => DRAWS[style](...of);
/** Whether it answers to a room waking up, a jump in the song and the mouse, each look in its own way. */
export const answers = (style: Style) => style !== "plain";
/** Whether the mouse pulls it up or down. The others only answer to where along it the mouse is. */
export const bends = (style: Style) => style === "wave" || style === "coil";
/** Where the dot rides. */
export const rides = (style: Style, w: Wave) => (style === "wave" ? height(w, w.at) : 0);
