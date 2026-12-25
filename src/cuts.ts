// Songs never played, from the artists played most. Each artist has one song in every round, from
// another album each time, so nobody comes back until all the others have had a turn.
import { useSyncExternalStore } from "react";
import { call } from "./api";
import { peopleIn } from "./artists";
import { slowly } from "./background";
import { nowEras, readDiary } from "./diary";
import { isNow } from "./eras";
import { credits, dealer, mixed, taste, today } from "./finding";
import { plain, song } from "./logic";
import { heardSongs } from "./plays";
import { get } from "./store";
import { playable, step, under } from "./things";
import type { Item, Page, Ref } from "./types";

export type Song = { item: Item; at: Ref };
/** An album's songs, read from Roon in the background. */
export async function tracks(a: Item): Promise<Song[]> {
  const p = await call<Page>("peek", { ref: { h: "albums", path: [step(a)] } });
  return p.items.filter((i) => playable(i) && !/^play album$/i.test(i.t)).map((item) => ({ item, at: under(p.ref, item) }));
}
export const named = (t: string) => plain(song(t).t);

/** How many there are to begin with, how many more come with scrolling, and how many at most. */
const FIRST = 48, MORE = 36, MOST = 240;
type State = { key: string; songs: Song[]; busy: boolean };
let state: State = { key: "", songs: [], busy: true }, want = FIRST, deal = 0, next: (() => Promise<Song | "none" | undefined>) | undefined, going = false;
const heard = new Set<() => void>(), listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const set = (p: Partial<State>) => ((state = { ...state, ...p }), heard.forEach((f) => f()));
export const useCuts = () => useSyncExternalStore(listen, () => state);

async function begin(albums: Item[]) {
  await readDiary();
  const { history, lists } = get(), artists = lists.artists?.items ?? [], people = peopleIn(artists), known = people.names, seed = today() + deal;
  const now = nowEras().filter((e) => isNow(e, new Date())).map((e) => e.songs), listed = now.flat().map((x) => ({ t: x.t, a: x.s ?? "", al: "", k: x.k, z: "", at: 0 }));
  // On the newest playlists is as good as played.
  const played = heardSongs([...history, ...listed], { albums, artists }), by = new Map<string, Item[]>();
  // Of two people with one name, the one that's played.
  const on = new Set(history.flatMap((p) => credits(p.a, known).map((c) => people.who(c, p.al)))), mine = (c: string, al: string) => on.has(people.who(c, al)) || !on.has(people.who(c));
  // Whoever is named first is whose album it is.
  for (const a of mixed(albums, seed)) {
    const first = credits(a.s ?? "", known)[0] ?? "", lead = plain(first);
    if (lead && mine(first, a.t)) by.set(lead, [...(by.get(lead) ?? []), a]);
  }
  const top = [...taste(history, now, artists, Date.now() / 1000).values()].sort((a, b) => b.w - a.w).filter((x) => by.has(plain(x.name))).slice(0, 60);
  next = dealer(mixed(top.map((x, i) => ({ i, t: x.name })), seed).map((x) => ({ albums: by.get(plain(x.t))!.slice(0, 12), spare: [] })), async (a) => {
    const all = await tracks(a).catch((e) => {
      // One that can't be read is left out. With Roon gone none can, so it waits for that.
      if (get().status.status !== "connected") throw e;
      return [];
    });
    const l = all.filter((x) => !played.of({ ...x.item, s: x.item.s ?? a.s, k: x.item.k ?? a.k, on: a.t }));
    return mixed(l.map((x, i) => ({ ...x.item, i, x })), seed).map(({ x }) => ({ at: x.at, item: { ...x.item, k: x.item.k ?? a.k, s: x.item.s ?? a.s } }));
  });
}

/** Carries on until there are as many as are wanted. New ones every day. */
export async function dealCuts() {
  const albums = get().lists.albums?.items, key = `${today()} ${deal}`;
  if (going || !albums?.length) return;
  going = true;
  try {
    if (state.key !== key || !next) (set({ key, songs: [], busy: true }), await begin(albums));
    while (state.key === `${today()} ${deal}` && state.songs.length < want) {
      const s = await slowly("cuts", next!);
      if (s === undefined) break;
      if (s !== "none" && state.key === `${today()} ${deal}`) set({ songs: [...state.songs, s], busy: true });
    }
    set({ busy: false });
  } catch {
    return;
  } finally {
    going = false;
  }
  if (state.key !== `${today()} ${deal}`) void dealCuts();
}
export const moreCuts = () => state.songs.length >= want && want < MOST && ((want += MORE), void dealCuts());
export const againCuts = () => ((want = FIRST), deal++, void dealCuts());
