// Plays songs that are only known by name, such as those of a day last week. Roon has no address for
// them, so each is searched for and added on its own.
import { get, say, set } from "./store";
import { playSong } from "./things";

type Song = { t: string; a: string };
/** With more, the start would be long forgotten by the time the last one is in. */
export const REPLAY = 50;
let turn = 0;

/** Plays the first of them and adds the rest behind it, or adds them all. */
export async function replay(songs: Song[], act: "now" | "queue" = "now") {
  const me = ++turn, l = songs.slice(0, REPLAY), room = get().zone?.zone_id;
  if (!room) return say("Pick a room to play in first.", true);
  let missed = 0, first = act === "now";
  for (let n = 0; n < l.length; n++) {
    if (n) {
      // "Stop", or something else being played, clears the notice. The room can't change halfway.
      if (me !== turn || !get().job || get().zone?.zone_id !== room) return me === turn && set({ job: null });
    }
    if (await playSong(l[n], first ? "now" : "queue", true)) first = false;
    else missed++;
    if (me !== turn) return;
    // Playing the first one clears the notice, which may take a moment to arrive.
    if (!n && l.length > 1) await new Promise((r) => setTimeout(r, 150));
    if (l.length > 1 && (!n || get().job)) set({ job: n + 1 < l.length ? { done: n + 1, total: l.length } : null });
  }
  if (missed) say(missed === l.length ? "Couldn't find these in Roon." : `${missed} of them couldn't be found in Roon.`, true);
  else if (act === "queue") say("Added to end of queue");
}
