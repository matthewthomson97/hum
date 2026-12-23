// What Discover, Dig and Stats work out from the library and the history, kept apart from the
// screens so it can be tested.
import { plain, scatter } from "./logic";
import type { Item, Near, Play } from "./types";

const DAY = 86400;
/** Changes at midnight, so what's suggested holds still for the day. */
export const today = (d = new Date()) => d.getFullYear() * 1000 + Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 864e5);

/** In an order of its own for each seed. */
export const mixed = <T extends Item>(l: T[], seed: number): T[] => [...l].sort((a, b) => scatter(a.i, seed) - scatter(b.i, seed));

const people = (s: string) => s.split(/, | \/ | & /).map((x) => plain(x.trim())).filter(Boolean);

/** Finds the album in the library that a song was played from. */
export function finder(albums: Item[]) {
  const by = new Map<string, Item[]>();
  for (const a of albums) {
    const k = plain(a.t);
    by.set(k, [...(by.get(k) ?? []), a]);
  }
  return (p: Play): Item | undefined => {
    const l = by.get(plain(p.al));
    if (!l || l.length === 1) return l?.[0];
    // Several with one name, like "Greatest Hits": it's the one by the same people.
    const who = people(p.a);
    return l.find((a) => people(a.s ?? "").some((x) => who.includes(x)));
  };
}

export function playedAlbums(albums: Item[], history: Play[]): Set<number> {
  const find = finder(albums), out = new Set<number>();
  for (const p of history) {
    const a = find(p);
    if (a) out.add(a.i);
  }
  return out;
}

/** Albums by someone there's only that one album of. */
export function onlyOnes(albums: Item[]): Item[] {
  const n = new Map<string, number>();
  const who = (a: Item) => plain(a.s ?? "");
  for (const a of albums) n.set(who(a), (n.get(who(a)) ?? 0) + 1);
  return albums.filter((a) => who(a) && who(a) !== "various artists" && n.get(who(a)) === 1);
}

// ---- New music ----

/** Who to ask about: those played most, then some from the library until there are enough. */
export function seeds(history: Play[], artists: Item[], n: number, seed: number): string[] {
  const names = new Map(artists.map((a) => [plain(a.t), a.t])), plays = new Map<string, number>();
  for (const p of history)
    for (const k of new Set([plain(p.a), ...people(p.a)])) if (names.has(k)) plays.set(k, (plays.get(k) ?? 0) + 1);
  const out = [...plays].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => names.get(k)!);
  for (const a of mixed(artists, seed)) {
    if (out.length >= n) break;
    if (!out.includes(a.t) && plain(a.t) !== "various artists") out.push(a.t);
  }
  return out;
}

export type Idea = { name: string; score: number; because: string[] };
/** Puts what was said about each artist together. Someone close to several of them comes first. */
export function ideas(near: Map<string, Near[]>, mine: Item[], hidden: string[]): Idea[] {
  const not = new Set([...mine.map((a) => plain(a.t)), ...hidden.map(plain)]), out = new Map<string, Idea>();
  for (const [from, l] of near)
    for (const x of l) {
      const k = plain(x.name);
      if (not.has(k)) continue;
      const o = out.get(k);
      if (o) (o.score += x.score), o.because.push(from);
      else out.set(k, { name: x.name, score: x.score, because: [from] });
    }
  return [...out.values()].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

/** "Out Friday", from a date like "2026-12-18". */
export function since(on: string, now = new Date()): string {
  const [y, m, d] = on.split("-").map(Number);
  if (!d) return on;
  const n = Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(y, m - 1, d)) / 864e5);
  return n <= 0 ? "Out today" : n === 1 ? "Out yesterday" : n < 14 ? `Out ${n} days ago` : `Out ${Math.round(n / 7)} weeks ago`;
}

// ---- Stats ----

export type Span = "week" | "month" | "year" | "all";
export const DAYS: Record<Span, number> = { week: 7, month: 30, year: 365, all: Infinity };
export type Bar = { label: string; name: string; v: number };
export type Top = { t: string; s?: string; k?: string; n: number; play: Play };

/** Midnight at the start of a span's first day, today being its last. */
export function from(span: Span, now: Date): number {
  if (span === "all") return 0;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS[span] + 1).getTime() / 1000;
}

export function stats(history: Play[], albums: Item[], span: Span, now = new Date()) {
  const start = from(span, now), find = finder(albums);
  const l = history.filter((p) => p.at >= start), before = history.filter((p) => p.at < start);
  const album = (p: Play) => `${plain(p.al)}\u0001${find(p)?.i ?? plain(p.a)}`;
  const known = new Set(before.map(album)), here = new Set(l.filter((p) => p.al).map(album));
  const top = (key: (p: Play) => string, show: (p: Play) => Pick<Top, "t" | "s">): Top[] => {
    const m = new Map<string, Top>();
    // The latest first, so each is shown with its latest cover.
    for (const p of [...l].reverse()) {
      const k = key(p), o = m.get(k);
      if (o) o.n++;
      else if (show(p).t) m.set(k, { ...show(p), k: p.k, n: 1, play: p });
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, 6);
  };
  const hours: Bar[] = Array.from({ length: 24 }, (_, h) => ({ label: h % 6 ? "" : `${h}:00`, name: `${h}:00 to ${h + 1}:00`, v: 0 }));
  const rooms = new Map<string, number>();
  for (const p of l) {
    hours[new Date(p.at * 1000).getHours()].v++;
    rooms.set(p.z, (rooms.get(p.z) ?? 0) + 1);
  }
  return {
    songs: l.length,
    seconds: l.reduce((a, p) => a + (p.s ?? 0), 0),
    /** Plays from before the time was kept. */
    untimed: l.filter((p) => p.s == null).length,
    albums: here.size,
    first: [...here].filter((k) => !known.has(k)).length,
    artists: top((p) => plain(p.a), (p) => ({ t: p.a })),
    tops: top(album, (p) => ({ t: p.al, s: p.a })),
    tunes: top((p) => `${plain(p.t)}\u0001${plain(p.a)}`, (p) => ({ t: p.t, s: p.a })),
    hours,
    over: over(l, span, now),
    rooms: [...rooms].sort((a, b) => b[1] - a[1]),
  };
}

/** Songs a day, a week or a month, whichever suits the span. */
function over(l: Play[], span: Span, now: Date): { by: string; bars: Bar[] } {
  const count = (a: number, b: number) => l.filter((p) => p.at >= a && p.at < b).length;
  const at = (y: number, m: number, d: number) => new Date(y, m, d), sec = (d: Date) => d.getTime() / 1000;
  const [y, m, d] = [now.getFullYear(), now.getMonth(), now.getDate()], say = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString(undefined, o);
  const oldest = l.length ? l.reduce((a, p) => Math.min(a, p.at), Infinity) : sec(now);
  if (span === "week" || span === "month" || (span === "all" && sec(now) - oldest < 30 * DAY)) {
    const n = span === "week" ? 7 : 30;
    return { by: "day", bars: Array.from({ length: n }, (_, i) => {
      const a = at(y, m, d - n + 1 + i), b = at(y, m, d - n + 2 + i);
      return { label: n === 7 ? say(a, { weekday: "short" }) : i % 7 === 1 ? say(a, { day: "numeric", month: "short" }) : "", name: say(a, { weekday: "long", day: "numeric", month: "long" }), v: count(sec(a), sec(b)) };
    }) };
  }
  const o = new Date(oldest * 1000), n = span === "year" ? 12 : Math.min(36, Math.max(12, (y - o.getFullYear()) * 12 + m - o.getMonth() + 1));
  return { by: "month", bars: Array.from({ length: n }, (_, i) => {
    const a = at(y, m - n + 1 + i, 1), b = at(y, m - n + 2 + i, 1);
    return { label: n > 12 && i % 3 ? "" : say(a, { month: "short" }), name: say(a, { month: "long", year: "numeric" }), v: count(Math.max(sec(a), from(span, now)), sec(b)) };
  }) };
}

export function hoursText(s: number) {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : m < 600 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${Math.round(m / 60).toLocaleString()} hr`;
}
