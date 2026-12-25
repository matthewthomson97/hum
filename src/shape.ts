// The wave a song is drawn as: as loud as the song is where Roon says so, and made up where it doesn't.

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

/** How tall the wave is along a song, from how loud Roon says it is: quiet and loud parts well apart, as
 *  most songs are loud nearly all the way, and only the swells, not each beat. */
export function swells(levels: number[]): (at: number) => number {
  let v = levels;
  const n = v.length, reach = Math.max(1, Math.round(n * 0.011));
  // Three averages in a row are as good as a bell curve.
  for (let k = 0; k < 3; k++) v = v.map((_, i) => {
    let sum = 0;
    for (let j = i - reach; j <= i + reach; j++) sum += v[clamp(0, j, n - 1)];
    return sum / (2 * reach + 1);
  });
  const loud = Math.max(1, ...v), heard = v.filter((l) => l > loud * 0.2).sort((a, b) => a - b);
  // From the quietest parts, silence aside. A song that's as loud throughout isn't pulled apart.
  const least = Math.min(heard[Math.floor(heard.length * 0.04)], loud * 0.8);
  const tall = v.map((l) => 0.05 + 0.19 * smooth(0, least, l) + 0.76 * clamp(0, (l - least) / (loud - least), 1) ** 1.25);
  return (at) => {
    const x = clamp(0, at, 1) * (n - 1), i = Math.min(n - 2, Math.floor(x));
    return tall[i] + (tall[i + 1] - tall[i]) * (x - i);
  };
}

/** A wave made from a number, a new one for each number. It's a few plain sine waves of nearly the same
 *  length, which drift in and out of step as sound does, so it swells and settles with no corners in it.
 *  Where it's known how loud the song is, it swells and settles with that instead. */
export function fresh(seed: number, levels?: number[]): Shape {
  const next = numbers(seed), some = (from: number, to: number) => from + (to - from) * next();
  // From about 100 to 190 pixels long, and different along the way.
  const pace = some(0.034, 0.058), bend = some(0.8, 2.2), over = some(0.0022, 0.0042);
  const mates = [1, some(0.78, 0.9), some(1.1, 1.2)].map((k, n) => ({ k: pace * k, high: [0.7, some(0.14, 0.26), some(0.1, 0.2)][n], turn: next() * ROUND }));
  const own = [some(0.0035, 0.006), some(0.0085, 0.013)].map((k) => ({ k, turn: next() * ROUND }));
  const bent = next() * ROUND, real = levels?.some((l) => l > 0) && swells(levels);
  return (at, x) => {
    const along = bend * sin(x * over + bent);
    const y = mates.reduce((sum, m) => sum + m.high * sin(x * m.k + m.turn + along), 0);
    if (real) return y * real(at);
    const swell = 0.6 + 0.27 * sin(x * own[0].k + own[0].turn) + 0.13 * sin(x * own[1].k + own[1].turn);
    return y * (0.4 + 0.66 * swell);
  };
}

/** How tall each of many small pieces is, from 0 to 1: with the swells of the song, and uneven from one to the next. */
export function pieces(seed: number, levels?: number[]): (at: number, i: number) => number {
  const next = numbers(seed), uneven = Array.from({ length: 997 }, () => next()), a = next() * ROUND, b = next() * ROUND, real = levels?.some((l) => l > 0) && swells(levels);
  return (at, i) => {
    const swell = real ? real(at) : 0.55 + 0.25 * sin(at * 21 + a) + 0.16 * sin(at * 47 + b);
    // Next to each other they're a little alike, as beats are.
    const own = 0.5 * uneven[i % 997] + 0.3 * uneven[(i >> 2) % 997] + 0.2 * (i % 4 === 0 ? 1 : 0);
    return clamp(0, swell * (0.25 + 1.15 * own), 1);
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
