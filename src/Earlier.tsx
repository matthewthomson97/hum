// The songs from before, above the queue. The list rests with the song that's on at its top, and what
// was played before that is found by scrolling up.
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { Cover, menuAt } from "./bits";
import { ago } from "./logic";
import { still } from "./motion";
import { playAgain } from "./record";
import { Ring } from "./Ring";
import { songLines, whoOf } from "./things";
import type { Play } from "./types";

/** How far down the list is when the song that's on is at its top. */
export function restOf(box: HTMLElement): number {
  const first = box.querySelector<HTMLElement>(":scope > .past"), now = box.querySelector<HTMLElement>(":scope > .past + :not(.past)");
  return first && now ? now.offsetTop - first.offsetTop : 0;
}

/** What the header can do with the list. */
export type Seat = { home: () => void; up: () => void };

/** Whether what was before is being read. Told only to what shows it: drawing the whole list again for
 *  it, right while it's being scrolled, would make that stutter. */
let reading = false;
const told = new Set<() => void>(), hear = (f: () => void) => (told.add(f), () => void told.delete(f));
export const isReading = () => reading;
export const useReading = () => useSyncExternalStore(hear, isReading);
function read(yes: boolean, list?: HTMLElement) {
  // Tab goes through them only while they're there to be seen.
  for (const x of list?.querySelectorAll<HTMLElement>(":scope > .past > button") ?? []) if (x.tabIndex !== (yes ? 0 : -1)) x.tabIndex = yes ? 0 : -1;
  if (reading !== yes) (reading = yes), told.forEach((f) => f());
}

/** Keeps the list where it is while songs move from the queue to what was before: at rest on the song
 *  that's on, or on what's being read. Goes before what animates the lines, which looks at where they are. */
export function Sitting({ room, seat }: { room: string; seat: RefObject<Seat | null> }) {
  const mark = useRef<HTMLElement>(null), at = useRef({ room: "", rest: 0, top: 0, home: true, going: false }), sit = useRef(() => {});
  sit.current = () => {
    const el = mark.current?.parentElement, a = at.current;
    if (!el) return;
    const rest = restOf(el), spare = el.querySelector<HTMLElement>(":scope > .spare"), now = el.querySelector<HTMLElement>(":scope > .past + :not(.past)");
    // A short queue gets the room below it that lets its first song be at the top.
    if (spare && now) spare.style.height = `${Math.max(0, el.clientHeight - (spare.offsetTop - now.offsetTop) - parseFloat(getComputedStyle(el).paddingBottom))}px`;
    el.style.setProperty("--sits", `${rest}px`);
    if (a.room !== room) Object.assign(a, { room, home: true, going: false });
    if (a.home && a.going) el.scrollTo({ top: rest, behavior: "smooth" });
    else if (a.home) el.scrollTop = a.top = rest;
    else if (a.top > a.rest) el.scrollTop = a.top += rest - a.rest;
    a.rest = rest;
  };
  useLayoutEffect(() => sit.current());
  useLayoutEffect(() => {
    const el = mark.current!.parentElement!, a = at.current;
    const scroll = () => {
      a.top = el.scrollTop;
      if (Math.abs(a.top - a.rest) < 2) (a.home = true), (a.going = false);
      else if (!a.going) a.home = false;
      const up = a.top < a.rest - 24;
      if (up !== reading) read(up, el);
    };
    // Whoever scrolls it themselves goes where they like.
    const hand = () => (a.going = false);
    const size = new ResizeObserver(() => sit.current());
    size.observe(el);
    el.addEventListener("scroll", scroll, { passive: true });
    el.addEventListener("wheel", hand, { passive: true });
    el.addEventListener("pointerdown", hand);
    const to = (top: number, home: boolean) => (Object.assign(a, { home, going: home && !still() }), el.scrollTo({ top, behavior: still() ? "auto" : "smooth" }));
    seat.current = { home: () => to(a.rest, true), up: () => to(Math.max(0, a.rest - el.clientHeight * 0.8), false) };
    return () => (size.disconnect(), el.removeEventListener("scroll", scroll), el.removeEventListener("wheel", hand), el.removeEventListener("pointerdown", hand), void (seat.current = null), read(false));
  }, []);
  return <i hidden ref={mark} />;
}

/** A click plays it once more, and the queue goes on after it. */
export function Past({ p, onPlayed }: { p: Play; onPlayed: () => void }) {
  const [busy, setBusy] = useState(false), l = { line1: p.t, line2: p.a, line3: p.al };
  const again = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await playAgain(p);
    setBusy(false);
    if (ok) onPlayed();
  };
  return (
    <li className="past">
      <button tabIndex={-1} title={`Play ${p.t} again`} aria-busy={busy} onClick={() => void again()}
        onContextMenu={(e) => menuAt(e, songLines(l, p.k).map((x) => (x?.label === "Play now" ? { ...x, run: () => void again() } : x)))}>
        <span className="pic"><Cover k={p.k} size={36} /><Ring on={busy} playing={!busy} /></span>
        <span><b>{p.t}</b><small title={p.a}>{whoOf({ t: p.t, a: p.a, al: p.al, k: p.k })}</small></span>
        <time>{ago(p.at)}</time>
      </button>
    </li>
  );
}
