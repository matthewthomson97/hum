// Which songs are selected, worked out without the screen: see select.tsx.
import type { Ref } from "./types";

export type Key = string | number;
/** One that can be selected: what it's known by in its list, and its address. */
export type Entry = { k: Key; at: Ref; /** It's in the list a second time, so Ctrl+A leaves it alone. */ extra?: boolean };
/** `list` is where they were selected, and `from` where Shift counts from. */
export type Picked = { list: string; on: ReadonlyMap<Key, Entry>; from?: Key };
export const NONE: Picked = { list: "", on: new Map() };

const mapOf = (l: Entry[]) => new Map(l.map((e) => [e.k, e]));

/** After a click on one of `l`: with Ctrl it's added or taken out, with Shift it's all from the last
 *  one clicked up to here, and with both that's added to what there was. A click with neither only
 *  says where Shift counts from. */
export function clicked(was: Picked, list: string, l: Entry[], k: Key, how: { ctrl: boolean; shift: boolean }): Picked {
  const p = was.list === list ? was : { ...NONE, list }, to = l.findIndex((e) => e.k === k);
  if (to < 0) return was;
  if (how.shift) {
    // The one it counts from can be gone, with another filter.
    const at = l.findIndex((e) => e.k === p.from), from = at < 0 ? to : at;
    const range = mapOf(l.slice(Math.min(from, to), Math.max(from, to) + 1));
    return { list, on: how.ctrl ? new Map([...p.on, ...range]) : range, from: l[from].k };
  }
  if (!how.ctrl) return was.list && was.list !== list && was.on.size ? was : { ...p, from: k };
  const on = new Map(p.on);
  if (!on.delete(k)) on.set(k, l[to]);
  return { list, on, from: k };
}

export const all = (was: Picked, list: string, l: Entry[]): Picked => ({ list, on: new Map([...(was.list === list ? was.on : []), ...mapOf(l.filter((e) => !e.extra))]), from: l[0]?.k });

/** Those selected, in the order they're shown. What a filter hides since then comes first, as it was
 *  selected before. */
export function inOrder(p: Picked, l: Entry[]): { refs: Ref[]; hidden: number } {
  const seen = l.filter((e) => p.on.has(e.k)), here = new Set(seen.map((e) => e.k)), hidden = [...p.on.values()].filter((e) => !here.has(e.k));
  return { refs: [...hidden, ...seen].map((e) => e.at), hidden: hidden.length };
}
