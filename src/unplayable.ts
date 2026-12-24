// The songs that most likely can't be played, for the sign on their row. Those Roon wouldn't start
// or add have a date; the others are what TIDAL says. A sign too many is worse than one too few.
import { plain, song } from "./logic";
import type { Item } from "./types";

/** `at` is when it failed in Roon, in seconds since 1970, or 0 when it's only what TIDAL says. */
export type Tune = { t: string; a: string; at: number };

const names = (s: string) => new Set(s.split(/ \/ |, | & | feat\. /).map(plain).concat(plain(s)).filter(Boolean));
const sorted = new WeakMap<Tune[], Map<string, Tune[]>>();
export function markOf(l: Tune[], t: string, a: string): Tune | undefined {
  let by = sorted.get(l);
  if (!by) {
    sorted.set(l, (by = new Map()));
    for (const x of l) {
      const k = plain(song(x.t).t);
      by.set(k, [...(by.get(k) ?? []), x]);
    }
  }
  const same = by.size ? by.get(plain(song(t).t)) : undefined;
  if (!same) return undefined;
  const mine = names(a);
  return same.find((x) => [...names(x.a)].some((n) => mine.has(n)));
}

/** Those worth queueing by themselves. When none are, it's all of them. */
export function able(l: Item[], marks: Tune[], by = ""): Item[] {
  if (!marks.length) return l;
  const out = l.filter((i) => !markOf(marks, i.t, i.s || by));
  return out.length ? out : l;
}

export const why = (m: Tune) => (m.at ? `Roon couldn’t play this on ${new Date(m.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "long" })}. You can still try it` : "TIDAL says this can’t be streamed right now. You can still try it");
