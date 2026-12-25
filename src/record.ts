// The record a song is on: every track of its album, whether or not it's in the library, found
// through Roon itself. Nothing waits for this; the record is drawn plain until it's known.
import { useEffect, useState } from "react";
import { call } from "./api";
import { finder } from "./finding";
import { plain, song } from "./logic";
import { get, go, note, openAlbumPage, playFrom, play, say, set, use } from "./store";
import { playable, playSong, under } from "./things";
import type { Found, Item, Page, Ref, Route } from "./types";
import { bare, combine, gappy, kindOf, loosely, songsIn } from "./versions";

export type Line = { t: string; a: string; al: string };
export type Rec = {
  title: string;
  artist: string;
  /** Each with its own address in Roon. */
  tracks: Item[];
  /** What adds the whole of it. */
  whole: Ref[];
  /** An album, a single, or just some songs of an album that couldn't be found. */
  kind?: "album" | "single" | "songs";
  /** The page of the album as it came out. */
  full?: Extract<Route, { at: "page" }>;
  /** Which of them are in the library, if any are. */
  have?: boolean[];
  /** What it can be cut down to: the songs of it that were added, or the single that's playing. */
  less?: Rec & { of: "mine" | "single" };
  /** Songs of it are missing, and Roon didn't give them. */
  short?: boolean;
  /** For a single that isn't on one: other songs by the same people. */
  more?: Item[];
};
/** A single has no more tracks than this. */
export const SINGLE = 3;

export const people = (s = "") => s.split(/, | \/ | & /).map((x) => plain(x.trim())).filter(Boolean);
const by = (a: string | undefined, b: string) => people(a).some((x) => people(b).includes(x));
/** Where a song is among these. The same song can be called something else on another copy, such as
 *  "(Album Version)", but that only counts when none has the very name. */
export function placeOf(tracks: Item[], t: string) {
  const at = tracks.findIndex((i) => bare(i.t) === bare(t));
  return at < 0 ? tracks.findIndex((i) => loosely(i.t) === loosely(t)) : at;
}

const group = (f: Found, name: string) => {
  const g = f.groups.find((x) => x.title === name);
  return (g?.items ?? []).map((i) => ({ ...i, at: under({ h: "search", input: f.q, path: [g!.step] }, i) }));
};
const search = (q: string, each: number) => call<Found>("search", { q, each });
const peek = (ref: Ref) => call<Page>("peek", { ref });

/** One record out of the copies there are of it. The first ones' songs are used where both have them. */
export function press(pages: Page[]): Rec {
  const p = combine(pages), used = pages.filter((x) => p.items.some((i) => i.at!.path.length === x.ref.path.length + 1 && JSON.stringify(i.at!.path.slice(0, -1)) === JSON.stringify(x.ref.path)));
  return { title: p.title, artist: p.subtitle ?? "", tracks: p.items, whole: used.length === 1 ? [used[0].ref] : p.items.map((i) => i.at!) };
}

/** "Chapter II (Deluxe Edition)" and "Chapter II" are the same album. */
const cut = (t: string) => t.replace(/\s*[([].*?[)\]]/g, "").replace(/\s*[-–:]?\s+(super )?(deluxe|expanded|special|anniversary)( edition| version)?$/i, "").trim() || t;
const simple = (t: string) => plain(cut(t)).trim();
/** The page of an album. Roon can put one in between with the versions there are of it, such as the
 *  songs in the library and the album as it came out: then the one with the most songs counts. */
async function longest(at: Ref, t: string): Promise<Page | undefined> {
  const p = await peek(at).catch(() => undefined);
  if (!p) return;
  const all = songsIn(p.items).length ? [p] : (await Promise.all(p.items.filter((i) => i.h === "list" && simple(i.t) === simple(p.title)).slice(0, 4).map((i) => peek(under(p.ref, i)).catch(() => undefined)))).filter((x) => !!x);
  return all.filter((x) => placeOf(songsIn(x.items), t) >= 0).sort((a, b) => songsIn(b.items).length - songsIn(a.items).length)[0];
}
/** The album as it came out, from everything Roon can find. `added` is what the library has of it. */
async function complete(n: Line, added?: Page): Promise<Page | undefined> {
  const seen = new Set<string>(), mine = songsIn(added?.items ?? []), who = [...new Set([...people(added?.subtitle ?? ""), ...people(n.a).slice(0, 1)])];
  // Without names, for "Copy details": how many songs each page had, and what went wrong.
  const had: number[] = [];
  let best: Page | undefined, exact = false, failed = 0, asked = 0;
  const size = (p?: Page) => songsIn(p?.items ?? []).length;
  /** Whether that's all of it. Roon can give the library's own part of an album here too. */
  const done = () => {
    const l = songsIn(best?.items ?? []).map((i) => i.t);
    return exact && l.length > mine.length && !gappy(l) && kindOf(l, n) !== "songs";
  };
  const tried = <T>(p: Promise<T>) => (asked++, p.catch(() => (failed++, undefined)));
  const look = async (l: (Item & { at: Ref })[]) => {
    const same = l.filter((i) => simple(i.t) === simple(n.al) && (!i.s || by(i.s, n.a) || by(i.s, added?.subtitle ?? "")) && (!TAKES.test(i.t) || TAKES.test(n.al)));
    const times = new Map<string, number>();
    // The very same name first: another edition only when that's all there is.
    for (const i of [...same.filter((i) => plain(i.t) === plain(n.al)), ...same.filter((i) => plain(i.t) !== plain(n.al))].slice(0, 8)) {
      // The library's part and the whole album can look the same in one list, down to the cover.
      const like = JSON.stringify([i.t, i.s, i.k, i.at.path.length > 2]), nth = (times.get(like) ?? 0) + 1, k = `${like} ${nth}`, very = plain(i.t) === plain(n.al);
      times.set(like, nth);
      // Another search can have the whole album where this one had the library's part.
      if (seen.has(k) && !very) continue;
      seen.add(k);
      if (!very && done()) continue;
      const p = await longest(i.at, n.t);
      had.push(size(p));
      // One with more songs than were added beats another edition, however long that is.
      const real = very && size(p) > mine.length;
      if (p && (real === exact ? size(p) > size(best) : real)) (best = p), (exact = real);
    }
    return done();
  };
  const albums = async (q: string, each: number) => {
    const f = await tried(search(q, each));
    return { f, done: !!f && (await look(group(f, "Albums"))) };
  };
  const first = await albums(`${n.al} ${n.a}`, 24);
  if (first.done || (await albums(n.al, 48)).done) return best;
  // Roon can find nothing for a name with "(Deluxe)" or a guest in it.
  const names = mine.map((i) => i.t), some = !mine.length || gappy(names) || kindOf(names, n) !== "album";
  if (some) for (const q of new Set([`${cut(n.al)} ${who[0] ?? ""}`.trim(), cut(n.al)])) if (plain(q) !== plain(n.al) && plain(q) !== plain(`${n.al} ${n.a}`) && (await albums(q, 48)).done) return best;
  // An artist's own page lists what they made, in the library or not. Roon can have two of one name.
  for (const w of who) {
    const f = await tried(search(w, 6)), pages = new Set<string>();
    for (const one of [...(first.f ? group(first.f, "Artists") : []), ...(f ? group(f, "Artists") : [])].filter((i) => plain(i.t) === w)) {
      const k = JSON.stringify([one.t, one.s, one.k]);
      if (pages.has(k) || pages.size > 2) continue;
      pages.add(k);
      const page = await tried(peek(one.at));
      if (page && (await look(page.items.filter((i) => i.h === "list").map((i) => ({ ...i, at: under(page.ref, i) }))))) return best;
    }
  }
  if (some && kindOf(names, n) !== "single") note(`Record: the whole album wasn't found. ${mine.length} songs in the library, ${size(best)} at most in Roon, pages with ${had.join(", ") || "none"}, ${failed} of ${asked} requests failed`);
  return best && size(best) > mine.length ? best : undefined;
}

/** The album of this name with every song Roon knows on it, whichever of them were added. */
export async function whole(n: Line): Promise<Rec | null> {
  const has = (p: Page) => placeOf(songsIn(p.items), n.t) >= 0, pages: Page[] = [];
  let added: Page | undefined;
  const mine = finder(get().lists.albums?.items ?? [])({ ...n, z: "", at: 0 });
  if (mine && by(mine.s, n.a)) {
    added = await openAlbumPage(mine, true);
    if (has(added)) pages.push(added);
  }
  // Most albums can be there for a song or two, so Roon is asked for the album as well.
  const full = await complete(n, added).catch(() => undefined);
  if (full) {
    // A song that's called something else on the whole album isn't another song.
    const all = songsIn(full.items), names = new Set(all.map((i) => bare(i.t)));
    if (pages[0]) pages[0] = { ...pages[0], items: pages[0].items.filter((i) => names.has(bare(i.t)) || placeOf(all, i.t) < 0) };
    pages.push(full);
  }
  if (!pages.length) return null;
  const rec: Rec = { ...press(pages), full: full && { at: "page", ref: full.ref, title: full.title, sub: full.subtitle ?? n.a, image: full.image } };
  if (added) {
    const there = new Set(songsIn(added.items).map((i) => placeOf(rec.tracks, i.t)));
    rec.have = rec.tracks.map((_, i) => there.has(i));
    if (has(added) && rec.have.includes(false)) rec.less = { ...press([added]), of: "mine" };
  }
  const names = rec.tracks.map((i) => i.t);
  rec.kind = kindOf(names, n);
  rec.short = rec.kind === "songs" || gappy(names);
  return rec;
}

async function find(n: Line): Promise<Rec | null> {
  const rec = await whole(n);
  if (!rec || rec.kind === "album") return rec;
  const album = rec.kind === "single" ? await fuller(n) : undefined;
  if (album) {
    const { less: _, ...all } = (await whole({ ...n, al: album.title }).catch(() => null)) ?? album;
    // With only the single added, its song is the one that's there.
    const have = (all.have ?? (rec.have && all.tracks.map(() => false)))?.map((h, i) => h || (!!rec.have && placeOf(rec.tracks, all.tracks[i].t) >= 0));
    return { ...all, have, less: { ...rec, of: "single" } };
  }
  const seen = new Set(rec.tracks.map((i) => bare(i.t)));
  rec.more = group(await search(people(n.a)[0] ?? n.a, 24), "Tracks").filter((i) => playable(i) && by(i.s, n.a) && !seen.has(bare(i.t)) && seen.add(bare(i.t))).slice(0, 4);
  return rec;
}

const none: Item[] = [];
let indexed: { of: Item[]; covers: Map<string, Item>; names: Map<string, Item[]> } | undefined;
/** The library's albums by their covers and by their names. */
function index(of: Item[]) {
  if (indexed?.of === of) return indexed;
  const covers = new Map<string, Item>(), names = new Map<string, Item[]>();
  for (const a of of) {
    for (const k of [a.k, ...(a.v ?? []).map((x) => x.k)]) if (k && !covers.has(k)) covers.set(k, a);
    const t = plain(a.t);
    names.set(t, [...(names.get(t) ?? []), a]);
  }
  return (indexed = { of, covers, names });
}

type Where = { t: string; a: string; al?: string; k?: string };
/** The album in the library that a song is on. Songs share its cover, which tells it apart even
 *  where only the song's own name is known. */
export function albumOf(l: Where): Item | undefined {
  const all = get().lists.albums?.items ?? none, { covers, names } = index(all);
  const same = (a: Item) => !!l.k && (a.k === l.k || !!a.v?.some((x) => x.k === l.k));
  if (l.al) {
    const named = names.get(plain(l.al)) ?? [];
    return named.find(same) ?? named.find((a) => !l.a || by(a.s, l.a) || plain(a.s ?? "") === "various artists");
  }
  const heard = (p: { t: string; a: string }) => bare(p.t) === bare(l.t) && by(p.a, l.a);
  // Without its cover among them, it may have been played before, when Roon said what it was on.
  return covers.get(l.k ?? "") ?? (l.k ? undefined : get().history.filter((p) => p.al && heard(p)).slice(-1).map((p) => finder(all)(p))[0]);
}

/** Opens the album a song is on, in the library or not. */
export async function openAlbum(l: Where) {
  const mine = albumOf(l);
  if (mine) return go({ at: "page", ref: { h: "albums", path: [{ i: mine.i, t: mine.t, s: mine.s }] }, title: mine.t, sub: mine.s, image: mine.k });
  const { routes, now } = get(), waiting = setTimeout(() => say("Looking for the album…"), 700);
  const a = await outside(l).catch(() => undefined);
  clearTimeout(waiting);
  // Something else was opened in the meantime.
  if (get().routes !== routes || get().now !== now) return;
  if (a) go({ at: "page", ref: a.at, title: a.t, sub: a.s, image: a.k });
  else say(`Couldn't find ${l.al ? `“${l.al}”` : `the album with “${song(l.t).t}”`} in Roon.`, true);
}
/** The same, from everything Roon can find: by its cover, or by having the song on it. */
async function outside(l: Where): Promise<(Item & { at: Ref }) | undefined> {
  const t = song(l.t).t, seen = new Set<string>();
  let single: (Item & { at: Ref }) | undefined;
  for (const q of l.al ? [`${l.al} ${l.a}`, l.al] : [`${t} ${l.a}`, people(l.a)[0] ?? l.a]) {
    const all = group(await search(q, 24), "Albums"), some = all.filter((i) => (l.al ? plain(i.t) === plain(l.al) && (!l.a || by(i.s, l.a) || plain(i.s ?? "") === "various artists") : by(i.s, l.a)));
    const same = l.k && (some.find((i) => i.k === l.k) ?? all.find((i) => i.k === l.k));
    if (same) return same;
    for (const i of some.filter((i) => !seen.has(`${i.t} ${i.s} ${i.k}`)).slice(0, 10)) {
      seen.add(`${i.t} ${i.s} ${i.k}`);
      if (!t) return i;
      const songs = songsIn((await peek(i.at).catch(() => undefined))?.items ?? []);
      if (placeOf(songs, t) < 0) continue;
      if (l.al || songs.length > SINGLE) return i;
      single ??= i;
    }
  }
  return single;
}

// Another take of the song is another song, and a collection is only the album if there's no other.
const TAKES = /\b(live|remix(es|ed)?|karaoke|instrumentals?|acoustic|unplugged|sped up|slowed)\b/i, PICKED = /\b(best of|greatest|hits|anthology|collection|essentials?|compilation|playlist|singles)\b/i;
/** An album by the same people with this very song on it. */
async function fuller(n: Line): Promise<Rec | undefined> {
  const mine = (get().lists.albums?.items ?? []).filter((a) => by(a.s, n.a));
  const others = [...group(await search(`${n.t} ${n.a}`, 8), "Albums"), ...group(await search(people(n.a)[0] ?? n.a, 12), "Albums")].filter((a) => by(a.s, n.a));
  const tried = new Set([plain(n.al)]), all: Item[] = [...mine, ...others].filter((a) => !TAKES.test(a.t) || TAKES.test(n.al));
  for (const a of [...all.filter((a) => !PICKED.test(a.t)), ...all.filter((a) => PICKED.test(a.t))]) {
    if (tried.has(plain(a.t)) || tried.size > 16) continue;
    tried.add(plain(a.t));
    const p = await (a.at ? peek(a.at) : openAlbumPage(a, true)).catch(() => undefined);
    if (p && songsIn(p.items).length > SINGLE && placeOf(songsIn(p.items), n.t) >= 0) return press([p]);
  }
}

/** How long an album that wasn't found whole is left at that. Roon may just have been busy. */
const AGAIN = 5 * 60_000, since = new WeakMap<Rec, number>();
const stale = (r: Rec | null | undefined) => !!r?.short && Date.now() - (since.get(r) ?? 0) > AGAIN;
const found = new Map<string, Rec | null>(), asked = new Map<string, Promise<unknown>>();
const keyOf = (n: Line) => `${plain(n.al)}\u0001${plain(n.a)}`;
/** What's known already. Songs with a guest are by other people, and still on the same album. */
function known(n: Line): Rec | null | undefined {
  let some: Rec | undefined;
  for (const r of found.values()) {
    // Found through a single, it's that single's; from the album itself there's nothing to go back to.
    const as = r?.less?.of === "single" ? r.less : r;
    if (r && as && plain(as.title) === plain(n.al) && placeOf(as.tracks, n.t) >= 0) {
      if (!r.short) return r;
      some ??= r;
    }
  }
  return some ?? found.get(`${keyOf(n)}\u0001${bare(n.t)}`);
}
function look(n: Line, again = false): Promise<unknown> {
  const k = `${keyOf(n)}\u0001${bare(n.t)}`, was = known(n);
  if (!n.al || (was !== undefined && !stale(was) && !again)) return Promise.resolve();
  let p = asked.get(k);
  if (!p) {
    // Whatever goes wrong, the record just stays plain, and it's tried again the next time.
    p = find(n).then((r) => {
      if (found.size > 200) found.clear();
      if (r) since.set(r, Date.now());
      // What was found of it before makes way, unless that was more.
      if (r?.short && was && was.tracks.length > r.tracks.length) return void since.set(was, Date.now());
      for (const [key, x] of found) if (x && x === was) found.delete(key);
      found.set(k, r);
      if (r?.less?.of === "single") found.set(`${k}\u0001album`, { ...r, less: undefined });
    }, () => {}).finally(() => asked.delete(k));
    asked.set(k, p);
  }
  return p;
}

/** The record for what's playing, once it's known. The song gets going first, and then the one
 *  after it is looked up too, so that its record is there when it starts. */
export function useRecord(n: Line, next?: Line): Rec | null | undefined {
  use((s) => s.looked);
  const [, redraw] = useState(0), key = keyOf(n) + n.t, then = next ? keyOf(next) + next.t : "";
  useEffect(() => {
    let stop = false;
    const t = setTimeout(async () => {
      await look(n);
      if (stop) return;
      redraw((x) => x + 1);
      if (next) await look(next);
    }, 1200);
    return () => (clearTimeout(t), void (stop = true));
  }, [key, then]);
  return known(n);
}
/** Looks for the rest of an album once more, when somebody asks for that. */
export const lookAgain = (n: Line) => look(n, true).then(() => set({ looked: get().looked + 1 }));
const fulls = new Map<string, Rec | null>();
/** The album as it came out, for the page of one that's in the library for only some of its songs. */
export function useFull(l: Line | undefined): Rec | undefined {
  const [, redraw] = useState(0), key = l && keyOf(l);
  useEffect(() => {
    if (!key || (fulls.has(key) && !stale(fulls.get(key)))) return;
    let stop = false;
    const t = setTimeout(() => whole(l).then((r) => (r && since.set(r, Date.now()), fulls.set(key, r), !stop && redraw((n) => n + 1)), () => {}), 500);
    return () => (clearTimeout(t), void (stop = true));
  }, [key]);
  const r = key ? fulls.get(key) : undefined;
  return r?.less && r.full ? r : undefined;
}
export const useNext = () => use((s) => s.queue[1]);

/** Plays a song at once and leaves the queue as it is: it goes in next, and is skipped to. Roon's own
 *  "Play now" would empty the queue. */
export const playKeeping = (ref: Ref, t: string) => slipIn(t, () => play([ref]), () => play([ref], "next", true));
/** The same for a song that's only known by its name. */
export const playAgain = (p: { t: string; a: string }) => slipIn(p.t, () => playSong(p), async () => (await playSong(p, "next", true)) || (say(`Couldn't play “${p.t}” again.`, true), false));
async function slipIn(t: string, now: () => Promise<boolean>, next: () => Promise<boolean>) {
  const { queue, zone } = get(), had = new Set(queue.map((q) => q.queue_item_id));
  if (!zone?.now_playing || queue.length < 2) return now();
  if (!(await next())) return false;
  for (let i = 0; i < 40; i++) {
    const s = get();
    if (s.zone?.zone_id !== zone.zone_id) return false;
    const q = s.queue[1];
    if (q && !had.has(q.queue_item_id) && bare(q.two_line.line1) === bare(t)) return playFrom(q.queue_item_id), true;
    await new Promise((r) => setTimeout(r, 100));
  }
  // With shuffle on, Roon can put it somewhere else.
  say(`Added ${song(t).t} to the queue`);
  return true;
}
