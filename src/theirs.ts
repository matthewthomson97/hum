// Which songs each artist in the library has. The number under their name and the list on their page
// both come from here, so they always agree.
import { useEffect } from "react";
import { peopleIn, songsOf, type Theirs } from "./artists";
import { song } from "./logic";
import { albumOf } from "./record";
import { need, use } from "./store";
import type { Item } from "./types";
import { oncePerAlbum } from "./versions";

const none: Item[] = [];
let last: { of: unknown[]; map: Map<number, Theirs> } | undefined;
/** By the artist's number in the list, or nothing until the songs have been read. `on` is for a
 *  page that only sometimes needs it. */
export function useTheirs(on = true): Map<number, Theirs> | undefined {
  const list = use((s) => s.lists.tracks), tracks = list?.items ?? none, albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  const connected = use((s) => s.status.status === "connected");
  useEffect(() => void (on && connected && need("tracks")), [on, connected]);
  if (!on || !tracks.length) return;
  const of = [list, albums, artists];
  if (!last || of.some((l, n) => l !== last!.of[n])) last = { of, map: songsOf(oncePerAlbum(tracks, albums), peopleIn(artists), (i) => albumOf({ t: song(i.t).t, a: i.s ?? "", k: i.k }), list?.by) };
  return last.map;
}
