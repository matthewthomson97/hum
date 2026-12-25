import { useMemo } from "react";
import type { Heard } from "./logic";
import { heardSongs } from "./plays";
import { use } from "./store";
import type { Item } from "./types";

const none: Item[] = [];
/** How often, and when last, each song was played, on this computer or the one it's paired with. */
export function useHeardSongs(): Heard {
  const history = use((s) => s.history), albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  return useMemo(() => heardSongs(history, { albums, artists }), [history, albums, artists]);
}
