// Which playlists get a cover drawn by hum: those that only have the default one of four albums.
import { colourful, colours } from "./logic";
import { sleeveKey } from "./sleeve";
import type { Item, List } from "./types";

/** By name, whether to use hum's cover (true) or the one it came with (false). Not in it: whatever suits it. */
export type Sleeves = Record<string, boolean>;

const KEPT = "sleeves";
let known: Record<string, number[][]> | null = null;
/** The colours of the covers inside, kept once read, so a playlist doesn't change its cover as it grows. */
function kept() {
  if (!known) {
    try { known = JSON.parse(localStorage.getItem(KEPT) ?? "{}"); } catch { /* read again */ }
    known ??= {};
  }
  return known;
}

/** The strongest colour of each. TIDAL's pictures aren't looked at: its terms don't allow that. */
async function read(covers: string): Promise<number[][] | null> {
  const from: number[][] = [];
  let failed = false;
  for (const k of covers.split("+").filter((k) => k && !k.startsWith("tidal_"))) {
    const px = await import("./look").then((l) => l.pixels(k)).then((p) => p.px, () => ((failed = true), undefined));
    if (px && colourful(px)) from.push(colours(px)[0]);
  }
  return failed && !from.length ? null : from;
}

/** The playlists with the covers they're to have. The one a playlist came with stays in `was`. */
export function dress(items: Item[], own: (string | null)[] | undefined, want: Sleeves): Item[] {
  const c = kept();
  return items.map((i, n) => {
    const covers = own?.[n], mine = want[i.t] ?? covers != null;
    // Until its colours are known it keeps what it has.
    const from = c[i.t] ?? (covers ? null : []);
    return { ...i, was: i.k, k: mine && from ? sleeveKey(i.t, from) : i.k };
  });
}

/** Reads the colours that aren't known yet, one playlist at a time. Says whether there were any. */
export async function learn(l: List): Promise<boolean> {
  let any = false;
  for (const [n, i] of l.items.entries()) {
    const covers = l.own?.[n];
    if (!covers || kept()[i.t]) continue;
    const from = await read(covers).catch(() => null);
    if (from) (kept()[i.t] = from), (any = true);
  }
  if (any) localStorage.setItem(KEPT, JSON.stringify(known));
  return any;
}
