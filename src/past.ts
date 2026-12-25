// The numbers behind the graphs in Settings, Usage.
import { DOING, KINDS, type Doing } from "./doing";

/** When, and then processor, memory, graphics card and its memory: of the app, then of the model. */
export type Look = [number, (number | null)[]];
export type Stretch = { what: string; from: number; to: number | null };
export type Past = { looks: Look[]; did: Stretch[]; top: ([number, number] | null)[]; cost: number };

/** What was going on between two moments, the most telling first. */
export const goingOn = (did: Stretch[], from: number, to: number): Doing[] => KINDS.filter((k) => did.some((s) => s.what === k && s.from <= to && (s.to ?? Infinity) > from));

export function andThen(l: string[]) {
  return l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`;
}
/** ", while making a mood playlist", or nothing. */
export const whileDoing = (l: Doing[]) => (l.length ? ` while ${andThen(l.slice(0, 2).map((k) => DOING[k].as))}` : "");

/** One colour for every moment: that of the most telling thing. */
export function tints(did: Stretch[], from: number, to: number): { what: Doing; from: number; to: number }[] {
  const l = did.filter((s) => s.what in DOING && s.from < to && (s.to ?? to) > from).map((s) => ({ what: s.what as Doing, from: Math.max(from, s.from), to: Math.min(to, s.to ?? to) }));
  const cuts = [...new Set(l.flatMap((s) => [s.from, s.to]))].sort((a, b) => a - b), out: typeof l = [];
  for (let i = 1; i < cuts.length; i++) {
    const [a, b] = [cuts[i - 1], cuts[i]], what = KINDS.find((k) => l.some((s) => s.what === k && s.from <= a && s.to >= b)), last = out[out.length - 1];
    if (!what) continue;
    if (last?.what === what && last.to === a) last.to = b;
    else out.push({ what, from: a, to: b });
  }
  return out;
}

/** The round times between two moments for below a graph that's `w` wide, by the clock on the wall: every
 *  minute, quarter of an hour, three hours or whatever leaves room to read them. None right before the end, where "now" is. */
export function times(from: number, to: number, w: number, away = -new Date(to * 1000).getTimezoneOffset() * 60) {
  const apart = 88, most = Math.min(5, w / apart), step = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440].map((m) => m * 60).find((s) => (to - from) / s <= most) ?? 86400;
  const l: number[] = [];
  for (let t = Math.ceil((from + away) / step) * step - away; ((to - t) / (to - from)) * w >= apart * 0.7; t += step) l.push(t);
  return l;
}

/** The top of a graph: a round number a little above the most there is. */
export function above(most: number, least: number) {
  const v = Math.max(most, least), p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 5, 10].map((n) => n * p).find((n) => n >= v * 0.999)!;
}

/** A line, broken where nothing was measured for a while: hum was closed, or the PC asleep. */
export function path(looks: Look[], i: number, x: (t: number) => number, y: (v: number) => number, gap: number) {
  let d = "", was = -Infinity;
  for (const [t, v] of looks) {
    const n = v[i];
    if (n == null) {
      was = -Infinity;
      continue;
    }
    const at = `${x(t).toFixed(1)} ${y(n).toFixed(1)}`;
    // A look on its own is a dot.
    d += t - was > gap ? `M${at}h.01` : `L${at}`;
    was = t;
  }
  return d;
}
/** A day has more looks than there's room for: the average of every few, for a calmer line. */
export function evened(looks: Look[], every: number): Look[] {
  const by = new Map<number, Look[]>();
  for (const l of looks) {
    const k = Math.floor(l[0] / every);
    by.set(k, [...(by.get(k) ?? []), l]);
  }
  return [...by.values()].map((l) => [l[l.length >> 1][0], l[0][1].map((_, i) => {
    const known = l.flatMap(([, v]) => (v[i] == null ? [] : [v[i]]));
    return known.length ? known.reduce((a, b) => a + b, 0) / known.length : null;
  })]);
}
/** The look nearest to a moment, if there's one within `gap`. */
export function nearest(looks: Look[], t: number, gap: number): Look | null {
  let best: Look | null = null;
  for (const l of looks) if (!best || Math.abs(l[0] - t) < Math.abs(best[0] - t)) best = l;
  return best && Math.abs(best[0] - t) <= gap ? best : null;
}
