// Which rows of a long list are drawn. A page redrawn for every bit it's scrolled drops pictures, so
// rows are only added and taken away as they come and go, and well before they're in sight.
import { ease } from "./skip";

/** When something was last scrolled. */
let at = -Infinity;
if (typeof addEventListener === "function") addEventListener("scroll", () => void (at = performance.now()), { capture: true, passive: true });
export const sinceScroll = () => performance.now() - at;

export type Span = { from: number; to: number };
/** At least this many rows beyond what's in sight, and in the end about this many pixels. Each redraw
 *  goes at most `STEP` rows further, so the extra ones never all come at once. */
const LEAST = 2, AHEAD = 480, STEP = 2;

/** The rows to draw with the window `h` high and `y` below the top of the first of `rows`. `was` is what's drawn now. */
export function span(y: number, h: number, rh: number, rows: number, was?: Span | null): Span {
  const top = Math.floor(y / rh), end = Math.ceil((y + h) / rh), ahead = Math.max(LEAST, Math.ceil(AHEAD / rh));
  let from = top - LEAST, to = end + LEAST;
  // After a jump there's nothing to go on from.
  if (was && was.from < end && was.to > top) (from = Math.min(from, Math.max(top - ahead, was.from - STEP))), (to = Math.max(to, Math.min(end + ahead, was.to + STEP)));
  from = Math.min(rows, Math.max(0, from));
  return { from, to: Math.max(from, Math.min(rows, to)) };
}

/** Lets a wheel that turns up and down move something sideways. The browser eases only its own way, so a
 *  notch is eased here. A touchpad's small moves already come smoothly, and are followed as they are. */
export function sideways(slow = 70) {
  let to = 0, at = 0, last = 0, id = 0;
  const stop = () => (cancelAnimationFrame(id), (id = 0));
  const wheel = (el: HTMLElement, e: { deltaY: number; deltaMode: number }, still: boolean) => {
    const by = e.deltaMode ? e.deltaY * 34 : e.deltaY, fine = !e.deltaMode && Math.abs(by) < 50;
    if (fine || still) return stop(), void (el.scrollLeft += by);
    if (!id) (to = at = el.scrollLeft), (last = performance.now());
    to = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, to + by));
    if (id) return;
    const step = () => {
      const t = performance.now();
      // Somebody else moved it, with the bar for one.
      if (Math.abs(el.scrollLeft - at) > 3) return void (id = 0);
      at = ease(at, to, Math.min(100, t - last), slow);
      if (Math.abs(at - to) < 0.5) at = to;
      last = t;
      el.scrollLeft = at;
      id = at === to ? 0 : requestAnimationFrame(step);
    };
    id = requestAnimationFrame(step);
  };
  return { wheel, stop };
}
