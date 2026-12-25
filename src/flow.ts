// The giant title has a small and a wide layout. This moves its parts from one to the other, so
// that dragging the window past the point where they swap looks like one movement.
import { flushSync } from "react-dom";
import { drawn, EASE, still } from "./motion";

/** Wide enough for the cover beside the title. It takes a bit more to get in than to stay in, so
 *  a hand resting right on the edge doesn't make it flicker. */
export const isWide = (w: number, h: number, was: boolean) => (was ? w >= 1440 && w / h >= 1.82 : w >= 1500 && w / h >= 1.9);

type Title = { font: number; lines: number; width: number };
const titleOf = (box: HTMLElement): Title | null => {
  const h1 = box.querySelector("h1");
  return h1 && { font: parseFloat(h1.style.fontSize) || 1, lines: h1.firstElementChild!.getClientRects().length, width: h1.offsetWidth };
};
const PARTS = [".cover", ".credit"];
const TIME = { duration: 460, easing: EASE };
const running = new WeakMap<Element, Animation>();
function run(el: Element, frames: Keyframe[], time: KeyframeAnimationOptions = TIME) {
  running.get(el)?.cancel();
  const a = el.animate(frames, time);
  running.set(el, a);
}

export class Flow {
  private title: Title | null = null;
  constructor(private box: HTMLElement) {}
  /** After anything else changed the title, such as the next song. */
  remember() {
    this.title = titleOf(this.box);
  }
  change(apply: () => void, swaps: boolean) {
    const { box, title: was } = this;
    if (still() || !was) return flushSync(apply), this.remember();
    // Where things are to the eye, halfway through an earlier move too.
    const seen = (el: Element | null) => el?.getBoundingClientRect();
    const h1 = box.querySelector("h1"), before = seen(h1), scale = h1 && before ? before.width / h1.offsetWidth : 1;
    const parts = swaps ? PARTS.map((p) => seen(box.querySelector(`.giant > ${p}`))) : [];
    const list = swaps ? box.querySelector<HTMLElement>(".soon, .nextup") : null, listAt = seen(list);
    const oldList = list ? drawn(list.cloneNode(true) as HTMLElement, list) : undefined, oldTitle = h1?.cloneNode(true) as HTMLElement | undefined;
    flushSync(apply);
    this.remember();
    const now = this.title, at = seen(box)!;
    const leave = (el: HTMLElement, r: DOMRect, to: string, width: number) => {
      Object.assign(el.style, { position: "absolute", left: `${r.left - at.left}px`, top: `${r.top - at.top}px`, width: `${width}px`, margin: "0", transformOrigin: "0 0", pointerEvents: "none" });
      el.inert = true;
      box.append(el);
      el.animate([{ opacity: 1, transform: scaled(scale, el === oldTitle) }, { opacity: 0, transform: to }], { ...TIME, duration: 260, fill: "forwards" }).onfinish = () => el.remove();
    };
    const scaled = (n: number, yes: boolean) => (yes ? `scale(${n})` : "none");
    if (h1 && before && now && (swaps || now.lines !== was.lines)) {
      running.get(h1)?.cancel();
      const after = seen(h1)!, size = (was.font * scale) / now.font, rewrapped = now.lines !== was.lines;
      const from = `translate(${before.left - after.left}px, ${before.top - after.top}px) scale(${size})`;
      h1.style.transformOrigin = "0 0";
      run(h1, [{ transform: from, opacity: rewrapped ? 0 : 1 }, { transform: "none", opacity: 1 }]);
      // With its words on other lines, the old title melts into the new one.
      if (rewrapped && oldTitle && swaps) leave(oldTitle, before, `translate(${after.left - before.left}px, ${after.top - before.top}px) scale(${now.font / was.font})`, was.width);
    }
    if (!swaps) return;
    PARTS.forEach((p, i) => {
      const el = box.querySelector<HTMLElement>(`.giant > ${p}`), from = parts[i];
      if (!el || !from) return;
      running.get(el)?.cancel();
      const to = seen(el)!, by = p === ".cover" ? ` scale(${from.width / to.width})` : "";
      el.style.transformOrigin = "0 0";
      run(el, [{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)${by}` }, { transform: "none" }]);
    });
    const next = box.querySelector<HTMLElement>(".giant > .soon, .giant > .nextup");
    if (next === list) return;
    if (list && listAt && oldList) {
      if (list.classList.contains("soon")) oldList.style.height = `${listAt.height}px`;
      leave(oldList, listAt, "translateY(10px)", listAt.width);
    }
    // The one next song opens out into the list, row after row, or the list folds into it.
    if (next?.classList.contains("soon"))
      [...next.querySelectorAll("h3, li")].slice(0, 16).forEach((el, i) => run(el, [{ opacity: 0, transform: `translateY(${24 + i * 6}px)` }, { opacity: 1, transform: "none" }], { ...TIME, delay: 60 + i * 28, fill: "backwards" }));
    else if (next) run(next, [{ opacity: 0, transform: "translateY(-24px)" }, { opacity: 1, transform: "none" }], { ...TIME, delay: 120, fill: "backwards" });
  }
}
