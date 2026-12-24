// What's behind the panels that open from the bar: the window's own background again, so they cover
// the page without being a box of another colour.
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { still } from "./motion";
import { columns, flipLyrics, flipQueue, isRoomy, type Raised } from "./raised";
import { get, set, setting, use, useSetting } from "./store";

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

/** The part of the background it's in front of. Drawn once, and again only when that changes or it moves. */
export function Backing() {
  const ref = useRef<HTMLDivElement>(null);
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
