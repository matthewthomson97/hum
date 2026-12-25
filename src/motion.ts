import { mac } from "./platform";
// Movement, in Kal's manner: short, soft, and always saying where something came from or went.
import { flushSync } from "react-dom";

export const EASE = "cubic-bezier(.2,.7,.2,1)";
/** Set by "Move smoothly" in Settings, Look; Windows' own animation setting counts too. */
export const still = () => document.documentElement.dataset.still === "yes" || matchMedia("(prefers-reduced-motion: reduce)").matches;

const BIG = ".hero > .cover, .sleeve, .bigcover > .cover, .giant > .cover";
const SMALL = ".tile .cover, .spine.open > .cover, .row .cover, .playingnow .cover";
const PLAYING = ".playingnow .cover";
const BEDS = ":is(.tile, .whole-tile, .row):is(:hover, :focus-within, .playing)";
/** `shade` is how the picture itself is darkened, `ring` the fine line around it, `bed` the lit box it lies in. */
type Spot = { el: HTMLElement; r: DOMRect; src: string; k: string; round: string; shadow: string; shade: string; ring: boolean; bed?: { r: DOMRect; colour: string; round: string } };
/** Where the last cover left from: with the same one there twice, it goes back to its own place. */
let home: { k: string; r: DOMRect } | null = null;
/** The cover that's on its way. Turned back halfway, it goes on from where it is. */
let air: { k: string; ghost: HTMLElement; land: () => void } | null = null;

function spots(where: string): Spot[] {
  const box = document.querySelector("main")?.getBoundingClientRect();
  return [...document.querySelectorAll<HTMLElement>(where)].flatMap((el) => {
    const r = el.getBoundingClientRect(), k = el.dataset.k;
    // Only what can be seen: long lists keep a few rows drawn above and below. What's playing always is.
    const seen = r.width > 0 && (!!el.closest(".playingnow") || (r.bottom > (box?.top ?? 0) && r.top < (box?.bottom ?? innerHeight)));
    if (!seen || !k) return [];
    return [measured(el)];
  });
}
function measured(el: HTMLElement): Spot {
  const r = el.getBoundingClientRect(), img = el.querySelector("img");
  // Sizes differ by a scale, so round corners are told in parts of the width.
  const { borderRadius: round, boxShadow: shadow } = getComputedStyle(el), line = getComputedStyle(el, "::after");
  return { el, r, src: img?.currentSrc || img?.src || "", k: el.dataset.k!, round: part(round, r.width), shadow, shade: img ? getComputedStyle(img).filter : "none", ring: line.content !== "none" && line.display !== "none" && line.boxShadow !== "none", bed: bed(el) };
}
/** A tile lifts its cover under the mouse, but the browser only notices after a moment. Going back to
 *  one, the cover flies straight to where it will lie, instead of making a last hop when it's there. */
let mouse = { x: -1, y: -1 };
if (typeof addEventListener === "function") for (const e of ["pointermove", "pointerdown"] as const) addEventListener(e, (p) => (mouse = { x: p.clientX, y: p.clientY }), { passive: true, capture: true });
function lifted(s: Spot): Spot {
  const tile = s.el.closest<HTMLElement>(".tile"), t = tile?.getBoundingClientRect();
  if (!tile || !t || mouse.x < t.left || mouse.x > t.right || mouse.y < t.top || mouse.y > t.bottom) return s;
  s.el.style.transition = "none";
  tile.classList.add("under");
  return measured(s.el);
}
const away = ({ k, r }: Spot) => (home?.k === k ? Math.hypot(r.left - home.r.left, r.top - home.r.top) : 0);
const part = (round: string, w: number) => (round.includes("%") ? round : `${((parseFloat(round) || 0) / w) * 100}%`);
function bed(el: HTMLElement): Spot["bed"] {
  for (let x = el.closest<HTMLElement>(BEDS); x; x = x.parentElement?.closest<HTMLElement>(BEDS) ?? null) {
    const { backgroundColor: colour, borderRadius: round } = getComputedStyle(x);
    if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(colour)) return { r: x.getBoundingClientRect(), colour, round };
  }
}

/** Changes the page, moving the new one in: "on" from the right, "back" from the left, "to"
 *  straight ahead. A cover that's on both pages travels from one place to the other. */
export function turn(how: "on" | "back" | "to" | "open" | "close", change: () => void) {
  if (still()) return change();
  const full = how === "open" || how === "close", old = full ? keep() : [];
  // The same cover can be there more than once: the one that was clicked comes first.
  const big = passing(spots(BIG)), small = passing(spots(SMALL)).sort((a, b) => +!!b.bed - +!!a.bed);
  flushSync(change);
  const now = spots(BIG);
  // Into a page the small cover grows; out of one the big cover goes back where it came from.
  const pair = (from: Spot[], to: Spot[]) => to.flatMap((t) => from.filter((f) => f.k === t.k && f.src).map((f) => [f, t] as const))[0];
  const flight = now.length ? pair([...big, ...small], now) : pair(big, [...(full ? spots(PLAYING) : []), ...spots(SMALL).sort((a, b) => away(a) - away(b))]);
  if (flight && now.length && !big.length) home = flight[0];
  if (flight) fly(flight[0], full || now.length ? flight[1] : lifted(flight[1]));
  if (flight && !full) dim(flight[0].bed);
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
  // A Mac moves the window there itself.
  if (mac || still() || !app) return void (await change());
  const out = app.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 110, easing: "ease-in", fill: "forwards" });
  try {
    await out.finished;
    await change();
  } finally {
    app.animate([{ opacity: 0, transform: "scale(.985)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE });
    out.cancel();
  }
}

/** Gives a copy of part of the page the pictures as they're drawn. A Mac fetches those of a copy anew,
 *  even from memory, so for a moment its covers would be empty. */
export function drawn<T extends Element>(copy: T, from: Element): T {
  if (!mac) return copy;
  const old = from.querySelectorAll("img");
  copy.querySelectorAll("img").forEach((img, i) => {
    const was = old[i], by = Math.min(1, 700 / Math.max(was.naturalWidth, was.naturalHeight, 1));
    if (!was.complete || !was.naturalWidth) return;
    const c = document.createElement("canvas");
    c.width = Math.round(was.naturalWidth * by);
    c.height = Math.round(was.naturalHeight * by);
    c.getContext("2d")!.drawImage(was, 0, 0, c.width, c.height);
    c.style.cssText = `${was.style.cssText}; display: block; width: 100%; height: 100%; object-fit: ${(was.isConnected && getComputedStyle(was).objectFit) || "cover"}; border-radius: inherit`;
    img.replaceWith(c);
  });
  return copy;
}

/** Pictures of the panels about to go, laid exactly where they were. */
function keep() {
  return [...document.querySelectorAll<HTMLElement>(".app > main, .app > .side")].map((el) => {
    const r = el.getBoundingClientRect(), copy = drawn(el.cloneNode(true) as HTMLElement, el);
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
  const [from] = passing(spots(PLAYING));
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

/** With one still in the air, that's where it starts from. */
function passing(l: Spot[]): Spot[] {
  if (!air) return l;
  const { k, ghost, land } = air, r = ghost.getBoundingClientRect(), { borderRadius, boxShadow: shadow } = getComputedStyle(ghost);
  land();
  return l.map((s) => (s.k === k ? { ...s, r, shadow, round: part(borderRadius, ghost.offsetWidth) } : s));
}

/** The lit box that a cover left goes out, instead of being gone at once. */
function dim(bed: Spot["bed"]) {
  if (!bed) return;
  const box = document.createElement("div");
  Object.assign(box.style, { position: "fixed", zIndex: "4", pointerEvents: "none", left: `${bed.r.left}px`, top: `${bed.r.top}px`, width: `${bed.r.width}px`, height: `${bed.r.height}px`, background: bed.colour, borderRadius: bed.round });
  document.body.append(box);
  box.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: "ease-out", fill: "forwards" }).onfinish = () => box.remove();
}

/** What's in the frame of a cover: its picture, or the four of a playlist without one. */
function picture(s: Spot) {
  const four = s.el.classList.contains("collage"), pic = four ? (s.el.cloneNode(true) as HTMLElement) : new Image();
  if (pic instanceof HTMLImageElement) (pic.src = s.src), (pic.style.objectFit = getComputedStyle(s.el.querySelector("img") ?? s.el).objectFit || "cover");
  else {
    pic.className = "cover collage";
    pic.removeAttribute("style");
    pic.querySelectorAll("img").forEach((i) => (i.loading = "eager"));
  }
  return pic;
}

function fly(from: Spot, to: Spot) {
  const time = { duration: 380, easing: EASE }, ghost = document.createElement("div"), pics = document.createElement("div"), line = document.createElement("i"), first = picture(from);
  ghost.className = "flying";
  Object.assign(ghost.style, { left: `${to.r.left}px`, top: `${to.r.top}px`, width: `${to.r.width}px`, height: `${to.r.height}px`, borderRadius: to.round, boxShadow: to.shadow });
  pics.append(first);
  ghost.append(pics, line);
  document.body.append(ghost);
  to.el.style.visibility = "hidden";
  // The buttons that lie on a cover come up once it's there, and not from behind it.
  const quick = to.el.closest(".tile")?.querySelector(".quick"), wait = quick?.animate([{ opacity: 0 }, { opacity: 0 }], { ...time, fill: "forwards" });
  // The other page has it in another size. Once that's read it comes over the first, so nothing sharpens at the end.
  if (to.src && to.src !== from.src && !to.el.classList.contains("collage")) {
    const next = picture(to) as HTMLImageElement;
    next.decode().then(() => ghost.isConnected && (pics.append(next), next.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 })), () => {});
  }
  const sx = from.r.width / to.r.width, sy = from.r.height / to.r.height;
  const a = ghost.animate([{ transform: `translate(${from.r.left - to.r.left}px, ${from.r.top - to.r.top}px) scale(${sx}, ${sy})`, borderRadius: from.round, boxShadow: from.shadow }, { transform: "none", borderRadius: to.round, boxShadow: to.shadow }], time);
  if (from.shade !== to.shade) pics.animate([{ filter: from.shade === "none" ? "brightness(1)" : from.shade }, { filter: to.shade === "none" ? "brightness(1)" : to.shade }], time);
  // The line stays one pixel wide while everything around it grows or shrinks.
  line.style.opacity = to.ring ? "1" : "0";
  line.animate(Array.from({ length: 11 }, (_, i) => ({ opacity: (from.ring ? 1 - i / 10 : 0) + (to.ring ? i / 10 : 0), boxShadow: `inset 0 0 0 ${1 / (sx + ((1 - sx) * i) / 10)}px rgba(255, 255, 255, 0.22)` })), time);
  // A page that has only just been read may be built anew under it: then the new cover waits instead.
  const eye = new MutationObserver(() => {
    if (to.el.isConnected) return;
    const off = (s: Spot) => Math.hypot(s.r.left - to.r.left, s.r.top - to.r.top);
    const el = spots(`${BIG}, ${SMALL}`).filter((s) => s.k === to.k).sort((a, b) => off(a) - off(b))[0]?.el;
    if (el) (to.el = el).style.visibility = "hidden";
  });
  eye.observe(document.querySelector(".app") ?? document.body, { childList: true, subtree: true });
  const land = () => {
    if (!ghost.isConnected) return;
    if (air?.ghost === ghost) air = null;
    eye.disconnect();
    to.el.style.visibility = "";
    ghost.remove();
    a.cancel();
    wait?.cancel();
    quick?.animate([{ opacity: 0 }, {}], { duration: 180, easing: EASE });
    to.el.closest(".tile")?.classList.remove("under");
    requestAnimationFrame(() => (to.el.style.transition = ""));
  };
  a.onfinish = () => {
    land();
    settled(to);
  };
  air = { k: to.k, ghost, land };
}
/** The last bit, if the page moved in the meantime or the mouse is over it: what lies on the cover
 *  comes up, and it goes the last few pixels. */
function settled({ el, r, shadow }: Spot) {
  const now = el.getBoundingClientRect(), lit = getComputedStyle(el).boxShadow, time = { duration: 180, easing: EASE };
  if (!now.width) return;
  const x = r.left + r.width / 2 - now.left - now.width / 2, y = r.top + r.height / 2 - now.top - now.height / 2, by = r.width / now.width;
  if (Math.abs(x) + Math.abs(y) > 0.4 || Math.abs(by - 1) > 0.004) el.animate([{ translate: `${x}px ${y}px`, scale: by }, { translate: "0 0", scale: 1 }], time);
  if (lit !== shadow) el.animate([{ boxShadow: shadow }, { boxShadow: lit }], time);
  for (const c of el.children) if (!c.matches("img, .cover, .nocover")) c.animate([{ opacity: 0 }, {}], time);
}

/** A list that has been put in another order, or another shape. */
export function settle(el: Element | null | undefined) {
  if (!still()) el?.animate([{ opacity: 0.25, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 240, easing: EASE });
}
