// Dragging a line of a list to another place in it, with the mouse.
import type { PointerEvent } from "react";

/** In front of which line it would go, and where the mouse is. */
export type Spot = { at: number; x: number; y: number };

/** Follows the mouse from a press on a line. The lines are what in `box` has a `data-id`, and nothing
 *  goes in front of the first `fixed` of them. `over` hears where it would go, and null at the end.
 *  Gives the way to stop it early. */
export function carry(e: PointerEvent, o: { box: HTMLElement; /** What scrolls, if not the box. */ scroller?: HTMLElement; fixed?: number; /** How far up it goes on by itself. */ top?: number; over: (s: Spot | null) => void; drop: (at: number) => void }): () => void {
  const { box, scroller = box, fixed = 0 } = o, top = Math.min(o.top ?? 0, scroller.scrollTop), from = { x: e.clientX, y: e.clientY };
  let now: Spot | null = null, frame = 0, last = from;
  const place = () => {
    const rows = [...box.querySelectorAll<HTMLElement>(":scope > [data-id]")];
    const at = rows.findIndex((r, n) => n >= fixed && last.y < r.getBoundingClientRect().top + r.offsetHeight / 2);
    o.over((now = { at: at < 0 ? rows.length : at, ...last }));
  };
  // Near an end the list goes on by itself.
  const roll = () => {
    const b = scroller.getBoundingClientRect(), by = last.y < b.top + 48 ? last.y - b.top - 48 : last.y > b.bottom - 48 ? last.y - b.bottom + 48 : 0;
    if (by) scroller.scrollTop = Math.max(top, scroller.scrollTop + Math.max(-14, Math.min(14, by / 4))), place();
    frame = requestAnimationFrame(roll);
  };
  const moved = (e: globalThis.PointerEvent) => {
    last = { x: e.clientX, y: e.clientY };
    if (!now && Math.hypot(last.x - from.x, last.y - from.y) < 5) return;
    if (!now) frame = requestAnimationFrame(roll);
    place();
  };
  const end = (drop: boolean) => {
    stop();
    if (!now) return;
    // The click that ends a drag isn't one on the line.
    const eat = (e: Event) => (e.preventDefault(), e.stopPropagation());
    addEventListener("click", eat, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", eat, true));
    if (drop) o.drop(now.at);
  };
  const up = () => end(true), off = () => end(false);
  const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && now && (e.stopPropagation(), end(false));
  const stop = () => {
    cancelAnimationFrame(frame);
    removeEventListener("pointermove", moved);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", off);
    removeEventListener("blur", off);
    removeEventListener("keydown", key, true);
    o.over(null);
  };
  addEventListener("pointermove", moved);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", off);
  addEventListener("blur", off);
  addEventListener("keydown", key, true);
  return stop;
}
