// The sums behind the string: the song as one sound wave across the window.

import type { Shape } from "./shape";

const clamp = (a: number, v: number, b: number) => Math.max(a, Math.min(b, v));

export type Wave = {
  width: number;
  /** Where the dot is, in pixels. */
  at: number;
  /** The tallest the played part gets, in pixels either way. */
  high: number;
  shape: Shape;
  /** How loud it is at a place, from 0 to 1, for the looks made of separate pieces: the number is the piece's. */
  tall: (at: number, i: number) => number;
  /** How long the song is, in seconds. */
  len: number;
  /** How strongly it ripples while a room wakes up, and for how long it has. */
  stir: number;
  t: number;
  /** Ripples that ran out from the dot, by how many seconds ago. */
  ripples: number[];
  /** Where the mouse pulls at it, and how far. */
  pull: { x: number; y: number };
};

const STEP = 3;
/** What's still to come is this much calmer than what has played. */
const CALM = 0.24;

export function height(w: Wave, x: number): number {
  // Eased at both ends, as a straight ramp would leave a corner in the line.
  const played = between(CALM, 1, (w.at - x) / 130), ends = between(0, 1, Math.min(x, w.width - x) / 110);
  return w.high * played * ends * w.shape(x / w.width, x) + shake(w, x);
}

/** What moves the line for a moment: a room waking up, a jump in the song, the mouse. */
export function shake(w: Wave, x: number): number {
  let y = 0;
  if (w.stir > 0.004 || w.ripples.length) {
    const d = Math.abs(x - w.at), off = 1 - Math.exp(-((d / 34) ** 2));
    y += off * w.stir * 16 * Math.exp(-d / (w.width * 0.2)) * Math.sin(d * 0.055 - w.t * 14);
    for (const age of w.ripples) {
      const front = d - age * w.width * 0.42;
      y += off * 20 * (1 - Math.exp(-age * 7)) * Math.exp(-age * 1.2) * Math.exp(-((front / 90) ** 2)) * Math.sin(front * 0.075);
    }
  }
  if (w.pull.y) y += w.pull.y * Math.exp(-(((x - w.pull.x) / 110) ** 2));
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
export const near = (at: number, width: number): [number, number] => [Math.max(0, Math.floor((at - 136) / PART) * PART), Math.min(width, (Math.floor(at / PART) + 1) * PART)];

/** From one height to another, slow at both ends. */
export const between = (from: number, to: number, part: number) => {
  const p = clamp(0, part, 1);
  return from + (to - from) * p * p * (3 - 2 * p);
};
