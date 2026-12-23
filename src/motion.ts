// Movement, in Kal's manner: short, soft, and always saying where something came from or went.
import { flushSync } from "react-dom";

export const EASE = "cubic-bezier(.2,.7,.2,1)";
/** Set by the Movement switch in Settings; Windows' own animation setting counts too. */
export const still = () => document.documentElement.dataset.still === "yes" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const BIG = ".hero > .cover, .sleeve, .bigcover > .cover, .giant .line > .cover, .beside > .cover";
const SMALL = ".tile .cover, .spine.open > .cover, .row .cover, .playingnow .cover";
type Spot = { el: HTMLElement; r: DOMRect; src: string; k: string; round: string };

function spots(where: string): Spot[] {
  const box = document.querySelector("main")?.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(where)].flatMap((el) => {
    const r = el.getBoundingClientRect(), img = el.querySelector("img"), k = el.dataset.k;
    // Only what can be seen: long lists keep a few rows drawn above and below.
    const seen = r.width > 0 && r.bottom > (box?.top ?? 0) && r.top < (box?.bottom ?? innerHeight);
    if (!seen || !k) return [];
    // Sizes differ by a scale, so round corners are told in parts of the width.
    const round = getComputedStyle(el).borderRadius;
    return [{ el, r, src: img?.currentSrc ?? "", k, round: round.includes("%") ? round : `${((parseFloat(round) || 0) / r.width) * 100}%` }];
  });
}

/** Changes the page, moving the new one in: "on" from the right, "back" from the left, "to"
 *  straight ahead. A cover that's on both pages travels from one place to the other. */
export function turn(how: "on" | "back" | "to", change: () => void) {
  if (still()) return change();
  const big = spots(BIG), small = spots(SMALL);
  flushSync(change);
  const now = spots(BIG);
  // Into a page the small cover grows; out of one the big cover goes back where it came from.
  const pair = (from: Spot[], to: Spot[]) => to.flatMap((t) => from.filter((f) => f.k === t.k && f.src).map((f) => [f, t] as const))[0];
  const flight = now.length ? pair([...big, ...small], now) : pair(big, spots(SMALL));
  if (flight) fly(...flight);
  const x = how === "on" ? 28 : how === "back" ? -28 : 0;
  document.querySelector("main > *:not(.nowbar)")?.parentElement?.animate(
    [{ opacity: 0.2, transform: x ? `translateX(${x}px)` : "scale(.985)" }, { opacity: 1, transform: "none" }],
    { duration: 300, easing: EASE },
  );
}

function fly(from: Spot, to: Spot) {
  const ghost = document.createElement("img");
  ghost.src = from.src;
  ghost.className = "flying";
  Object.assign(ghost.style, { left: `${to.r.left}px`, top: `${to.r.top}px`, width: `${to.r.width}px`, height: `${to.r.height}px`, borderRadius: to.round });
  document.body.append(ghost);
  to.el.style.visibility = "hidden";
  const a = ghost.animate(
    [{ transform: `translate(${from.r.left - to.r.left}px, ${from.r.top - to.r.top}px) scale(${from.r.width / to.r.width}, ${from.r.height / to.r.height})`, borderRadius: from.round }, { transform: "none", borderRadius: to.round }],
    { duration: 380, easing: EASE },
  );
  a.onfinish = a.oncancel = () => {
    to.el.style.visibility = "";
    ghost.remove();
  };
}

/** A list that has been put in another order, or another shape. */
export function settle(el: Element | null | undefined) {
  if (!still()) el?.animate([{ opacity: 0.25, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE });
}
