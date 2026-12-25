// The next song coming on: what's new fades in over what was there, and what stays glides to its new
// place. Both are told by what the page looked like right before React changes it.
import { Component, type ReactNode } from "react";
import { drawn, EASE, still } from "./motion";
import { sleeve, record } from "./sleeves";

const TIME = { duration: 460, easing: EASE };
const moving = new WeakMap<Element, Animation>();
const SOLID = ".cover, .vinyl";

/** Moves something to where it is now from where it was, also when it was still on its way there. */
function glide(el: Element, by: number) {
  const a = el.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], TIME);
  moving.set(el, a);
}
const settle = (el: Element) => (moving.get(el)?.cancel(), moving.delete(el));

/** A picture of part of the page: records in it are copied as they are, and keep turning. */
function picture(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement, from = [el, ...el.querySelectorAll<HTMLElement>("*")], to = [copy, ...copy.querySelectorAll<HTMLElement>("*")];
  from.forEach((a, i) => {
    const b = to[i];
    b.removeAttribute("data-k");
    b.removeAttribute("data-melt");
    if (a instanceof HTMLCanvasElement && a.width) (b as HTMLCanvasElement).getContext("2d")!.drawImage(a, 0, 0);
  });
  // A cover by itself is taken apart by what moves it, and is large already.
  if (!el.matches(".cover, .vinyl")) drawn(copy, el);
  const rolled = from.flatMap((a, i) => (a.scrollTop ? [[i, a.scrollTop] as const] : []));
  // The colours of its own cover, not the next one's.
  copy.style.setProperty("--glow", getComputedStyle(el).getPropertyValue("--glow"));
  copy.classList.add("ghost");
  copy.inert = true;
  return {
    copy,
    /** A list is copied from its start, and can only be scrolled once it's on the page. */
    roll: () => rolled.forEach(([i, y]) => (to[i].scrollTop = y)),
    turn: () => from.forEach((a, i) => {
      const t = a.matches(".turns") && a.getAnimations()[0];
      if (!t) return;
      const c = to[i].animate((t.effect as KeyframeEffect).getKeyframes(), t.effect!.getTiming() as KeyframeAnimationOptions);
      if (t.playState !== "running") c.pause();
      c.currentTime = t.currentTime;
    }),
  };
}

/** Puts a picture back exactly where it was, whatever it's placed by. */
function put(copy: HTMLElement, into: Element, r: DOMRect, w: number, h: number, after?: Element) {
  Object.assign(copy.style, { position: "absolute", inset: "auto", left: "0", top: "0", width: `${w}px`, height: `${h}px`, boxSizing: "border-box", margin: "0", maxWidth: "none", pointerEvents: "none" });
  if (after) after.after(copy);
  else into.append(copy);
  const at = copy.getBoundingClientRect(), by = at.width / w || 1;
  Object.assign(copy.style, { left: `${(r.left - at.left) / by}px`, top: `${(r.top - at.top) / by}px` });
}
const seen = (r: DOMRect) => r.width > 0 && r.bottom > 0 && r.top < innerHeight;

/** To the fraction: rounded down, its last word could end up on another line. */
function sizeOf(el: HTMLElement) {
  const c = getComputedStyle(el), w = parseFloat(c.width), h = parseFloat(c.height);
  return c.boxSizing === "border-box" && w ? { w: w + 0.02, h } : { w: el.offsetWidth + 1, h: el.offsetHeight };
}

type Was = { el: HTMLElement; into: Element; says: string; r: DOMRect; w: number; h: number; o: number } & ReturnType<typeof picture>;
/** Each time `k` changes, whatever is marked `data-melt` in the box and says something else than
 *  before melts over, and the box's `stay` parts glide to where they end up. */
export class Melting extends Component<{ k: string; box: () => Element | null | undefined; of?: string; stay?: string }> {
  getSnapshotBeforeUpdate(was: { k: string }) {
    const box = this.props.box();
    if (was.k === this.props.k || !box || still() || document.hidden) return null;
    const old: Was[] = [...box.querySelectorAll<HTMLElement>(this.props.of ?? "[data-melt]:not(.vinyl)")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return seen(r) && !el.closest(".ghost") ? [{ el, into: el.parentElement!, says: el.dataset.melt!, r, ...sizeOf(el), o: Number(getComputedStyle(el).opacity), ...picture(el) }] : [];
    });
    const stay = this.props.stay ? [...box.querySelectorAll(this.props.stay)].filter((el) => !el.matches(".ghost")).map((el) => [el, el.getBoundingClientRect()] as const) : [];
    return { old, stay };
  }
  componentDidUpdate(_: unknown, __: unknown, was: { old: Was[]; stay: (readonly [Element, DOMRect])[] } | null) {
    // Titles still find their size right after this, all of it before anything is drawn.
    if (was) queueMicrotask(() => {
      const box = this.props.box(), same = new Set<Element>();
      if (!box) return;
      const before = new Set(was.old.map((o) => o.says));
      for (const { el, into, says, r, w, h, o, copy, turn, roll } of was.old) {
        if (el.isConnected && el.dataset.melt === says) {
          same.add(el);
          continue;
        }
        if (!into.isConnected) continue;
        if (el.isConnected && el.matches(".cover")) {
          sleeve(copy, el, (after) => put(copy, into, r, w, h, after));
          continue;
        }
        put(copy, into, r, w, h, el.isConnected ? el : undefined);
        roll();
        turn();
        // Another record, and not just more of its songs found.
        if (el.matches(".vinyl") && el.dataset.of !== copy.dataset.of) {
          record(copy, el);
          continue;
        }
        copy.animate([{ opacity: o }, { opacity: 0 }], { ...TIME, duration: copy.matches(SOLID) ? 460 : 120, easing: "ease-out", fill: "forwards" }).onfinish = () => copy.remove();
      }
      const fresh = [...box.querySelectorAll<HTMLElement>(this.props.of ?? "[data-melt]:not(.vinyl)")].filter((el) => !same.has(el) && !before.has(el.dataset.melt!));
      for (const el of fresh) if (!el.matches(SOLID)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 110, easing: "ease-out", fill: "backwards" });
      was.stay.forEach(([el]) => settle(el));
      for (const [el, r] of was.stay) {
        const by = r.top - el.getBoundingClientRect().top;
        if (el.isConnected && !fresh.includes(el as HTMLElement) && Math.abs(by) > 0.5) glide(el, by);
      }
    });
  }
  render(): ReactNode {
    return null;
  }
}

type Line = { id: string; el: HTMLElement; r: DOMRect; copy?: HTMLElement };
/** Keeps a list moving in one piece: songs that are over leave at the top and the others come up,
 *  however many are skipped. Lines are told apart by `data-id`. */
export class Gliding extends Component<{ k: string; box: () => HTMLElement | null; /** Where the top of the list is, or nothing while something above it is being read. */ top?: () => number | undefined }> {
  getSnapshotBeforeUpdate(was: { k: string }) {
    const box = this.props.box();
    if (was.k === this.props.k || !box || still() || document.hidden) return null;
    const b = box.getBoundingClientRect();
    return [...box.querySelectorAll<HTMLElement>(":scope > [data-id]")].map((el): Line => {
      const r = el.getBoundingClientRect(), near = r.bottom > b.top && r.top < Math.min(b.bottom, innerHeight);
      return { id: el.dataset.id!, el, r, copy: near ? picture(el).copy : undefined };
    });
  }
  componentDidUpdate(_: unknown, __: unknown, was: Line[] | null) {
    const box = this.props.box();
    if (!was?.length || !box) return;
    const now = [...box.querySelectorAll<HTMLElement>(":scope > [data-id]")], first = now[0], from = was.findIndex((l) => l.id === first?.dataset.id);
    // One that was picked further down comes to the top; the rest is left where it's being read.
    const top = this.props.top ? this.props.top() : 0;
    if (from > 0 && was[from].copy && top !== undefined) box.scrollTop = top;
    now.forEach(settle);
    const b = box.getBoundingClientRect(), most = Math.min(b.height, innerHeight), at = new Map(was.map((l) => [l.id, l.r.top]));
    const cap = (n: number) => Math.max(-most, Math.min(most, n));
    let last: number | undefined;
    for (const el of now) {
      const r = el.getBoundingClientRect(), old = at.get(el.dataset.id!);
      if (old != null) last = cap(old - r.top);
      if (r.top > b.bottom || r.bottom < b.top) continue;
      if (old == null && (last == null || last <= 0)) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: "ease-out" });
      else if (last && Math.abs(last) > 0.5) glide(el, last);
    }
    const stays = new Set(now.map((el) => el.dataset.id));
    const lift = from > 0 ? cap(was[from].r.top - was[0].r.top) : 0;
    for (const l of was) {
      if (stays.has(l.id) || !l.copy) continue;
      put(l.copy, box, l.r, l.r.width, l.r.height);
      l.copy.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translateY(${-lift}px)` }], { ...TIME, fill: "forwards" }).onfinish = () => l.copy!.remove();
    }
  }
  render(): ReactNode {
    return null;
  }
}
