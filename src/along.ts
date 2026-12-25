// The other looks of the line that shows how far a song is. Each draws a piece of it as one path, so
// that while a song just plays only the piece around the dot is drawn again, as with the wave.
import { between, height, line, shake, type Wave } from "./string";

export type Style = "wave" | "plain" | "bars" | "beads" | "dial" | "braid" | "coil";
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

const DRAWS: Record<Style, Draw> = {
  wave: line,
  plain: (_, from, to, mid) => `M${from.toFixed(2)} ${mid}H${to.toFixed(2)}`,
  bars: (w, from, to, mid) => each(6, from, to, (x, i) => {
    const high = 0.5 + w.high * 1.45 * w.tall(x / w.width, i) * (0.62 + 0.38 * played(w, x, 60)) + Math.abs(shake(w, x)) * 0.8;
    return `M${x} ${(mid - high).toFixed(1)}V${(mid + high).toFixed(1)}`;
  }),
  beads: (w, from, to, mid, done) => each(12, from, to, (x, i) => {
    const gone = w.at - x, pop = done ? 2.6 * Math.exp(-(((gone - 14) / 26) ** 2)) : 0;
    const r = (done ? 2 + w.high * 0.17 * w.tall(x / w.width, i) : 1.6) + pop, y = mid + shake(w, x);
    return `M${(x - r).toFixed(2)} ${y.toFixed(1)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(2 * r).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-2 * r).toFixed(2)} 0`;
  }),
  dial: (w, from, to, mid) => {
    if (!w.len) return `M${from} ${mid}H${to}`;
    const each = [1, 2, 5, 10, 30, 60].find((s) => (s / w.len) * w.width >= 7) ?? 300;
    let d = "";
    for (let i = Math.ceil((from / w.width) * w.len / each); ((i * each) / w.len) * w.width < to; i++) {
      const s = i * each, x = (s / w.len) * w.width, high = (s % 60 === 0 ? 14 : s % 10 === 0 ? 8.5 : 4.5) + Math.abs(shake(w, x)) * 0.8;
      d += `M${x.toFixed(1)} ${(mid + 9 - 2 * high).toFixed(1)}V${mid + 9}`;
    }
    return d;
  },
  braid: (w, from, to, mid) => [0, 1, 2].map((k) => curve(from, to, 3, (x) =>
    mid + shake(w, x) + ends(w, x) * (1.5 + w.high * 0.75) * (0.35 + 0.65 * played(w, x)) * Math.sin(x * 0.045 + (k * 2 * Math.PI) / 3))).join(""),
  coil: (w, from, to, mid) => {
    // A loop every 24 pixels, that flattens out to a line ahead of the dot.
    const round = (x: number) => (x / 24) * 2 * Math.PI, size = (x: number) => ends(w, x) * (0.12 + 0.88 * played(w, x, 120)) * (2 + w.high * 0.62);
    return curve(from, to, 1.5, (x) => mid + shake(w, x) - size(x) * Math.cos(round(x)), (x) => x + size(x) * 0.95 * Math.sin(round(x)));
  },
};
export const STYLES: [Style, string][] = [["wave", "Wave"], ["plain", "Plain"], ["bars", "Bars"], ["beads", "Beads"], ["dial", "Dial"], ["braid", "Braid"], ["coil", "Coil"]];
export const isStyle = (v: string): v is Style => v in DRAWS;
export const drawn = (style: Style, ...of: Parameters<Draw>) => DRAWS[style](...of);
/** Where the dot rides. */
export const rides = (style: Style, w: Wave) => (style === "wave" ? height(w, w.at) : 0);
