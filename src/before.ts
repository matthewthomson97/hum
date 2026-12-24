// What was played before the song that's on now, for the list above the queue.
import type { Play } from "./types";
import { isSame } from "./versions";

/** A room keeps its songs when others join it: Roon then calls it "Kitchen + 1". */
const room = (z: string) => z.replace(/ \+ .*$/, "");

/** The last songs heard in this room, the latest at the end. The one that's on is in the history after
 *  half a minute, and isn't something from before yet. */
export function before(history: Play[], zone: string, now?: { line1: string; line2?: string; line3?: string }, most = 100): Play[] {
  const out: Play[] = [], here = room(zone);
  let first = !!now;
  for (let n = history.length - 1; n >= 0 && out.length < most; n--) {
    const p = history[n];
    if (room(p.z) !== here) continue;
    if (!first || !isSame(now!, p, false)) out.push(p);
    first = false;
  }
  return out.reverse();
}
