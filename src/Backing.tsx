// What's behind the panels that open from the bar: the window's own background again, so they cover
// the page without being a box of another colour.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { still } from "./motion";
import { columns, flipLyrics, flipQueue, isRoomy, type Raised } from "./raised";
import { get, set, setting, use, useRoute, useSetting } from "./store";

const roomy = () => isRoomy(innerWidth, innerHeight), way = () => setting<Raised>("raised", "tint");
const resized = (f: () => void) => (addEventListener("resize", f), () => removeEventListener("resize", f));
export const useRaised = () => useSetting<Raised>("raised", "tint");
/** What's in the columns on the right. */
export function useColumns() {
  const how = useRaised(), wide = useSyncExternalStore(resized, roomy);
  const popup = use((s) => s.popup), lyricsOpen = use((s) => s.lyricsOpen), queueOpen = use((s) => s.queueOpen), now = use((s) => s.now);
  return columns({ popup, lyricsOpen, queueOpen, now }, how, wide);
}
export const toggleQueue = () => set(flipQueue(get(), way(), roomy()) as object);
export const toggleLyrics = () => set(flipLyrics(get(), way(), roomy()) as object);

let ground: HTMLCanvasElement | undefined;
const told = new Set<() => void>();
/** The window has another background. */
export function washed(c: HTMLCanvasElement) {
  ground = c;
  told.forEach((f) => f());
}

/** How far a cover may stick out from under a panel without a box, and still be cleared away whole. */
const WHOLE = 340;
/** Over how many pixels the page gives way, as in glass.css, and how much of a cover may be under the edge. */
const HUSH = 24, NEAR = 16;
/** Covers are cleared away whole, as one that's cut off halfway looks like a mistake. */
function clear(box: HTMLElement) {
  const panel = box.parentElement!, { offsetLeft: left, offsetTop: top } = panel, right = left + panel.offsetWidth, bottom = top + panel.offsetHeight;
  const out = { left: 0, top: 0, right: 0 };
  // The small ones in a list of songs go with their line.
  const rects = [...document.querySelectorAll("main :is(.tile, .cover)")].map((el) => el.getBoundingClientRect()).filter((r) => r.width >= 90);
  for (const r of rects) {
    if (r.right <= left || r.left >= right || r.bottom <= top + NEAR || r.top >= bottom) continue;
    const by = { left: left - r.left, top: top - r.top, right: r.right - right };
    for (const side of ["left", "top", "right"] as const) if (by[side] <= WHOLE) out[side] = Math.max(out[side], by[side]);
  }
  // Upwards it stops at a heading or the names under the covers above, which leave less room to fade in.
  const edge = top - out.top;
  let from = edge - HUSH;
  const names = [...document.querySelectorAll("main :is(h2, h3)")].map((el) => el.getBoundingClientRect());
  for (const r of [...rects, ...names]) if (r.right > left - out.left && r.left < right + out.right && r.bottom <= edge + NEAR) from = Math.max(from, r.bottom);
  const put = (name: string, px: number) => box.style.setProperty(name, `${Math.ceil(px)}px`);
  put("--left", out.left);
  put("--right", out.right);
  put("--top", top - from);
  put("--up", Math.max(8, edge - from));
}

/** The part of the background it's in front of. Drawn once, and again only when that changes or it moves. */
export function Backing() {
  const ref = useRef<HTMLDivElement>(null), route = useRoute(), bare = useRaised() === "fade";
  // Another page has its covers elsewhere, and so has one that's been scrolled.
  useLayoutEffect(() => {
    if (!bare) return;
    const now = () => ref.current && clear(ref.current);
    now();
    const t = setTimeout(now, 500);
    addEventListener("resize", now);
    document.addEventListener("scrollend", now, true);
    return () => (clearTimeout(t), removeEventListener("resize", now), document.removeEventListener("scrollend", now, true));
  }, [route, bare]);
  useLayoutEffect(() => {
    const box = ref.current!, panel = box.parentElement!, timers = new Set<number>();
    let of: HTMLCanvasElement | undefined, moving = 0;
    const draw = () => {
      const c = box.lastElementChild as HTMLCanvasElement, dot = devicePixelRatio, w = Math.round(box.offsetWidth * dot), h = Math.round(box.offsetHeight * dot);
      // Not from where it is on screen, as it's a little smaller while it opens.
      let x = 0, y = 0;
      for (let el: HTMLElement | null = box; el; el = el.offsetParent as HTMLElement | null) (x += el.offsetLeft), (y += el.offsetTop);
      if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
      const g = c.getContext("2d", { alpha: false })!;
      g.fillStyle = "#151516";
      g.fillRect(0, 0, w, h);
      if (ground?.isConnected) g.drawImage(ground, -x * dot, -y * dot, innerWidth * dot, innerHeight * dot);
    };
    const fresh = () => {
      const first = !box.lastElementChild;
      if (first || of !== ground) {
        const c = document.createElement("canvas");
        // A new one comes up over the last, at the pace of the window's own.
        if (!first && !still()) c.className = "arriving";
        box.append(c);
        const t = window.setTimeout(() => {
          timers.delete(t);
          while (c.previousElementSibling) c.previousElementSibling.remove();
        }, 1200);
        timers.add(t);
      }
      of = ground;
      draw();
    };
    const follow = () => (draw(), (moving = requestAnimationFrame(follow)));
    const go = (e: TransitionEvent) => e.target === panel && !moving && follow();
    const stop = (e: TransitionEvent) => e.target === panel && (cancelAnimationFrame(moving), (moving = 0), draw());
    fresh();
    told.add(fresh);
    const o = new ResizeObserver(draw), bar = document.querySelector(".player");
    o.observe(box);
    if (bar) o.observe(bar);
    addEventListener("resize", draw);
    panel.addEventListener("transitionrun", go);
    for (const e of ["transitionend", "transitioncancel"] as const) panel.addEventListener(e, stop);
    return () => {
      told.delete(fresh);
      timers.forEach(clearTimeout);
      cancelAnimationFrame(moving);
      o.disconnect();
      removeEventListener("resize", draw);
      panel.removeEventListener("transitionrun", go);
      for (const e of ["transitionend", "transitioncancel"] as const) panel.removeEventListener(e, stop);
      box.replaceChildren();
    };
  }, []);
  return <div className="backing" ref={ref} aria-hidden="true" />;
}
