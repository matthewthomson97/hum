// What the left menu unfolds to: the last few things played of each kind.
import { inLine, peopleIn } from "./artists";
import { finder } from "./finding";
import type { Item, Kind, List, Play, Ref, Step } from "./types";

export type Named = { t: string; s?: string; /** When, in seconds since 1970. Not known for what was played before 0.7. */ at?: number };
/** What was played by name, latest first. Songs are in the history, but not the playlist, genre or
 *  station they were started from. */
export type Recent = Partial<Record<Kind, Named[]>>;
export const FOLDS: Kind[] = ["albums", "artists", "playlists", "genres", "radio"];
export const MOST = 5;
const KEPT = 12;

/** The playlist, genre or station this is, or is inside of. */
function headOf(r: Ref): [Kind, Step] | undefined {
  const own = ({ playlists: "playlists", genres: "genres", internet_radio: "radio" } as Record<string, Kind>)[r.h];
  if (own) return r.path[0] && [own, r.path[0]];
  const group = r.path[0]?.t.toLowerCase();
  if ((r.h === "search" || r.h === "browse") && (group === "playlists" || group === "genres") && r.path[1]) return [group, r.path[1]];
}

/** The same with these added in front, or itself when there's nothing to remember. */
export function remember(was: Recent, refs: Ref[], at?: number): Recent {
  let now = was;
  const done = new Set<string>();
  for (const r of refs) {
    const head = headOf(r);
    if (!head) continue;
    const [kind, { t, s }] = head, key = `${kind}|${t}|${s ?? ""}`;
    if (done.has(key)) continue;
    done.add(key);
    now = { ...now, [kind]: [{ t, s, ...(at && { at }) }, ...(now[kind] ?? []).filter((x) => x.t !== t || (x.s ?? "") !== (s ?? ""))].slice(0, KEPT) };
  }
  return now;
}

/** What to show for one kind, and what that is: the last played, or until there are any, the
 *  latest additions or simply the first of the list. */
export function lately(kind: Kind, list: List, history: Play[], recent: Recent): { what: string; items: Item[] } {
  const { items } = list, out = new Set<Item>();
  if (kind === "albums" || kind === "artists") {
    const album = kind === "albums" ? finder(items) : undefined, people = peopleIn(album ? [] : items);
    for (let n = history.length - 1; n >= 0 && out.size < MOST; n--) {
      const i = album ? album(history[n]) : inLine(people, history[n].a, history[n].al)[0];
      if (i) out.add(i);
    }
  } else
    for (const r of recent[kind] ?? []) {
      // The line under a playlist can change, such as its number of songs.
      const same = items.filter((i) => i.t === r.t), i = same.find((x) => (x.s ?? "") === (r.s ?? "")) ?? same[0];
      if (i && out.size < MOST) out.add(i);
    }
  if (out.size) return { what: "Recently played", items: [...out] };
  const when = list.added ?? list.seen ?? [], fresh = items.filter((i) => when[i.i]).sort((a, b) => when[b.i] - when[a.i]);
  return fresh.length ? { what: "Recently added", items: fresh.slice(0, MOST) } : { what: "From your library", items: items.slice(0, MOST) };
}
