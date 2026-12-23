// What the views show as playing. It follows Roon, but not until the pictures of the next song are in,
// so that all of it changes in one go. Skipping on and on goes straight to where it ends.
import { useEffect, useRef } from "react";
import { coversOf } from "./bits";
import { dyed } from "./Disc";
import { get, set, use, wentBack } from "./store";
import type { Zone } from "./types";

type Playing = NonNullable<Zone["now_playing"]>;
export const idOf = (n?: Playing) => (n ? [n.image_key, n.three_line.line1, n.three_line.line2, n.three_line.line3].join("\u0001") : "");
/** Whether what's shown is what's playing, or the pictures for that are still on their way. */
export const settled = () => idOf(get().shown) === idOf(get().zone?.now_playing);
export const useShown = () => use((s) => s.shown);

/** How long the old song can stay up, and how long a skip waits for the next one when they come fast. */
const MOST = 900, QUICK = 220;

/** Keeps the scene. `make` gets the background ready for a cover, and returns what puts it up. */
export function useScene(make: (k?: string) => Promise<() => void>, look: unknown) {
  const n = use((s) => s.zone?.now_playing), id = idOf(n), len = n?.length, queue = use((s) => s.queue), asked = useRef(0);
  const latest = useRef(make);
  latest.current = make;
  useEffect(() => {
    const now = performance.now(), quick = now - asked.current < 350, first = !get().shown || !n;
    asked.current = now;
    let over = false, up = false, put: (() => void) | undefined;
    const show = () => {
      if (over || up) return;
      up = true;
      const s = get();
      // Going back is told by the button, or by the song that was on being ahead again.
      const was = s.shown?.three_line, head = s.queue[0]?.queue_item_id;
      const back = performance.now() - wentBack() < 5000 || (!!was && !s.line.some((q) => q.queue_item_id === head) && s.queue.slice(1, 12).some((q) => q.three_line.line1 === was.line1 && q.three_line.line3 === was.line3));
      set({ shown: s.zone?.now_playing, line: s.queue, back });
      put?.();
    };
    const back = latest.current(n?.image_key).then((p) => (up && !over ? p() : void (put = p)));
    if (first || idOf(get().shown) === id) show();
    const t = setTimeout(show, MOST);
    Promise.all([back, n?.image_key && coversOf(n.image_key), n?.image_key && dyed(n.image_key), quick && new Promise((r) => setTimeout(r, QUICK))]).then(show, show);
    return () => (clearTimeout(t), void (over = true));
  }, [id, look]);
  useEffect(() => {
    if (settled()) set({ shown: n });
  }, [len]);
  // Roon tells the queue apart from the song, before or after it. It waits for the song.
  useEffect(() => {
    const s = get(), head = queue[0]?.three_line.line1;
    if (s.line === queue) return;
    if (!head || !s.line.length || !s.shown || (settled() && head === s.shown.three_line.line1)) return set({ line: queue });
    const t = setTimeout(() => set({ line: get().queue }), MOST);
    return () => clearTimeout(t);
  }, [queue]);
}
