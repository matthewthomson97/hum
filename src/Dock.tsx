// The scroller at the right of a long list. It comes out when the mouse goes to the edge, and names
// the parts of the list by what it's sorted by. Those near the mouse grow. Click one to go there, or
// drag to run through the list. While it's in, it costs nothing.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Sign } from "./groups";
import { settle, still } from "./motion";
import { dock, marks, moved, near, type Mark } from "./skip";

/** The mouse has to rest at the edge for a moment, so that passing it on the way out of the window does nothing. */
const REST = 80, LEAVE = 140, GROW = 170;

export type Skips = { /** Works out the order only once it's needed. */ sign?: () => ((i: number) => Sign) | undefined; /** What there is, such as "songs". */ unit?: string };

export function Dock({ list, n, sign, usual, unit = "", y, h, spot, onGo }: Skips & { list: RefObject<HTMLDivElement | null>; n: number; /** What the headings go by. */ usual?: (i: number) => Sign; y: number; h: number; /** How far down the list a part starts. */ spot: (i: number) => number; /** Went to the part that starts there. */ onGo: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null), pill = useRef<HTMLElement>(null), tally = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false), [place, setPlace] = useState({ top: 0, h: 0 });
  const wait = useRef(0), frame = useRef(0), mouse = useRef(0), since = useRef(0);
  const held = useRef<{ y: number; moved: boolean } | null>(null), went = useRef<{ k: number; top: number; at: number } | null>(null);
  const l = useMemo(() => (open ? marks(n, sign ? sign() : usual, Math.floor(place.h / 9)) : []), [open, n, sign, usual, place.h]);
  const wordy = l.some((m) => m.major && m.full.length > 3), big = (wordy ? 28 : 44) * (place.h < 520 ? 0.75 : 1);
  const d = useMemo(() => dock(Math.max(1, l.length), place.h, big), [l, place.h, big]);

  // It lies over the list, next to it in the page: inside, it would scroll and fade along.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && (el.offsetTop !== place.top || el.offsetHeight !== place.h)) setPlace({ top: el.offsetTop, h: el.offsetHeight });
  });
  useEffect(() => () => (clearTimeout(wait.current), cancelAnimationFrame(frame.current)), []);
  useEffect(() => {
    const el = list.current;
    if (!el || !open) return;
    el.dataset.docked = "";
    return () => void delete el.dataset.docked;
  }, [open]);

  const bottom = () => Math.max(1, list.current!.scrollHeight - list.current!.clientHeight);
  const tops = open && list.current ? l.map((m) => Math.min(bottom(), m.from ? spot(m.from) : 0)) : [];
  /** The part the top of the window is in, and how far into it. */
  const now = () => {
    const w = went.current, at = list.current!.scrollTop;
    if (w && (Math.abs(w.top - at) < 2 || performance.now() - w.at < 700)) return { k: w.k, part: 0 };
    let k = 0;
    while (k + 1 < tops.length && tops[k + 1] <= at + 2 && tops[k + 1] > tops[k]) k++;
    // Parts that share a row count as the first of them, unless there's more further down.
    for (let j = k + 1; j < tops.length; j++) if (tops[j] <= at + 2 && tops[j] > tops[k]) k = j;
    const next = tops[k + 1] ?? bottom();
    return { k, part: next > tops[k] ? Math.max(0, Math.min(1, (at - tops[k]) / (next - tops[k]))) : 0 };
  };
  const pointed = () => Math.max(0, Math.min(l.length - 0.001, (mouse.current - d.top) / d.slot));

  // Straight onto the page, without React: this runs with every move of the mouse.
  const draw = () => {
    if (!box.current || !l.length) return;
    const on = still() ? 1 : Math.min(1, (performance.now() - since.current) / GROW), grown = 1 - (1 - on) ** 3;
    const m = d.top + pointed() * d.slot, at = Math.floor(pointed()), here = now();
    const els = box.current.querySelectorAll<HTMLElement>(".mark"), center = (k: number) => d.top + (k + 0.5) * d.slot;
    const spots = l.map((_, k) => moved(d, center(k), m, grown)), sizes = l.map((_, k) => near(d, center(k), m) * grown);
    // Where there isn't room for all the names, those nearest to the mouse go first.
    const named: number[] = [], order = l.map((_, k) => k).sort((a, b) => Math.abs(a - at) - Math.abs(b - at));
    const tall = (k: number) => 18 + (big - 18) * sizes[k];
    for (const k of order) if (k === at || ((l[k].major || sizes[k] > 0.08) && named.every((j) => Math.abs(spots[k] - spots[j]) > (tall(k) + tall(j)) / 2))) named.push(k);
    els.forEach((el, k) => {
      const has = named.includes(k), b = el.firstElementChild as HTMLElement, text = k === at ? l[k].full : sizes[k] <= 0.08 && l[k].rest ? l[k].rest! : l[k].short;
      if (has && b.textContent !== text) b.textContent = text;
      el.className = `mark${has ? "" : named.some((j) => Math.abs(spots[k] - spots[j]) < tall(j) / 2 + 2) ? " bare none" : " bare"}${k === at ? " at" : ""}${k === here.k ? " here" : ""}`;
      el.style.transform = `translateY(${spots[k].toFixed(1)}px)`;
      b.style.transform = `translateY(-50%) scale(${(1 + (big / 15 - 1) * sizes[k]).toFixed(3)})`;
      if (k === at) {
        tally.current!.textContent = `${l[k].n.toLocaleString()} ${l[k].n === 1 ? unit.replace(/s$/, "") : unit}`;
        tally.current!.style.transform = `translate(${-Math.round(b.offsetWidth * (1 + (big / 15 - 1) * sizes[k]) + 14)}px, ${spots[k].toFixed(1)}px) translateY(-50%)`;
      }
    });
    pill.current!.style.transform = `translateY(${moved(d, d.top + (here.k + (here.part || 0.5)) * d.slot, m, grown).toFixed(1)}px)`;
    if (on < 1) soon();
  };
  const latest = useRef(draw);
  latest.current = draw;
  const soon = () => (cancelAnimationFrame(frame.current), (frame.current = requestAnimationFrame(() => latest.current())));
  useLayoutEffect(() => {
    if (!open) return;
    since.current = performance.now();
    latest.current();
  }, [open]);
  useLayoutEffect(() => void (open && soon()), [open, y, l, d]);

  const stay = () => (clearTimeout(wait.current), (wait.current = 0));
  const later = (ms: number, f: () => void) => (stay(), (wait.current = window.setTimeout(() => ((wait.current = 0), f()), ms)));
  const come = () => (open ? stay() : !wait.current && later(REST, () => setOpen(true)));
  const leave = () => (open ? later(LEAVE, () => !held.current && setOpen(false)) : stay());
  const read = (e: PointerEvent) => (mouse.current = e.clientY - box.current!.getBoundingClientRect().top);
  const jump = (k: number) => {
    const el = list.current!, to = tops[k], far = Math.abs(to - el.scrollTop);
    went.current = { k, top: to, at: performance.now() };
    // Near enough to see where it went; otherwise it's there at once.
    el.scrollTo({ top: to, behavior: far < h * 1.5 && !still() ? "smooth" : "auto" });
    if (far >= h * 1.5) settle(el.querySelector(".run"));
    onGo(l[k].from);
  };
  const drag = () => {
    const at = pointed(), k = Math.floor(at);
    went.current = null;
    list.current!.scrollTop = tops[k] + (at - k) * ((tops[k + 1] ?? bottom()) - tops[k]);
  };
  const wheel = useRef({ to: 0, at: 0 });

  return (
    <div className={`dock ${open ? "open" : ""} ${wordy ? "wordy" : ""}`} style={{ top: place.top, height: place.h }} ref={box} aria-hidden="true"
      onPointerEnter={(e) => (read(e), come())} onPointerLeave={leave} onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => {
        read(e);
        // Also when it came to be under a mouse that was already there.
        if (!open) return void come();
        const o = held.current;
        if (o && Math.abs(e.clientY - o.y) > 4) o.moved = true;
        if (o?.moved && open) drag();
        soon();
      }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        read(e);
        stay();
        // Pressed before it was out: it comes out first, so nobody lands somewhere by surprise.
        if (!open) return setOpen(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { y: e.clientY, moved: false };
        jump(Math.floor(pointed()));
        soon();
      }}
      onPointerUp={(e) => {
        held.current = null;
        // Let go somewhere else, after a drag.
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientY < r.top || e.clientY > r.bottom) leave();
      }} onLostPointerCapture={() => (held.current = null)}
      onWheel={(e) => {
        // The wheel goes on working over it.
        const w = wheel.current, el = list.current!, t = performance.now();
        w.to = Math.max(0, Math.min(bottom(), (t - w.at < 250 ? w.to : el.scrollTop) + (e.deltaMode ? e.deltaY * 34 : e.deltaY)));
        w.at = t;
        went.current = null;
        el.scrollTo({ top: w.to, behavior: Math.abs(e.deltaY) < 50 || still() ? "auto" : "smooth" });
      }}>
      {open && <>{l.map((m: Mark) => <span key={m.from} className="mark"><b /></span>)}<small ref={tally} /><i className="pill" ref={pill} /></>}
    </div>
  );
}
