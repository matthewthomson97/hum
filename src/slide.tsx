// The queue, or another panel at the side, coming in and going out. The page gets its new layout at
// once, and what's on it glides there from where it was. Growing the column bit by bit instead would
// lay out the whole page again for every picture, with covers a little larger or smaller each time.
import { Component, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { EASE, still } from "./motion";

const TIME = { duration: 340, easing: EASE };

/** What works its size out from the page's. */
const sizes = new Set<() => void>();
let sliding = false;
/** Has `read` called when the page has got another width, without waiting for the browser to say so.
 *  Gives what a ResizeObserver should call instead of it, and the way to stop. */
export function resizing(read: () => void): [() => void, () => void] {
  sizes.add(read);
  return [() => sliding || read(), () => void sizes.delete(read)];
}

type At = { l: number; t: number; w: number; h: number };
const ITEM = ".cell, .strip > div, .tile, .row, li, .card";
/** These move in one piece. */
const WHOLE = ".cover, .btn, .ib, .field, svg, canvas, img, input, select";
const rect = (el: Element): At => {
  const r = el.getBoundingClientRect();
  return { l: r.left, t: r.top, w: r.width, h: r.height };
};

/** Where everything on the page is that can be seen. */
function places(main: Element) {
  const all = new Map<Element, At>(), top = main.getBoundingClientRect().top, bottom = innerHeight;
  const look = (el: Element) => {
    const r = rect(el);
    if (r.h && (r.t > bottom || r.t + r.h < top)) return;
    all.set(el, r);
    if (!el.matches(WHOLE)) for (const x of el.children) look(x);
  };
  for (const x of main.children) look(x);
  return all;
}
const panels = (app: Element) => [...app.querySelectorAll<HTMLElement>(":scope > .leaving > *")];

let running: Animation[] = [], undo: (() => void)[] = [], timer = 0;
const move = (el: Element, frames: Keyframe[], time: KeyframeAnimationOptions = TIME) => void running.push(el.animate(frames, { ...time, composite: "add" }));
const fade = (el: Element) => void running.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 90, easing: "ease-out", fill: "backwards" }));
function settle() {
  clearTimeout(timer);
  running.forEach((a) => a.cancel());
  undo.forEach((f) => f());
  (running = []), (undo = []), (sliding = false);
}

/** Something going to another row doesn't fly across the page: it goes here and comes there. */
function leave(el: Element, o: At, main: Element) {
  const copy = el.cloneNode(true) as HTMLElement, b = main.getBoundingClientRect();
  Object.assign(copy.style, { position: "absolute", left: `${o.l - b.left}px`, top: `${o.t - b.top}px`, width: `${o.w}px`, height: `${o.h}px`, margin: "0", transform: "none", pointerEvents: "none" });
  copy.classList.add("ghost");
  delete copy.dataset.later;
  copy.inert = true;
  // Behind what glides over its place.
  main.prepend(copy);
  running.push(copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 150, easing: "ease-out", fill: "forwards" }));
  undo.push(() => copy.remove());
}

/** Lets what's still on its way in from the right be seen beyond the page's new edge. */
function open(main: HTMLElement, by: number) {
  const edge = main.getBoundingClientRect().right, boxes = [...main.querySelectorAll<HTMLElement>(":scope > *, :scope > * > *")].filter((el) => Math.abs(el.getBoundingClientRect().right - edge) < 2 && getComputedStyle(el).overflowX !== "visible");
  const was = [main, ...boxes].map((el) => [el, el.style.overflow, el.style.marginRight, el.style.paddingRight] as const), pads = boxes.map((el) => parseFloat(getComputedStyle(el).paddingRight));
  main.style.overflow = "visible";
  boxes.forEach((el, i) => Object.assign(el.style, { marginRight: `${-by}px`, paddingRight: `${pads[i] + by}px` }));
  undo.push(() => was.forEach(([el, overflow, marginRight, paddingRight]) => Object.assign(el.style, { overflow, marginRight, paddingRight })));
}

function glide(main: HTMLElement, old: Map<Element, At>) {
  const now = places(main);
  let ghosts = 0;
  const go = (el: Element, px: number, py: number) => {
    const n = now.get(el), o = old.get(el);
    if (!n) return;
    // One that's only there for what's in it has no place of its own.
    if (!n.w && !n.h) {
      for (const c of el.children) go(c, px, py);
      return;
    }
    if (!o) return el.matches(ITEM) ? fade(el) : undefined;
    if (el.matches(ITEM) && Math.abs(o.t - n.t) > n.h / 2) {
      if (ghosts++ < 24) leave(el, o, main);
      return fade(el);
    }
    let x = o.l - n.l, y = o.t - n.t;
    const by = el.matches(".cover") && n.w && Math.abs(o.w - n.w) > 0.5 ? o.w / n.w : 1;
    if (Math.abs(x - px) > 0.75 || Math.abs(y - py) > 0.75 || by !== 1) {
      const from: Keyframe = { translate: `${x - px}px ${y - py}px` }, to: Keyframe = { translate: "0px 0px" };
      if (by !== 1) Object.assign(from, { scale: by, transformOrigin: "0 0" }), Object.assign(to, { scale: 1, transformOrigin: "0 0" });
      // Added to what it's scaled by already, a scale would count twice.
      if (by !== 1) running.push(el.animate([from, to], TIME));
      else move(el, [from, to]);
    } else (x = px), (y = py);
    if (!el.matches(WHOLE)) for (const c of el.children) go(c, x, y);
  };
  // There's no copy of these in the new layout, such as the last cover of a row that got shorter.
  const gone = [...old].filter(([el]) => !el.isConnected && el.matches(ITEM));
  for (const [el, o] of gone) if (ghosts < 24 && !gone.some(([x]) => x !== el && x.contains(el))) ghosts++, leave(el, o, main);
  for (const x of [...main.children]) if (!x.matches(".ghost")) go(x, 0, 0);
}

type Was = { app: HTMLElement; main: HTMLElement; width: number; old: Map<Element, At>; side: Map<Element, At> };
/** Each time `k` changes, with the page itself staying the same. */
export class Sliding extends Component<{ k: string; /** Not in the full screen views, which grow and shrink as a whole. */ on: boolean; app: () => HTMLElement | null }> {
  getSnapshotBeforeUpdate(was: { k: string; on: boolean }): Was | null {
    const app = this.props.app(), main = app?.querySelector<HTMLElement>(":scope > main");
    if (was.k === this.props.k && was.on === this.props.on) return null;
    if (!app || !main || !was.on || !this.props.on || still() || document.hidden) return settle(), null;
    // Halfway through, it goes on from where things are.
    const all = { app, main, width: main.getBoundingClientRect().width, old: places(main), side: new Map(panels(app).map((el) => [el, rect(el)] as const)) };
    settle();
    app.style.transition = "none";
    return all;
  }
  componentDidUpdate(_: unknown, __: unknown, was: Was | null) {
    // React isn't done yet here, but nothing is drawn before this.
    if (was) queueMicrotask(() => {
      const { app, main, width, old, side } = was;
      if (!main.isConnected) return void (app.style.transition = "");
      const by = width - main.getBoundingClientRect().width;
      // One size can lead to another.
      for (let n = 0; n < 3; n++) flushSync(() => sizes.forEach((f) => f()));
      app.style.transition = "";
      glide(main, old);
      for (const el of panels(app)) {
        const n = rect(el), o = side.get(el);
        if (n.w) move(el, [{ translate: `${o ? o.l - n.l : n.w + 14}px 0px` }, { translate: "0px 0px" }]);
      }
      sliding = true;
      if (by > 1) open(main, by);
      timer = window.setTimeout(() => (settle(), sizes.forEach((f) => f())), TIME.duration + 60);
    });
  }
  render(): ReactNode {
    return null;
  }
}
