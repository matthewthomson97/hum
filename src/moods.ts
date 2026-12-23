// The playlists made for a mood. Every one is kept, so asking for the same thing opens it again.
import type { MoodList, MoodSong } from "./types";

/** How many are kept without being saved. */
const RECENT = 30;
/** How many earlier versions of one stay. */
const VERSIONS = 5;

const plain = (q: string) => q.trim().toLowerCase().replace(/[\s.!?]+/g, " ").trim();
/** The one made for this before. */
export const known = (l: MoodList[], q: string) => l.find((x) => plain(x.q) === plain(q));

/** Lists from before 0.5, which only kept those that were saved. */
export const adopt = (l: MoodList[], id: () => string): MoodList[] => l.map((x) => ({ ...x, id: x.id || id(), saved: x.saved ?? true, n: x.n ?? x.songs.length }));

/** Puts one in, in place of what it was, and lets go of the oldest that weren't saved. */
export function keep(l: MoodList[], one: MoodList): MoodList[] {
  let recent = 0;
  const all = l.some((x) => x.id === one.id) ? l.map((x) => (x.id === one.id ? one : x)) : [one, ...l];
  return all.filter((x) => x.saved || x.id === one.id || ++recent < RECENT);
}

/** The songs that show. The best come first in the list itself, so a short one has those; then it
 *  goes the way the moment does, without two of one artist in a row where that can be helped. */
export function shown(l: MoodList): MoodSong[] {
  const songs = l.songs.slice(0, l.n);
  if (l.way !== "up" && l.way !== "down") return songs;
  const by = l.way === "up" ? 1 : -1, who = (s: MoodSong) => s.of.split("\u0001")[1] ?? "";
  const left = songs.map((s, i) => ({ s, i })).sort((a, b) => by * ((a.s.e ?? 5) - (b.s.e ?? 5)) || a.i - b.i).map((x) => x.s), out: MoodSong[] = [];
  while (left.length) {
    const i = left.findIndex((s) => !who(s) || out.slice(-2).every((o) => who(o) !== who(s)));
    // Someone further on would break the rise more than two in a row do.
    out.push(...left.splice(i >= 0 && i < 8 ? i : 0, 1));
  }
  return out;
}
/** Puts another new song in the place of this one, or just takes it out when there are none left. */
export function swapped(l: MoodList, s: MoodSong): MoodList {
  const [next, ...spare] = l.spare ?? [];
  return next ? { ...l, spare, songs: l.songs.map((x) => (x === s ? next : x)) } : { ...l, songs: l.songs.filter((x) => x !== s) };
}
/** New songs for the same mood; what was there stays within reach. */
export const refreshed = (l: MoodList, songs: MoodSong[], all: boolean, at: number): MoodList => ({ ...l, songs, all, at, before: [l.songs, ...(l.before ?? [])].slice(0, VERSIONS) });
/** Goes to the version before, and from the first one round to the newest. */
export function previous(l: MoodList): MoodList {
  const [songs, ...rest] = l.before ?? [];
  return songs ? { ...l, songs, all: false, before: [...rest, l.songs] } : l;
}
