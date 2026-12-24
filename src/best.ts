// The quality each song can be had in, for the label on its row: what TIDAL says of it, and what Roon
// last played it from. For showing only. What TIDAL says never goes near the mood playlists.
import { useEffect, useState } from "react";
import { call } from "./api";
import { bestOf, plain } from "./logic";
import { mqaOf } from "./mqa";
import { people } from "./record";
import { use } from "./store";
import type { Play } from "./types";

type Line = { t: string; a: string; al?: string };
const keyOf = (l: Line) => `${plain(l.t)}\u0001${plain(l.a)}\u0001${plain(l.al ?? "")}`;

const known = new Map<string, string | null>(), heard = new Map<string, Set<() => void>>();
let asking = new Map<string, Line>(), at: number | undefined, timer = 0;
/** Asks for all the rows on screen at once. */
function ask() {
  timer = 0;
  const l = [...asking], when = at;
  asking = new Map();
  call<(string | null)[]>("tidal_songs", { items: l.map(([, x]) => ({ t: x.t, s: x.a, al: x.al })) }).then(
    (r) => {
      if (when !== at) return;
      if (known.size > 5000) known.clear();
      l.forEach(([k], n) => known.set(k, r[n]));
      l.forEach(([k]) => heard.get(k)?.forEach((f) => f()));
    },
    // It's an extra: without it, the rows are as they were.
    () => {},
  );
}
/** What TIDAL has a song in, from what's been read of it already. */
function useTidal(l: Line, skip: boolean) {
  const on = use((s) => s.tidal?.on), when = use((s) => s.tidal?.at), key = keyOf(l), [, redraw] = useState(0);
  useEffect(() => {
    if (!on || skip) return;
    if (at !== when) (known.clear(), (at = when));
    if (known.has(key)) return;
    const f = () => redraw((n) => n + 1), all = heard.get(key) ?? new Set();
    heard.set(key, all.add(f));
    asking.set(key, l);
    timer ||= window.setTimeout(ask, 30);
    return () => (all.delete(f), void (!all.size && heard.get(key) === all && heard.delete(key)));
  }, [on, when, key, skip]);
  return on && !skip ? known.get(key) : undefined;
}

let read: Play[] | undefined;
const formats = new Map<string, string>();
const disc = (al: string, who: string) => `\u0002${plain(al)}\u0001${who}`;
/** What a song was last played from: by its name and artist, or else any song of the same album. */
function played(history: Play[], l: Line) {
  if (history !== read) {
    const from = read && history.length > read.length && history[0] === read[0] ? read.length : 0;
    if (!from) formats.clear();
    for (const p of history.slice(from)) {
      if (!p.q) continue;
      formats.set(`${plain(p.t)}\u0001${plain(p.a)}`, p.q);
      if (p.al) for (const x of people(p.a)) formats.set(disc(p.al, x), p.q);
    }
    read = history;
  }
  return formats.get(`${plain(l.t)}\u0001${plain(l.a)}`) ?? (l.al ? people(l.a).map((x) => formats.get(disc(l.al!, x))).find(Boolean) : undefined);
}

/** `tidal` is what's known from the list the song is in. */
export function useBest(l: Line, tidal?: string | null) {
  const found = useTidal(l, !!tidal), last = use((s) => played(s.history, l));
  return bestOf(tidal ?? found, last, use((s) => mqaOf(s.history, s.mqa, l)));
}
