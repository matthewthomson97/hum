// The playlists made for a mood. Every one is kept, so asking for the same thing opens it again.
import type { MoodList, MoodSong, MoodState, Route } from "./types";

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

/** What's different between two of these, by the same objects: the ones to put in, and those that went. */
export const changes = (was: MoodList[], now: MoodList[]) => ({ put: now.filter((x) => !was.includes(x)), gone: was.filter((x) => !now.some((y) => y.id === x.id)).map((x) => x.id) });

/** Who's on a song, as hum compares names. Lists from before only know the album's artist. */
export const who = (s: MoodSong): string[] => {
  const by = s.who ?? [` ${(s.of.split("\u0001")[1] ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `];
  return by.filter((w) => w.trim());
};

/** The songs that show. The best come first in the list itself, so a short one has those; then it
 *  goes the way the moment does, without two of one artist in a row where that can be helped. */
export function shown(l: MoodList): MoodSong[] {
  const songs = l.songs.slice(0, l.n);
  if (l.way !== "up" && l.way !== "down") return songs;
  const by = l.way === "up" ? 1 : -1, has = (o: MoodSong, s: MoodSong) => who(o).some((w) => who(s).includes(w));
  const left = songs.map((s, i) => ({ s, i })).sort((a, b) => by * ((a.s.e ?? 5) - (b.s.e ?? 5)) || a.i - b.i).map((x) => x.s), out: MoodSong[] = [];
  // Nobody can be further apart than their number of songs lets them.
  const most = Math.max(1, ...left.map((s) => left.filter((o) => has(o, s)).length)), gaps = [8, 5, 3, 2, 1].filter((g) => (g + 1) * (most - 1) < left.length);
  while (left.length) {
    // Someone further on would break the rise more than two close together do.
    const near = left.slice(0, 8), i = gaps.map((gap) => near.findIndex((s) => !out.slice(-gap).some((o) => has(o, s)))).find((x) => x >= 0);
    out.push(...left.splice(i ?? 0, 1));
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

/** Whether the Mood page is what's looked at. */
export const onMood = (s: { now: boolean; routes: Route[] }) => !s.now && s.routes[s.routes.length - 1].at === "mood";
/** Whether the model holds back for a game, or for what else fills the screen. */
export const leftToGame = (m: MoodState) => m.game !== null && !m.anyway;

export type Sign = { of: "making" | "getting" | "rating" | "ready"; text: string; title: string; waits?: boolean };
/** What the title bar says about the model on every page, or nothing. `ready` is what was asked for
 *  when a playlist got done meanwhile. What was paused by hand needs no reminder. */
export function signOf(m: MoodState | null, making: boolean, ready?: string): Sign | null {
  if (!m) return null;
  const waits = leftToGame(m), why = `Waiting for ${m.game || "what fills the screen"}`;
  if (making) return waits ? { of: "making", text: "Playlist waits", title: why, waits } : { of: "making", text: "Making a playlist", title: "The model is picking songs" };
  if (ready !== undefined) return { of: "ready", text: "Playlist ready", title: `Open “${ready}”` };
  if (m.stage === "getting") return { of: "getting", text: `Model ${Math.floor((m.done / m.size) * 100)}%`, title: "Downloading the model for mood playlists" };
  if (m.stage === "checking") return { of: "getting", text: "Checking the model", title: "The model for mood playlists has been downloaded" };
  if (!m.on || m.stage !== "ready" || m.rated >= m.albums || m.paused === "you") return null;
  const n = `${m.rated.toLocaleString()} of ${m.albums.toLocaleString()} albums`;
  if (waits) return { of: "rating", text: m.game ? "Paused for a game" : "Paused", title: `${why}, ${n} rated`, waits };
  return m.rating ? { of: "rating", text: "Rating albums", title: `${n} rated` } : null;
}
