// The waves a song can be drawn as when its real sound isn't known. Each is a kind of line and a way
// for it to swell and settle over the song. The song's name picks one and sets its details.

/** The line at a place in the song, from -1 to 1. `at` goes from 0 at its start to 1 at its end, `x` is in pixels. */
export type Shape = (at: number, x: number) => number;

const { sin, exp, PI } = Math, ROUND = 2 * PI;
const clamp = (a: number, v: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (from: number, to: number, v: number) => {
  const p = clamp(0, (v - from) / (to - from), 1);
  return p * p * (3 - 2 * p);
};
const bump = (at: number, where: number, wide: number) => exp(-(((at - where) / wide) ** 2));

/** The ripples themselves. `r` is 0 to 1, and differs by song. */
const LINES = {
  even: (x: number) => sin(x * 0.062),
  slow: (x: number, r: number) => sin(x * (0.034 + r * 0.008)),
  quick: (x: number, r: number) => 0.86 * sin(x * (0.092 + r * 0.014)),
  pulsing: (x: number, r: number) => 0.56 * sin(x * 0.056) + 0.44 * sin(x * (0.066 + r * 0.006)),
  uneven: (x: number, r: number) => 0.68 * sin(x * 0.044) + 0.36 * sin(x * 0.088 + r * ROUND),
  pointed: (x: number) => 0.9 * (sin(x * 0.056) - sin(x * 0.168) / 9),
  rounded: (x: number) => 1.04 * (sin(x * 0.05) + sin(x * 0.15) / 13),
  leaning: (x: number) => 0.84 * (sin(x * 0.05) + sin(x * 0.1) / 3.2),
  wandering: (x: number, r: number) => sin(x * 0.058 + 2.4 * sin(x * 0.0075 + r * ROUND)),
  trembling: (x: number, r: number) => 0.84 * sin(x * (0.036 + r * 0.004)) + 0.16 * sin(x * 0.118),
};

/** How much of its height it has at each place, from 0 to 1. */
type Rise = (at: number, r: number[]) => number;
const RISES = {
  rolling: (at, r) => 0.5 + 0.42 * [1, 2, 3].reduce((sum, n) => sum + sin(ROUND * (at * (1 + n * 1.5 + r[n] * 1.5) + r[n - 1])) / n, 0),
  building: (at, r) => 0.12 + 0.88 * Math.max(0, at) ** 1.3 * (0.8 + 0.2 * sin(ROUND * (at * (5 + r[0] * 3) + r[1]))),
  settling: (at, r) => 1 - 0.85 * smooth(0.1 + r[0] * 0.25, 1, at) + 0.12 * sin(ROUND * (at * 6 + r[1])),
  arching: (at, r) => 0.08 + 0.92 * bump(at, 0.38 + r[0] * 0.24, 0.27),
  breathing: (at, r) => 0.5 + 0.5 * sin(ROUND * (at * (4 + Math.floor(r[0] * 4)) + r[1])),
  choruses: (at, r) => 0.18 + 0.82 * Math.max(...[0.24, 0.52, 0.82].map((c, n) => smooth(0.12, 0.07, Math.abs(at - c - (r[n] - 0.5) * 0.06)))),
  dropping: (at, r) => 0.92 - 0.88 * bump(at, 0.5 + r[0] * 0.24, 0.07) - 0.3 * bump(at, 0.2 + r[1] * 0.1, 0.05),
  waking: (at, r) => 0.1 + 0.9 * smooth(0.3 + r[0] * 0.2, 0.46 + r[0] * 0.2, at) * (0.86 + 0.14 * sin(ROUND * at * 7)),
  climbing: (at, r) => 0.1 + [0.2, 0.42, 0.64, 0.82].reduce((sum, c, n) => sum + 0.225 * smooth(c - 0.03, c + 0.03, at + (r[n] - 0.5) * 0.08), 0),
  bursting: (at, r) => 0.14 + 0.86 * Math.max(...r.map((v, n) => bump(at, (n + 0.2 + v * 0.6) / r.length, 0.035 + v * 0.02))),
} satisfies Record<string, Rise>;

export const DESIGNS: { name: string; line: keyof typeof LINES; rise: keyof typeof RISES }[] = [
  { name: "Hum", line: "even", rise: "rolling" },
  { name: "Tide", line: "slow", rise: "breathing" },
  { name: "Breakers", line: "leaning", rise: "rolling" },
  { name: "Heartbeat", line: "quick", rise: "bursting" },
  { name: "Encore", line: "even", rise: "choruses" },
  { name: "Slow burn", line: "slow", rise: "building" },
  { name: "Ember", line: "uneven", rise: "settling" },
  { name: "Hilltop", line: "rounded", rise: "arching" },
  { name: "The drop", line: "pointed", rise: "dropping" },
  { name: "Daybreak", line: "wandering", rise: "waking" },
  { name: "Staircase", line: "quick", rise: "climbing" },
  { name: "Tremolo", line: "trembling", rise: "breathing" },
  { name: "Undertow", line: "pulsing", rise: "rolling" },
  { name: "Lanterns", line: "rounded", rise: "bursting" },
  { name: "Skyline", line: "pointed", rise: "choruses" },
  { name: "Dune", line: "slow", rise: "arching" },
  { name: "Cicada", line: "quick", rise: "rolling" },
  { name: "Meander", line: "wandering", rise: "rolling" },
  { name: "Swing", line: "uneven", rise: "breathing" },
  { name: "Lift-off", line: "leaning", rise: "building" },
  { name: "Afterglow", line: "trembling", rise: "settling" },
  { name: "Interlude", line: "pulsing", rise: "dropping" },
  { name: "Summit", line: "uneven", rise: "climbing" },
  { name: "Second wind", line: "rounded", rise: "waking" },
];

/** Never quite flat, however quiet the song gets. */
const LEAST = 0.3;

function numbers(song: string) {
  let seed = 2166136261;
  for (let i = 0; i < song.length; i++) seed = Math.imul(seed ^ song.charCodeAt(i), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 2 ** 24;
  };
}

/** The wave for a song: always the same one, and slightly its own even beside another song with the same design. */
export function madeUp(song: string, design?: number): Shape {
  const next = numbers(song), picked = Math.floor(next() * DESIGNS.length), d = DESIGNS[design ?? picked];
  const own = next(), r = [next(), next(), next(), next(), next()], line = LINES[d.line], rise: Rise = RISES[d.rise];
  return (at, x) => line(x, own) * (LEAST + (1 - LEAST) * clamp(0, rise(at, r), 1)) * clamp(0.25, Math.min(at * 14, (1 - at) * 10), 1);
}

/** One wave on its way to being another, `part` of the way there. It turns first at the song's start. */
export const turning = (from: Shape, to: Shape, part: number): Shape => (at, x) => {
  const p = smooth(0, 1, part * 1.6 - at * 0.6);
  return p <= 0 ? from(at, x) : p >= 1 ? to(at, x) : from(at, x) * (1 - p) + to(at, x) * p;
};

/** A wave made from a number, a new one for each number. It's a few plain sine waves of nearly the same
 *  length, which drift in and out of step as sound does, so it swells and settles with no corners in it. */
export function fresh(seed: number): Shape {
  const next = numbers(String(seed)), some = (from: number, to: number) => from + (to - from) * next();
  // From about 100 to 190 pixels long, and different along the way.
  const pace = some(0.034, 0.058), bend = some(0.8, 2.2), over = some(0.0022, 0.0042);
  const mates = [1, some(0.78, 0.9), some(1.1, 1.2)].map((k, n) => ({ k: pace * k, high: [0.7, some(0.14, 0.26), some(0.1, 0.2)][n], turn: next() * ROUND }));
  const swells = [some(0.0035, 0.006), some(0.0085, 0.013)].map((k) => ({ k, turn: next() * ROUND }));
  const bent = next() * ROUND;
  return (_, x) => {
    const along = bend * sin(x * over + bent);
    const y = mates.reduce((sum, m) => sum + m.high * sin(x * m.k + m.turn + along), 0);
    const swell = 0.6 + 0.27 * sin(x * swells[0].k + swells[0].turn) + 0.13 * sin(x * swells[1].k + swells[1].turn);
    return y * (0.4 + 0.66 * swell);
  };
}

/** The number for what a room is playing: a new one with each song, kept until the next, also when hum
 *  is closed and opened again. */
export function seedFor(room: string, song: string): number {
  let kept: Record<string, [string, number]> = {};
  try {
    kept = JSON.parse(localStorage.getItem("waves") ?? "{}");
  } catch {}
  if (kept[room]?.[0] === song) return kept[room][1];
  const seed = Math.floor(Math.random() * 2 ** 31);
  localStorage.setItem("waves", JSON.stringify({ ...kept, [room]: [song, seed] }));
  return seed;
}
