// The queue, or another panel at the side, coming in and going out. The page gets its new layout at
// once, and what's on it glides there from where it was. Growing the column bit by bit instead would
// lay out the whole page again for every picture, with covers a little larger or smaller each time.
import { Component, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { drawn, EASE, still } from "./motion";
import { mac } from "./platform";

const TIME = { duration: 340, easing: EASE };

/** What works its size out from the page's. */
const sizes = new Set<() => void>();
let sliding = false;
/** Has `read` called when the page has got another width, without waiting for the browser to say so.
 *  Gives what a ResizeObserver should call instead of it, and the way to stop. */
export function resizing(read: () => void, /** What to do otherwise, if that's something else. */ usual = read): [() => void, () => void] {
  sizes.add(read);
  return [() => sliding || usual(), () => void sizes.delete(read)];
}

type At = { l: number; t: number; w: number; h: number; /** The size of a title's letters. */ f?: number; /** What it was in. */ p?: Element };
const ITEM = ".cell, .strip > div, .tile, .row, li:not(.lines li), .card, .listed, .soon, .nextup";
/** These grow and shrink on their way. */
const SCALED = ".cover, .deck", TITLE = ".now h1";
/** These move in one piece. */
const WHOLE = ".cover, .deck, .now h1, .btn, .ib, .field, svg, canvas, img, input, select";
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
    if (el.matches(TITLE)) r.f = parseFloat(getComputedStyle(el).fontSize);
    all.set(el, { ...r, p: el.parentElement! });
    if (!el.matches(WHOLE)) for (const x of el.children) look(x);
  };
  for (const x of main.children) look(x);
  return all;
}
const panels = (app: Element) => [...app.querySelectorAll<HTMLElement>(":scope > .leaving > *")];

let running: Animation[] = [], undo: (() => void)[] = [], timer = 0, first = 0;
const move = (el: Element, frames: Keyframe[], time: KeyframeAnimationOptions = TIME) => void running.push(el.animate(frames, { ...time, composite: "add" }));
const fade = (el: Element) => void running.push(el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: 90, easing: "ease-out", fill: "backwards" }));
/** The new layout can take a while to draw, the first time above all. A Mac counts that as part of the
 *  way, and what should fade would be gone at once. So everything waits at its start until it's drawn. */
function start(go: () => void) {
  if (!mac) return go();
  running.forEach((a) => a.pause());
  const off = () => (cancelAnimationFrame(first), clearTimeout(timer), running.forEach((a) => a.play()), go());
  first = requestAnimationFrame(() => (first = requestAnimationFrame(off)));
  // Nothing is drawn while nobody can see it.
  timer = window.setTimeout(off, 500);
}
function settle() {
  cancelAnimationFrame(first);
  clearTimeout(timer);
  running.forEach((a) => a.cancel());
  undo.forEach((f) => f());
  (running = []), (undo = []), (sliding = false);
}

/** Something going to another row doesn't fly across the page: it goes here and comes there. */
function leave(el: Element, o: At, main: Element) {
  // In the full screen views a lot depends on what it's in.
  const into = main.matches(".now") && o.p?.isConnected ? o.p : main, copy = drawn(el.cloneNode(true) as HTMLElement, el), b = main.getBoundingClientRect();
  Object.assign(copy.style, { position: "absolute", left: `${o.l - b.left}px`, top: `${o.t - b.top}px`, width: `${o.w}px`, height: `${o.h}px`, margin: "0", maxWidth: "none", transform: "none", animation: "none", pointerEvents: "none" });
  copy.classList.add("ghost");
  delete copy.dataset.later;
  copy.inert = true;
  // What it's in can be narrower now. It's only cut off or faded there if there's more to scroll to.
  if (into !== main && getComputedStyle(into).overflowX !== "visible" && into.scrollHeight <= into.clientHeight + 1) {
    const box = into as HTMLElement, was = [box.style.overflow, box.style.maskImage];
    Object.assign(box.style, { overflow: "visible", maskImage: "none" });
    undo.push(() => void Object.assign(box.style, { overflow: was[0], maskImage: was[1] }));
  }
  // Behind what glides over its place.
  into.prepend(copy);
  if (into !== main) {
    const at = copy.getBoundingClientRect(), num = parseFloat;
    Object.assign(copy.style, { left: `${num(copy.style.left) + o.l - at.left}px`, top: `${num(copy.style.top) + o.t - at.top}px` });
  }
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
    // With its words on other lines a title can't grow into the new one.
    if (o.f && n.f && Math.abs(o.h / o.f - n.h / n.f) > 0.3) return leave(el, o, main), fade(el);
    const by = o.f && n.f ? o.f / n.f : el.matches(SCALED) && n.w && Math.abs(o.w - n.w) > 0.5 ? o.w / n.w : 1;
    if (Math.abs(x - px) > 0.75 || Math.abs(y - py) > 0.75 || by !== 1) {
      const from: Keyframe = { translate: `${x - px}px ${y - py}px` }, to: Keyframe = { translate: "0px 0px" };
      if (by !== 1) Object.assign(from, { scale: by, transformOrigin: "0 0" }), Object.assign(to, { scale: 1, transformOrigin: "0 0" });
      // Added to what it's scaled by already, a scale would count twice.
      if (by !== 1) running.push(el.animate([from, to], TIME));
      else move(el, [from, to]);
    } else (x = px), (y = py);
    if (!el.matches(WHOLE)) for (const c of el.children) go(c, x, y);
  };
  for (const x of [...main.children]) if (!x.matches(".ghost")) go(x, 0, 0);
  // After the rest, since what these were in has to be back at its old place first. There's no copy of these in the new layout, such as the last cover of a row that got shorter.
  const gone = [...old].filter(([el]) => !el.isConnected && el.matches(ITEM));
  for (const [el, o] of gone) if (ghosts < 24 && !gone.some(([x]) => x !== el && x.contains(el))) ghosts++, leave(el, o, main);
}

type Was = { app: HTMLElement; main: HTMLElement; width: number; old: Map<Element, At>; side: Map<Element, At> };
/** Each time `k` changes, in the same view. */
export class Sliding extends Component<{ k: string; /** The library or the full screen: going from one to the other has a movement of its own. */ view: string; app: () => HTMLElement | null }> {
  getSnapshotBeforeUpdate(was: { k: string; view: string }): Was | null {
    const app = this.props.app(), main = app?.querySelector<HTMLElement>(":scope > main");
    if (was.k === this.props.k && was.view === this.props.view) return null;
    if (!app || !main || was.view !== this.props.view || still() || document.hidden) return settle(), null;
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
      start(() => (timer = window.setTimeout(() => (settle(), sizes.forEach((f) => f())), TIME.duration + 60)));
    });
  }
  render(): ReactNode {
    return null;
  }
}
