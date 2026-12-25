// The end of a page before it's scrolled: nothing cut in half, and an arrow when there's more.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { FOOT, lastWhole, selbar } from "./lineup";
import { still } from "./motion";
import { mac } from "./platform";
import { resizing } from "./slide";

/** What's shown whole or not at all, on pages that have a bit of everything. */
const PARTS = ".cell, .strip > div, .row, .disc-row > header, .picks > article, .now-pick, .door, .acts, .top > li, .settings :is(.line, .part h3, .part p, .pictured), .queue > li, .homesong, .home .lot, .lost > div";

/** Titles that say nothing without what's under them. */
const HEADS = ".group > h3, .disc-row > header, .log > header, .home section > header";

/** A Mac scrolls a page before the page hears of it. What's moved along with that is late there: it flickers,
 *  and the page's length changes under the fingers. So there it's only covered up until it's scrolled in. */
export const CATCHES = !mac;

/** What comes after `end`, as few elements as possible. Nothing when a panel goes on past it, as that can't come apart. */
function after(el: Element, end: number, far: number): HTMLElement[] | null {
  const found: HTMLElement[] = [];
  for (const x of el.children as HTMLCollectionOf<HTMLElement>) {
    const { top, bottom, height } = x.getBoundingClientRect();
    if (!height || bottom <= end + 1 || top > far) continue;
    if (top >= end - 1) found.push(x);
    else if (x.matches(".card")) return null;
    else {
      const more = after(x, end, far);
      if (!more) return null;
      found.push(...more);
    }
  }
  return found;
}

/** Goes inside something that scrolls. `at` is where its last whole row ends, where that's known; without
 *  it, it's looked for. Until the first scroll nothing shows below that: what comes next waits under the
 *  edge of the page, and catches up with the rest as it's scrolled in. */
export function Lined({ at, marked, quiet, rest }: { at?: number; /** What comes after `at` has been marked as such already. */ marked?: boolean; /** Without the arrow. */ quiet?: boolean; /** How far down it is before anybody scrolls, if not at its top. */ rest?: (el: HTMLElement) => number }) {
  const here = useRef<HTMLElement>(null), [el, setEl] = useState<HTMLElement | null>(null), [more, setMore] = useState(false);
  useLayoutEffect(() => setEl(here.current!.parentElement), []);
  useLayoutEffect(() => {
    if (!el) return;
    const base = () => rest?.(el) ?? 0;
    let id = 0, later: HTMLElement[] = [];
    const drop = () => (later.forEach((x) => delete x.dataset.later), (later = []));
    const read = () => {
      const h = el.clientHeight, long = el.scrollHeight > h + 2, bar = selbar(el) > 1;
      // The bar for selected songs mustn't hide the very ones that were selected.
      if (bar) drop(), delete el.dataset.lined;
      else if (long && Math.abs(el.scrollTop - base()) <= 1) {
        drop();
        const top = el.getBoundingClientRect().top, spot = (x: Element, to = x): [number, number] => [x.getBoundingClientRect().top - top, to.getBoundingClientRect().bottom - top];
        const heads = [...el.querySelectorAll(HEADS)].map((x) => ((next) => spot(x, (next && !next.matches(PARTS) && next.querySelector(PARTS)) || next || x))(x.nextElementSibling));
        const last = (what: string) => lastWhole([...[...el.querySelectorAll(what)].map((x) => spot(x)), ...heads].filter(([a, b]) => b > a), quiet ? h : h - FOOT);
        let end = at ?? last(`.card, ${PARTS}`);
        // A tall panel can end between two of its lines.
        if (at === undefined && end <= h * 0.66) end = last(PARTS);
        // With a third of the page empty it's better to see that something is cut, or with only the top of
        // it left: who it is, the buttons and the tabs.
        const from = Math.max(0, ...[...el.querySelectorAll(":scope > .hero, :scope > .hero ~ .tools")].map((x) => spot(x)[1]));
        if (end > h * 0.66 && end > from + 24) {
          const hold = Math.max(0, h - end), catching = Math.min(hold * 1.5, el.scrollHeight - h - base());
          later = (at === undefined && CATCHES && after(el, top + end, top + h + catching)) || [];
          later.forEach((x) => (x.dataset.later = ""));
          el.style.setProperty("--hold", `${later.length || (marked && CATCHES) ? 0 : hold}px`);
          el.style.setProperty("--wait", `${hold}px`);
          el.style.setProperty("--catch", `${catching}px`);
          el.dataset.lined = "";
        } else delete el.dataset.lined;
      }
      setMore(long && !bar && el.scrollTop < 24);
    };
    const [resized, off] = resizing(read);
    const soon = () => (cancelAnimationFrame(id), (id = requestAnimationFrame(resized)));
    read();
    const size = new ResizeObserver(soon), kids = new MutationObserver(() => ([...el.children].forEach((c) => size.observe(c)), soon()));
    size.observe(el);
    [...el.children].forEach((c) => size.observe(c));
    kids.observe(el, { childList: true });
    const scroll = () => setMore(el.scrollTop < 24 && selbar(el) < 2 && el.scrollHeight > el.clientHeight + 2);
    el.addEventListener("scroll", scroll, { passive: true });
    return () => (off(), drop(), cancelAnimationFrame(id), size.disconnect(), kids.disconnect(), el.removeEventListener("scroll", scroll));
  }, [el, at, marked]);
  const box = el?.parentElement;
  const mark = <i hidden ref={here} />;
  if (!box || quiet) return mark;
  const on = () => el!.scrollBy({ top: el!.clientHeight * 0.8, behavior: still() ? "auto" : "smooth" });
  return <>{mark}{createPortal(<button className={`below ${more ? "" : "gone"}`} tabIndex={-1} aria-hidden="true" title="More below" onClick={on}><Icon name="collapse" size={18} /></button>, box)}</>;
}
