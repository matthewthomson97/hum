// What's saved on TIDAL and not in Roon's library yet, shown in the lists as if it were there: Roon's
// search has it already, so it can be played. And what to say after looking for new music.
import { byText, inOrder } from "./logic";
import type { Coming, Item, Kind, List } from "./types";

const ONE: Partial<Record<Kind, string>> = { tracks: "song", albums: "album", artists: "artist", composers: "composer", radio: "station", genres: "genre" };
/** `n` are new in Roon, and `coming` are still on their way there from TIDAL. */
export function foundNew(n: number, coming: number, kind: Kind): string {
  const one = ONE[kind] ?? "one", count = (x: number, w: string) => `${x.toLocaleString()} ${w}${one}${x === 1 ? "" : "s"}`;
  const way = coming ? `${n ? coming.toLocaleString() : count(coming, "")} on the way from TIDAL` : "";
  return n ? `${count(n, "new ")}${way && `, ${way}`}` : way || "Up to date";
}

/** A song by its name, which is looked up in Roon when it's played. */
export const byName = ({ t, s, k }: Coming): NonNullable<Coming["found"]> => ({ item: { i: 0, t, s, ...(k && { k }), h: "action_list" }, at: { h: "named", path: [{ t, s }] } });

/** The list with those in it, each with a number of its own that none of Roon's has. */
export function withComing(l: List, coming: Coming[]): List {
  const way = coming.filter((c) => c.found);
  if (!way.length) return l;
  const as = inOrder(l.items), of = (i: Item) => (as === "artist" ? (i.s ?? "") : i.t);
  let free = l.items.reduce((n, i) => Math.max(n, i.i), Math.max(l.total, l.added?.length ?? 0)) + 1;
  const items = [...l.items], added = [...(l.added ?? [])], released = [...(l.released ?? [])], best = [...(l.best ?? [])];
  for (const c of way) {
    const { item, at } = c.found!, i = free++, before = as && l.items.find((x) => byText(of(x), of(item)) > 0);
    items.push({ ...item, i, at, way: before ? before.i - 0.5 : i, ...(c.al && { on: c.al }) });
    [added[i], released[i], best[i]] = [c.at, c.out ?? 0, c.best ?? null];
  }
  return { ...l, items, added, released, best };
}
