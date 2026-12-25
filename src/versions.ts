// Roon lists every version of an album by itself: explicit and clean, or two editions from TIDAL.
// Those with the same name, artist and songs are shown as one, with every song any of them has.
import { isPlayAll, plain, song } from "./logic";
import type { Item, Page, Ref } from "./types";

/** What was found out about the albums that share a name and artist, in Roon's order. */
export type Verdict = {
  /** Their covers, to notice when it's about other albums. */
  k: string;
  /** Which ones belong together, by number. */
  of: number[];
  /** How many songs each has. */
  n: number[];
  /** Those with nothing the ones that stay don't have, by number. */
  spare: number[];
};
export type Verdicts = Record<string, Verdict>;

const tidy = (s = "") => plain(s).replace(/\s+/g, " ").trim();
export const nameOf = (i: { t: string; s?: string }) => `${tidy(i.t)}\u0001${tidy(i.s)}`;
const covers = (l: Item[]) => l.map((i) => i.k ?? "").join("|");

/** Albums that share their name and artist with another one. */
export function doubles(albums: Item[]): Map<string, Item[]> {
  const by = new Map<string, Item[]>();
  for (const a of albums) {
    const k = nameOf(a), l = by.get(k);
    if (l) l.push(a);
    else by.set(k, [a]);
  }
  for (const [k, l] of by) if (l.length < 2) by.delete(k);
  return by;
}

export const songsIn = (items: Item[]) => items.filter(isSong);
/** A song's number on the album, where Roon says it, and its name without "(feat. …)" and the like. */
export type Song = { n: string; t: string };
const isSong = (i: Item) => i.h === "action_list" && !isPlayAll(i);
export const songsOf = (items: Item[]): Song[] =>
  items.filter(isSong).map((i) => {
    const { n = "", t } = song(i.t);
    return { n, t: tidy(t.replace(/[([].*?[)\]]/g, "")) };
  });

/** Two albums called the same can be different ones, like those named after the band. */
function alike(a: Song[], b: Song[]) {
  const [few, many] = a.length <= b.length ? [a, b] : [b, a], names = new Set(many.map((x) => x.t));
  if (!few.length) return false;
  const shared = few.filter((x) => names.has(x.t)).length;
  if (shared) return shared / few.length >= 0.6;
  // One album in two parts, as when its songs were added one at a time: no number is in both.
  const numbers = new Set(many.map((x) => x.n));
  return few.every((x) => x.n && !numbers.has(x.n)) && !numbers.has("");
}

/** A song's name without its number, guests and "[Explicit]". */
export const bare = (name: string) => tidy(song(name).t.replace(/[([](?:feat|ft|featuring|with|explicit|clean)\b[^)\]]*[)\]]/gi, "").replace(/\s(?:feat|ft)\. .*$/i, ""));

/** The same without what only says which copy it's on. A remix or a live take stays another song. */
export const loosely = (name: string) => {
  const t = bare(name).replace(/\s*[([][^)\]]*\b(?:album version|original version|remaster(?:ed)?|mono|stereo|bonus track)\b[^)\]]*[)\]]/g, "").replace(/\s+-\s+[^-]*\b(?:album version|original version|remaster(?:ed)?|mono|stereo|bonus track)\b[^-]*$/, "").trim();
  return t || bare(name);
};

const people = (s = "") => tidy(s).split(/, | \/ /).filter(Boolean);
/** Whether a song in a list is the one that's playing, `l` being Roon's three lines for that. Its name
 *  alone doesn't say so: a live take on another album is another song. What isn't known doesn't count against it. */
export function isSame(l: { line1: string; line2?: string; line3?: string }, w: { t: string; a?: string; al?: string }, cover: boolean): boolean {
  if (bare(w.t) !== bare(l.line1)) return false;
  const a = people(w.a), b = people(l.line2);
  if (a.length && b.length && !a.some((x) => b.includes(x))) return false;
  const album = (s: string) => bare(s.replace(/\s*[([][^)\]]*\b(?:deluxe|edition|remaster(?:ed)?|expanded|version|anniversary)\b[^)\]]*[)\]]/gi, ""));
  return cover || !w.al || !l.line3 || album(w.al) === album(l.line3);
}

/** Whether songs are missing in between, going by the numbers Roon gives them. */
export function gappy(songs: string[]): boolean {
  const tops = new Map<string, number>();
  for (const s of songs) {
    const [, disc = "1", n] = /^(?:(\d+)-)?(\d+)$/.exec(song(s).n ?? "") ?? [];
    if (n) tops.set(disc, Math.max(tops.get(disc) ?? 0, Number(n)));
  }
  return [...tops.values()].reduce((a, b) => a + b, 0) > songs.length || (tops.size > 0 && Math.max(...[...tops.keys()].map(Number)) > tops.size);
}

/** What the songs found of an album are. Few of them doesn't make it a single: that's named after its
 *  song, and has no gap where the others would be. */
export function kindOf(songs: string[], n: { t: string; al: string }): "album" | "single" | "songs" {
  if (songs.length > 3) return "album";
  const top = Math.max(0, ...songs.map((t) => Number(/(\d+)$/.exec(song(t).n ?? "")?.[1] ?? 0)));
  const name = (s: string) => bare(s.replace(/ - (single|ep)$/i, "")).replace(/\s*[([].*?[)\]]/g, "").trim() || bare(s);
  return top <= songs.length && (name(n.al) === name(n.t) || songs.some((t) => name(t) === name(n.al))) ? "single" : "songs";
}

/** Tells songs apart within an album: only a guest's name and "[Explicit]" don't matter, as a remix
 *  or a live take is another song. The second song of the same name on one copy is another one too. */
export function keysOf(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const k = bare(name), n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return `${k}\u0001${n}`;
  });
}

export function judge(l: Item[], pages: Item[][]): Verdict {
  const songs = pages.map(songsOf), keys = pages.map((p) => keysOf(p.filter(isSong).map((i) => i.t))), of: number[] = [], spare: number[] = [];
  songs.forEach((s, i) => {
    const with_ = songs.findIndex((o, j) => j < i && alike(o, s));
    of.push(with_ < 0 ? i : of[with_]);
  });
  for (const part of new Set(of)) {
    // The shortest go first, and of equals the later one, so the longest always stays.
    const stay = new Set(l.map((_, i) => i).filter((i) => of[i] === part));
    for (const i of [...stay].sort((a, b) => keys[a].length - keys[b].length || b - a)) {
      const rest = new Set([...stay].filter((x) => x !== i).flatMap((x) => keys[x]));
      if (keys[i].every((k) => rest.has(k)) && rest.size) stay.delete(i), spare.push(i);
    }
  }
  return { k: covers(l), of, n: keys.map((k) => k.length), spare };
}
export const holds = (v: Verdict | undefined, l: Item[]): v is Verdict => !!v?.spare && v.k === covers(l) && v.of.length === l.length;

/** The albums with each version but the longest tucked away behind that one. */
export function fold(albums: Item[], verdicts: Verdicts): Item[] {
  const away = new Set<number>(), front = new Map<number, Item>();
  for (const [name, l] of doubles(albums)) {
    const v = verdicts[name];
    if (!holds(v, l)) continue;
    for (const part of new Set(v.of)) {
      const mine = l.map((_, i) => i).filter((i) => v.of[i] === part);
      if (mine.length < 2) continue;
      const first = mine.reduce((a, b) => (v.n[b] > v.n[a] ? b : a));
      mine.forEach((i) => i !== first && away.add(l[i].i));
      front.set(l[first].i, { ...l[first], v: mine.map((i) => ({ ...l[i], n: v.n[i], spare: v.spare.includes(i) })) });
    }
  }
  return front.size ? albums.filter((a) => !away.has(a.i)).map((a) => front.get(a.i) ?? a) : albums;
}

/** Another list of albums, such as an artist's, with the versions known from the library as one. */
/** Whether the album in front has every song the others have. */
export const complete = (a: Item) => !a.v || a.v.every((c) => c.spare || c.i === a.i);

/** The songs of the library, with those that are only there again because their album is, once. */
export function oncePerAlbum(tracks: Item[], albums: Item[]): Item[] {
  const of = new Map<string, number>();
  for (const a of albums) for (const c of a.v ?? []) if (c.k) of.set(c.k, a.i);
  if (!of.size) return tracks;
  const had = new Set<string>();
  return tracks.filter((i) => {
    const a = i.k ? of.get(i.k) : undefined, k = `${a}\u0001${bare(i.t)}\u0001${tidy(i.s)}`;
    return a === undefined || (!had.has(k) && !!had.add(k));
  });
}

/** Every song of these copies of an album once, in album order. The first page is the one in front.
 *  Each song remembers which copy it's from. */
export function combine(pages: Page[]): Page {
  const had = new Set<string>(), all: { i: Item; at: [number, number]; from: number }[] = [];
  pages.forEach((p, from) => {
    const songs = p.items.filter(isSong), keys = keysOf(songs.map((i) => i.t));
    songs.forEach((i, x) => {
      if (had.has(keys[x])) return;
      const [disc, n] = /^(?:(\d+)-)?(\d+)$/.exec(song(i.t).n ?? "")?.slice(1) ?? [];
      const ref: Ref = { ...p.ref, path: [...p.ref.path, { i: i.i, t: i.t, s: i.s }] };
      all.push({ i: { ...i, at: ref }, at: [Number(disc ?? 1), Number(n ?? x + 1)], from });
    });
    keys.forEach((k) => had.add(k));
  });
  all.sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1] || a.from - b.from);
  // Two different songs can both be number 7, on a longer edition: then they're counted anew.
  const twice = new Set(all.map((x) => x.at.join("-"))).size < all.length;
  const items = all.map(({ i }, n) => ({ ...i, i: n, ...(twice && { t: `${n + 1}. ${song(i.t).t}` }) }));
  return { ...pages[0], items, total: items.length };
}

/** Another list of albums, such as an artist's, with those the library has several times as one. */
export function once(items: Item[], library: Item[]): Item[] {
  const known = new Map<string, Item>();
  for (const a of library) for (const v of a.v ?? []) known.set(`${nameOf(v)}\u0001${v.k ?? ""}`, a);
  if (!known.size) return items;
  const had = new Set<Item>();
  return items.flatMap((i) => {
    const a = i.h === "list" ? known.get(`${nameOf(i)}\u0001${i.k ?? ""}`) : undefined;
    if (!a) return [i];
    if (had.has(a)) return [];
    had.add(a);
    return [{ ...a, i: i.i, at: { h: "albums", path: [{ i: a.i, t: a.t, s: a.s }] } }];
  });
}
