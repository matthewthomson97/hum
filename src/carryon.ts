// What Home shows, worked out from the history, kept apart from the screens so it can be tested.
import { finder } from "./finding";
import { plain } from "./logic";
import type { Named } from "./recent";
import type { Item, Play } from "./types";

const DAY = 86400;

/** Something to go on with. `heard` is an album's songs since it was last begun, by name. */
export type Going = { kind: "albums" | "playlists"; item: Item; at?: number; heard: Set<string>; /** Only a song of it came by. */ passing?: true };

/** Songs of one album that were heard in a row. */
type Run = { item?: Item; songs: Set<string>; last: string; at: number };
/** The history as one run after another, room by room, by when each ended. */
function runs(albums: Item[], history: Play[]): Run[] {
  const find = finder(albums), open = new Map<string, Run>(), out: Run[] = [];
  for (const p of history) {
    const item = p.al ? find(p) : undefined, t = plain(p.t), r = open.get(p.z);
    // The same song twice in a row is still the same run, but coming round to an earlier one isn't.
    if (r && item && r.item === item && p.at - r.at < 4 * 3600 && (t === r.last || !r.songs.has(t))) (r.songs.add(t), (r.last = t), (r.at = p.at));
    else {
      const n = { item, songs: new Set([t]), last: t, at: p.at };
      open.set(p.z, n);
      out.push(n);
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** The albums and playlists played last, the latest first. A playlist leaves songs of many albums in
 *  the history, so an album counts once two of its songs were heard in a row. The others only fill
 *  what's left of the row. */
export function carryOn(albums: Item[], history: Play[], playlists: Item[], recent: Named[], most: number): Going[] {
  const whole = new Map<Item, Going & { at: number }>(), rest = new Map<Item, Going>();
  for (const { item, songs, at } of runs(albums, history)) {
    if (!item) continue;
    const g = whole.get(item), soon = g && at - g.at < 21 * DAY, again = [...songs].some((t) => g?.heard.has(t));
    // Hearing it from an earlier song again is starting over, and so is coming back weeks later.
    if (songs.size > 1) whole.set(item, { kind: "albums", item, at, heard: soon && !again ? new Set([...g.heard, ...songs]) : songs });
    // A favourite on its own says nothing about how far the album is, but one not heard yet does.
    else if (soon && !again) whole.set(item, { ...g, at, heard: new Set([...g.heard, ...songs]) });
    else if (!g) rest.set(item, { kind: "albums", item, at, heard: new Set(), passing: true });
  }
  const lists = recent.flatMap((r): Going[] => {
    const same = playlists.filter((i) => i.t === r.t), item = same.find((i) => (i.s ?? "") === (r.s ?? "")) ?? same[0];
    return item ? [{ kind: "playlists", item, at: r.at, heard: new Set() }] : [];
  });
  const late = (a: Going, b: Going) => b.at! - a.at!, out = [...whole.values(), ...lists.filter((g) => g.at)].sort(late);
  // hum didn't always keep when a playlist was played, only in which order: those go in between.
  lists.filter((g) => !g.at).forEach((g, i) => out.splice(i * 3 + 1, 0, g));
  return [...out, ...[...rest.values()].filter((g) => !whole.has(g.item)).sort(late)].slice(0, most);
}

export type Often = { p: Play; n: number };
/** The songs played most lately: over a month, or longer when there's too little to go on. Songs
 *  that were skipped don't count. */
export function onRepeat(history: Play[], now: number, most = 10): Often[] {
  let l: Often[] = [];
  for (const days of [30, 90, Infinity]) {
    const m = new Map<string, Often>();
    for (let i = history.length - 1; i >= 0 && history[i].at > now - days * DAY; i--) {
      const p = history[i];
      if (p.d && (p.s ?? 0) < p.d / 2) continue;
      const k = `${plain(p.t)}\u0001${plain(p.a)}`, o = m.get(k);
      if (o) o.n++;
      else m.set(k, { p, n: 1 });
    }
    // The map has the latest first, and that stays so among those with as many plays.
    l = [...m.values()].filter((o) => o.n > 1).sort((a, b) => b.n - a.n).slice(0, most);
    if (l.length === most) break;
  }
  return l;
}

/** "Yesterday", "Monday" or "19 Dec": when something was, in as few words as it takes. */
export function dayOf(at: number, now = new Date()): string {
  const d = new Date(at * 1000), n = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 864e5);
  if (n < 2) return n < 1 ? "Today" : "Yesterday";
  if (n < 7) return d.toLocaleDateString(undefined, { weekday: "long" });
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { day: "numeric", month: "short" } : { month: "short", year: "numeric" });
}
