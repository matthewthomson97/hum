// The sums behind Stats: what was played, narrowed down as far as someone likes. Kept apart from the
// screen so it can be tested. Everything comes from hum's own history on this PC and from Roon's library.
import type { Names, People } from "./artists";
import { credits, finder } from "./finding";
import { bestOf, performers, plain } from "./logic";
import type { Item, Play } from "./types";

const DAY = 86400;
export type Span = "week" | "month" | "year" | "all";
export const DAYS: Record<Span, number> = { week: 7, month: 30, year: 365, all: Infinity };

/** One way of narrowing down. Several together leave only what fits them all. */
export type Cut =
  /** With an album of theirs when others have the same name. */
  | { by: "artist"; name: string; al?: string }
  | { by: "album"; name: string; a: string }
  | { by: "song"; name: string; a: string }
  /** One of the genres with a colour, or "" for all the others. */
  | { by: "kind"; name: string }
  /** A genre as Roon has it. */
  | { by: "genre"; name: string }
  | { by: "hours"; name: string; from: number; to: number }
  | { by: "time"; name: string; from: number; to: number }
  | { by: "room"; name: string }
  | { by: "sound"; name: string };
/** The list behind a number. */
export type What = "plays" | "time" | "artists" | "albums" | "songs" | "first" | "skipped" | "finished";

/** A play with all that's known about it. */
export type Told = { p: Play; /** The people on it, by name and as compared. */ who: string[]; keys: string[]; al: string; tune: string; item?: Item; genres: string[]; kinds: string[]; sound: string };
export type Top = { key: string; t: string; s?: string; k?: string; /** A few more covers, for when that one can't be shown. */ or: string[]; n: number; /** Seconds heard. */ sec: number; cut: Cut; play: Play };
export type Bar = { label: string; name: string; v: number; from: number; to: number };

// ---- Genres ----

export type Genres = { of: Map<number, string[]>; n: Map<string, number>; up: Map<string, string>; names: string[] };
/** Divides the library into genres that say something. Roon's largest ones can hold most of it, so
 *  one with over a third of the albums makes way for the smaller ones inside, and stands only for
 *  what's in none of those. Gives the ones each album counts for. */
export function kindsOf(g: Genres): { names: string[]; split: Set<string>; of: (genres: string[]) => string[] } {
  const all = g.of.size, inside = new Map<string, string[]>(), split = new Set<string>();
  for (const [x, up] of g.up) if (g.n.get(x)) inside.set(up, [...(inside.get(up) ?? []), x]);
  const names = g.names.filter((x) => !g.up.has(x));
  for (let i = 0; i < names.length; i++)
    if ((g.n.get(names[i]) ?? 0) > all * 0.35 && inside.has(names[i])) split.add(names[i]), names.push(...inside.get(names[i])!);
  const has = new Set(names), memo = new Map<string, string[]>();
  const of = (l: string[]) => {
    const key = l.join("\u0001"), was = memo.get(key);
    if (was) return was;
    const mine = l.filter((x) => has.has(x)), out = mine.filter((x) => !split.has(x) || !mine.some((y) => g.up.get(y) === x));
    memo.set(key, out);
    return out;
  };
  return { names, split, of };
}

export const TONES = 8;
/** Which colour each genre has. One that has a colour keeps it, so it's the same everywhere and from
 *  day to day. Only when it's never played can one that is take its place. */
export function tonesFor(was: Record<string, number>, names: string[], plays: Map<string, number>, albums: Map<string, number>): Record<string, number> {
  const sum = (m: Map<string, number>) => names.reduce((a, x) => a + (m.get(x) ?? 0), 0) || 1, a = sum(plays), b = sum(albums), here = new Set(names);
  const score = (x: string) => (plays.get(x) ?? 0) / a + (0.2 * (albums.get(x) ?? 0)) / b;
  const best = names.filter((x) => score(x) > 0).sort((x, y) => score(y) - score(x)).slice(0, TONES), out: Record<string, number> = {};
  for (const [x, n] of Object.entries(was)) if (here.has(x) && (plays.get(x) || best.includes(x))) out[x] = n;
  const used = new Set(Object.values(out)), free = Array.from({ length: TONES }, (_, i) => i).filter((i) => !used.has(i));
  for (const x of best) if (!(x in out) && free.length) out[x] = free.shift()!;
  return out;
}

// ---- What was played ----

/** Hi-res, CD or compressed, from what Roon played it from. */
export function soundOf(q?: string): string {
  const t = q && bestOf(undefined, q)[0]?.t;
  return !t ? "" : t === "CD" ? "CD quality" : /\d+\/|kHz|DSD/i.test(t) ? "Hi-Res" : /MQA/i.test(t) ? "" : "Compressed";
}

export type Library = { albums: Item[]; /** Artists' names, as compared. */ known: Names; /** Tells apart those with the same name. */ people?: People; genres: Genres; kinds: ReturnType<typeof kindsOf> };
export const artistKey = (c: { name: string; al?: string }, people?: People) => people?.key(c.name, c.al) ?? plain(c.name);
export function tell(history: Play[], { albums, known, people: lib, genres, kinds }: Library): Told[] {
  const find = finder(albums), flat = new Map<string, string>(), people = new Map<string, { who: string[]; keys: string[] }>(), sounds = new Map<string, string>(), found = new Map<string, Item | undefined>();
  const low = (s: string) => {
    let v = flat.get(s);
    if (v == null) flat.set(s, (v = plain(s)));
    return v;
  };
  const NONE: string[] = [];
  return history.map((p) => {
    const at = `${p.al}\u0001${p.a}`;
    let item = found.get(at);
    if (!item && !found.has(at)) found.set(at, (item = p.al ? find(p) : undefined));
    const by = `${p.a}\u0001${p.t}\u0001${item?.s ?? ""}\u0001${lib ? p.al : ""}`;
    let w = people.get(by);
    if (!w) {
      const who = p.a ? credits(performers(p.a, p.t, item?.s, known) || p.a, known) : NONE, one = new Map(who.map((n) => [lib ? lib.key(n, p.al) : low(n), n]));
      people.set(by, (w = { who: [...one.values()], keys: [...one.keys()] }));
    }
    const g = (item && genres.of.get(item.i)) ?? NONE;
    if (p.q && !sounds.has(p.q)) sounds.set(p.q, soundOf(p.q));
    return { p, ...w, item, al: p.al ? `${low(p.al)}\u0001${item?.i ?? low(p.a)}` : "", tune: `${low(p.t)}\u0001${low(p.a)}`, genres: g, kinds: g.length ? kinds.of(g) : NONE, sound: p.q ? sounds.get(p.q)! : "" };
  });
}

/** Whether a play fits. `tones` says which genres have a colour. */
export function fitting(cuts: Cut[], tones: Record<string, number>, all: Told[], people?: People): (e: Told) => boolean {
  const l = cuts.map((c): ((e: Told) => boolean) => {
    if (c.by === "artist") return ((k) => (e: Told) => e.keys.includes(k))(artistKey(c, people));
    if (c.by === "song") return ((k) => (e: Told) => e.tune === k)(`${plain(c.name)}\u0001${plain(c.a)}`);
    if (c.by === "album") {
      // Songs with a guest are by other people, and still on the same album.
      const t = plain(c.name), a = plain(c.a), k = all.find((e) => e.al && plain(e.p.al) === t && plain(e.p.a) === a)?.al;
      return (e) => !!k && e.al === k;
    }
    if (c.by === "kind") return c.name ? (e) => e.kinds.includes(c.name) : (e) => e.kinds.some((x) => !(x in tones));
    if (c.by === "genre") return (e) => e.genres.includes(c.name);
    if (c.by === "hours") return (e) => ((h) => h >= c.from && h < c.to)(new Date(e.p.at * 1000).getHours());
    if (c.by === "time") return (e) => e.p.at >= c.from && e.p.at < c.to;
    if (c.by === "room") return (e) => e.p.z === c.name;
    return (e) => e.sound === c.name;
  });
  return (e) => l.every((f) => f(e));
}

/** Midnight at the start of a span's first day, today being its last. */
export function from(span: Span, now: Date): number {
  if (span === "all") return 0;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - DAYS[span] + 1).getTime() / 1000;
}

/** The most played, and among those with as many plays the ones heard longest. */
function top(l: Told[], keys: (e: Told) => string[], show: (e: Told, i: number) => Pick<Top, "t" | "s" | "cut">): Top[] {
  const m = new Map<string, Top>();
  // The latest first, so each is shown with its latest cover.
  for (let n = l.length - 1; n >= 0; n--)
    keys(l[n]).forEach((key, i) => {
      if (!key) return;
      const { p } = l[n], o = m.get(key);
      if (o) {
        (o.n++, (o.sec += p.s ?? 0));
        if (p.k && o.or.length < 4 && p.k !== o.k && !o.or.includes(p.k)) o.k ? o.or.push(p.k) : (o.k = p.k);
      } else m.set(key, { key, ...show(l[n], i), k: p.k, or: [], n: 1, sec: p.s ?? 0, play: p });
    });
  return [...m.values()].sort((a, b) => b.n - a.n || b.sec - a.sec);
}
export const artistCut = (e: Told, i: number): Cut => ({ by: "artist", name: e.who[i], ...(e.keys[i].includes("\u0001") && { al: e.p.al }) });
/** The latest covers, each once. The first is to be shown, the others are for when it can't be. */
export function coversIn(l: Told[], fits: (e: Told) => boolean = () => true): string[] {
  const out = new Set<string>();
  for (let n = l.length - 1; n >= 0 && out.size < 5; n--) if (l[n].p.k && fits(l[n])) out.add(l[n].p.k!);
  return [...out];
}
export const artistsIn = (l: Told[]) => top(l, (e) => e.keys, (e, i) => ({ t: e.who[i], cut: artistCut(e, i) }));
export const albumsIn = (l: Told[]) => top(l, (e) => [e.al], (e) => ({ t: e.item?.t ?? e.p.al, s: e.item?.s ?? e.who.join(", "), cut: { by: "album", name: e.p.al, a: e.p.a } }));
export const songsIn = (l: Told[]) => top(l, (e) => [e.tune], (e) => ({ t: e.p.t, s: e.who.join(", ") || e.p.a, cut: { by: "song", name: e.p.t, a: e.p.a } }));
export const byTime = (l: Top[]) => [...l].sort((a, b) => b.sec - a.sec || b.n - a.n);

export type Share = { name: string; n: number; /** From 0 to 1. */ part: number };
/** Songs by genre. One in two genres counts half for each, so that it all adds up. `none` is how many
 *  have no genre Roon would tell. */
export function shares(l: Told[], tones: Record<string, number>): { list: Share[]; none: number; of: number } {
  const m = new Map<string, number>();
  let of = 0;
  for (const { kinds } of l) {
    if (!kinds.length) continue;
    of++;
    for (const x of kinds) m.set(x in tones ? x : "", (m.get(x in tones ? x : "") ?? 0) + 1 / kinds.length);
  }
  return { list: [...m].map(([name, n]) => ({ name, n, part: n / of })).sort((a, b) => (a.name ? 0 : 1) - (b.name ? 0 : 1) || b.n - a.n), none: l.length - of, of };
}
/** The genres inside a genre, or behind "Other", by the songs in each. Here one song can count for several. */
export function within(l: Told[], g: Genres, name: string, tones: Record<string, number>): Share[] {
  const m = new Map<string, number>();
  const under = (x: string) => {
    for (let up = g.up.get(x); up; up = g.up.get(up)) if (up === name) return true;
    return false;
  };
  for (const e of l) for (const x of name ? e.genres.filter(under) : e.kinds.filter((y) => !(y in tones))) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].map(([x, n]) => ({ name: x, n, part: n / l.length })).sort((a, b) => b.n - a.n);
}

/** How much falls under each name, the most first. */
export function amounts(l: Told[], key: (e: Told) => string): { name: string; n: number; sec: number }[] {
  const m = new Map<string, { name: string; n: number; sec: number }>();
  for (const e of l) {
    const name = key(e);
    if (!name) continue;
    const o = m.get(name) ?? { name, n: 0, sec: 0 };
    o.n++;
    o.sec += e.p.s ?? 0;
    m.set(name, o);
  }
  return [...m.values()].sort((a, b) => b.n - a.n);
}

export function hoursOf(l: Told[]): number[] {
  const out = Array<number>(24).fill(0);
  for (const e of l) out[new Date(e.p.at * 1000).getHours()]++;
  return out;
}
export const PARTS: { name: string; when: string; from: number; to: number }[] = [
  { name: "Night", when: "at night", from: 0, to: 5 }, { name: "Morning", when: "in the morning", from: 5, to: 12 },
  { name: "Afternoon", when: "in the afternoon", from: 12, to: 17 }, { name: "Evening", when: "in the evening", from: 17, to: 24 },
];
/** The part of the day that has more than half of it all. */
export function mostly(hours: number[]) {
  const all = hours.reduce((a, b) => a + b, 0);
  return PARTS.find((x) => hours.slice(x.from, x.to).reduce((a, b) => a + b, 0) > all / 2);
}

// ---- Days ----

const sec = (d: Date) => d.getTime() / 1000;
const say = (x: Date, o: Intl.DateTimeFormatOptions) => x.toLocaleDateString(undefined, o);
const start = (at: number, add = 0) => ((d) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add))(new Date(at * 1000));
export const dayName = (at: number) => say(new Date(at * 1000), { weekday: "long", day: "numeric", month: "long" });
export const clock = (at: number) => new Date(at * 1000).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", hourCycle: "h23" });

export type Cell = { from: number; to: number; day: number; name: string; /** Named where a month begins. */ month?: string; n: number; sec: number; /** Outside of what's looked at, or before hum kept count. */ out: boolean };
/** Whole weeks from Monday, for a calendar. `since` is when hum began to count. */
export function calendar(l: Told[], a: number, b: number, since: number): Cell[] {
  const first = start(a), back = (first.getDay() + 6) % 7, out: Cell[] = [], by = perDay(l);
  for (let i = -back; ; i++) {
    const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i), to = sec(new Date(first.getFullYear(), first.getMonth(), first.getDate() + i + 1)), at = sec(d);
    if (at >= b && (d.getDay() + 6) % 7 === 0) return out;
    const x = by.get(at);
    out.push({ from: at, to, day: d.getDate(), name: dayName(at), month: !out.length || d.getDate() === 1 ? say(d, { month: "short" }) : undefined, n: x?.n ?? 0, sec: x?.sec ?? 0, out: at < sec(first) || at >= b || to <= since });
  }
}
function perDay(l: Told[]) {
  const m = new Map<number, { n: number; sec: number }>();
  let at = 0, to = -1;
  for (const { p } of l) {
    if (p.at < at || p.at >= to) (at = sec(start(p.at))), (to = sec(start(p.at, 1)));
    const o = m.get(at) ?? { n: 0, sec: 0 };
    o.n++;
    o.sec += p.s ?? 0;
    m.set(at, o);
  }
  return m;
}

/** Songs a day or a month, whichever suits. */
export function over(l: Told[], a: number, b: number): { by: "day" | "month"; bars: Bar[] } {
  const count = (from: number, to: number) => l.reduce((n, e) => n + (e.p.at >= from && e.p.at < to ? 1 : 0), 0);
  if (b - a < 45 * DAY) {
    const bars: Bar[] = [], few = b - a < 9 * DAY;
    for (let from = sec(start(a)); from < b; from = sec(start(from, 1))) bars.push({ label: few ? say(new Date(from * 1000), { weekday: "short" }) : "", name: dayName(from), v: count(from, sec(start(from, 1))), from, to: sec(start(from, 1)) });
    return { by: "day", bars };
  }
  const o = new Date(a * 1000), e = new Date((b - 1) * 1000), n = Math.min(b - a < 370 * DAY ? 12 : 36, (e.getFullYear() - o.getFullYear()) * 12 + e.getMonth() - o.getMonth() + 1);
  return { by: "month", bars: Array.from({ length: n }, (_, i) => {
    const x = new Date(e.getFullYear(), e.getMonth() - n + 1 + i, 1), y = new Date(e.getFullYear(), e.getMonth() - n + 2 + i, 1), from = Math.max(sec(x), a), to = Math.min(sec(y), b);
    return { label: n > 12 && i % 3 ? "" : say(x, { month: "short" }), name: say(x, { month: "long", year: "numeric" }), v: count(from, to), from, to };
  }) };
}

/** What each month sounded like. Only months with anything in them count. */
export function byMonth(l: Told[], tones: Record<string, number>, most = 12) {
  const m = new Map<string, Told[]>();
  for (const e of l) {
    const d = new Date(e.p.at * 1000), k = `${d.getFullYear()}|${d.getMonth()}`, o = m.get(k);
    if (o) o.push(e);
    else m.set(k, [e]);
  }
  return [...m].slice(-most).map(([k, list]) => {
    const [y, mo] = k.split("|").map(Number), a = new Date(y, mo, 1), b = new Date(y, mo + 1, 1);
    return { label: say(a, { month: "short" }), name: say(a, { month: "long", year: "numeric" }), from: sec(a), to: sec(b), n: list.length, artist: artistsIn(list)[0], ...shares(list, tones) };
  });
}

// ---- Moments ----

export type Sitting = { from: number; to: number; n: number; sec: number; k?: string };
/** Songs that followed each other with less than 20 minutes of quiet in between. */
export function sittings(l: Told[]): Sitting[] {
  const out: Sitting[] = [];
  for (const { p } of l) {
    const o = out[out.length - 1], end = p.at + (p.s ?? 0);
    if (o && p.at - o.to < 1200) (o.n++, (o.sec += p.s ?? 0), (o.to = Math.max(o.to, end)));
    else out.push({ from: p.at, to: end, n: 1, sec: p.s ?? 0, k: p.k });
  }
  // Rooms that play at the same time don't make it any longer.
  return out.map((o) => ({ ...o, sec: Math.min(o.sec, o.to - o.from) }));
}
/** Days in a row with music: the longest run, and the one that's still going. */
export function streaks(l: Told[], now: Date) {
  let best = { n: 0, from: 0, to: 0 }, run = best;
  for (const at of [...perDay(l).keys()].sort((a, b) => a - b)) {
    run = run.n && at === run.to ? { ...run, n: run.n + 1, to: sec(start(at, 1)) } : { n: 1, from: at, to: sec(start(at, 1)) };
    if (run.n >= best.n) best = run;
  }
  // Nothing yet today doesn't end it.
  return { best, now: run.to >= sec(start(sec(now))) ? run : undefined };
}

export type Moment = { id: string; title: string; text: string; k?: string; cut: Cut[] };
/** The things worth telling. `before` is what came earlier than what's looked at. */
export function moments(l: Told[], before: Told[], now: Date): Moment[] {
  const out: Moment[] = [], many = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
  const day = (at: number): Cut => ({ by: "time", name: dayName(at), from: sec(start(at)), to: sec(start(at, 1)) });
  const sat = sittings(l).reduce<Sitting | undefined>((a, b) => (!a || b.sec > a.sec ? b : a), undefined);
  if (sat && sat.n > 2 && sat.sec > 1200) out.push({ id: "sitting", title: "Longest sitting", text: `${hoursText(sat.sec)}, ${many(sat.n, "song")}, on ${dayName(sat.from)} from ${clock(sat.from)}`, k: sat.k, cut: [{ by: "time", name: `${dayName(sat.from)}, ${clock(sat.from)} to ${clock(sat.to)}`, from: sat.from, to: sat.to + 1 }] });
  const tunes = new Map<string, { n: number; e: Told }>();
  for (const e of l) {
    const key = `${sec(start(e.p.at))}|${e.tune}`, o = tunes.get(key);
    if (o) o.n++;
    else tunes.set(key, { n: 1, e });
  }
  const again = [...tunes.values()].reduce<{ n: number; e: Told } | undefined>((a, b) => (!a || b.n > a.n ? b : a), undefined);
  if (again && again.n > 2) out.push({ id: "repeat", title: "On repeat", text: `“${again.e.p.t}”, ${again.n} times on ${dayName(again.e.p.at)}`, k: again.e.p.k, cut: [{ by: "song", name: again.e.p.t, a: again.e.p.a }] });
  // The longest an album waited before it came back.
  const last = new Map<string, number>();
  for (const e of before) if (e.al) last.set(e.al, e.p.at);
  let back: { gap: number; e: Told } | undefined;
  for (const e of l) {
    if (!e.al) continue;
    const gap = e.p.at - (last.get(e.al) ?? e.p.at);
    if (gap > 60 * DAY && gap > (back?.gap ?? 0)) back = { gap, e };
    last.set(e.al, e.p.at);
  }
  if (back) out.push({ id: "again", title: "Found again", text: `“${back.e.p.al}”, after ${Math.round(back.gap / DAY)} days`, k: back.e.p.k, cut: [{ by: "album", name: back.e.p.al, a: back.e.p.a }] });
  const days = [...perDay(l)].sort((a, b) => b[1].n - a[1].n), [busy] = days;
  if (busy && days.length > 1) out.push({ id: "busy", title: "Busiest day", text: `${dayName(busy[0])}, ${many(busy[1].n, "song")}`, k: l.find((e) => e.p.at >= busy[0])?.p.k, cut: [day(busy[0])] });
  const run = streaks(l, now);
  if (run.best.n > 1) out.push({ id: "streak", title: run.now && run.now.n === run.best.n ? "Days in a row, and counting" : "Most days in a row", text: `${run.best.n} days with music, from ${dayName(run.best.from)}`, k: [...l].reverse().find((e) => e.p.at < run.best.to)?.p.k, cut: [{ by: "time", name: `${run.best.n} days in a row`, from: run.best.from, to: run.best.to }] });
  const late = (at: number) => ((d) => d.getHours() * 60 + d.getMinutes())(new Date(at * 1000));
  const owl = l.filter((e) => late(e.p.at) < 300).reduce<Told | undefined>((a, b) => (!a || late(b.p.at) > late(a.p.at) ? b : a), undefined);
  if (owl) out.push({ id: "late", title: "Latest night", text: `${clock(owl.p.at)} on ${dayName(owl.p.at)}, with “${owl.p.t}”`, k: owl.p.k, cut: [day(owl.p.at)] });
  return out;
}

/** Played to the end, or left well before it. Only plays of which hum saw the end count. */
export const finished = (p: Play) => !!p.d && (p.s ?? 0) >= p.d * 0.9;
/** Songs that were always heard to the end, at least twice. */
export function always(l: Told[]): Top[] {
  const not = new Set(l.filter((e) => e.p.d && !finished(e.p)).map((e) => e.tune));
  return songsIn(l.filter((e) => finished(e.p) && !not.has(e.tune))).filter((t) => t.n > 1);
}

// ---- All together ----

/** What there is to show for the plays in `l`, with those that came before in `before`. */
export function sums(l: Told[], before: Told[]) {
  const known = new Set(before.map((e) => e.al)), albums = albumsIn(l);
  return {
    songs: l.length,
    seconds: l.reduce((a, e) => a + (e.p.s ?? 0), 0),
    /** Plays from before the time was kept. */
    untimed: l.reduce((a, e) => a + (e.p.s == null ? 1 : 0), 0),
    artists: artistsIn(l),
    albums,
    tunes: songsIn(l),
    first: albums.filter((a) => !known.has(a.key)),
    hours: hoursOf(l),
  };
}
export type Sums = ReturnType<typeof sums>;

/** The albums of an artist or a genre that haven't been played. */
export function waiting(albums: Item[], played: Set<number>, c: Cut | undefined, lib: Library): { of: number; l: Item[] } | undefined {
  if (!c) return;
  const k = c.by === "artist" ? artistKey(c, lib.people) : "", all = c.by === "artist" ? albums.filter((a) => credits(a.s ?? "", lib.known).some((x) => artistKey({ name: x, al: a.t }, lib.people) === k)) : c.by === "genre" ? albums.filter((a) => lib.genres.of.get(a.i)?.includes(c.name)) : c.by === "kind" && c.name ? albums.filter((a) => lib.kinds.of(lib.genres.of.get(a.i) ?? []).includes(c.name)) : undefined;
  return all && { of: all.length, l: all.filter((a) => !played.has(a.i)) };
}

/** The same in whole minutes, as a year's round-up has it. */
export const minutesOf = (s: number) => Math.round(s / 60);
export function hoursText(s: number) {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : m < 600 ? `${Math.floor(m / 60)} hr ${m % 60} min` : `${Math.round(m / 60).toLocaleString()} hr`;
}
