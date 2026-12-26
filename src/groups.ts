// Long lists of songs in columns. They read like a newspaper: down a column, then on to the next one.
// Headings say where in the order you are, and nothing under one is higher than the window, so
// nobody has to scroll all the way down a column and back up for the next.
import { count, inOrder, plain, song, sortable, type Heard, type Sort } from "./logic";
import type { Item, Kind } from "./types";

/** What a song is filed under. Neighbours with the same `key` go under one heading. Small groups of the
 *  same `kind` go together, called something like "A to D". */
export type Sign = { key: string; kind: "letter" | "month" | "day" | "plays" | "year" | "count" | "alone"; /** Of a "count", what is counted. */ of?: string; text?: string; n?: number; /** For the heading over the rest of a long group. */ from?: string };

const DAY = 86400;
const midnight = (at: number) => new Date(at * 1000).setHours(0, 0, 0, 0) / 1000;
const say = (at: number, how: Intl.DateTimeFormatOptions) => new Date(at * 1000).toLocaleDateString(undefined, how);
const year = (at: number) => new Date(at * 1000).getFullYear();

/** When something was added. `none` is for what has no date. */
export function month(at: number | undefined, none: string, now = Date.now() / 1000): Sign {
  if (!at) return { key: "none", kind: "alone", text: none };
  if (now - at < 7 * DAY) return { key: "week", kind: "alone", text: "Last 7 days" };
  return earlier(at, now);
}
function earlier(at: number, now: number): Sign {
  const d = new Date(at * 1000), t = new Date(now * 1000), key = `${d.getFullYear()}-${d.getMonth()}`, from = `the ${ordinal(d.getDate())}`;
  if (key === `${t.getFullYear()}-${t.getMonth()}`) return { key, kind: "alone", text: "Earlier this month", from };
  return { key, kind: "month", n: at, from };
}
const ordinal = (n: number) => `${n}${(n % 100 > 10 && n % 100 < 14 ? "" : ["", "st", "nd", "rd"][n % 10]) || "th"}`;

const daysBack = (at: number, now: number) => Math.round((midnight(now) - midnight(at)) / DAY);
/** When something was last played: the days of the last week one by one, as most of it was then. */
export function played(at: number | undefined, now = Date.now() / 1000): Sign {
  if (!at) return plays(0);
  const back = daysBack(at, now);
  if (back >= 7) return earlier(at, now);
  return back < 2 ? day(at, now) : { key: `back${back}`, kind: "alone", text: say(at, { weekday: "long" }) };
}

/** The day something was played. */
export function day(at: number, now = Date.now() / 1000): Sign {
  const on = midnight(at), back = daysBack(at, now);
  return back <= 0 ? { key: "today", kind: "alone", text: "Today" } : back === 1 ? { key: "yesterday", kind: "alone", text: "Yesterday" } : { key: String(on), kind: "day", n: at };
}

/** Letters that sort with another one, without being it plus an accent. */
const LIKE: Record<string, string> = { "æ": "a", "ø": "o", "œ": "o", "ł": "l", "đ": "d", "ð": "d", "ß": "s", "ı": "i" };
export function letter(s: string): Sign {
  const first = plain(sortable(s))[0] ?? "", c = LIKE[first] ?? first, from = `“${/^(?:(?:the|an?) )?\S*/i.exec(s)![0].slice(0, 20)}”`;
  return /\p{L}/u.test(c) ? { key: c, kind: "letter", text: c.toUpperCase(), from } : { key: "#", kind: "alone", text: "Numbers", from };
}

export const plays = (n: number, none = "Not played in hum yet"): Sign => (n ? { key: String(n), kind: "plays", n } : { key: "0", kind: "alone", text: none });

/** The year something came out, from a day like 20240531. */
export const came = (on: number | undefined): Sign => (on ? { key: String(Math.floor(on / 10000)), kind: "year", n: Math.floor(on / 10000) } : { key: "none", kind: "alone", text: "Release date not known" });
const counted = (n: number, of: string): Sign => ({ key: String(n), kind: "count", n, of });

/** What a heading says about a group that runs from `a` to `b`. */
export function called(a: Sign, b: Sign, now = Date.now() / 1000): string {
  const [low, high] = (a.n ?? 0) <= (b.n ?? 0) ? [a, b] : [b, a], same = a.key === b.key;
  if (a.kind === "plays") return same ? `${a.n} play${a.n === 1 ? "" : "s"}` : `${low.n} to ${high.n} plays`;
  if (a.kind === "count") return same ? `${a.n!.toLocaleString()} ${a.of}${a.n === 1 ? "" : "s"}` : `${low.n!.toLocaleString()} to ${high.n!.toLocaleString()} ${a.of}s`;
  if (a.kind === "year") return same ? String(a.n) : `${low.n} to ${high.n}`;
  if (a.kind === "month" || a.kind === "day") {
    const one = year(low.n!) === year(high.n!), whole: Intl.DateTimeFormatOptions = a.kind === "month" ? { month: "long" } : { day: "numeric", month: "long" };
    const dated = (at: number, y: boolean) => say(at, y ? { ...whole, year: "numeric" } : whole), always = a.kind === "month";
    if (same && !always && now - a.n! < 7 * DAY) return say(a.n!, { weekday: "long", ...whole });
    const end = dated(high.n!, always || !one || year(high.n!) !== year(now));
    return same ? end : `${dated(low.n!, !one)} to ${end}`;
  }
  return same ? a.text! : `${a.text} to ${b.text}`;
}

/** `row` is where its heading goes, or its first songs when it has none. */
export type Block = { from: number; n: number; rows: number; row: number; title?: string };

/** Lays out `n` songs in `cols` columns. Before scrolling `first` rows show, and `most` fit in the
 *  window later on. A heading takes a row too. */
export function blocks(n: number, cols: number, first: number, most: number, sign?: (i: number) => Sign, now = Date.now() / 1000): Block[] {
  if (cols < 2) return [{ from: 0, n, rows: n, row: 0 }];
  const groups: { from: number; n: number; a?: Sign; b?: Sign }[] = [];
  if (!sign) groups.push({ from: 0, n });
  else {
    const runs: typeof groups = [];
    for (let i = 0; i < n; i++) {
      const s = sign(i), o = runs[runs.length - 1];
      if (o && o.a!.key === s.key) o.n++;
      else runs.push({ from: i, n: 1, a: s, b: s });
    }
    for (const r of runs) {
      const o = groups[groups.length - 1];
      if (o && o.a!.kind === r.a!.kind && r.a!.kind !== "alone" && o.n < cols * 3 && r.n < cols * 3) (o.n += r.n), (o.b = r.b);
      else groups.push(r);
    }
  }
  if (groups.length === 1 && n <= cols * Math.max(4, first)) return [{ from: 0, n, rows: Math.ceil(n / Math.min(cols, Math.max(1, Math.ceil(n / 6)))), row: 0 }];
  const out: Block[] = [];
  let row = 0;
  for (const g of groups)
    for (let i = 0; i < g.n; ) {
      // What starts on the first screen ends there too, unless that leaves next to nothing.
      const left = first - row - 1, high = left >= 4 ? left : Math.max(4, most - 1);
      const from = g.from + i, count = Math.min(g.n - i, high * cols), rows = Math.ceil(count / cols);
      const name = g.a && called(g.a, g.b!, now), at = i && g.a && g.a.key === g.b!.key ? sign!(from).from : undefined;
      out.push({ from, n: count, rows, row, title: !name ? `${(from + 1).toLocaleString()} to ${(from + count).toLocaleString()}` : !i ? name : at ? `${name}, from ${at}` : `${name}, continued` });
      row += rows + 1;
      i += count;
    }
  return out;
}

export const rowsIn = (l: Block[]) => { const o = l[l.length - 1]; return o ? o.row + o.rows + (o.title ? 1 : 0) : 0; };
/** Which row a song is in. */
export function rowOf(l: Block[], i: number) {
  const o = l.find((b) => i < b.from + b.n) ?? l[l.length - 1];
  return o.row + (o.title ? 1 : 0) + ((i - o.from) % o.rows);
}
/** The first song in that row or below it. */
export function songAt(l: Block[], row: number) {
  const o = l.find((b) => row < b.row + b.rows + (b.title ? 1 : 0)) ?? l[l.length - 1];
  return o.from + Math.max(0, Math.min(o.rows - 1, row - o.row - (o.title ? 1 : 0)));
}

/** The headings for a list, by what it's sorted by. Without any, its parts are numbered. */
export function signs(l: Item[], by: Sort, more: { kind: Kind | "songs"; seen?: number[]; released?: number[]; heard?: Heard }): ((i: number) => Sign) | undefined {
  const h = (i: Item) => more.heard?.of(i);
  if (by === "title") return (i) => letter(song(l[i].t).t);
  if (by === "artist") return (i) => letter(l[i].s ?? "");
  if (by === "added") return (i) => month(more.seen?.[l[i].i], "Date not known");
  if (by === "released") return (i) => came(more.released?.[l[i].i]);
  if (by === "count") return (i) => counted(count(l[i]), more.kind === "playlists" ? "track" : "album");
  if (by === "last") return (i) => played(h(l[i])?.last);
  if (by === "most") return (i) => plays(h(l[i])?.n ?? 0);
}

/** The same for the scroller, which also has something to say about Roon's own order when that turns
 *  out to be by title or by artist. */
export function skips(l: Item[], by: Sort, more: Parameters<typeof signs>[2]) {
  const as = by === "roon" ? inOrder(l) : by;
  return as && signs(l, as, more);
}
