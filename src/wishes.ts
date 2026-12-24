// Adding to the library and to playlists, worked out without the screen: see Adding.tsx.
import { song } from "./logic";
import type { Item, Ref } from "./types";

/** A song or album by name, for TIDAL to find it by. */
export type Wish = { t: string; s: string; /** The album a song is on. */ al?: string };
/** How many went in, how many were there already, and what TIDAL doesn't have. */
export type Added = { added: number; already: number; missing: string[] };

const inAlbum = (r: Ref) => (r.h === "albums" && r.path.length === 2 ? r.path[0] : r.h === "search" && r.path.length > 2 ? r.path[r.path.length - 2] : undefined);
/** Something in a list, by its address. Songs on an album's page can leave out who they're by. */
export function wishOf(r: Ref, by?: string, al?: string): Wish | undefined {
  const it = r.path[r.path.length - 1], home = inAlbum(r);
  const s = it?.s ?? by ?? home?.s, on = al ?? home?.t;
  return it && s ? { t: song(it.t).t, s, ...(on && { al: on }) } : undefined;
}
/** Whether this is an album: one of the library's, an artist's, or one that search found. */
export const isAlbum = (r: Ref, i: Item) =>
  i.h !== "action_list" && i.h !== "action" && !!i.s && ((r.h === "albums" && r.path.length === 1) || (r.h === "artists" && r.path.length === 2) || /^albums$/i.test(r.path[r.path.length - 2]?.t ?? ""));
/** What Roon lists as the library's is there already. */
export const isMine = (r: Ref) => /^(albums|artists|genres)$/.test(r.h) || (r.h === "browse" && r.path[0]?.t === "Library");

const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;
/** What to say about it. `where` is a playlist's name, or nothing for the library. */
export function outcome(r: Added, l: Wish[], one: "song" | "album", where?: string): { text: string; bad: boolean } {
  const to = where ? `“${where}”` : "your library", name = l.length === 1 ? `“${l[0].t}”` : "", all = r.added + r.already;
  // Of an album that goes on a playlist, it's the songs that count.
  const kind = where ? "song" : one, lost = r.missing.length, gone = lost === 1 && r.missing[0] ? `“${r.missing[0]}”` : lost === l.length && lost > 1 ? "any of them" : count(lost, one);
  if (!all) return { text: `TIDAL doesn’t have ${gone}, so hum can’t add ${lost === 1 ? "it" : "them"}.`, bad: true };
  const but = lost ? ` TIDAL doesn’t have ${gone}.` : "";
  if (!r.added) return { text: `${name || (all === 1 ? "That" : `All ${all.toLocaleString()}`)} ${name || all === 1 ? "is" : "are"} ${where ? "on" : "in"} ${to} already.${but}`, bad: !!lost };
  const had = r.already ? ` ${r.already.toLocaleString()} ${r.already === 1 ? "was" : "were"} there already.` : "";
  return { text: `Added ${name || count(r.added, kind)} to ${to}. Roon shows it once it has synced with TIDAL.${had}${but}`, bad: !!lost };
}
