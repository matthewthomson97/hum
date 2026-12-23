// The record a song is on: every track of its album, whether or not it's in the library, found
// through Roon itself. Nothing waits for this; the record is drawn plain until it's known.
import { useEffect, useState } from "react";
import { call } from "./api";
import { finder } from "./finding";
import { plain, song } from "./logic";
import { get, openAlbumPage, playFrom, play, say, use } from "./store";
import { playable, under } from "./things";
import type { Found, Item, Page, Ref } from "./types";
import { bare, combine, songsIn } from "./versions";

export type Line = { t: string; a: string; al: string };
export type Rec = {
  title: string;
  artist: string;
  /** Each with its own address in Roon. */
  tracks: Item[];
  /** What adds the whole of it. */
  whole: Ref[];
  /** For a single: the album its song is on as well. */
  also?: Rec;
  /** For a single that isn't on one: other songs by the same people. */
  more?: Item[];
};
/** No more tracks than this and it's a single. */
export const SINGLE = 3;

const people = (s = "") => s.split(/, | \/ | & /).map((x) => plain(x.trim())).filter(Boolean);
const by = (a: string | undefined, b: string) => people(a).some((x) => people(b).includes(x));
export const placeOf = (tracks: Item[], t: string) => tracks.findIndex((i) => bare(i.t) === bare(t));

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

async function find(n: Line): Promise<Rec | null> {
  const has = (p: Page) => placeOf(songsIn(p.items), n.t) >= 0, pages: Page[] = [];
  const mine = finder(get().lists.albums?.items ?? [])({ ...n, z: "", at: 0 });
  if (mine && by(mine.s, n.a)) {
    const p = await openAlbumPage(mine, true);
    if (has(p)) pages.push(p);
  }
  // The library can hold only a few of its songs, so Roon is asked for the album as well.
  const same = group(await search(`${n.al} ${n.a}`, 12), "Albums").filter((i) => plain(i.t) === plain(n.al) && by(i.s, n.a)).slice(0, 4);
  let full: Page | undefined;
  for (const i of same) {
    const p = await peek(i.at).catch(() => undefined);
    if (p && has(p) && songsIn(p.items).length > songsIn(full?.items ?? []).length) full = p;
  }
  if (full) pages.push(full);
  if (!pages.length) return null;
  const rec = press(pages);
  if (rec.tracks.length > SINGLE) return rec;
  rec.also = await fuller(n);
  if (!rec.also) {
    const seen = new Set(rec.tracks.map((i) => bare(i.t)));
    rec.more = group(await search(people(n.a)[0] ?? n.a, 24), "Tracks").filter((i) => playable(i) && by(i.s, n.a) && !seen.has(bare(i.t)) && seen.add(bare(i.t))).slice(0, 4);
  }
  return rec;
}

/** An album by the same people with this very song on it. */
async function fuller(n: Line): Promise<Rec | undefined> {
  const mine = (get().lists.albums?.items ?? []).filter((a) => by(a.s, n.a));
  const others = [...group(await search(`${n.t} ${n.a}`, 8), "Albums"), ...group(await search(people(n.a)[0] ?? n.a, 12), "Albums")].filter((a) => by(a.s, n.a));
  const tried = new Set([plain(n.al)]);
  for (const a of [...mine, ...others]) {
    if (tried.has(plain(a.t)) || tried.size > 16) continue;
    tried.add(plain(a.t));
    const p = await (a.at ? peek(a.at) : openAlbumPage(a, true)).catch(() => undefined);
    if (p && songsIn(p.items).length > SINGLE && placeOf(songsIn(p.items), n.t) >= 0) return press([p]);
  }
}

const found = new Map<string, Rec | null>(), asked = new Map<string, Promise<unknown>>();
const keyOf = (n: Line) => `${plain(n.al)}\u0001${plain(n.a)}`;
/** What's known already. Songs with a guest are by other people, and still on the same album. */
function known(n: Line): Rec | null | undefined {
  for (const r of found.values()) if (r && plain(r.title) === plain(n.al) && placeOf(r.tracks, n.t) >= 0) return r;
  return found.get(`${keyOf(n)}\u0001${bare(n.t)}`);
}
function look(n: Line): Promise<unknown> {
  const k = `${keyOf(n)}\u0001${bare(n.t)}`;
  if (!n.al || known(n) !== undefined) return Promise.resolve();
  let p = asked.get(k);
  if (!p) {
    // Whatever goes wrong, the record just stays plain, and it's tried again the next time.
    p = find(n).then((r) => void (found.size > 200 && found.clear(), found.set(k, r)), () => {}).finally(() => asked.delete(k));
    asked.set(k, p);
  }
  return p;
}

/** The record for what's playing, once it's known. The song gets going first, and then the one
 *  after it is looked up too, so that its record is there when it starts. */
export function useRecord(n: Line, next?: Line): Rec | null | undefined {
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
export const useNext = () => use((s) => s.queue[1]);

/** Plays a song at once and leaves the queue as it is: it goes in next, and is skipped to. Roon's own
 *  "Play now" would empty the queue. */
export async function playKeeping(ref: Ref, t: string) {
  const { queue, zone } = get(), had = new Set(queue.map((q) => q.queue_item_id));
  if (!zone?.now_playing || queue.length < 2) return play([ref]);
  if (!(await play([ref], "next", true))) return false;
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
