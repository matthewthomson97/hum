// Roon can list one artist several times, each time with some of their albums. They're shown as one
// where there's good reason to think it's the same person, or when that's been said by hand. Two
// people who only share a name stay apart.
import { count, plain, song, type Heard } from "./logic";
import type { Item, Play } from "./types";

/** An entry in Roon's list of artists, in a way that finds it again after the list has changed. */
export type Who = { t: string; /** Roon's own picture. */ k?: string; /** The names of its albums, where they've been read. */ al: string[] };
/** What was found out about the entries that share a name, in Roon's order. */
export type Verdict = { who: Who[]; /** Which ones belong together, by number. */ of: number[] };
export type Verdicts = Record<string, Verdict>;
/** Said by hand: whether these two are the same. */
export type Said = { a: Who; b: Who; same: boolean };

const tidy = (s: string) => plain(s).replace(/[\u2018\u2019\u02bc`]/g, "'").replace(/[\u2010-\u2013]/g, "-").replace(/\s+/g, " ").trim();
/** The same for names that differ only in capitals, accents, "The" and "&". */
export const likeness = (name: string) => {
  const s = tidy(name).replace(/\s*&\s*/g, " and ").trim();
  return s.replace(/^the (?=\S)/, "") || s;
};
const various = (name: string) => /^(various( artists)?|unknown( artist)?)$/.test(tidy(name));

/** The pictures that are Roon's own. One found by the name, or lent by an album, says nothing. */
export const pictures = (l: Item[], lent: number[] = []) => {
  const not = new Set(lent);
  return new Map(l.filter((i) => i.k && !i.k.startsWith("tidal_") && !not.has(i.i)).map((i) => [i.i, i.k!]));
};

/** Entries whose names are alike. */
export function namesakes(artists: Item[]): Map<string, Item[]> {
  const by = new Map<string, Item[]>();
  for (const a of artists) {
    if (!a.t || various(a.t)) continue;
    const k = likeness(a.t), l = by.get(k);
    if (l) l.push(a);
    else by.set(k, [a]);
  }
  for (const [k, l] of by) if (l.length < 2) by.delete(k);
  return by;
}

/** What's known of the genres: those of an album, the larger one each is in, and how many albums it has. */
export type Genres = { of: (album: Item) => string[]; up: Map<string, string>; n: Map<string, number>; all: number };
export const NOGENRES: Genres = { of: () => [], up: new Map(), n: new Map(), all: 0 };

const parts = (s = "") => s.split(/, | \/ /).map(likeness).filter(Boolean);
/** Names that albums by all sorts of people have. */
const COMMON = /^(the )?(very )?(greatest hits|best of|hits|live|singles|demos?|ep|untitled|self.titled|remixes|essentials?|christmas|acoustic|anthology|collection|volume|debut)\b/;

type Read = { name: string; k?: string; own: Item[]; with: Set<string>; genres: Set<string> };
function read(i: Item, k: string | undefined, page: Item[], g: Genres): Read {
  const name = likeness(i.t), albums = page.filter((x) => x.h === "list");
  // Their page can also have what they're only a guest on.
  const own = albums.filter((x) => parts(x.s).includes(name) || likeness(x.s ?? "") === name);
  const all = new Set(own.flatMap(g.of)), large = new Set([...all].flatMap((x) => { const l: string[] = []; for (let u = g.up.get(x); u; u = g.up.get(u)) l.push(u); return l; }));
  return { name, k, own, with: new Set(albums.flatMap((x) => (likeness(x.s ?? "") === name ? [] : parts(x.s))).filter((x) => x !== name && !various(x))), genres: new Set([...all].filter((x) => !large.has(x) && g.up.has(x))) };
}

/** Whether two entries with names alike are the same artist. Only a clear reason will do: a wrong
 *  yes mixes up two people, where a wrong no is put right with one click. */
function alike(a: Read, b: Read, exact: boolean, g: Genres): boolean {
  if (a.k && a.k === b.k) return true;
  const shared = a.own.some((x) => b.own.some((y) => {
    const t = tidy(x.t);
    return t === tidy(y.t) && ((!!x.k && x.k === y.k) || (t.includes(" ") && likeness(t) !== a.name && !COMMON.test(t)));
  }));
  if (shared || [...a.with].some((x) => b.with.has(x))) return true;
  // Everybody is in the large genres. The small ones say something, more so when nothing differs.
  const both = [...a.genres].filter((x) => b.genres.has(x)), size = Math.min(...both.map((x) => (g.n.get(x) ?? g.all) / (g.all || 1)));
  if (both.length >= 2) return size <= 0.06;
  return exact && both.length === 1 && size <= 0.015 && Math.min(a.genres.size, b.genres.size) === 1;
}

export function judge(l: Item[], own: Map<number, string>, pages: Item[][], g: Genres): Verdict {
  const r = l.map((i, n) => read(i, own.get(i.i), pages[n], g)), of = l.map((_, n) => n);
  for (let b = 1; b < l.length; b++)
    for (let a = 0; a < b; a++)
      if (of[a] !== of[b] && alike(r[a], r[b], tidy(l[a].t) === tidy(l[b].t), g)) {
        const [to, from] = [Math.min(of[a], of[b]), Math.max(of[a], of[b])];
        of.forEach((x, n) => x === from && (of[n] = to));
      }
  return { who: l.map((i, n) => ({ t: i.t, k: own.get(i.i), al: [...new Set(pages[n].filter((x) => x.h === "list").map((x) => x.t))].slice(0, 60) })), of };
}
export const holds = (v: Verdict | undefined, l: Item[], own: Map<number, string>): v is Verdict => !!v && v.who.length === l.length && v.who.every((w, n) => w.t === l[n].t && w.k === own.get(l[n].i));

/** The entry this was said about, if it's still there. */
function find(w: Who, by: Map<string, Item[]>, own: Map<number, string>, albums: Map<number, string[]>): Item | undefined {
  const l = by.get(w.t) ?? [];
  if (l.length < 2) return l[0];
  const mine = new Set(w.al.map(tidy)), score = (i: Item) => (w.k && own.get(i.i) === w.k ? 1000 : 0) + (albums.get(i.i) ?? []).filter((t) => mine.has(tidy(t))).length;
  const best = l.map((i) => ({ i, n: score(i) })).sort((a, b) => b.n - a.n);
  // Two that fit as well are as good as none.
  return best[0].n > best[1].n ? best[0].i : undefined;
}

/** The list with every artist once: of several entries the one with the most albums is in front,
 *  and all of them are in `same`. */
export function fold(artists: Item[], own: Map<number, string>, verdicts: Verdicts, said: Said[]): Item[] {
  const albums = new Map<number, string[]>(), groups = namesakes(artists), at = new Map<number, number>(), sets: Item[][] = [];
  const of = (i: Item) => at.get(i.i) ?? (at.set(i.i, sets.length), sets.push([i]) - 1);
  const apart: [number, number][] = [];
  const join = (a: Item, b: Item, sure: boolean) => {
    const [x, y] = [of(a), of(b)];
    if (x === y || (!sure && apart.some(([p, q]) => (at.get(p) === x && at.get(q) === y) || (at.get(p) === y && at.get(q) === x)))) return;
    for (const i of sets[y]) at.set(i.i, x), sets[x].push(i);
    sets[y] = [];
  };
  const held = [...groups].flatMap(([k, l]) => (holds(verdicts[k], l, own) ? [[verdicts[k], l] as const] : []));
  for (const [v, l] of held) l.forEach((i, n) => albums.set(i.i, v.who[n].al));
  if (said.length) {
    const by = new Map<string, Item[]>();
    for (const a of artists) by.set(a.t, [...(by.get(a.t) ?? []), a]);
    const pairs = said.flatMap((s) => {
      const a = find(s.a, by, own, albums), b = find(s.b, by, own, albums);
      return a && b && a !== b ? [{ a, b, same: s.same }] : [];
    });
    for (const p of pairs) if (!p.same) of(p.a), of(p.b), apart.push([p.a.i, p.b.i]);
    for (const p of pairs) if (p.same) join(p.a, p.b, true);
  }
  for (const [v, l] of held) l.forEach((i, n) => v.of[n] !== n && join(l[v.of[n]], i, false));

  const front = new Map<number, Item>(), away = new Set<number>();
  for (const s of sets.filter((x) => x.length > 1)) {
    const same = [...s].sort((a, b) => count(b) - count(a) || +own.has(b.i) - +own.has(a.i) || a.i - b.i), al = same.map((i) => albums.get(i.i) ?? []);
    // An album that two of them have counts once.
    const twice = al.reduce((n, l) => n + l.length, 0) - new Set(al.flat()).size, n = same.reduce((x, i) => x + count(i), 0) - twice, all = same.map((i, x) => (al[x].length ? { ...i, al: al[x] } : i));
    // Roon's own picture before one that was found, and that before an album's cover.
    const k = own.get((same.find((i) => own.has(i.i)) ?? same[0]).i) ?? same.find((i) => i.k?.startsWith("tidal_"))?.k ?? same.find((i) => i.k)?.k;
    same.slice(1).forEach((i) => away.add(i.i));
    front.set(same[0].i, { ...same[0], k, ...(n > 0 && { s: `${n} ${n === 1 ? "Album" : "Albums"}` }), same: all, al: [...new Set(al.flat())] });
  }
  if (!front.size && !albums.size) return artists;
  return artists.filter((a) => !away.has(a.i)).map((a) => front.get(a.i) ?? (albums.has(a.i) ? { ...a, al: albums.get(a.i) } : a));
}

export const entries = (a: Item): Item[] => a.same ?? [a];
export const whoIs = (i: Item, own: Map<number, string>, verdicts: Verdicts, groups: Map<string, Item[]>): Who => {
  const k = likeness(i.t), n = (groups.get(k) ?? []).findIndex((x) => x.i === i.i);
  return { t: i.t, k: own.get(i.i), al: verdicts[k]?.who[n]?.al ?? [] };
};

// ---- Finding people by name ----

export type Names = { has(name: string): boolean; /** How a name that isn't the one in the list is shown. */ get?(name: string): string | undefined };
export type People = {
  /** By `plain` name: whether they're in the library, under any of their names. */
  names: Names;
  /** The one with this name. When several people have it, their album says which. */
  who(name: string, album?: string): Item | undefined;
  /** What to count someone under: the same for all their names, and different for two people with one name. */
  key(name: string, album?: string): string;
  keyOf(artist: Item): string;
};

const made = new WeakMap<Item[], People>();
export function peopleIn(artists: Item[]): People {
  const had = made.get(artists);
  if (had) return had;
  const by = new Map<string, Item[]>(), other = new Map<string, string>();
  for (const a of artists)
    for (const k of new Set(entries(a).map((x) => plain(x.t)))) {
      const l = by.get(k);
      if (l) l.push(a);
      else by.set(k, [a]);
    }
  for (const [k, l] of by) if (l.length === 1 && l[0].same && plain(l[0].t) !== k) other.set(k, l[0].t);
  const shared = new Set([...by.values()].flatMap((l) => (l.length > 1 ? l : []))), keyOf = (a: Item) => (shared.has(a) ? `${plain(a.t)}\u0001${a.i}` : plain(a.t));
  const people: People = {
    keyOf,
    key: (name, album) => ((a) => (a ? keyOf(a) : plain(name)))(people.who(name, album)),
    names: { has: (n) => by.has(n), get: (n) => other.get(n) },
    who(name, album) {
      const l = by.get(plain(name));
      if (!l || l.length < 2) return l?.[0];
      const exact = l.filter((a) => entries(a).some((x) => x.t.toLowerCase() === name.toLowerCase())), some = exact.length ? exact : l;
      const on = album ? some.filter((a) => a.al?.some((t) => tidy(t) === tidy(album))) : [];
      return on[0] ?? some.reduce((a, b) => (count(b) > count(a) ? b : a));
    },
  };
  made.set(artists, people);
  return people;
}

/** Someone in a line such as "A, B", or in the line as a whole when that's one name. */
export function inLine(p: People, line: string, album?: string): Item[] {
  const one = p.who(line.trim(), album);
  return one ? [one] : [...new Set(line.split(/, | \/ | & /).flatMap((n) => p.who(n.trim(), album) ?? []))];
}

/** How often, and when last, each artist was played. */
export function heardBy(history: Play[], artists: Item[]): Heard {
  const out = new Map<number, { n: number; last: number }>(), p = peopleIn(artists);
  for (const h of history)
    for (const a of inLine(p, h.a, h.al)) {
      const o = out.get(a.i);
      if (o) (o.n++, (o.last = Math.max(o.last, h.at)));
      else out.set(a.i, { n: 1, last: h.at });
    }
  return { of: (i) => out.get(i.i) };
}

/** Another list with artists in it, such as what a search found, with those who have several entries as one. */
export function once(items: Item[], artists: Item[]): Item[] {
  const known = new Map<string, Item>(), unsure = new Set<string>(), key = (i: Item) => `${i.t}\u0001${i.k ?? ""}`;
  for (const a of artists)
    if (a.same || a.al)
      for (const e of entries(a)) {
        // Two people with one name and no pictures can't be told apart here.
        if ((known.get(key(e)) ?? a) !== a) unsure.add(key(e));
        known.set(key(e), a);
      }
  if (!known.size) return items;
  const had = new Set<Item>();
  return items.flatMap((i) => {
    // An album named after the artist has the artist under it, not a number of albums.
    const a = i.h === "list" && !unsure.has(key(i)) && (!i.s || count(i) > 0) ? known.get(key(i)) : undefined;
    if (!a?.same) return [i];
    if (had.has(a)) return [];
    had.add(a);
    return [{ ...a, i: i.i, at: { h: "artists", path: [{ i: a.i, t: a.same[0].t, s: a.same[0].s }] } }];
  });
}

/** The albums of all entries on one page, each once. */
export function together(pages: { items: Item[] }[]): Item[] {
  const had = new Set<string>();
  return pages.flatMap((p) => p.items).filter((i) => {
    const k = `${tidy(song(i.t).t)}\u0001${tidy(i.s ?? "")}\u0001${i.k ?? ""}`;
    return !had.has(k) && !!had.add(k);
  }).map((i, n) => ({ ...i, i: n }));
}

/** Everybody named in a line such as "A/B (with C)". A name the library knows stays whole. */
export function named(line: string, known: Names): string[] {
  const l = line.split(/, | \/ /).map((x) => x.trim()).filter(Boolean), out: string[] = [];
  for (let i = 0; i < l.length; ) {
    let n = Math.min(4, l.length - i);
    while (n > 1 && !known.has(plain(l.slice(i, i + n).join(", ")))) n--;
    const one = l.slice(i, (i += n)).join(", ");
    if (known.has(plain(one))) out.push(one);
    else out.push(...one.split(/\/|\s[&x]\s|[()[\]]|\b(?:feat\.?|ft\.?|featuring|with)\s/i).map((x) => x.trim()).filter(Boolean));
  }
  return out;
}
/** What a title says about guests: "(with A)", "feat. B". */
const guests = (title: string) => /(?:[([]with|[([\s](?:feat|ft|featuring))\b\.?\s*([^)\]]*)/i.exec(title)?.[1] ?? "";

export type Theirs = { songs: Item[]; /** Where Roon only names them among the credits: they can be a writer or producer, and it doesn't say. */ also: Item[] };
/** The songs everybody in the library is on, by the artist's number in the list. All at once, so that
 *  counting them for the whole list takes no longer than for one. `by` has who TIDAL says is on each,
 *  by the song's number: that settles it. For the rest there's only Roon's line to go by. */
export function songsOf(tracks: Item[], p: People, albumOf: (i: Item) => Item | undefined, by: string[][] = []): Map<number, Theirs> {
  const out = new Map<number, Theirs>();
  const put = (a: Item, i: Item, to: keyof Theirs) => {
    let o = out.get(a.i);
    if (!o) out.set(a.i, (o = { songs: [], also: [] }));
    o[to].push(i);
  };
  for (const i of tracks) {
    const t = song(i.t).t, album = albumOf(i), lead = album?.s ?? "", who = (l: string[]) => new Set(l.flatMap((n) => p.who(n, album?.t) ?? []));
    const line = named(i.s ?? "", p.names), stars = by[i.i] ?? [];
    const guest = who([...stars, ...named(guests(t), p.names)]), owns = who(named(lead, p.names));
    // Whose album it is says who's playing. Without that, or on a compilation, the line has to do,
    // unless it's known who of them is on it.
    const sure = stars.some((n) => line.some((x) => plain(x) === plain(n))), open = line.length === 1 || (!sure && (!lead || various(lead))), remix = (plain(t).match(/[([][^)\]]*[)\]]/g) ?? []).join();
    for (const a of guest) put(a, i, "songs");
    for (const a of i.s ? who(line) : owns)
      if (!guest.has(a)) put(a, i, !i.s || open || owns.has(a) || (remix && entries(a).some((x) => remix.includes(plain(x.t)))) ? "songs" : "also");
  }
  return out;
}

/** What's under an artist's name: "12 albums, 31 songs". Without a number of songs while those are being read. */
export function told(a: Item, songs?: number): string | undefined {
  const n = count(a), say = (x: number, of: string) => `${x.toLocaleString()} ${of}${x === 1 ? "" : "s"}`;
  return [n && say(n, "album"), songs && say(songs, "song")].filter(Boolean).join(", ") || a.s;
}

/** By an artist's picture, the covers of what they made: their own albums before shared ones, then
 *  whatever else was played by them. */
export function coversBy(artists: Item[], albums: Item[], history: Play[]): Map<string, string[]> {
  const p = peopleIn(artists), own = new Map<string, Set<string>>(), shared = new Map<string, Set<string>>(), played = new Map<string, Set<string>>();
  const put = (m: Map<string, Set<string>>, who: Item, k: string) => {
    if (!who.k || who.k === k) return;
    const l = m.get(who.k);
    if (l) l.add(k);
    else m.set(who.k, new Set([k]));
  };
  for (const a of albums) {
    const l = a.k && a.s ? inLine(p, a.s, a.t) : [];
    for (const x of l) put(l.length > 1 ? shared : own, x, a.k!);
  }
  for (let n = history.length - 1; n >= 0; n--) if (history[n].k) for (const x of inLine(p, history[n].a, history[n].al)) put(played, x, history[n].k!);
  const out = new Map<string, string[]>();
  for (const k of new Set([...own.keys(), ...shared.keys(), ...played.keys()])) out.set(k, [...new Set([own, shared, played].flatMap((m) => [...(m.get(k) ?? [])]))].slice(0, 5));
  return out;
}
