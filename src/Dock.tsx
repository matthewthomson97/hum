// The scroller at the right of a long list. It comes out when the mouse goes to the edge, and names
// the parts of the list by what it's sorted by. Those near the mouse grow. Holding the mouse still
// over a large one, like a decade, opens it into smaller ones. Click one to go there, or drag to run
// through the list. All of its movement is worked out here, one picture at a time, and only while
// something still moves; while it's in, it costs nothing.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { Sign } from "./groups";
import { still } from "./motion";
import { dock, ease, heights, hit, moved, near, parts, topFor, type Mark } from "./skip";

/** The mouse has to rest at the edge for a moment, so that passing it on the way out of the window does nothing. */
const REST = 80, LEAVE = 160;
/** How long it's held still, within how many pixels, before a part opens. */
const HOLD = 450, SHAKE = 4;
/** How lazily things follow, in milliseconds. */
const SLOW = { mouse: 42, out: 75, away: 95, open: 120, name: 60, list: 85 };
const SMALL = 16;

export type Skips = { /** Works out the order only once it's needed. */ sign?: () => ((i: number) => Sign) | undefined; /** What there is, such as "songs". */ unit?: string };
type Leaf = Mark & { g: number; k: number };

export function Dock({ list, n, sign, usual, unit = "", h, spot, onGo }: Skips & { list: RefObject<HTMLDivElement | null>; n: number; /** What the headings go by. */ usual?: (i: number) => Sign; h: number; /** How far down the list a part starts. */ spot: (i: number) => number; /** Went to the part that starts there. */ onGo: (i: number) => void }) {
  const box = useRef<HTMLDivElement>(null), pill = useRef<HTMLElement>(null), tally = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false), [place, setPlace] = useState({ top: 0, h: 0 });
  const wait = useRef(0), holding = useRef(0), frame = useRef(0);
  /** Where everything is just now, and where it's going. */
  const at = useRef({ mouse: 0, m: 0, out: 0, to: 0, last: 0, wide: -1, open: [] as number[], names: [] as number[], tally: 0, hold: undefined as { g: number; part: number; y: number } | undefined, rest: 0, list: null as number | null, was: 0 });
  const held = useRef<{ y: number; moved: boolean } | null>(null), went = useRef<{ k: number; top: number } | null>(null), widths = useRef<number[]>([]);

  const l = useMemo(() => (open ? parts(n, sign ? sign() : usual, Math.max(8, Math.floor(place.h / 9))) : []), [open, n, sign, usual, place.h]);
  const inside = useMemo(() => l.map((p) => p.inside?.length ?? 1), [l]);
  const leaves = useMemo<Leaf[]>(() => l.flatMap((p, g) => (p.inside ?? [p]).map((m, k) => ({ ...m, g, k }))), [l]);
  /** All that has a name: the parts, then what's inside those that open. */
  const named = useMemo(() => [...l.map((p, g) => ({ ...p, g, k: -1 })), ...leaves.filter((m) => l[m.g].inside)], [l, leaves]);
  const wordy = l.some((p) => p.short.length > 3), big = (wordy ? 32 : 44) * (place.h < 520 ? 0.75 : 1);
  const d = useMemo(() => dock(inside, place.h, big), [inside, place.h, big]);

  // It lies over the list, next to it in the page: inside, it would scroll and fade along.
  // Measured only with another size: asking makes the browser lay out the page right then.
  useLayoutEffect(() => {
    const el = list.current;
    if (el && (el.offsetTop !== place.top || el.offsetHeight !== place.h)) setPlace({ top: el.offsetTop, h: el.offsetHeight });
  }, [h]);
  useEffect(() => () => (clearTimeout(wait.current), clearTimeout(holding.current), cancelAnimationFrame(frame.current)), []);
  useEffect(() => {
    const el = list.current;
    if (!el || !open) return;
    el.dataset.docked = "";
    return () => void delete el.dataset.docked;
  }, [open]);

  const bottom = () => Math.max(1, list.current!.scrollHeight - list.current!.clientHeight);
  const tops = open && list.current ? leaves.map((m) => Math.min(bottom(), m.from ? spot(m.from) : 0)) : [];
  /** The smallest part the top of the window is in, and how far into it. */
  const now = () => {
    const w = went.current, s = at.current, top = list.current!.scrollTop;
    if (w && (s.list !== null || Math.abs(w.top - top) < 2)) return { k: w.k, part: 0 };
    let k = 0;
    // Parts that share a row count as the first of them, unless there's more further down.
    for (let j = 1; j < tops.length; j++) if (tops[j] <= top + 2 && tops[j] > tops[k]) k = j;
    const next = tops[k + 1] ?? bottom();
    return { k, part: next > tops[k] ? Math.max(0, Math.min(1, (top - tops[k]) / (next - tops[k]))) : 0 };
  };
  const lay = () => { const s = at.current, hs = heights(d, inside, l.map((_, g) => s.open[g] ?? 0)); return { hs, top: topFor(d, hs, s.hold) }; };
  /** The part under the mouse, and the smallest one with how far into it. */
  const pointed = () => {
    const { hs, top } = lay(), { g, part } = hit(hs, top, at.current.mouse), x = part * inside[g], k = Math.floor(x);
    return { g, part, k, leaf: leaves.findIndex((m) => m.g === g && m.k === k), rest: x - k, wide: (at.current.open[g] ?? 0) > 0.5 };
  };

  // Straight onto the page, without React: this runs for every picture while something moves.
  const step = () => {
    const s = at.current, el = list.current, t = performance.now();
    if (!el || !box.current || !l.length) return;
    const dt = still() ? 1e6 : Math.min(250, t - s.last);
    s.last = t;
    s.m = ease(s.m, s.mouse, dt, SLOW.mouse);
    s.out = ease(s.out, s.to, dt, s.to ? SLOW.out : SLOW.away);
    l.forEach((_, g) => (s.open[g] = ease(s.open[g] ?? 0, +(g === s.wide), dt, SLOW.open)));
    if (s.list !== null) {
      // Somebody else moved it, with the keys for one.
      if (Math.abs(el.scrollTop - s.was) > 3) s.list = null;
      else {
        const next = ease(s.was, s.list, dt, SLOW.list), there = Math.abs(next - s.list) < 0.5;
        el.scrollTop = s.was = there ? s.list : next;
        if (there) s.list = null;
      }
    }
    if (!s.out && !s.to) return void setOpen(false);

    const { hs, top } = lay(), starts: number[] = [];
    hs.reduce((a, b, g) => ((starts[g] = a), a + b), top);
    const p = pointed(), here = now(), leaf = leaves[here.k];
    const middle = (m: { g: number; k: number }) => starts[m.g] + (m.k < 0 ? 0.5 : (m.k + 0.5) / inside[m.g]) * hs[m.g];
    const places = named.map((m) => { const c = middle(m), f = near(d, c, s.m) * s.out; return { y: moved(d, c, s.m, s.out), f, scale: 1 + ((m.short.length > 8 ? Math.min(big, 24) : big) / SMALL - 1) * f, there: m.k < 0 ? (l[m.g].inside ? 1 - s.open[m.g] : 1) : s.open[m.g] }; });
    const isAt = (m: { g: number; k: number }) => m.g === p.g && (l[m.g].inside && p.wide ? m.k === p.k : m.k < 0);
    // Where there isn't room for all the names, those nearest to the mouse go first.
    const shown: number[] = [], order = named.map((_, j) => j).filter((j) => places[j].there > 0.4).sort((a, b) => Math.abs(places[a].y - s.m) - Math.abs(places[b].y - s.m));
    for (const j of order) if (shown.every((o) => named[o].g === named[j].g && (named[o].k < 0) !== (named[j].k < 0) || Math.abs(places[o].y - places[j].y) > (SMALL + 3) * (places[o].scale + places[j].scale) / 2 * 0.98)) shown.push(j);
    let busy = s.m !== s.mouse || s.out !== s.to || s.list !== null || s.open.some((o, g) => o !== +(g === s.wide));
    // At rest everything sits on whole pixels of the screen, which keeps letters sharp.
    const moving = s.m !== s.mouse || s.out !== s.to || s.open.some((o, g) => o !== +(g === s.wide)), dots = devicePixelRatio || 1;
    const crisp = (x: number) => (moving ? x : Math.round(x * dots) / dots).toFixed(3);
    box.current.style.setProperty("--shown", s.out.toFixed(3));
    box.current.querySelectorAll<HTMLElement>(".notch").forEach((el, j) => {
      const m = named[j], { y, scale, there } = places[j], want = +shown.includes(j);
      s.names[j] = ease(s.names[j] ?? want, want, dt, SLOW.name);
      if (s.names[j] !== want) busy = true;
      const clear = s.names[j] * Math.max(0, Math.min(1, there * 1.6 - 0.6)) * s.out;
      el.style.visibility = clear > 0.01 ? "" : "hidden";
      el.style.opacity = clear.toFixed(3);
      // Really larger letters, not small ones stretched: those can come out blurred.
      const size = `${+(SMALL * scale).toFixed(2)}px`;
      if (clear > 0.01 && el.style.fontSize !== size) el.style.fontSize = size;
      el.style.transform = `translate(${crisp((1 - s.out) * 22)}px, ${crisp(y)}px)`;
      el.classList.toggle("at", isAt(m));
      el.classList.toggle("here", m.g === leaf.g && (m.k < 0 || m.k === leaf.k));
    });
    const j = named.findIndex(isAt), it = named[j], x = (widths.current[j] ?? 0) * places[j].scale + 16;
    s.tally = s.tally ? ease(s.tally, x, dt, SLOW.mouse) : x;
    if (Math.abs(s.tally - x) > 0.01) busy = true;
    const text = `${it.more ? `${it.more} · ` : ""}${it.n.toLocaleString()} ${it.n === 1 ? unit.replace(/s$/, "") : unit}`;
    if (tally.current!.textContent !== text) tally.current!.textContent = text;
    const ys = named.filter((m) => m.k < 0 || p.wide).length ? [places[0].y, places[l.length - 1].y] : [0, d.h];
    tally.current!.style.transform = `translate(${crisp(-s.tally)}px, ${crisp(Math.max(Math.min(...ys), Math.min(Math.max(...ys), s.m)))}px)`;
    pill.current!.style.transform = `translateY(${moved(d, starts[leaf.g] + ((leaf.k + here.part) / inside[leaf.g]) * hs[leaf.g], s.m, s.out).toFixed(2)}px)`;
    frame.current = busy ? requestAnimationFrame(() => latest.current()) : 0;
  };
  const latest = useRef(step);
  latest.current = step;
  const run = () => {
    if (frame.current) return;
    at.current.last = performance.now();
    frame.current = requestAnimationFrame(() => latest.current());
  };
  useLayoutEffect(() => {
    if (!open || !box.current) return;
    const s = at.current;
    Object.assign(s, { m: s.mouse, wide: -1, open: [], names: [], hold: undefined, tally: 0 });
    widths.current = [...box.current.querySelectorAll<HTMLElement>(".notch")].map((el) => ((el.style.fontSize = ""), el.offsetWidth));
    cancelAnimationFrame(frame.current);
    s.last = performance.now();
    latest.current();
  }, [open, l]);
  useLayoutEffect(() => void (open && run()), [open, d]);
  // However the list is moved, the pill goes along.
  const latestRun = useRef(run);
  latestRun.current = run;
  useEffect(() => {
    const el = list.current;
    if (!el || !open) return;
    const on = () => latestRun.current();
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, [open]);

  const stay = () => (clearTimeout(wait.current), (wait.current = 0));
  const later = (ms: number, f: () => void) => (stay(), (wait.current = window.setTimeout(() => ((wait.current = 0), f()), ms)));
  const show = () => ((at.current.to = 1), open ? run() : setOpen(true));
  const come = () => (open && at.current.to ? stay() : !wait.current && later(REST, show));
  const leave = () => {
    clearTimeout(holding.current);
    if (!open) return stay();
    later(LEAVE, () => !held.current && ((at.current.to = 0), run()));
  };
  /** Opens the part under the mouse into what's inside. What the mouse is on stays under it. */
  const zoom = () => {
    const s = at.current, p = pointed();
    if (!s.to || s.wide === p.g || !l[p.g]?.inside) return;
    s.hold = { g: p.g, part: p.part, y: s.mouse };
    s.wide = p.g;
    run();
  };
  const latestZoom = useRef(zoom);
  latestZoom.current = zoom;
  const rest = () => (clearTimeout(holding.current), (at.current.rest = at.current.mouse), (holding.current = window.setTimeout(() => latestZoom.current(), HOLD)));
  const read = (e: PointerEvent) => {
    const s = at.current;
    s.mouse = e.clientY - box.current!.getBoundingClientRect().top;
    if (Math.abs(s.mouse - s.rest) > SHAKE || !holding.current) rest();
  };
  const glide = (to: number) => {
    const s = at.current, el = list.current!;
    if (s.list === null) s.was = el.scrollTop;
    s.list = Math.max(0, Math.min(bottom(), to));
    run();
  };
  const jump = () => {
    const p = pointed(), k = p.wide ? p.leaf : leaves.findIndex((m) => m.g === p.g), el = list.current!, s = at.current, to = tops[k], far = to - el.scrollTop;
    // From far away, only the last bit is seen going by.
    if (Math.abs(far) > h * 1.2) s.list = null, (el.scrollTop = to - Math.sign(far) * h * 1.2);
    went.current = { k, top: to };
    glide(to);
    onGo(leaves[k].from);
    zoom();
  };
  const drag = () => {
    const p = pointed();
    went.current = null;
    glide(tops[p.leaf] + p.rest * ((tops[p.leaf + 1] ?? bottom()) - tops[p.leaf]));
  };

  return (
    <div className={`dock ${open ? "open" : ""} ${wordy ? "wordy" : ""}`} style={{ top: place.top, height: place.h }} ref={box} aria-hidden="true"
      onPointerEnter={(e) => (read(e), come())} onPointerLeave={leave} onContextMenu={(e) => e.preventDefault()}
      onPointerMove={(e) => {
        read(e);
        // Also when it came to be under a mouse that was already there.
        if (!open || !at.current.to) return void come();
        const o = held.current;
        if (o && Math.abs(e.clientY - o.y) > SHAKE) o.moved = true;
        if (o?.moved) drag();
        run();
      }}
      onPointerDown={(e) => {
        if (e.button) return;
        e.preventDefault();
        read(e);
        stay();
        // Pressed before it was out: it comes out first, so nobody lands somewhere by surprise.
        if (!open || !at.current.to) return show();
        e.currentTarget.setPointerCapture(e.pointerId);
        held.current = { y: e.clientY, moved: false };
        jump();
      }}
      onPointerUp={(e) => {
        held.current = null;
        // Let go somewhere else, after a drag.
        const r = e.currentTarget.getBoundingClientRect();
        if (e.clientX < r.left || e.clientY < r.top || e.clientY > r.bottom) leave();
      }} onLostPointerCapture={() => (held.current = null)}
      onWheel={(e) => {
        // The wheel goes on working over it.
        const el = list.current!, by = e.deltaMode ? e.deltaY * 34 : e.deltaY;
        went.current = null;
        if (open) glide((at.current.list ?? el.scrollTop) + by);
        else el.scrollBy({ top: by, behavior: still() ? "auto" : "smooth" });
      }}>
      {open && <>{named.map((m) => <b key={`${m.from}|${m.k}`} className="notch">{m.short}</b>)}<small ref={tally} /><i className="pill" ref={pill} /></>}
    </div>
  );
}
