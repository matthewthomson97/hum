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

/** One bar of the graph: the most hum took between two moments, app and model together. */
export type Bar = { from: number; to: number; /** Nothing when hum wasn't measuring. */ all: number | null; app: number | null; model: number | null; /** What it was mostly doing just then. */ what: Doing | null };

/** `n` bars of `every` seconds each, starting at `from`, of the number at `i` (see `Look`). */
export function bars(looks: Look[], did: Stretch[], i: number, from: number, every: number, n: number): Bar[] {
  const l: Bar[] = Array.from({ length: n }, (_, k) => ({ from: from + k * every, to: from + (k + 1) * every, all: null, app: null, model: null, what: null }));
  const put = (b: Bar | undefined, [t, v]: Look, since: number) => {
    const app = v[i] ?? null, model = v[i + 4] ?? null;
    if (!b || (app == null && model == null)) return;
    const all = (app ?? 0) + (model ?? 0);
    if (b.all == null || all > b.all) Object.assign(b, { all, app, model, what: goingOn(did, since, t)[0] ?? null });
  };
  looks.forEach((k, j) => put(l[Math.floor((k[0] - from) / every)], k, since(looks, j)));
  // Out of sight hum looks only every half minute, which can just miss a short bar.
  for (const b of l) {
    const mid = (b.from + b.to) / 2, k = b.all == null ? nearest(looks, mid, 45) : null;
    if (k) put(b, k, since(looks, looks.indexOf(k)));
  }
  return l;
}
/** The very most of today is known to the second, where a day otherwise only has its minutes on average. */
export const topped = (l: Bar[], did: Stretch[], top: [number, number] | null): Bar[] => l.map((b) => (top && top[0] >= b.from && top[0] < b.to && (b.all ?? 0) < top[1] ? { ...b, all: top[1], app: null, model: null, what: goingOn(did, top[0] - 5, top[0])[0] ?? null } : b));
/** When what a look measured began: at the one before, a minute ago at most. */
const since = (looks: Look[], j: number) => Math.max(looks[j][0] - 60, looks[j - 1]?.[0] ?? looks[j][0] - 5);

/** A line of the list below the graph: how long hum did this, how often, when last, and the most it took meanwhile. */
export type Done = { what: Doing; long: number; times: number; from: number; /** Still going on without one. */ to: number | null; most: number | null };
export function done(did: Stretch[], looks: Look[], i: number, bars: Bar[], from: number, to: number): Done[] {
  const took = looks.flatMap(([t, v], j) => (t < from || (v[i] == null && v[i + 4] == null) ? [] : [{ on: goingOn(did, since(looks, j), t), all: (v[i] ?? 0) + (v[i + 4] ?? 0) }]));
  return KINDS.flatMap((what) => {
    const l = did.filter((s) => s.what === what && s.from < to && (s.to ?? to) > from).sort((a, b) => a.from - b.from), last = l[l.length - 1];
    if (!last) return [];
    // While something more telling went on as well, what hum took was mostly for that. If it always did, that has to do.
    const alone = [...took.filter((k) => k.on[0] === what).map((k) => k.all), ...bars.flatMap((b) => (b.what === what && b.all != null ? [b.all] : []))];
    const its = alone.length ? alone : took.filter((k) => k.on.includes(what)).map((k) => k.all);
    return [{ what, long: l.reduce((n, s) => n + Math.min(to, s.to ?? to) - Math.max(from, s.from), 0), times: l.length, from: last.from, to: last.to, most: its.length ? its.reduce((a, b) => Math.max(a, b)) : null }];
  });
}

/** "9 minutes", "2 hours 10 minutes". */
export function lasting(s: number) {
  const m = Math.round(s / 60), h = Math.floor(m / 60), of = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? "" : "s"}` : "");
  return m < 1 ? "Under a minute" : [of(h, "hour"), of(m % 60, "minute")].filter(Boolean).join(" ");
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

/** The look nearest to a moment, if there's one within `gap`. */
export function nearest(looks: Look[], t: number, gap: number): Look | null {
  let best: Look | null = null;
  for (const l of looks) if (!best || Math.abs(l[0] - t) < Math.abs(best[0] - t)) best = l;
  return best && Math.abs(best[0] - t) <= gap ? best : null;
}
