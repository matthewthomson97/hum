// The sums behind the string: the song as one sound wave across the window.

/** How tall the song is at each place, from 0 to 1: 0 is its start, 1 its end. */
export type Shape = (at: number) => number;

const LEAST = 0.34;
const clamp = (a: number, v: number, b: number) => Math.max(a, Math.min(b, v));

/** A shape made up from the song's name. It's always the same for a song, and stands in for the real one. */
export function madeUp(song: string): Shape {
  let seed = 2166136261;
  for (let i = 0; i < song.length; i++) seed = Math.imul(seed ^ song.charCodeAt(i), 16777619);
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return (seed >>> 8) / 2 ** 24;
  };
  const swells = [1, 2, 3].map((n) => ({ times: 1 + n * 1.5 + next() * 1.5, turn: next() * 2 * Math.PI, high: 1 / n }));
  return (at) => {
    const v = swells.reduce((sum, s) => sum + s.high * Math.sin(at * s.times * 2 * Math.PI + s.turn), 0);
    return (LEAST + (1 - LEAST) * clamp(0, 0.5 + v * 0.42, 1)) * clamp(0.25, Math.min(at * 14, (1 - at) * 10), 1);
  };
}

export type Wave = {
  width: number;
  /** Where the dot is, in pixels. */
  at: number;
  /** The tallest the played part gets, in pixels either way. */
  high: number;
  shape: Shape;
  /** How strongly it ripples while a room wakes up, and for how long it has. */
  stir: number;
  t: number;
  /** Ripples that ran out from the dot, by how many seconds ago. */
  ripples: number[];
  /** Where the mouse pulls at it, and how far. */
  pull: { x: number; y: number };
};

const LONG = 0.062, STEP = 3;
/** What's still to come is this much calmer than what has played. */
const CALM = 0.24;

export function height(w: Wave, x: number): number {
  const played = x < w.at ? clamp(CALM, (w.at - x) / 90, 1) : CALM;
  let y = w.high * played * clamp(0, Math.min(x, w.width - x) / 50, 1) * Math.sin(x * LONG) * w.shape(x / w.width);
  if (w.stir > 0.004 || w.ripples.length) {
    const d = Math.abs(x - w.at), off = 1 - Math.exp(-((d / 34) ** 2));
    y += off * w.stir * 16 * Math.exp(-d / (w.width * 0.2)) * Math.sin(d * 0.055 - w.t * 14);
    for (const age of w.ripples) {
      const front = d - age * w.width * 0.42;
      y += off * 20 * (1 - Math.exp(-age * 7)) * Math.exp(-age * 1.2) * Math.exp(-((front / 90) ** 2)) * Math.sin(front * 0.075);
    }
  }
  if (w.pull.y) y += w.pull.y * Math.exp(-(((x - w.pull.x) / 85) ** 2));
  return y;
}

/** The line from one place to another, around `mid`. */
export function line(w: Wave, from: number, to: number, mid: number): string {
  let d = "";
  for (let x = from; x < to; x += STEP) d += `${d ? "L" : "M"}${x.toFixed(1)} ${(mid + height(w, x)).toFixed(2)}`;
  return `${d}${d ? "L" : "M"}${to.toFixed(2)} ${(mid + height(w, to)).toFixed(2)}`;
}

const PART = 120;
/** The short piece around the dot, which is all that changes while a song just plays. */
export const near = (at: number, width: number): [number, number] => [Math.max(0, Math.floor((at - 96) / PART) * PART), Math.min(width, (Math.floor(at / PART) + 1) * PART)];

/** From one height to another, slow at both ends. */
export const between = (from: number, to: number, part: number) => {
  const p = clamp(0, part, 1);
  return from + (to - from) * p * p * (3 - 2 * p);
};
