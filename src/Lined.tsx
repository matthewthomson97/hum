// The end of a page before it's scrolled: nothing cut in half, and an arrow when there's more.
import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import { FOOT, lastWhole, selbar } from "./lineup";
import { still } from "./motion";

/** What's shown whole or not at all, on pages that have a bit of everything. */
const PARTS = ".cell, .strip > div, .row, .disc-row > header, .picks > article, .now-pick, .door, .acts, .top > li, .settings :is(.line, .part h3, .part p, .pictured), .queue > li, .homesong, .home .lot, .lost > div";

/** Titles that say nothing without what's under them. */
const HEADS = ".group > h3, .disc-row > header, .log > header, .home section > header";

/** Goes inside something that scrolls. `at` is where its last whole row ends, where that's known; without
 *  it, it's looked for. Until the first scroll nothing shows below that. */
export function Lined({ at, quiet }: { at?: number; /** Without the arrow. */ quiet?: boolean }) {
  const here = useRef<HTMLElement>(null), [el, setEl] = useState<HTMLElement | null>(null), [more, setMore] = useState(false);
  useLayoutEffect(() => setEl(here.current!.parentElement), []);
  useLayoutEffect(() => {
    if (!el) return;
    let id = 0;
    const read = () => {
      const h = el.clientHeight, long = el.scrollHeight > h + 2, bar = selbar(el) > 1;
      // The bar for selected songs mustn't hide the very ones that were selected.
      if (bar) delete el.dataset.lined;
      else if (long && el.scrollTop <= 1) {
        const top = el.getBoundingClientRect().top, spot = (x: Element, to = x): [number, number] => [x.getBoundingClientRect().top - top, to.getBoundingClientRect().bottom - top];
        const heads = [...el.querySelectorAll(HEADS)].map((x) => ((next) => spot(x, (next && !next.matches(PARTS) && next.querySelector(PARTS)) || next || x))(x.nextElementSibling));
        const last = (what: string) => lastWhole([...[...el.querySelectorAll(what)].map((x) => spot(x)), ...heads].filter(([a, b]) => b > a), quiet ? h : h - FOOT);
        let end = at ?? last(`.card, ${PARTS}`);
        // A tall panel can end between two of its lines.
        if (at === undefined && end <= h * 0.66) end = last(PARTS);
        // With a third of the page empty it's better to see that something is cut, or with only the top of
        // it left: who it is, the buttons and the tabs.
        const from = Math.max(0, ...[...el.querySelectorAll(":scope > .hero, :scope > .hero ~ .tools")].map((x) => spot(x)[1]));
        if (end > h * 0.66 && end > from + 24) el.style.setProperty("--hold", `${Math.max(0, h - end)}px`), (el.dataset.lined = "");
        else delete el.dataset.lined;
      }
      setMore(long && !bar && el.scrollTop < 24);
    };
    const soon = () => (cancelAnimationFrame(id), (id = requestAnimationFrame(read)));
    read();
    const size = new ResizeObserver(soon), kids = new MutationObserver(() => ([...el.children].forEach((c) => size.observe(c)), soon()));
    size.observe(el);
    [...el.children].forEach((c) => size.observe(c));
    kids.observe(el, { childList: true });
    const scroll = () => setMore(selbar(el) < 2 && el.scrollTop < 24 && el.scrollHeight > el.clientHeight + 2);
    el.addEventListener("scroll", scroll, { passive: true });
    return () => (cancelAnimationFrame(id), size.disconnect(), kids.disconnect(), el.removeEventListener("scroll", scroll));
  }, [el, at]);
  const box = el?.parentElement;
  const mark = <i hidden ref={here} />;
  if (!box || quiet) return mark;
  const on = () => el!.scrollBy({ top: el!.clientHeight * 0.8, behavior: still() ? "auto" : "smooth" });
  return <>{mark}{createPortal(<button className={`below ${more ? "" : "gone"}`} tabIndex={-1} aria-hidden="true" title="More below" onClick={on}><Icon name="collapse" size={18} /></button>, box)}</>;
}
