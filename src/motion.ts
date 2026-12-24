// Movement, in Kal's manner: short, soft, and always saying where something came from or went.
import { flushSync } from "react-dom";

export const EASE = "cubic-bezier(.2,.7,.2,1)";
/** Set by "Move smoothly" in Settings, Look; Windows' own animation setting counts too. */
export const still = () => document.documentElement.dataset.still === "yes" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const BIG = ".hero > .cover, .sleeve, .bigcover > .cover, .giant > .cover";
const SMALL = ".tile .cover, .spine.open > .cover, .row .cover, .playingnow .cover";
const PLAYING = ".playingnow .cover";
type Spot = { el: HTMLElement; r: DOMRect; src: string; k: string; round: string };

function spots(where: string): Spot[] {
  const box = document.querySelector("main")?.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(where)].flatMap((el) => {
    const r = el.getBoundingClientRect(), img = el.querySelector("img"), k = el.dataset.k;
    // Only what can be seen: long lists keep a few rows drawn above and below. What's playing always is.
    const seen = r.width > 0 && (!!el.closest(".playingnow") || (r.bottom > (box?.top ?? 0) && r.top < (box?.bottom ?? innerHeight)));
    if (!seen || !k) return [];
    // Sizes differ by a scale, so round corners are told in parts of the width.
    const round = getComputedStyle(el).borderRadius;
    return [{ el, r, src: img?.currentSrc ?? "", k, round: round.includes("%") ? round : `${((parseFloat(round) || 0) / r.width) * 100}%` }];
  });
}

/** Changes the page, moving the new one in: "on" from the right, "back" from the left, "to"
 *  straight ahead. A cover that's on both pages travels from one place to the other. */
export function turn(how: "on" | "back" | "to" | "open" | "close", change: () => void) {
  if (still()) return change();
  const full = how === "open" || how === "close", old = full ? keep() : [];
  const big = spots(BIG), small = spots(SMALL);
  flushSync(change);
  const now = spots(BIG);
  // Into a page the small cover grows; out of one the big cover goes back where it came from.
  const pair = (from: Spot[], to: Spot[]) => to.flatMap((t) => from.filter((f) => f.k === t.k && f.src).map((f) => [f, t] as const))[0];
  const flight = now.length ? pair([...big, ...small], now) : pair(big, [...(full ? spots(PLAYING) : []), ...spots(SMALL)]);
  if (flight) fly(...flight);
  // The cover flies across on its own, so the old picture leaves a gap for it.
  if (flight) for (const { copy } of old) for (const c of copy.querySelectorAll<HTMLElement>("[data-k]")) if (c.dataset.k === flight[0].k) c.style.visibility = "hidden";
  if (full) return swap(how === "open", old);
  const x = how === "on" ? 28 : how === "back" ? -28 : 0;
  document.querySelector("main > *:not(.nowbar)")?.parentElement?.animate(
    [{ opacity: 0.2, transform: x ? `translateX(${x}px)` : "scale(.985)" }, { opacity: 1, transform: "none" }],
    { duration: 300, easing: EASE },
  );
}

/** Windows jumps straight to full screen, so fade across the jump. */
export async function across(change: () => Promise<unknown>) {
  const app = document.querySelector(".app");
  if (still() || !app) return void (await change());
  const out = app.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: "ease-in", fill: "forwards" });
  try {
    await out.finished;
    await change();
  } finally {
    app.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE });
    out.cancel();
  }
}

/** Pictures of the panels about to go, laid exactly where they were. */
function keep() {
  return [...document.querySelectorAll<HTMLElement>(".app > main, .app > .side")].map((el) => {
    const r = el.getBoundingClientRect(), copy = el.cloneNode(true) as HTMLElement;
    Object.assign(copy.style, { position: "fixed", left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, margin: "0", zIndex: "4", pointerEvents: "none" });
    copy.inert = true;
    const scrolled = [...el.querySelectorAll("*")].map((e, i) => [i, e.scrollTop, e.scrollLeft]).filter(([, y, x]) => y || x);
    return { copy, scrolled };
  });
}

/** Now playing rises over the library, and sinks away from it again. */
function swap(open: boolean, old: ReturnType<typeof keep>) {
  const time = { duration: 400, easing: EASE }, low = "translateY(7%)", far = "scale(.975)";
  for (const el of document.querySelectorAll(".app > main, .app > .side"))
    el.animate([{ opacity: 0, transform: open ? low : far }, { opacity: 0, offset: 0.12 }, { opacity: 1, transform: "none" }], time);
  for (const { copy, scrolled } of old) {
    document.body.append(copy);
    const all = copy.querySelectorAll("*");
    for (const [i, y, x] of scrolled) all[i].scrollTo(x, y);
    copy.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: open ? far : low }], { ...time, duration: 200, fill: "forwards" }).onfinish = () => copy.remove();
  }
}

/** The cover of what's playing goes to another place in the frame, growing or shrinking on the way. */
export function regrow(change: () => void) {
  if (still()) return change();
  const [from] = spots(PLAYING);
  flushSync(change);
  const [to] = spots(PLAYING);
  if (from && to) fly(from, to);
}

let pen: CanvasRenderingContext2D | null;
/** How wide a title is at each pixel of size, set the way titles are. */
export function titleWidth(s: string) {
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = `800 100px "DM Sans", "Segoe UI", sans-serif`;
  return pen.measureText(s).width / 100 - 0.035 * s.length;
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
