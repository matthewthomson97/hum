// What Discover, Dig and Stats work out from the library and the history, kept apart from the
// screens so it can be tested.
import { plain, scatter } from "./logic";
import type { Item, Near, Play, Release } from "./types";

const DAY = 86400;
/** Changes at midnight, so what's suggested holds still for the day. */
export const today = (d = new Date()) => d.getFullYear() * 1000 + Math.floor((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(d.getFullYear(), 0, 0).getTime()) / 864e5);

/** Days since 1970. */
export const day = () => Math.floor(Date.now() / 1000 / DAY);
/** Notes what was put forward today, and forgets what was longer than `keep` days ago. */
export function remember(was: Record<string, number>, key: string, keep = 45): Record<string, number> {
  return { ...Object.fromEntries(Object.entries(was).filter(([, d]) => d > day() - keep)), [key]: was[key] ?? day() };
}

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

/** The latest additions first, by a date for each album in the list's own order; 0 is unknown. */
export const latest = (albums: Item[], when: number[] = []): Item[] => albums.filter((a) => when[a.i]).sort((a, b) => when[b.i] - when[a.i]);

/** Albums played before, but not for a while: the most played first. */
export function forgotten(albums: Item[], history: Play[], now: number, days = 60): Item[] {
  const find = finder(albums), m = new Map<Item, { n: number; last: number }>();
  for (const p of history) {
    const a = find(p);
    if (a) m.set(a, { n: (m.get(a)?.n ?? 0) + 1, last: Math.max(m.get(a)?.last ?? 0, p.at) });
  }
  return [...m].filter(([, x]) => x.last < now - days * DAY).sort((a, b) => b[1].n - a[1].n || a[1].last - b[1].last).map(([a]) => a);
}

/** What tends to be played around this time of day, on days like this one if there's enough of
 *  that. Empty until there's something to go on. */
export function rightNow(albums: Item[], history: Play[], now: Date, enough = 15): Item[] {
  const find = finder(albums), end = (d: Date) => d.getDay() % 6 === 0;
  const near = history.filter((p) => {
    const h = Math.abs(new Date(p.at * 1000).getHours() - now.getHours());
    return Math.min(h, 24 - h) <= 1;
  });
  const alike = near.filter((p) => end(new Date(p.at * 1000)) === end(now)), l = alike.length >= enough ? alike : near;
  if (l.length < enough) return [];
  // By how much of an album's playing happens now, so what's played all day long doesn't win.
  const all = new Map<Item, number>(), here = new Map<Item, number>();
  const add = (m: Map<Item, number>, p: Play) => {
    const a = find(p);
    if (a) m.set(a, (m.get(a) ?? 0) + 1);
  };
  history.forEach((p) => add(all, p));
  l.forEach((p) => add(here, p));
  const by = (a: Item) => (here.get(a)! * here.get(a)!) / all.get(a)!;
  return [...here.keys()].sort((a, b) => by(b) - by(a));
}

export type Offer = { album: Item; why: string };
/** Albums to put forward one at a time, taking turns between the reasons for them. `seen` is when
 *  each came into the library, as far as that's known. */
export function offers(albums: Item[], history: Play[], now: Date, seen: number[] = [], more: { first?: Offer[][]; /** Put forward lately. */ held?: Set<number> } = {}, most = 8): Offer[] {
  const find = finder(albums), last = new Map<number, number>(), seed = today(now), secs = now.getTime() / 1000;
  for (const p of history) {
    const a = find(p);
    if (a) last.set(a.i, Math.max(last.get(a.i) ?? 0, p.at));
  }
  const month = (at: number) => {
    const d = new Date(at * 1000);
    return d.toLocaleDateString(undefined, { month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  };
  const all: Offer[][] = [
    ...(more.first ?? []),
    rightNow(albums, history, now).map((album) => ({ album, why: "You tend to play this around now." })),
    forgotten(albums, history, secs).map((album) => ({ album, why: `You haven’t played this since ${month(last.get(album.i)!)}.` })),
    latest(albums, seen).filter((a) => seen[a.i] > secs - 60 * DAY && !last.has(a.i)).map((album) => ({ album, why: "New in your library, and not played yet." })),
    mixed(albums.filter((a) => !last.has(a.i)), seed).map((album) => ({ album, why: "hum hasn’t heard you play this one yet." })),
    mixed(onlyOnes(albums), seed + 1).map((album) => ({ album, why: `The only album you have by ${album.s}.` })),
  ];
  const out: Offer[] = [], has = new Set<number>();
  const fresh = all.map((l) => l.filter((o) => !more.held?.has(o.album.i)));
  for (let i = 0; i < most; i++) for (const l of fresh) if (l[i] && !has.has(l[i].album.i)) (has.add(l[i].album.i), out.push(l[i]));
  // With everything played or put forward lately there's no reason to give, but still something to play.
  return out.length ? out : mixed(albums, seed).slice(0, most).map((album) => ({ album, why: "Picked at random." }));
}

/** "on Sunday", for when something was last played. */
export function lastOn(at: number, now = new Date()): string {
  const d = new Date(at * 1000), n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  if (n < 2) return n < 1 ? "today" : "yesterday";
  return `on ${d.toLocaleDateString(undefined, n < 7 ? { weekday: "long" } : { day: "numeric", month: "long", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" })}`;
}

export type Begun = { album: Item; heard: Set<string>; at: number };
/** Albums with at least two songs heard, the latest first. Whether that's all of them takes
 *  looking at the album. */
export function begun(albums: Item[], history: Play[]): Begun[] {
  const find = finder(albums), m = new Map<Item, Begun>();
  for (const p of history) {
    const a = find(p);
    if (!a) continue;
    const o = m.get(a) ?? { album: a, heard: new Set<string>(), at: 0 };
    o.heard.add(plain(p.t));
    o.at = Math.max(o.at, p.at);
    m.set(a, o);
  }
  return [...m.values()].filter((o) => o.heard.size > 1).sort((a, b) => b.at - a.at);
}

/** Who shares an album with whom, going by the names on the albums. */
export function together(albums: Item[], artists: Item[]): Map<string, { name: string; with: Map<string, Item[]> }> {
  const known = new Set(artists.map((a) => plain(a.t))), out = new Map<string, { name: string; with: Map<string, Item[]> }>();
  for (const a of albums) {
    const l = [...new Set(credits(a.s ?? "", known))];
    if (l.length < 2 || l.length > 8) continue;
    for (const x of l)
      for (const y of l) {
        if (x === y) continue;
        const o = out.get(plain(x)) ?? { name: x, with: new Map<string, Item[]>() };
        o.with.set(y, [...(o.with.get(y) ?? []), a]);
        out.set(plain(x), o);
      }
  }
  return out;
}

/** Albums in the most of the same genres as those given; smaller genres say more than large ones. */
export function alike(from: string[], of: Map<number, string[]>, size: Map<string, number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const [i, l] of of) {
    const w = l.reduce((a, g) => a + (from.includes(g) ? 1 / Math.sqrt(size.get(g) ?? 1) : 0), 0);
    if (w > 0) out.set(i, w);
  }
  return out;
}

/** Genres there's a fair amount of, by how little of it was played. The order among equals changes daily. */
export function rare(of: Map<number, string[]>, played: Set<number>, seed: number, least = 6): string[] {
  const m = new Map<string, { n: number; p: number }>();
  for (const [i, l] of of) for (const g of l) m.set(g, { n: (m.get(g)?.n ?? 0) + 1, p: (m.get(g)?.p ?? 0) + (played.has(i) ? 1 : 0) });
  return [...m].filter(([, x]) => x.n >= least).map(([g, x], i) => ({ g, by: x.p / x.n, d: scatter(i, seed) })).sort((a, b) => a.by - b.by || a.d - b.d).map((x) => x.g);
}

/** Albums by someone there's only that one album of. */
export function onlyOnes(albums: Item[]): Item[] {
  const n = new Map<string, number>();
  const who = (a: Item) => plain(a.s ?? "");
  for (const a of albums) n.set(who(a), (n.get(who(a)) ?? 0) + 1);
  return albums.filter((a) => who(a) && who(a) !== "various artists" && n.get(who(a)) === 1);
}

// ---- Genres ----

/** Genres added together, and ones left out. `all` asks for albums in every added one. */
export type Mix = { add: string[]; not: string[]; all: boolean };
export const PLAIN: Mix = { add: [], not: [], all: false };
export const mixing = (m: Mix) => m.add.length + m.not.length > 0;
/** The larger genre each one is part of. */
export type Up = Map<string, string>;

function inside(g: string, big: string, up: Up): boolean {
  for (let x = up.get(g), n = 0; x && n < 9; x = up.get(x), n++) if (x === big) return true;
  return false;
}
/** Adding Fusion to Jazz means the fusion part of it, not all of jazz. */
export const wanted = (m: Mix, up: Up) => m.add.filter((g) => !m.add.some((x) => inside(x, g, up)));

export function fits(m: Mix, up: Up): (genres: string[]) => boolean {
  const add = wanted(m, up);
  return (l) => !m.not.some((g) => l.includes(g)) && (!add.length || (m.all ? add.every((g) => l.includes(g)) : add.some((g) => l.includes(g))));
}

/** How many albums each genre could still bring: for one not chosen, those there'd be of it. */
export function counts(m: Mix, up: Up, albums: string[][]): Map<string, number> {
  const out = new Map<string, number>(), ok = fits(m.all ? m : { ...m, add: [] }, up);
  for (const l of albums) if (ok(l)) for (const g of l) out.set(g, (out.get(g) ?? 0) + 1);
  // One left out shows what it takes away.
  for (const g of m.not) out.set(g, albums.filter((l) => l.includes(g)).length);
  return out;
}

/** Round and round: in, out, neither. */
export function turn(m: Mix, g: string): Mix {
  if (m.add.includes(g)) return { ...m, add: m.add.filter((x) => x !== g), not: [...m.not, g] };
  if (m.not.includes(g)) return { ...m, not: m.not.filter((x) => x !== g) };
  return { ...m, add: [...m.add, g] };
}

export function mixName(m: Mix, up: Up): string {
  const line = (l: string[], and: string) => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} ${and} ${l[l.length - 1]}`);
  return (line(wanted(m, up), m.all ? "and" : "or") || "Everything") + (m.not.length ? ` without ${line(m.not, "or")}` : "");
}

export type Bubble = { name: string; n: number; x: number; y: number; r: number; font: number };
const FONT = 12, WIDE = 0.54, HALVE = 11;
/** Words that would make a small bubble large get a place to break. */
export const breakable = (s: string) => s.replace(/[^\s/-]+/g, (x) => (x.length < HALVE ? x : `${x.slice(0, Math.ceil(x.length / 2))}\u00ad${x.slice(Math.ceil(x.length / 2))}`));
/** Circles sized by how much is in each, packed around the middle of a box, the largest first.
 *  When they can't all be readable, the smallest are left out. */
export function pack(genres: { name: string; n: number }[], w: number, h: number): Bubble[] {
  const l = [...genres].sort((a, b) => b.n - a.n), gap = 5;
  if (!l.length || w < 80 || h < 80) return [];
  const word = (s: string) => Math.max(...s.split(/[\s/-]+/).map((x) => (x.length < HALVE ? x.length : Math.ceil(x.length / 2) + 1)));
  const least = l.map((g) => Math.max(27, (word(g.name) * FONT * WIDE) / 2 + 4));
  // Fewer, bigger bubbles read better than a cloud of specks.
  let many = Math.min(l.length, 36);
  const room = (n: number) => least.slice(0, n).reduce((a, r) => a + Math.PI * (r + gap / 2) ** 2, 0);
  while (many > 1 && room(many) > w * h * 0.55) many--;
  let size = Math.sqrt((w * h * 0.8) / Math.PI / l.slice(0, many).reduce((a, g) => a + g.n, 0));
  for (let go = 0; go < 80; go++) {
    const out: Bubble[] = [];
    for (let i = 0; i < many; i++) {
      const r = Math.min(h * 0.36, Math.max(least[i], size * Math.sqrt(l[i].n))), at = place(out, r + gap / 2, w / h, gap / 2);
      out.push({ name: l[i].name, n: l[i].n, ...at, r, font: Math.max(FONT, Math.min(24, r * 0.3, (2 * r - 14) / (word(l[i].name) * WIDE))) });
    }
    const [x0, x1, y0, y1] = [Math.min(...out.map((b) => b.x - b.r)), Math.max(...out.map((b) => b.x + b.r)), Math.min(...out.map((b) => b.y - b.r)), Math.max(...out.map((b) => b.y + b.r))];
    if (x1 - x0 <= w && y1 - y0 <= h) return out.map((b) => ({ ...b, x: b.x - (x0 + x1) / 2 + w / 2, y: b.y - (y0 + y1) / 2 + h / 2 }));
    size *= 0.94;
    if (go % 8 === 7 && many > 1) many--;
  }
  return [];
}
/** The spot nearest the middle that touches two others and overlaps none. */
function place(out: Bubble[], r: number, wide: number, pad: number): { x: number; y: number } {
  if (!out.length) return { x: 0, y: 0 };
  let best = { x: 0, y: 0 }, far = Infinity;
  const test = (x: number, y: number) => {
    const d = (x / wide) ** 2 + y * y;
    if (d < far && out.every((b) => Math.hypot(b.x - x, b.y - y) >= b.r + pad + r - 0.01)) (far = d), (best = { x, y });
  };
  for (let i = 0; i < out.length; i++) {
    const a = out[i], ra = a.r + pad + r;
    for (let k = 0; k < 12; k++) test(a.x + ra * Math.cos((k * Math.PI) / 6), a.y + ra * Math.sin((k * Math.PI) / 6));
    for (let j = 0; j < i; j++) {
      const b = out[j], rb = b.r + pad + r, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > ra + rb) continue;
      const m = (d * d + ra * ra - rb * rb) / (2 * d), hh = Math.sqrt(Math.max(0, ra * ra - m * m));
      for (const s of [1, -1]) test(a.x + (m * dx - s * hh * dy) / d, a.y + (m * dy + s * hh * dx) / d);
    }
  }
  return best;
}

// ---- New music ----

/** The people in a line of artists. A name the library has, like "Earth, Wind & Fire", stays whole. */
export function credits(line: string, known: Set<string>): string[] {
  return known.has(plain(line)) ? [line] : line.split(/, | \/ /).map((x) => x.trim()).filter((x) => x && plain(x) !== "various artists");
}

export type Taste = Map<string, { name: string; w: number }>;
/** How much each artist is liked, from 0 to 1. A play counts for less the longer ago it was and
 *  the less of it was heard; each chosen playlist counts as much as all the listening does. */
export function taste(history: Play[], playlists: Item[][], artists: Item[], now: number): Taste {
  const known = new Set(artists.map((a) => plain(a.t))), out: Taste = new Map();
  const add = (l: { a: string; w: number }[]) => {
    const one: Taste = new Map();
    for (const { a, w } of l)
      for (const name of credits(a, known)) {
        const o = one.get(plain(name));
        if (o) o.w += w;
        else one.set(plain(name), { name, w });
      }
    // Rooted, so that one album on repeat doesn't drown out the rest.
    const most = Math.sqrt(Math.max(0, ...[...one.values()].map((o) => o.w)));
    for (const [k, o] of one) out.set(k, { name: o.name, w: (out.get(k)?.w ?? 0) + Math.sqrt(o.w) / most });
  };
  add(history.map((p) => ({ a: p.a, w: Math.min(1, (p.s ?? 180) / 180) * 0.5 ** ((now - p.at) / (90 * DAY)) })).filter((x) => x.w > 0));
  for (const l of playlists) add(l.flatMap((t) => (t.s ? [{ a: t.s, w: 1 }] : [])));
  const top = Math.max(0, ...[...out.values()].map((o) => o.w));
  for (const o of out.values()) o.w /= top;
  return out;
}

/** Who to ask about: mostly the favourites, and some of the others, which change daily. `spare`
 *  fills it up while there's little to go on. */
export function seeds(t: Taste, spare: Item[], n: number, seed: number): string[] {
  const l = [...t.values()].sort((a, b) => b.w - a.w), sure = Math.ceil(n * 0.6), dice = (s: string) => scatter([...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7), seed);
  const rest = l.slice(sure).map((o) => ({ o, by: dice(o.name) / (o.w + 0.05) })).sort((a, b) => a.by - b.by).map((x) => x.o);
  const out = [...l.slice(0, sure), ...rest].slice(0, n).map((o) => o.name), has = new Set(out.map(plain));
  for (const a of mixed(spare, seed)) {
    if (out.length >= n) break;
    if (!has.has(plain(a.t)) && plain(a.t) !== "various artists") out.push(a.t);
  }
  return out;
}

type Who<T> = { albums: Item[]; spare: T[] };
/** One song at a time from everybody in turn. `of` gives the songs of an album that count. */
export function dealer<T>(who: Who<T>[], of: (a: Item) => Promise<T[]>) {
  let at = 0;
  return async (): Promise<T | "none" | undefined> => {
    if (!who.length) return;
    at %= who.length;
    const w = who[at], a = w.albums.shift();
    if (a) w.spare.push(...(await of(a)).slice(0, 4).reverse());
    const s = w.spare.pop();
    if (s || w.albums.length) at++;
    else who.splice(at, 1);
    return s ?? "none";
  };
}

/** How many side by side make `n` tiles fill the height without having to scroll, or as many as
 *  the library has when that would make them smaller than there. */
export function fitting(w: number, room: number, n: number, under: number, min: number, gap = 8, most = 330): number {
  const usual = Math.max(2, Math.floor((w + gap) / (min + gap)));
  for (let cols = 2; n && cols < usual; cols++) {
    const cw = (w - gap * (cols - 1)) / cols;
    if (cw <= most && Math.ceil(n / cols) * (cw + under) <= room) return cols;
  }
  return usual;
}
export type Idea = { id: string; name: string; score: number; because: string[] };
/** Puts what was said about each artist together. Someone close to several of them, or to a
 *  favourite, comes first. */
export function ideas(near: Map<string, Near[]>, t: Taste, mine: Item[], hidden: string[]): Idea[] {
  const not = new Set([...mine.map((a) => plain(a.t)), ...t.keys(), ...hidden.map(plain)]), out = new Map<string, Idea & { from: [string, number][] }>();
  for (const [from, l] of near)
    for (const x of l) {
      const k = plain(x.name), w = x.score * (0.25 + (t.get(plain(from))?.w ?? 0));
      if (not.has(k)) continue;
      const o = out.get(x.id) ?? { id: x.id, name: x.name, score: 0, because: [], from: [] };
      o.score += w;
      o.from.push([from, w]);
      out.set(x.id, o);
    }
  return [...out.values()].map(({ from, ...o }) => ({ ...o, because: from.sort((a, b) => b[1] - a[1]).map(([f]) => f) })).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
}

export type Suited = Release & { like?: string; /** Whose it is, where it's by someone like an artist of yours. */ id?: string };
/** New releases, the likeliest to please first: by the artists you like, then ones like them. */
export function suited(l: Release[], t: Taste, near: Idea[], mine: Item[], hidden: string[]): Suited[] {
  const like = new Map(near.map((i) => [i.id, i])), top = near[0]?.score || 1, own = new Set(mine.map((a) => plain(a.t))), not = new Set(hidden.map(plain));
  // By who it is, not by the name: others can have the same one.
  const close = (r: Release) => r.by.flatMap((x) => like.get(x) ?? []).find((i) => plain(i.name) === plain(r.a));
  const score = (r: Release) => {
    const k = plain(r.a);
    if (not.has(k)) return 0;
    return t.has(k) ? 1 + t.get(k)!.w : own.has(k) ? 0.1 : close(r) ? close(r)!.score / top : 0;
  };
  return l.map((r) => ({ r, w: score(r) })).filter((x) => x.w > 0).sort((a, b) => b.w - a.w || b.r.on.localeCompare(a.r.on)).map(({ r }) => {
    const i = t.has(plain(r.a)) || own.has(plain(r.a)) ? undefined : close(r);
    return i ? { ...r, like: i.because[0], id: i.id } : r;
  });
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
