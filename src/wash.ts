// The sums behind the picture under everything: the cover, blurred and dimmed. In the dark there are only
// a few dozen shades to go round, so it's worked out in fractions of a shade at the size it's shown,
// and each dot takes the shade above or below by a pattern too fine to see. Rounded off any earlier,
// the shades would lie in bands with a line between them.

/** Three numbers, 0 to 255 with fractions, for each place of a coarse grid. */
export type Grid = { n: number; v: Float32Array };
/** `cover` as it lies in the middle of a square that fills the window, going on past its edges. */
export const COARSE = 60, COVER = 40;
const SPREAD = 2.17, PAST = 160;

const clamp = (v: number) => Math.max(0, Math.min(255, v));
const numbers = (colour: string) => {
  const [r = 0, g = 0, b = 0, a = 1] = colour.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0, 0];
  return colour === "transparent" ? [0, 0, 0, 0] : [r, g, b, a];
};

/** Averages with its neighbours, by a bell curve, both ways. */
function blur(v: Float32Array, n: number, each: number, spread: number, around = false) {
  const reach = Math.ceil(spread * 3), bell = Array.from({ length: 2 * reach + 1 }, (_, i) => Math.exp(-(((i - reach) / spread) ** 2) / 2));
  const all = bell.reduce((a, b) => a + b), near = (i: number) => (around ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
  for (const [step, line] of [[1, n], [n, 1]]) {
    const was = v.slice();
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) for (let c = 0; c < each; c++) {
      let sum = 0;
      for (let k = -reach; k <= reach; k++) sum += bell[k + reach] * was[(a * line + near(b + k) * step) * each + c];
      v[(a * line + b * step) * each + c] = sum / all;
    }
  }
}

/** The cover's colours, `COARSE` by `COARSE` as a canvas gives them, blurred, dimmed and tinted. */
export function washed(px: ArrayLike<number>, { dim, tint, pools }: { dim: number; tint: string; pools: string[] }): Grid {
  const n = COARSE, v = new Float32Array(n * n * 3), [tr, tg, tb, ta] = numbers(tint);
  for (let i = 0; i < n * n; i++) for (let c = 0; c < 3; c++) v[i * 3 + c] = px[i * 4 + c];
  blur(v, n, 3, SPREAD);
  const glows = pools.map((p, k) => ({ c: numbers(p), at: k ? [14, 50, 46] : [138, 106, 66] }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = (y * n + x) * 3, [r, g, b] = [v[i], v[i + 1], v[i + 2]], light = (0.213 * r + 0.715 * g + 0.072 * b) * -0.25;
    const out = [r, g, b].map((k, c) => clamp(clamp(k * 1.25 + light) * dim) * (1 - ta) + [tr, tg, tb][c] * ta);
    // One low on the right and one high on the left, where a wide window shows them too.
    for (const { c, at: [a, b2, wide] } of glows) {
      const cell = 160 / COVER, far = Math.hypot((x + 0.5) * cell - 40 - a, (y + 0.5) * cell - 40 - b2) / wide;
      if (far < 1) for (let k = 0; k < 3; k++) out[k] += (c[k] * c[3] * (1 + Math.cos(Math.PI * far)) * (1 - out[k] / 255)) / 2;
    }
    v.set(out, i);
  }
  return { n, v };
}

/** The same dark blue for when there's no cover, or none is wanted. */
export function nothing(): Grid {
  const n = COARSE, v = new Float32Array(n * n * 3), stops = [[0x24, 0x34, 0x4f], [0x19, 0x1c, 0x26], [0x2a, 0x25, 0x38]];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    // Slanted across what a wide window shows of it.
    const at = Math.max(0, Math.min(1, (x / n - 0.5) * 1.1 + (y / n - 0.5) * 0.9 + 0.5)), [a, b, p] = at < 0.55 ? [0, 1, at / 0.55] : [1, 2, (at - 0.55) / 0.45];
    for (let c = 0; c < 3; c++) v[(y * n + x) * 3 + c] = stops[a][c] + (stops[b][c] - stops[a][c]) * p;
  }
  return { n, v };
}

export const TILE = 128;
/** A tile of numbers from 0 to 1, all different, with high and low ones always side by side: that's what
 *  keeps the pattern too fine to see. Plain chance would leave clumps that look like grain. */
export function speckle(): Float32Array {
  let seed = 7;
  const v = Float32Array.from({ length: TILE * TILE }, () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 8) / 2 ** 24);
  for (let k = 0; k < 6; k++) {
    const soft = v.slice();
    blur(soft, TILE, 1, 1.6, true);
    const rough = v.map((x, i) => x - soft[i]), order = Uint32Array.from(v.keys()).sort((a, b) => rough[a] - rough[b]);
    order.forEach((i, rank) => (v[i] = (rank + 0.5) / v.length));
  }
  return v;
}

/** The four parts of a smooth curve between the points of the grid, for each dot along a side. */
function curve(dots: number, from: number, by: number, n: number) {
  const at = new Int32Array(dots * 4), part = new Float32Array(dots * 4);
  for (let i = 0; i < dots; i++) {
    const p = from + i * by, whole = Math.floor(p), t = p - whole, w = [(1 - t) ** 3, 3 * t ** 3 - 6 * t * t + 4, -3 * t ** 3 + 3 * t * t + 3 * t + 1, t ** 3];
    for (let k = 0; k < 4; k++) (at[i * 4 + k] = Math.max(0, Math.min(n - 1, whole + k - 1))), (part[i * 4 + k] = w[k] / 6);
  }
  return { at, part };
}

/** How many shades the fine pattern goes over. One is enough where the screen shows a shade as it's given.
 *  A Mac first turns every shade into the monitor's own colours, rounded off again. There two shades can
 *  become one, and a pattern between those two is gone: that's a line around the picture. Over three
 *  shades it always lives on. Near black it goes over fewer, so that black stays black. */
export const REACH = { asGiven: 1, turned: 3 };

/** The picture itself, a dot for each of the screen's, or some of its rows. `scale` is how many dots go in a pixel. */
export function painted({ n, v }: Grid, w: number, h: number, scale: number, fine: Float32Array, first = 0, rows = h, reach = REACH.asGiven): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(w * rows * 4), side = Math.max(w, h) + 2 * PAST * scale, by = COVER / side, edge = (n - COVER) / 2 - 0.5;
  const across = curve(w, edge + ((side - w) / 2 + 0.5) * by, by, n), down = curve(h, edge + ((side - h) / 2 + 0.5) * by, by, n);
  const row = new Float32Array(n * 3), { at, part } = across, shade = (v: number, u: number) => Math.floor(v + 0.5 + (u - 0.5) * Math.min(reach, 1 + 2 * v));
  for (let y = first, o = 0; y < first + rows; y++) {
    row.fill(0);
    for (let k = 0; k < 4; k++) {
      const from = down.at[y * 4 + k] * n * 3, much = down.part[y * 4 + k];
      for (let i = 0; i < n * 3; i++) row[i] += v[from + i] * much;
    }
    // Each colour has the pattern in another place, so that together they don't make a brighter dot.
    const l0 = (y % TILE) * TILE, l1 = ((y + 47) % TILE) * TILE, l2 = ((y + 89) % TILE) * TILE;
    for (let x = 0; x < w; x++, o += 4) {
      const i = x * 4, a = at[i] * 3, b = at[i + 1] * 3, c = at[i + 2] * 3, d = at[i + 3] * 3, p = part[i], q = part[i + 1], r = part[i + 2], s = part[i + 3];
      out[o] = shade(row[a] * p + row[b] * q + row[c] * r + row[d] * s, fine[l0 + (x % TILE)]);
      out[o + 1] = shade(row[a + 1] * p + row[b + 1] * q + row[c + 1] * r + row[d + 1] * s, fine[l1 + ((x + 71) % TILE)]);
      out[o + 2] = shade(row[a + 2] * p + row[b + 2] * q + row[c + 2] * r + row[d + 2] * s, fine[l2 + ((x + 29) % TILE)]);
      out[o + 3] = 255;
    }
  }
  return out;
}
