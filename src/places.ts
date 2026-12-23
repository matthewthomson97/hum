// The pages Discover leads to: as tiles on it, and under it in the left menu.
import { useMemo } from "react";
import { useDiary } from "./diary";
import { playedAlbums } from "./discover";
import type { IconName } from "./Icon";
import type { Place } from "./Side";
import { use } from "./store";
import type { Way } from "./types";

export type Feature = Place & { id: Way | "dig" | "mix"; note: string; out?: boolean };
const way = (id: Way, title: string, icon: IconName, note: string, out = false): Feature => ({ id, title, icon, note, out, route: { at: "discover", way: id } });
export const FEATURES: Feature[] = [
  way("again", "Rediscover", "refresh", "Not heard in ages"),
  { id: "dig", title: "Dig", icon: "shelf", note: "One sleeve at a time", route: { at: "dig" } },
  { id: "mix", title: "Mix genres", icon: "tag", note: "Add some, leave others out", route: { at: "mix" } },
  way("unplayed", "Not played yet", "disc", "New picks every day"),
  way("like", "More like this", "loop", "Close to what’s playing"),
  way("cuts", "Deep cuts", "note", "Songs you’ve missed"),
  way("releases", "New releases", "append", "From artists you like", true),
  way("artists", "New artists", "person", "Picked by what you play", true),
  way("tidal", "From TIDAL", "grid", "Mixes made for you", true),
];

const none: never[] = [];
/** Those with something to show. */
export function usePlaces(): Feature[] {
  const albums = use((s) => s.lists.albums?.items) ?? none, history = use((s) => s.history), tidal = use((s) => !!s.tidal?.on), dated = useDiary().length > 0;
  return useMemo(() => {
    const n = playedAlbums(albums, history).size;
    const has: Partial<Record<Feature["id"], boolean>> = { cuts: n > 0 || dated, unplayed: n < albums.length, tidal };
    return albums.length ? FEATURES.filter((f) => has[f.id] ?? true) : [];
  }, [albums, history, tidal, dated]);
}
