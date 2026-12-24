// A cover for a playlist that has none of its own, drawn from hum's waves. Its name decides the drawing and
// the covers inside it the colours, so it's the same every time and unlike its neighbours, also when small.

type Lch = [l: number, c: number, h: number];
const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** Lightness, strength and hue as the eye tells them apart. */
export function lch([R, G, B]: number[]): Lch {
  const [r, g, b] = [lin(R), lin(G), lin(B)];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(x, y), ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360];
}

/** Numbers from 0 to 1 that always come in the same order for one name. */
function dice(name: string) {
  let h = 2166136261;
  for (const c of name) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const away = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);
/** Up to three hues well apart. Where the covers have fewer, or none, the name makes up the rest. */
function hues(from: number[][], roll: () => number): { h: number; c: number }[] {
  const own = from.map(lch).filter(([, c]) => c > 0.035), out: { h: number; c: number }[] = [];
  for (const [, c, h] of own) if (out.every((o) => away(o.h, h) > 28)) out.push({ h, c: Math.min(0.17, Math.max(0.09, c)) });
  if (!out.length) out.push({ h: roll() * 360, c: 0.07 });
  const side = roll() < 0.5 ? -1 : 1;
  while (out.length < 3) out.push({ h: (out[0].h + side * (out.length === 1 ? 42 : 165) + 360) % 360, c: out[0].c });
  return out;
}

const S = 100, f = (n: number) => n.toFixed(1);
/** A line through these points without corners. */
const through = (p: [number, number][]) => p.map(([x, y], i) => `${i ? "L" : "M"}${f(x)} ${f(y)}`).join("");

/** The drawing, as SVG: hum's white line on dark glass, with the colours of what's in it (`from`) glowing through. */
export function sleeve(name: string, from: number[][]): string {
  const roll = dice(name), between = (a: number, b: number) => a + (b - a) * roll(), one = (n: number) => Math.floor(roll() * n);
  const [a, b] = hues(from, roll), ink = (l: number, x: { h: number; c: number }, much: number) => `oklch(${l} ${(x.c * much).toFixed(3)} ${x.h.toFixed(0)})`;
  // Two soft lights from opposite sides, as behind hum's window.
  const side = roll() * 6.3, glow = (id: string, x: { h: number; c: number }, l: number, at: number, r: number) =>
    `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${f(50 + 48 * Math.cos(at))}" cy="${f(50 + 48 * Math.sin(at))}" r="${r}"><stop stop-color="${ink(l, x, 0.76)}"/><stop offset="1" stop-color="${ink(l, x, 0.76)}" stop-opacity="0"/></radialGradient>`;
  let art = "";
  const line = (p: [number, number][], wide: number, seen = 1, end = "") => (art += `<path d="${through(p)}${end}" stroke-width="${wide}"${seen < 1 ? ` opacity="${seen.toFixed(2)}"` : ""}/>`);
  const across = (y: (x: number) => number) => Array.from({ length: 145 }, (_, i): [number, number] => [i - 22, y(i - 22)]);
  const at = roll() * 6.3;
  switch (one(6)) {
    case 0: {
      // The string as it's under a song, with quieter ones behind it.
      const long = between(26, 62), high = between(13, 25);
      for (const [much, wide, seen] of [[-0.55, 1.6, 0.28], [0.35, 1.6, 0.45], [1, 3.2, 1]]) line(across((x) => 50 + much * high * (0.72 + 0.28 * Math.sin(x / 19 + at)) * Math.sin((x / long) * 6.283 + at)), wide, seen);
      break;
    }
    case 1: {
      // Ripples from an edge or a corner, as around the play button.
      const from = one(8) * 0.7854 + between(-0.2, 0.2), x = 50 + 56 * Math.cos(from), y = 50 + 56 * Math.sin(from), step = between(15, 20), bumps = 6 + one(9), high = between(0.6, 2.2);
      for (let i = 1; i < 7; i++) line(Array.from({ length: 181 }, (_, k): [number, number] => { const t = k / 28.648, d = i * step + high * Math.sqrt(i) * Math.sin(bumps * t + at); return [x + d * Math.cos(t), y + d * Math.sin(t)]; }), Math.max(1.6, 3.7 - i * 0.38), 1.12 - i * 0.15, "Z");
      break;
    }
    case 2: {
      // A string held at both ends, everywhere it swings through.
      const knots = 1 + one(4), high = between(24, 34);
      for (const much of [0.33, -0.33, 0.68, -0.68]) line(across((x) => 50 + much * high * Math.sin((x / 100) * knots * Math.PI)), 1.6, 0.4);
      for (const much of [1, -1]) line(across((x) => 50 + much * high * Math.sin((x / 100) * knots * Math.PI)), 3.1);
      break;
    }
    case 3: {
      // Swell after swell, further and further away.
      const n = 4 + one(2), long = between(42, 95), high = between(5, 10), lean = between(-0.9, 0.9);
      for (let i = 0; i < n; i++) line(across((x) => 20 + (i * 62) / (n - 1) + high * Math.sin((x / long) * 6.283 + at + i * lean)), 1.6 + (i * 1.8) / (n - 1), 0.3 + (0.7 * i) / (n - 1));
      break;
    }
    case 4: {
      // A wave that closes on itself.
      const bumps = 3 + one(5), r = between(20, 32), high = between(2.5, 6.5);
      const ring = (r: number, high: number, off: number) => Array.from({ length: 121 }, (_, k): [number, number] => { const t = k / 19.0986, d = r + high * Math.sin(bumps * t + at + off); return [50 + d * Math.cos(t), 50 + d * Math.sin(t)]; });
      line(ring(r * 1.42, high, 0.9), 1.6, 0.4, "Z");
      line(ring(r * 0.56, high * 0.6, -0.9), 1.6, 0.4, "Z");
      line(ring(r, high, 0), 3.2, 1, "Z");
      break;
    }
    default: {
      // One sound: still, then loud, then still again.
      const mid = between(34, 66), far = between(20, 30), long = between(21, 34);
      for (const [much, wide, seen] of [[-0.6, 1.6, 0.35], [1, 3.2, 1]]) line(across((x) => 50 + much * 29 * Math.exp(-(((x - mid) / far) ** 2)) * Math.sin(((x - mid) / long) * 6.283 + at)), wide, seen);
    }
  }
  const turn = [0, 0, 0, 90, -30, 30][one(6)];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 ${S} ${S}"><defs>${glow("a", a, 0.47, side, 92)}${glow("b", b, 0.4, side + 3.1, 78)}</defs><path fill="${ink(0.22, a, 0.35)}" d="M0 0H100V100H0Z"/><path fill="url(#b)" d="M0 0H100V100H0Z"/><path fill="url(#a)" d="M0 0H100V100H0Z"/><g fill="none" stroke="#fff" stroke-linecap="round" stroke-linejoin="round" transform="rotate(${turn} 50 50)">${art}</g></svg>`;
}

/** The key of one, to go where other covers have theirs. */
export const sleeveKey = (name: string, from: number[][]) => `own:${from.map((c) => c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")).join(".")}:${name}`;
const drawn = new Map<string, string>();
/** The picture that belongs to such a key. */
export function sleeveOf(key: string) {
  let url = drawn.get(key);
  if (!url) {
    const [, hex, ...name] = key.split(":");
    const from = hex ? hex.split(".").map((h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))) : [];
    drawn.set(key, (url = `data:image/svg+xml,${encodeURIComponent(sleeve(name.join(":"), from))}`));
  }
  return url;
}
