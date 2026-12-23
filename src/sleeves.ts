// The next album coming on: the sleeve that was on slides away along the shelf and the next one
// comes in behind it, the other way round when going back. The record goes with it.
import { get } from "./store";

const ALL = 480, SOFT = "cubic-bezier(.45,.05,.2,1)", OUT = "cubic-bezier(.4,0,.8,.5)", IN = "cubic-bezier(.15,.7,.25,1)";

/** `copy` is the cover that was on, `el` the frame that has the new one in it by now. */
export function sleeve(copy: HTMLElement, el: HTMLElement, put: (after?: Element) => void) {
  const back = get().back, gone = () => copy.remove();
  el.parentElement!.querySelectorAll(":scope > .cover.ghost").forEach((g) => g.remove());
  el.querySelectorAll(".ghost").forEach((g) => g.remove());
  if (el.matches(".sleeve")) {
    put(el);
    const r = copy.getBoundingClientRect(), side = r.right + 40, near = r.width * 0.58;
    if (back) {
      // Back over the one that was on, which stays where it is until it's covered.
      el.before(copy);
      copy.animate([{ opacity: 1 }, { opacity: 1 }], { duration: 330 }).onfinish = gone;
      el.animate([{ transform: `translateX(${-side}px)` }, { transform: "none" }], { duration: 230, delay: 100, easing: IN, fill: "backwards" });
      return;
    }
    copy.animate([{ transform: "none" }, { transform: `translateX(${-side}px)` }], { duration: 230, delay: 100, easing: OUT, fill: "forwards" }).onfinish = gone;
    el.animate([{ transform: `translateX(${near}px)`, opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: "none", opacity: 1 }], { duration: 220, delay: 170, easing: IN, fill: "backwards" });
    return;
  }
  // Anywhere else it's a picture in a frame, and all of it happens inside of that.
  const img = el.querySelector<HTMLElement>("img, .nocover");
  Object.assign(copy.style, { position: "absolute", inset: "0", width: "100%", height: "100%", margin: "0", borderRadius: "0", boxShadow: "none", background: "none", transform: "none" });
  const time = { duration: 340, easing: SOFT };
  el.append(copy);
  copy.animate([{ transform: "none" }, { transform: `translateX(${back ? 100 : -100}%)` }], { ...time, fill: "both" }).onfinish = gone;
  img?.animate([{ transform: `translateX(${back ? -100 : 100}%)` }, { transform: "none" }], { ...time, fill: "backwards" });
}

/** The record that was on goes into its sleeve, and the new one comes out once its own is there. */
export function record(copy: HTMLElement, el: HTMLElement) {
  const cover = el.closest(".deck")?.querySelector(".sleeve:not(.ghost)") as HTMLElement | null, r = copy.getBoundingClientRect();
  if (!cover) return void copy.remove();
  // Right behind the sleeve, in the measure of the disc it's part of.
  const by = r.width / copy.offsetWidth || 1, deck = cover.offsetParent!.getBoundingClientRect(), hid = `${(deck.left + cover.offsetLeft + 6 - r.left) / by}px 0`;
  el.parentElement!.querySelectorAll(".vinyl.ghost").forEach((g) => g !== copy && g.remove());
  copy.animate([{ translate: "0 0" }, { translate: hid }], { duration: 140, easing: "cubic-bezier(.4,0,.7,.6)", fill: "forwards" }).onfinish = () => copy.remove();
  const from = 300 / ALL;
  el.animate([{ translate: hid, opacity: 0 }, { translate: hid, opacity: 0, offset: from }, { translate: hid, opacity: 1, offset: from, easing: IN }, { translate: "0 0", opacity: 1 }], { duration: ALL });
}
