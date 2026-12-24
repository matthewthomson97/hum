// What to show for an artist whose picture can't be loaded.
import { coversBy } from "./artists";
import { get } from "./store";
import type { Item } from "./types";

const none: string[] = [], empty: Item[] = [];
let of: readonly unknown[] = [], known = new Map<string, string[]>();

/** Only worked out once a picture has failed, and then for all artists at once. */
export function spares(k: string): string[] {
  const { lists, history } = get(), now = [lists.artists?.items ?? empty, lists.albums?.items ?? empty] as const;
  if (now.some((x, i) => x !== of[i])) [of, known] = [now, coversBy(...now, history)];
  return known.get(k) ?? none;
}
