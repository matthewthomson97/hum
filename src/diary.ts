// Reads the playlists named after a time once a day, so that Discover knows what's current and what
// has been forgotten. Everything stays on this PC.
import { useMemo, useSyncExternalStore } from "react";
import { call } from "./api";
import { today } from "./discover";
import { familiar, placed, spanOf, type Era } from "./eras";
import { plain } from "./logic";
import { get, setting, use, useSetting } from "./store";
import { playable, under } from "./things";
import type { Item, List, Page, Ref } from "./types";

/** A song of one, with where to find it in Roon. */
export type Kept = Item & { at: Ref };
export type Dated = Era & { songs: Kept[] };

let eras: Dated[] = [], reading: Promise<void> | null = null, again = false;
const heard = new Set<() => void>(), subscribe = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const read = new Map<string, Kept[]>();
const NONE: string[] = [];

/** All playlists that are named after a time, the most current first. */
export const dated = (l?: List) => placed((l?.items ?? []).flatMap((item) => ((s) => (s ? [{ ...s, item, edited: l?.edited?.[item.i] }] : []))(spanOf(item.t))));

async function go() {
  const off = setting("notdated", NONE), out: Dated[] = [];
  for (const { item, from, to } of dated(get().lists.playlists).filter((d) => !off.includes(d.item.t))) {
    // Read again when songs came in, or on another day.
    const key = `${today()}|${item.t}|${item.s}`;
    if (!read.has(key)) {
      const p = await call<Page>("peek", { ref: { h: "playlists", path: [{ i: item.i, t: item.t, s: item.s }] } }).catch(() => null);
      if (p) read.set(key, p.items.filter((i) => i.s && playable(i)).map((i) => ({ ...i, at: under(p.ref, i) })));
    }
    const songs = read.get(key);
    if (songs?.length) out.push({ name: item.t, from, to, songs });
  }
  eras = out;
  heard.forEach((f) => f());
}
/** Reads them, or waits for that when it's already being done. */
export function readDiary(): Promise<void> {
  if (reading) return (again = true), reading;
  return (reading = go().finally(async () => {
    reading = null;
    if (again) (again = false), await readDiary();
  }));
}
export const nowEras = () => eras;
export const useDiary = () => useSyncExternalStore(subscribe, () => eras);

const none: Item[] = [];
export function useKnown(): Set<string> {
  const artists = use((s) => s.lists.artists?.items) ?? none;
  return useMemo(() => new Set(artists.map((a) => plain(a.t))), [artists]);
}
export function useFamiliar(): Set<string> {
  const eras = useDiary(), history = use((s) => s.history), known = useKnown();
  return useMemo(() => familiar(eras, history, known, new Date()), [eras, history, known]);
}
/** Names of playlists that are named after a time but shouldn't count. */
export const useNotDated = () => useSetting("notdated", NONE);
