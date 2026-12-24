// The pictures on Discover's tiles, made of covers. Each is laid out for the shape its tile has, so
// that it fills it: 100 high and `wide` wide, with more covers in it the wider it is.

/** Where the middle of a cover is, how wide it is and how far it's turned. */
export type Placed = { k?: string; x: number; y: number; w: number; turn?: number; z?: number; /** How bright it is, further back. */ dim?: number; round?: boolean; ring?: boolean; /** The record itself, in place of a cover. */ record?: boolean };

/** Places these sizes from edge to edge, the first on the left. */
const across = (sizes: number[], wide: number) => {
  const from = sizes[0] / 2, to = wide - sizes[sizes.length - 1] / 2;
  return sizes.map((_, i) => (sizes.length < 2 ? wide / 2 : from + ((to - from) * i) / (sizes.length - 1)));
};
const between = (n: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(n)));

/** One in front, and the others smaller and darker behind it. */
export function behind(l: string[], wide: number, round = false): Placed[] {
  const front = Math.min(98, wide * 0.72), n = Math.min(Math.max(1, l.length), between(1 + (wide - front) / 38, 3, 7));
  const sizes = Array.from({ length: n }, (_, i) => front * (1 - (0.5 * i) / Math.max(2, n - 1)));
  return across(sizes, wide).map((x, i) => ({ k: l[i], x, y: 50, w: sizes[i], z: n - i, dim: i ? 1 - (0.5 * i) / n : undefined, round }));
}

/** A crate seen from the front, with the sleeves on both sides leaning away. */
export function fan(l: string[], wide: number): Placed[] {
  const w = Math.min(88, wide * 0.56), each = Math.min(between((wide - w) / 2 / 30, 1, 5), Math.max(1, (l.length - 1) >> 1)), out: Placed[] = [{ k: l[0], x: wide / 2, y: 48, w, z: each + 1 }];
  for (let i = 1; i <= each; i++) {
    const size = w * (1 - 0.24 * (i / each)), away = (wide / 2 - size * 0.56) * (i / each), turn = (13 * i) / each;
    out.push({ k: l[2 * i - 1], x: wide / 2 - away, y: 50, w: size, turn: -turn, z: each - i }, { k: l[2 * i], x: wide / 2 + away, y: 50, w: size, turn, z: each - i });
  }
  return out;
}

/** Two rows of them. */
export function tiled(l: string[], wide: number): Placed[] {
  const gap = 5, w = Math.min((100 - gap) / 2, (wide - gap) / 2), n = Math.floor((wide + gap) / (w + gap) + 0.01), step = n > 1 ? (wide - w) / (n - 1) : 0;
  // From edge to edge when that takes little more room between them.
  const s = step < w + 14 ? step : w + gap, from = (wide - w - s * (n - 1)) / 2 + w / 2;
  return Array.from({ length: n * 2 }, (_, i) => ({ k: l[i], x: from + s * (i % n), y: 50 + (i < n ? -1 : 1) * ((w + gap) / 2), w }));
}

/** Circles of all sizes. The columns they stand in repeat; `turn` says which comes first. */
const COLUMNS: { w: number; l: [y: number, w: number][] }[] = [
  { w: 74, l: [[48, 74]] },
  { w: 46, l: [[24, 46], [74, 36]] },
  { w: 58, l: [[66, 58], [16, 28]] },
  { w: 40, l: [[24, 32], [70, 40]] },
];
export function bubbles(l: string[], wide: number, turn = 0, rings = 0): Placed[] {
  const gap = 5, cols: typeof COLUMNS = [];
  let sum = -gap;
  for (let i = turn; ; i++) {
    const c = COLUMNS[i % COLUMNS.length];
    if (cols.length > 1 && (sum + gap + c.w > wide * 1.18 || cols.reduce((n, x) => n + x.l.length, 0) >= (l.length || 6))) break;
    cols.push(c);
    sum += gap + c.w;
  }
  // A little too wide, they all get smaller; too narrow, the gaps grow, up to a point.
  const by = Math.min(1, wide / sum), more = cols.length > 1 ? Math.max(0, Math.min(16, (wide - sum) / (cols.length - 1))) : 0, out: Placed[] = [];
  let x = (wide - by * sum - more * (cols.length - 1)) / 2;
  for (const c of cols) {
    for (const [y, w] of c.l) out.push({ k: l[out.length], x: x + (by * c.w) / 2, y: 50 + by * (y - 50), w: by * w, round: true, ring: out.length < rings });
    x += by * (c.w + gap) + more;
  }
  return l.length ? out.filter((p) => p.k) : out;
}

/** Sleeves with the record half out, as many as fit beside each other. */
export function sleeves(l: string[], wide: number): Placed[] {
  const gap = 10, w = Math.min(94, wide / 1.4), n = Math.max(1, Math.floor((wide + gap) / (w * 1.22 + gap))), one = Math.min(w * 1.7, (wide - gap * (n - 1)) / n), from = (wide - one * n - gap * (n - 1)) / 2;
  return Array.from({ length: n }, (_, i) => from + i * (one + gap)).flatMap((x, i) => [{ record: true, x: x + one - w * 0.47, y: 50, w: w * 0.94 }, { k: l[i], x: x + w / 2, y: 50, w, z: 1 }]);
}

/** Thrown on a table. */
export function scattered(l: string[], wide: number): Placed[] {
  const w = Math.min(84, wide * 0.6), n = Math.min(Math.max(2, l.length), between(1 + (wide - w) / 56, 2, 7)), turns = [-4, 6, -7, 4, -3, 7, -5];
  return across(Array.from({ length: n }, () => w * 1.08), wide).map((x, i) => ({ k: l[i], x, y: 50 + (i % 2 ? -3 : 2), w, turn: turns[i], z: n - i }));
}
