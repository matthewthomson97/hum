// The next album coming on: one sleeve makes way for another, and the record goes with it.
import { get, setting } from "./store";

/** "away": one after the other along the shelf. "crate": the next is put in front. "turn": the sleeve turns over. */
export type Way = "away" | "crate" | "turn";
const way = () => setting<Way>("sleeves", "away");
const ALL = 480, SOFT = "cubic-bezier(.45,.05,.2,1)", OUT = "cubic-bezier(.4,0,.8,.5)", IN = "cubic-bezier(.15,.7,.25,1)";

/** `copy` is the cover that was on, `el` the frame that has the new one in it by now. */
export function sleeve(copy: HTMLElement, el: HTMLElement, put: (after?: Element) => void) {
  const how = way(), back = get().back, gone = () => copy.remove();
  el.parentElement!.querySelectorAll(":scope > .cover.ghost").forEach((g) => g.remove());
  el.querySelectorAll(".ghost").forEach((g) => g.remove());
  if (how === "turn") {
    put(el);
    const from = back ? 90 : -90, at = (deg: number) => `perspective(1400px) rotateY(${deg}deg)`;
    const [t, delay] = el.matches(".sleeve") ? [150, 90] : [150, 0];
    copy.animate([{ transform: at(0) }, { transform: at(-from) }], { duration: t, delay, easing: "ease-in", fill: "forwards" }).onfinish = gone;
    el.animate([{ transform: at(from) }, { transform: at(0) }], { duration: t + 20, delay: delay + t, easing: "ease-out", fill: "backwards" });
    return;
  }
  if (el.matches(".sleeve")) {
    put(el);
    const r = copy.getBoundingClientRect(), side = r.right + 40, near = r.width * 0.58;
    if (how === "away" && back) {
      // Back over the one that was on, which stays where it is until it's covered.
      el.before(copy);
      copy.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 330 }).onfinish = gone;
      el.animate([{ transform: `translateX(${-side}px)` }, { transform: "none" }], { duration: 230, delay: 100, easing: IN, fill: "backwards" });
      return;
    }
    if (how === "away") {
      copy.animate([{ transform: "none" }, { transform: `translateX(${-side}px)` }], { duration: 230, delay: 100, easing: OUT, fill: "forwards" }).onfinish = gone;
      el.animate([{ transform: `translateX(${near}px)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: "none", opacity: 1 }], { duration: 220, delay: 170, easing: IN, fill: "backwards" });
      return;
    }
    const low = innerHeight - r.top + 40;
    if (back) copy.animate([{ transform: "none" }, { transform: `translateY(${low}px) rotate(-2deg)` }], { duration: 270, delay: 100, easing: OUT, fill: "forwards" }).onfinish = gone;
    else {
      el.before(copy);
      copy.animate([{ filter: "none" }, { filter: "brightness(.45)" }], { duration: 290, delay: 90, fill: "forwards" }).onfinish = gone;
      el.animate([{ transform: `translateY(${low}px) rotate(-2deg)` }, { transform: "none" }], { duration: 290, delay: 90, easing: IN, fill: "backwards" });
    }
    return;
  }
  // Anywhere else it's a picture in a frame, and all of it happens inside of that.
  const img = el.querySelector<HTMLElement>("img, .nocover");
  Object.assign(copy.style, { position: "absolute", inset: "0", width: "100%", height: "100%", margin: "0", borderRadius: "0", boxShadow: "none", background: "none", transform: "none" });
  const time = { duration: 340, easing: SOFT, fill: "both" as const };
  if (how === "away") {
    el.append(copy);
    copy.animate([{ transform: "none" }, { transform: `translateX(${back ? 100 : -100}%)` }], time).onfinish = gone;
    img?.animate([{ transform: `translateX(${back ? -100 : 100}%)` }, { transform: "none" }], { ...time, fill: "backwards" });
  } else if (back) {
    el.append(copy);
    copy.animate([{ transform: "none" }, { transform: "translateY(100%)" }], time).onfinish = gone;
  } else {
    el.prepend(copy);
    copy.animate([{ filter: "none" }, { filter: "brightness(.45)" }], time).onfinish = gone;
    img?.animate([{ transform: "translateY(100%)" }, { transform: "none" }], { ...time, fill: "backwards" });
  }
}

/** The record that was on goes into its sleeve, and the new one comes out once its own is there. */
export function record(copy: HTMLElement, el: HTMLElement) {
  const cover = el.closest(".deck")?.querySelector(".sleeve:not(.ghost)") as HTMLElement | null, r = copy.getBoundingClientRect();
  if (!cover) return void copy.remove();
  // Right behind the sleeve, in the measure of the disc it's part of.
  const by = r.width / copy.offsetWidth || 1, deck = cover.offsetParent!.getBoundingClientRect(), hid = `${(deck.left + cover.offsetLeft + 6 - r.left) / by}px 0`;
  el.parentElement!.querySelectorAll(".vinyl.ghost").forEach((g) => g !== copy && g.remove());
  const [into, from] = way() === "turn" ? [130, 350] : way() === "crate" ? [140, 290] : [140, 300];
  copy.animate([{ translate: "0 0" }, { translate: hid }], { duration: into, easing: "cubic-bezier(.4,0,.7,.6)", fill: "forwards" }).onfinish = () => copy.remove();
  el.animate([{ translate: hid, opacity: 0 }, { translate: hid, opacity: 0, offset: from / ALL }, { translate: hid, opacity: 1, offset: from / ALL, easing: IN }, { translate: "0 0", opacity: 1 }], { duration: ALL });
}
