// The library of records: the kinds of vinyl and labels there are, which album gets which, and how
// they're drawn. An album always gets the same one, in colours from its own cover.
import { plain } from "./logic";

export type Kind = "black" | "smoke" | "clear" | "bone" | "colour" | "tinted" | "marble" | "smoky" | "splatter" | "halves" | "burst";
export type Paper = "cover" | "plain" | "banded" | "white";
export const KINDS: [Kind, string][] = [
  ["black", "Black"], ["smoke", "Smoky grey"], ["clear", "Clear"], ["bone", "Bone white"], ["colour", "Coloured"], ["tinted", "See-through colour"],
  ["marble", "Marbled"], ["smoky", "Colour and smoke"], ["splatter", "Splatter"], ["halves", "Half and half"], ["burst", "Sunburst"],
];
export const PAPERS: [Paper, string][] = [["cover", "The cover"], ["plain", "Coloured paper"], ["banded", "Two-coloured paper"], ["white", "White label"]];
export type Chosen = { kind?: Kind; paper?: Paper };

/** Records are told apart by the album's name, which is known at once and the same for every song. */
export const albumKey = (al: string, t: string) => plain(al || t);
const dice = (key: string) => {
  let seed = [...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
  // The first few still follow the letters.
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  next(), next(), next();
  return next;
};
const pick = <T,>(l: [T, number][], at: number): T => {
  let left = at * l.reduce((n, [, w]) => n + w, 0);
  for (const [x, w] of l) if ((left -= w) < 0) return x;
  return l[l.length - 1][0];
};

/** What an album's record is like. A good third are black, as on most shelves, and a cover without
 *  colours doesn't get coloured ones. */
export function pressingOf(key: string, colourful: boolean, chosen: Chosen = {}, mixed = true): { kind: Kind; paper: Paper } {
  const next = dice(key), a = next(), b = next();
  const kind = pick<Kind>(colourful
    ? [["black", 36], ["smoke", 6], ["clear", 5], ["bone", 4], ["colour", 9], ["tinted", 11], ["marble", 8], ["smoky", 8], ["splatter", 6], ["halves", 3], ["burst", 4]]
    : [["black", 50], ["smoke", 20], ["clear", 14], ["bone", 16]], a);
  const paper = pick<Paper>([["cover", 45], ["plain", 25], ["banded", 18], ["white", 12]], b);
  return mixed ? { kind: chosen.kind ?? kind, paper: chosen.paper ?? paper } : { kind: "black", paper: "cover" };
}

/** Sizes are out of 600, the record's width. A single has a large label and room for a song or three. */
export const EDGE = 298, OUTER = 287, INNER = 122, LABEL = 102, GAP = 3, INNER7 = 172, LABEL7 = 150;

type RGB = number[];
const css = ([r, g, b]: RGB, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const mix = (a: RGB, b: RGB, t: number) => a.map((v, i) => v + (b[i] - v) * t);
const light = ([r, g, b]: RGB) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
/** A colour as vinyl has it: never neon, and never nearly black or white. */
const dyed = (c: RGB, goal = 0.3) => {
  const grey = light(c) * 255, chroma = (Math.max(...c) - Math.min(...c)) / Math.max(...c, 1), soft = mix(c, [grey, grey, grey], chroma > 0.62 ? 0.12 : chroma < 0.1 ? 0 : -0.45).map((v) => Math.min(255, Math.max(0, v))), l = light(soft) || 0.01;
  return l > goal ? soft.map((v) => (v * goal) / l) : mix(soft, [255, 255, 255], (goal - l) / (1 - l));
};
const BLACK = [16, 16, 18], BONE = [214, 206, 188], SMOKE = [84, 86, 92];

/** Smooth clouds between 0 and 1, folded into each other so they look poured. */
function clouds(next: () => number) {
  const p = Array.from({ length: 12 }, () => next() * 6.28), f = 0.9 + next() * 0.5;
  return (x: number, y: number) => {
    let a = x * f * 2.2, b = y * f * 2.2;
    for (let i = 0; i < 4; i++) {
      const c = a + 0.95 * Math.sin(b * 1.35 + p[i]) + 0.32 * Math.sin(b * 3.7 + p[i + 4]);
      b += 0.95 * Math.sin(a * 1.25 + p[i + 8]) + 0.28 * Math.sin(a * 4.1 + p[i]);
      a = c;
    }
    return 0.5 + 0.5 * Math.sin(a * 1.4 + b);
  };
}
const step = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Draws the vinyl itself, without its light. It turns, so a pattern goes round. Black is part of
 *  the drawing of the light, and leaves this empty. */
export function pour(canvas: HTMLCanvasElement, size: number, key: string, kind: Kind, tints: RGB[]) {
  const edge = EDGE - 0.5;
  canvas.width = canvas.height = size;
  if (kind === "black") return;
  const x = canvas.getContext("2d")!, next = dice(`${key} vinyl`), half = 300, one = dyed(tints[0], 0.27), two = dyed(tints[1], 0.36);
  x.setTransform(size / 600, 0, 0, size / 600, size / 2, size / 2);
  const disc = (fill: string | CanvasGradient) => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(0, 0, edge, 0, 7);
    x.fill();
  };
  const around = (stops: [number, string][]) => {
    const g = x.createRadialGradient(0, 0, 0, 0, 0, edge);
    stops.forEach(([at, c]) => g.addColorStop(at, c));
    return g;
  };
  /** A pattern worked out small and stretched: it has no fine detail to lose. */
  const poured = (at: (x: number, y: number, r: number) => [RGB, number]) => {
    const n = 360, small = document.createElement("canvas"), s = ((small.width = small.height = n), small.getContext("2d")!), img = s.createImageData(n, n);
    for (let j = 0, o = 0; j < n; j++)
      for (let i = 0; i < n; i++, o += 4) {
        const u = (i + 0.5) / (n / 2) - 1, v = (j + 0.5) / (n / 2) - 1, r = Math.hypot(u, v);
        if (r > 1.02) continue;
        const [c, a] = at(u, v, r);
        img.data.set([c[0], c[1], c[2], a * 255], o);
      }
    s.putImageData(img, 0, 0);
    x.save();
    x.beginPath();
    x.arc(0, 0, edge, 0, 7);
    x.clip();
    x.imageSmoothingQuality = "high";
    x.drawImage(small, -half, -half, 600, 600);
    x.restore();
  };
  // See-through vinyl is darker at the rim, where there's more of it to look through.
  if (kind === "smoke") return disc(around([[0, css(SMOKE, 0.72)], [0.93, css(mix(SMOKE, BLACK, 0.35), 0.8)], [1, css(BLACK, 0.92)]]));
  if (kind === "clear") return disc(around([[0, "rgba(226,232,238,.2)"], [0.93, "rgba(214,222,230,.27)"], [0.985, "rgba(236,242,248,.55)"], [1, "rgba(200,208,216,.5)"]]));
  if (kind === "tinted") return disc(around([[0, css(mix(one, [255, 255, 255], 0.1), 0.74)], [0.92, css(one, 0.82)], [1, css(mix(one, BLACK, 0.45), 0.95)]]));
  if (kind === "bone") return disc(css(BONE));
  if (kind === "colour") return disc(css(one));
  const cloud = clouds(next);
  if (kind === "marble") return poured((u, v) => { const c = cloud(u, v); return [mix(mix(one, BONE, step(0.45, 0.98, c) * 0.62), BLACK, step(0.42, 0.02, c) * 0.55), 1]; });
  if (kind === "smoky") return poured((u, v) => { const c = cloud(u, v); return [mix(BLACK, one, step(0.35, 0.85, c)), 0.96 - 0.16 * step(0.5, 1, c)]; });
  if (kind === "halves") {
    const turn = next() * 6.28, sin = Math.sin(turn), cos = Math.cos(turn), other = Math.abs(light(tints[1]) - light(tints[0])) < 0.06 && next() < 0.5 ? BONE : two;
    // The two run into each other a little where they met in the press.
    return poured((u, v, r) => [mix(one, other, step(-0.03, 0.03, u * cos + v * sin + (cloud(u, v) - 0.5) * 0.1 * r)), 1]);
  }
  if (kind === "burst") {
    const spread = 0.52 + next() * 0.14;
    return poured((u, v, r) => { const a = Math.atan2(v, u), ray = 0.05 * Math.sin(a * 9 + cloud(u, v) * 3) + 0.035 * Math.sin(a * 23 + 1.7); return [mix(two, one, step(spread - 0.12, spread + 0.16, r + ray)), 1]; });
  }
  // Splatter: pellets thrown on before pressing, drawn out towards the rim.
  const under = next() < 0.55 ? BONE : mix(one, BLACK, 0.62), dots = under === BONE ? [one, two, mix(one, BLACK, 0.5)] : [two, BONE, mix(two, BONE, 0.5)];
  disc(css(under));
  x.save();
  x.beginPath();
  x.arc(0, 0, edge, 0, 7);
  x.clip();
  for (let i = 0; i < 420; i++) {
    const a = next() * 6.28, r = edge * Math.sqrt(0.09 + 0.93 * next()), big = next() ** 3, w = 0.7 + big * 4.6, long = w * (1.3 + next() * (1.5 + (r / edge) * 5));
    x.save();
    x.rotate(a);
    x.translate(r, 0);
    x.fillStyle = css(dots[Math.floor(next() * dots.length)], 0.75 + next() * 0.25);
    x.beginPath();
    x.ellipse(0, 0, long, w, (next() - 0.5) * 0.3, 0, 7);
    x.fill();
    x.restore();
  }
  x.restore();
}

/** How strongly the still light and the turning wear show: pale vinyl takes less of both. */
export const paleness = (kind: Kind, tints: RGB[]) => (kind === "bone" ? 1 : kind === "clear" ? 0.75 : kind === "splatter" ? 0.7 : kind === "black" ? 0 : kind === "smoke" ? 0.35 : 0.35 + light(dyed(tints[0], 0.27)) * 0.6);

/** Draws a paper label, with what's printed on it. `size` is its width in pixels. */
export function print(canvas: HTMLCanvasElement, size: number, key: string, paper: Paper, tints: RGB[], said: { title: string; artist: string; side: string; small: boolean }) {
  canvas.width = canvas.height = size;
  const x = canvas.getContext("2d")!, next = dice(`${key} label`), s = size / 200, T = 2 * Math.PI;
  x.setTransform(s, 0, 0, s, size / 2, size / 2);
  const ground = paper === "white" ? [232, 229, 220] : next() < 0.3 ? [226, 215, 190] : dyed(tints[Math.floor(next() * 2)], next() < 0.5 ? 0.14 : 0.42), ink = light(ground) > 0.36 ? [28, 26, 26] : [240, 234, 220];
  x.fillStyle = css(ground);
  x.fillRect(-100, -100, 200, 200);
  if (paper === "banded") {
    const other = light(ground) > 0.36 ? dyed(tints[0], 0.15) : [226, 215, 190];
    x.fillStyle = css(other);
    if (next() < 0.5) x.fillRect(-100, -100, 200, 66);
    else for (const [y, h] of [[-46, 9], [-33, 5], [-24, 2.5]]) x.fillRect(-100, y, 200, h);
  }
  x.strokeStyle = css(ink, 0.55);
  x.lineWidth = 0.7;
  if (paper !== "white") (x.beginPath(), x.arc(0, 0, 93, 0, T), x.stroke());
  x.fillStyle = css(ink);
  x.textAlign = "center";
  /** One or two lines, no wider than the label is there. */
  const words = (text: string, y: number, px: number, wide: number, font: string, most = 1) => {
    let lines = [text];
    for (; px > 5; px -= 0.5) {
      x.font = `${font.replace("$", `${px}px`)}`;
      lines = [""];
      for (const w of text.split(/\s+/)) {
        const more = `${lines[lines.length - 1]} ${w}`.trim();
        if (x.measureText(more).width <= wide || !lines[lines.length - 1]) lines[lines.length - 1] = more;
        else lines.push(w);
      }
      if (lines.length <= most && lines.every((l) => x.measureText(l).width <= wide)) break;
    }
    lines.slice(0, most).forEach((l, i) => x.fillText(l, 0, y + i * px * 1.12, wide));
  };
  if (paper === "white") {
    // A test pressing: the name in pen, everything else left empty.
    x.save();
    x.rotate(-0.05 + next() * 0.08);
    words(said.title, 40, 15, 128, 'italic 500 $ "Segoe Print", "Bradley Hand", "Comic Sans MS", cursive', 2);
    x.restore();
    x.font = '600 6px "Inter", sans-serif';
    x.fillText(said.side, 0, -58);
    x.strokeStyle = css(ink, 0.35);
    x.beginPath(), x.moveTo(-52, 29 + 16), x.moveTo(-30, -52), x.lineTo(30, -52), x.stroke();
    return;
  }
  words(said.title, 36, 14, 136, '800 $ "DM Sans", "Segoe UI", sans-serif', 2);
  words(said.artist, 70, 9, 104, '600 $ "Inter", "Segoe UI", sans-serif');
  x.font = '700 6.5px "Inter", "Segoe UI", sans-serif';
  x.fillText(said.small ? "45 RPM" : "33⅓ RPM", -58, 4);
  x.fillText("STEREO", 58, 4);
  x.font = '800 13px "DM Sans", "Segoe UI", sans-serif';
  // On the band it needs the band's own ink, so it goes in a spot of the label's colour.
  if (paper === "banded") {
    x.fillStyle = css(ground);
    x.beginPath(), x.arc(0, -64, 13, 0, T), x.fill();
    x.fillStyle = css(ink);
  }
  x.fillText(said.side, 0, -59.5);
}

export const rgb = (c: string) => {
  const hex = /^#(..)(..)(..)$/.exec(c);
  return hex ? hex.slice(1).map((h) => parseInt(h, 16)) : (c.match(/\d+/g) ?? [223, 230, 242]).slice(0, 3).map(Number);
};

/** Draws the grooves, too fine to count, and the two lights they catch. `pale` is how light the vinyl
 *  under it is; without one it's black, and all there is. */
export function press(canvas: HTMLCanvasElement, size: number, edges: number[], GAP: number, INNER: number, glow: number[], pale?: number) {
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
      if (pale != null) {
        // Only light and shade, to lie over the colour that turns underneath.
        const shade = m ? 0.12 : (0.1 + 0.3 * (1 - s)) * (1 - 0.3 * pale), bright = Math.min(1, light * (1.25 - 0.25 * pale)), all = shade + bright - shade * bright;
        for (let c = 0; c < 3; c++) px[o + c] = (tint[c] * bright) / all;
        px[o + 3] = 255 * all * Math.min(1, over + 0.5);
        continue;
      }
      px[o] = base + tint[0] * light;
      px[o + 1] = base + tint[1] * light;
      px[o + 2] = base + 2 + tint[2] * light;
      px[o + 3] = 255 * Math.min(1, over + 0.5);
    }
  x.putImageData(img, 0, 0);
}
