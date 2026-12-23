// The wave a song is drawn as while its real sound isn't known.

/** The line at a place in the song, from -1 to 1. `at` goes from 0 at its start to 1 at its end, `x` is in pixels. */
export type Shape = (at: number, x: number) => number;

const { sin, PI } = Math, ROUND = 2 * PI;
const clamp = (a: number, v: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (from: number, to: number, v: number) => {
  const p = clamp(0, (v - from) / (to - from), 1);
  return p * p * (3 - 2 * p);
};

/** Numbers from 0 to 1 that look random and are always the same for a seed. */
function numbers(seed: number) {
  seed = Math.imul(seed ^ 0x9e3779b9, 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 2 ** 24;
  };
}

/** One wave on its way to being another, `part` of the way there. It turns first at the song's start. */
export const turning = (from: Shape, to: Shape, part: number): Shape => (at, x) => {
  const p = smooth(0, 1, part * 1.6 - at * 0.6);
  return p <= 0 ? from(at, x) : p >= 1 ? to(at, x) : from(at, x) * (1 - p) + to(at, x) * p;
};

/** A wave made from a number, a new one for each number. It's a few plain sine waves of nearly the same
 *  length, which drift in and out of step as sound does, so it swells and settles with no corners in it. */
export function fresh(seed: number): Shape {
  const next = numbers(seed), some = (from: number, to: number) => from + (to - from) * next();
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
