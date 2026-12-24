// Changing the queue, worked out without the screen. The first song is the one that's playing and
// stays where it is. See Queue.tsx, and lineup.rs for how Roon hears of it.
import type { QueueItem } from "./types";

/** As the Rust side takes it. */
export type Change = { remove: { ids: number[] } } | { move: { ids: number[]; to: number; before: boolean } } | "clear" | "empty";

/** Puts `ids` in front of the song at `at` in the queue as it is now, or behind them all. Nothing if
 *  that leaves everything where it was. */
export function moveTo(q: QueueItem[], ids: number[], at: number): Change | undefined {
  const some = new Set(ids), move = q.slice(1).filter((i) => some.has(i.queue_item_id)).map((i) => i.queue_item_id);
  // What they come to stand behind. There always is one: the song that's playing.
  const to = q.slice(0, Math.max(1, at)).filter((i, n) => n === 0 || !some.has(i.queue_item_id)).at(-1);
  if (!move.length || !to) return;
  const change: Change = { move: { ids: move, to: to.queue_item_id, before: false } };
  return after(q, change).every((i, n) => i === q[n]) ? undefined : change;
}

/** The queue once it's changed. */
export function after(q: QueueItem[], c: Change): QueueItem[] {
  if (c === "clear") return q.slice(0, 1);
  if (c === "empty") return [];
  if ("remove" in c) return q.filter((i) => !c.remove.ids.includes(i.queue_item_id));
  const { ids, to, before } = c.move, rest = q.filter((i) => !ids.includes(i.queue_item_id)), n = rest.findIndex((i) => i.queue_item_id === to);
  if (n < 0) return q;
  rest.splice(n + (before ? 0 : 1), 0, ...ids.flatMap((id) => q.find((i) => i.queue_item_id === id) ?? []));
  return rest;
}
