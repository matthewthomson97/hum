// Which songs are MQA. TIDAL no longer says: what's left of it is sent as plain FLAC. Roon finds it in
// the sound while a song plays, so that's what counts. For songs not played yet there can be a playlist
// named "MQA", made in Roon, whose own apps can filter by it. It's only for showing.
import type { Item, Play } from "./types";
import { markOf, type Tune } from "./unplayable";

export const isMqaList = (i: Item) => /^\s*mqa\s*$/i.test(i.t);

type Known = { songs: Tune[]; /** Played, and it wasn't. */ clean: Tune[]; albums: Tune[] };
let from: Play[] | undefined, known: Known = { songs: [], clean: [], albums: [] };
/** What the last play of each song said, and of each album. */
function sortOut(history: Play[]): Known {
  if (history === from) return known;
  const songs = new Map<string, Play>(), albums = new Map<string, Play>();
  for (const p of history) if (p.m !== undefined) {
    songs.set(`${p.t}\u0001${p.a}`, p);
    if (p.al) albums.set(`${p.al}\u0001${p.a}`, p);
  }
  const of = (l: Map<string, Play>, m: boolean, name: (p: Play) => string) => [...l.values()].filter((p) => p.m === m).map((p) => ({ t: name(p), a: p.a, at: p.at }));
  from = history;
  return (known = { songs: of(songs, true, (p) => p.t), clean: of(songs, false, (p) => p.t), albums: of(albums, true, (p) => p.al) });
}

/** How it's known that a song is MQA, in a sentence, or nothing. */
export function mqaOf(history: Play[], listed: Tune[], l: { t: string; a: string; al?: string }): string | undefined {
  const { songs, clean, albums } = sortOut(history);
  if (markOf(songs, l.t, l.a)) return "Roon found MQA in this when it last played";
  if (markOf(clean, l.t, l.a)) return undefined;
  if (markOf(listed, l.t, l.a)) return "In your playlist MQA";
  return l.al && markOf(albums, l.al, l.a) ? "Probably MQA: another song from this album was" : undefined;
}
