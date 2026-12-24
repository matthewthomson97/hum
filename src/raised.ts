// What opens from the bar (rooms, stream quality, the sleep timer and the lyrics), and where it goes.

/** In the cover's colours, with no box at all, or down the side where the queue is. */
export type Raised = "tint" | "fade" | "side";
export const RAISED: [Raised, string][] = [["tint", "Tinted panel"], ["fade", "No box"], ["side", "At the side"]];

const OURS = ["rooms", "quality", "sleep"] as const;
type Ours = (typeof OURS)[number];
export const isOurs = (popup: string | null): popup is Ours => OURS.includes(popup as Ours);

type Open = { popup: string | null; lyricsOpen: boolean; queueOpen: boolean; now: boolean };
/** Down the side they take turns with the queue: what was opened last is there, and the queue is back
 *  once that's closed. An ultrawide window has room for both. Nothing for `panel` when it isn't there. */
export function columns(s: Open, way: Raised, roomy: boolean): { panel: Ours | "lyrics" | null; queue: boolean } {
  const panel = way !== "side" ? null : isOurs(s.popup) ? s.popup : s.lyricsOpen && !s.now ? "lyrics" : null;
  return { panel, queue: s.queueOpen && (!panel || roomy) };
}

/** An ultrawide window, and not just a low one. */
export const isRoomy = (w: number, h: number) => w >= 1700 && w / h >= 2.1;

/** What the queue's button does: a queue that's waiting behind something else comes forward. */
export function flipQueue(s: Open, way: Raised, roomy: boolean): Partial<Open> {
  const { panel, queue } = columns(s, way, roomy);
  if (queue) return { queueOpen: false };
  return panel && !roomy ? { queueOpen: true, popup: null, lyricsOpen: s.now && s.lyricsOpen } : { queueOpen: true };
}
/** And that of the lyrics. */
export function flipLyrics(s: Open, way: Raised, roomy: boolean): Partial<Open> {
  const { panel } = columns(s, way, roomy);
  return panel && panel !== "lyrics" ? { lyricsOpen: true, popup: null } : { lyricsOpen: !s.lyricsOpen };
}
