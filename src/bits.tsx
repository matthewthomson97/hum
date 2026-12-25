// Small pieces used all over: covers, buttons, sliders, menus and the list that only draws what's
// on screen.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { art } from "./api";
import { Backing, useRaised } from "./Backing";
import { Dock, type Skips } from "./Dock";
import { CATCHES, Lined } from "./Lined";
import { evenly, FOOT, lineup, selbar } from "./lineup";
import { blocks, rowOf, rowsIn, songAt, type Block, type Sign } from "./groups";
import { Icon, type IconName } from "./Icon";
import { EASE, still } from "./motion";
import { mac } from "./platform";
import { resizing } from "./slide";
import { spares } from "./spare";
import { sinceScroll, span, type Span } from "./span";
import { set, use, type MenuItem } from "./store";
import { depth } from "./visit";

/** Pictures that couldn't be loaded. Each is tried again after a while, and then after a longer one. */
const bad = new Set<string>(), times = new Map<string, number>(), waiting = new Map<() => void, number>();
function failed(src: string, again: () => void) {
  const n = times.get(src) ?? 0;
  times.set(src, n + 1);
  bad.add(src);
  const go = () => (clearTimeout(waiting.get(go)), waiting.delete(go), bad.delete(src), again());
  waiting.set(go, window.setTimeout(go, Math.min(60000 * 4 ** n, 3600000)));
}
/** Once there's a connection: until then none could be loaded that wasn't kept from before. */
export function tryAgain() {
  times.clear();
  for (const go of [...waiting.keys()]) go();
}
export function Cover({ k: want, or, size, className = "", now, children }: { k?: string; /** Others that will do when it can't be loaded. An artist's has their albums anyway. */ or?: string[]; size: number; className?: string; children?: ReactNode; /** It shows what's playing, and melts into the next one. */ now?: boolean }) {
  const fine = (x: string) => x.includes("+") || !bad.has(sized(x, size));
  const k = [want, ...(or ?? [])].find((x) => x && fine(x)) ?? (want && spares(want).find(fine)) ?? want, src = k && sized(k, size);
  const [, redraw] = useState(0), alone = useRef(false);
  useEffect(() => void (alone.current = !src || bad.has(src)));
  useEffect(() => {
    if (!now) return;
    sizes.push(size);
    return () => void sizes.splice(sizes.indexOf(size), 1);
  }, [now, size]);
  // Playlists without a cover have four from inside: "one+two+three+four".
  if (k?.includes("+")) return <span className={`cover collage ${className}`} data-k={k}>{k.split("+").map((x) => <Cover key={x} k={x} size={size / 2} />)}</span>;
  return (
    <span className={`cover ${className}`} data-k={k} data-melt={now ? `cover ${k}` : undefined}>
      {src && !bad.has(src) ? <img key={src} ref={arrive} data-of={k} src={src} alt="" draggable={false} loading="lazy" onError={() => (failed(src, () => alone.current && redraw((n) => n + 1)), redraw((n) => n + 1))} /> : <i className="nocover" />}
      {children}
    </span>
  );
}

/** Asked for in a few fixed sizes, so resizing the window doesn't fetch everything again. */
const sized = (k: string, size: number) => art(k, size > 1200 ? (size > 1600 ? 2400 : 1600) : ([120, 300, 600, 1200].find((s) => s >= size * Math.min(2, devicePixelRatio) * 0.8) ?? 1200));
/** How many dots a cover has across on the whole screen. Over 1200 that's the size asked for as it is. */
export const dots = () => Math.round(Math.min(screen.width, screen.height) * devicePixelRatio);
export const largest = (k: string) => sized(k, dots());

/** The sizes the playing cover is shown in right now. */
const sizes: number[] = [];
let held: HTMLImageElement[] = [];
/** Has the pictures of a cover ready for every place that shows what's playing. */
export function coversOf(k: string) {
  held = [...new Set(sizes.map((s) => sized(k, s)))].map((src) => Object.assign(new Image(), { src }));
  return Promise.all(held.map((i) => i.decode().catch(() => {})));
}

/** The last covers that came in, to stand in while the same one is fetched in another size. */
const here = new Map<string, string>();
function came(img: HTMLImageElement) {
  const k = img.dataset.of!;
  here.delete(k);
  here.set(k, img.src);
  if (here.size > 300) here.delete(here.keys().next().value!);
}

const lasts = new WeakMap<Element, string>();
/** Fades a cover in when it has to be waited for; one that's already here is just there. */
function arrive(img: HTMLImageElement | null) {
  if (!img) return;
  const box = img.parentElement!, last = lasts.get(box);
  lasts.set(box, img.src);
  if (img.complete && img.naturalWidth) return came(img);
  // Until it's there: itself in another size, or else the one before.
  const small = here.get(img.dataset.of!) ?? (box.dataset.melt ? last : undefined);
  if (small) box.style.background = `url("${small}") center / ${getComputedStyle(img).objectFit} no-repeat`;
  img.style.opacity = "0";
  if (mac) img.style.transition = "none";
  img.onload = () => {
    came(img);
    img.style.opacity = "";
    // The style sheet's fade, for the mouse, would start too: on a Mac each one is a layer of its own.
    if (mac) requestAnimationFrame(() => requestAnimationFrame(() => (img.style.transition = "")));
    const clear = () => (box.style.background = "");
    // While it scrolls, covers come in by the dozen, and before they're in sight.
    if (still() || sinceScroll() < 200) return clear();
    img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" }).onfinish = clear;
  };
}

/** Fetches the large covers of what's playing and what's next, so opening the full view, or the
 *  next song coming on in it, doesn't have to wait for them. */
let ahead: HTMLImageElement[] = [];
export function fetchAhead(keys: (string | undefined)[]) {
  ahead = [...new Set(keys)].flatMap((k) => (k ? [sized(k, 700)] : [])).map((src) => ahead.find((i) => i.src === src) ?? Object.assign(new Image(), { src }));
}

/** Keeps the mark behind the chosen one of a set (`.glide`) sliding to wherever `.on` is. */
export function useGlide<T extends HTMLElement = HTMLDivElement>(chosen: unknown) {
  const ref = useRef<T>(null), placed = useRef(false);
  useLayoutEffect(() => {
    const box = ref.current, bar = box?.querySelector<HTMLElement>(":scope > .glide");
    if (!box || !bar) return;
    const place = (move: boolean) => {
      const on = box.querySelector<HTMLElement>(":scope > .on");
      if (!move) bar.style.transition = "none";
      bar.style.opacity = on ? "1" : "0";
      if (on) Object.assign(bar.style, { transform: `translate(${on.offsetLeft}px, ${on.offsetTop}px)`, width: `${on.offsetWidth}px`, height: `${on.offsetHeight}px` });
      if (!move) void bar.offsetWidth, (bar.style.transition = "");
    };
    place(placed.current);
    placed.current = true;
    let first = true;
    const o = new ResizeObserver(() => (first ? (first = false) : place(false)));
    o.observe(box);
    return () => o.disconnect();
  }, [chosen]);
  return ref;
}

/** Lets what it holds fade out before it goes. */
export function Leaving({ children }: { children: ReactNode }) {
  const [kept, keep] = useState<ReactNode>(null);
  const box = useRef<HTMLDivElement>(null);
  const here = !!children;
  useLayoutEffect(() => {
    if (here) return keep(children);
    const el = box.current?.firstElementChild;
    if (!el || still()) return keep(null);
    const a = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: EASE, fill: "forwards" });
    a.onfinish = () => keep(null);
    return () => a.cancel();
  }, [here, children]);
  return <div className="leaving" ref={box} inert={!here}>{here ? children : kept}</div>;
}

/** The full stop from the name, after hum's own headings, in the colour of the cover. */
export const Dot = () => <i className="dot" aria-hidden="true" />;

/** Opens and closes smoothly, whatever is in it. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  return <div className={`fold ${open ? "open" : ""}`} inert={!open}><div>{children}</div></div>;
}

export function IconButton(p: { icon: IconName; label: string; onClick: (e: MouseEvent) => void; on?: boolean; size?: number; disabled?: boolean; className?: string }) {
  return (
    <button className={`ib ${p.on ? "on" : ""} ${p.className ?? ""}`} aria-label={p.label} title={p.label} aria-pressed={p.on} disabled={p.disabled} onClick={p.onClick}>
      <Icon name={p.icon} size={p.size} />
    </button>
  );
}

/** A slider that follows the mouse at once and reports as it goes, or only when let go. */
export function Slider(p: { value: number; min?: number; max: number; step?: number; label: string; text?: (v: number) => string; onChange?: (v: number) => void; onDone?: (v: number) => void; disabled?: boolean }) {
  const [held, setHeld] = useState<number | null>(null);
  const last = useRef(0);
  const { min = 0, max } = p;
  const v = held ?? p.value;
  const pct = max > min ? ((Math.min(max, Math.max(min, v)) - min) / (max - min)) * 100 : 0;
  // Roon answers a moment later; until then the slider stays where it was let go.
  useEffect(() => {
    if (held == null) return;
    const t = setTimeout(() => setHeld(null), 1500);
    return () => clearTimeout(t);
  }, [held]);
  const done = () => held != null && p.onDone?.(held);
  return (
    <input
      type="range" className="slider" aria-label={p.label} aria-valuetext={p.text?.(v)} title={p.text?.(v)} disabled={p.disabled}
      min={min} max={max} step={p.step ?? 1} value={v} style={{ "--at": `${pct}%` } as CSSProperties}
      onChange={(e) => {
        const n = Number(e.target.value);
        setHeld(n);
        if (p.onChange && Date.now() - last.current > 60) (last.current = Date.now()), p.onChange(n);
      }}
      onPointerUp={done} onKeyUp={done}
    />
  );
}

export function Toggle({ on, label, note, onChange }: { on: boolean; label: string; note?: ReactNode; onChange: (on: boolean) => void }) {
  return (
    <label className="toggle">
      <span><b>{label}</b>{note && <small>{note}</small>}</span>
      <input type="checkbox" role="switch" checked={on} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function Segments<T extends string>({ value, options, label, onChange }: { value: T; options: [T, string, IconName?][]; label: string; onChange: (v: T) => void }) {
  const box = useGlide<HTMLSpanElement>(value);
  return (
    <span className={`segments glides ${options[0][2] ? "" : "tabs"}`} role="radiogroup" aria-label={label} ref={box}>
      <i className="glide" />
      {options.map(([v, text, icon]) => (
        <button key={v} type="button" role="radio" aria-checked={v === value} aria-label={text} title={text} className={v === value ? "on" : ""} onClick={() => onChange(v)}>
          {icon ? <Icon name={icon} size={18} /> : text}
        </button>
      ))}
    </span>
  );
}

export function Field(p: { value: string; onChange: (v: string) => void; label: string; id?: string; autoFocus?: boolean; onEnter?: () => void; icon?: IconName }) {
  return (
    <span className="field">
      <Icon name={p.icon ?? "search"} size={17} />
      <input id={p.id} value={p.value} placeholder={p.label} aria-label={p.label} spellCheck={false} autoFocus={p.autoFocus} onChange={(e) => p.onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") p.onEnter?.();
          if (e.key === "Escape") p.value ? (e.stopPropagation(), p.onChange("")) : e.currentTarget.blur();
        }} />
      {p.value && <button type="button" aria-label="Clear" onClick={() => p.onChange("")}><Icon name="close" size={14} /></button>}
    </span>
  );
}

// ---- Menus ----

export function menuAt(e: MouseEvent, items: MenuItem[]) {
  e.preventDefault();
  e.stopPropagation();
  const r = (e.currentTarget as Element).getBoundingClientRect();
  const mouse = e.type === "contextmenu";
  set({ menu: { x: mouse ? e.clientX : r.left, y: mouse ? e.clientY : r.bottom + 4, items } });
}

export function Menu() {
  const m = use((s) => s.menu);
  return <Leaving>{m && <OpenMenu m={m} />}</Leaving>;
}
function OpenMenu({ m }: { m: { x: number; y: number; items: MenuItem[] } }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ left: 0, top: 0 });
  useLayoutEffect(() => {
    if (!ref.current) return;
    const r = ref.current.getBoundingClientRect();
    setAt({ left: Math.max(8, Math.min(m.x, innerWidth - r.width - 8)), top: Math.max(8, Math.min(m.y, innerHeight - r.height - 8)) });
    ref.current.querySelector("button")?.focus();
  }, [m]);
  const close = () => set({ menu: null });
  return (
    <div className="scrim" onPointerDown={close} onContextMenu={close}>
      <div className="menu solid" role="menu" ref={ref} style={at} onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          const all = [...ref.current!.querySelectorAll("button")], i = all.indexOf(document.activeElement as HTMLButtonElement);
          if (e.key === "ArrowDown") all[(i + 1) % all.length].focus();
          else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length].focus();
          else return;
          e.preventDefault();
        }}>
        {m.items.map((i, n) => (i ? <button key={n} role="menuitem" onClick={() => (close(), i.run())}>{i.label}{i.more && <> <small>{i.more}</small></>}</button> : <hr key={n} />))}
      </div>
    </div>
  );
}

/** A panel above the button that opened it. `raised`: it's one of those that open from the bar, which can
 *  go down the side instead (Settings, Look). `foot` stays in sight under what scrolls. `own`: the title is hum's own, with its full stop. */
export function Popup({ title, children, className = "", raised, own, foot, onClose }: { title: string; children: ReactNode; className?: string; raised?: boolean; own?: boolean; foot?: ReactNode; onClose: () => void }) {
  const way = useRaised();
  const inside = (
    <>
      <header><h2>{title}{own && <Dot />}</h2><IconButton icon="close" label="Close" size={16} onClick={onClose} /></header>
      <div className="within">{children}</div>
      {foot && <footer>{foot}</footer>}
    </>
  );
  if (raised && way === "side") return <section className={`raised at-side ${className}`} role="dialog" aria-label={title}>{inside}</section>;
  return (
    <div className="scrim" onPointerDown={onClose}>
      <section className={`popup raised as-tint ${className}`} role="dialog" aria-label={title} onPointerDown={(e) => e.stopPropagation()}>
        <Backing />
        {inside}
      </section>
    </div>
  );
}

// ---- Long lists ----

/** Between columns of songs, with a line in the middle. */
const LANE = 17;
/** The narrowest a column of songs gets. A wide window has several, so its lists use all of it. */
export const SONGS = { min: 760 - LANE };
/** Where the line after so many of the columns goes: in the middle of the space, clear of the rows that light up. */
export const lineAfter = (c: number, cols: number) => ({ left: `calc((100% + ${LANE}px) * ${c / cols} - ${(LANE + 1) / 2}px)` });

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const [resized, off] = resizing(read), o = new ResizeObserver(resized);
    o.observe(el);
    return () => (off(), o.disconnect());
  }, [ref]);
  return size;
}

/** Doesn't follow a number for a single pixel: heights that are added up get rounded. */
function useSteady(n: number) {
  const was = useRef(n);
  if (Math.abs(n - was.current) > 1) was.current = n;
  return was.current;
}

/** Songs on a page with other things, in as many columns as fit, read down each one. Long ones that
 *  need their own page are for `Rows`. */
export function Columns({ n, min = SONGS.min, sign, children }: { n: number; min?: number; sign?: (i: number) => Sign; children: (i: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), high = Math.max(6, Math.floor(innerHeight / 56) - 5);
  const cols = Math.max(1, Math.floor((w + LANE) / (min + LANE))), parts = blocks(n, cols, !sign && n <= cols * high ? high : 0, high + 1, sign);
  return (
    <div ref={ref}>
      {w > 0 && parts.map((b) => (
        <Fragment key={b.from}>
          {b.title && <h3 className="filed">{b.title}</h3>}
          <div className="columns" style={{ gridTemplate: `repeat(${b.rows}, 56px) / repeat(${cols}, minmax(0, 1fr))` }}>
            {Array.from({ length: b.n }, (_, i) => children(b.from + i))}
            {Array.from({ length: Math.ceil(b.n / Math.max(1, b.rows)) - 1 }, (_, c) => <i key={`l${c}`} className="between" style={lineAfter(c + 1, cols)} />)}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

/** Where a row lies. A Mac may give each one that's moved a layer of its own, and rows that came in while
 *  it scrolled were then drawn as far off as it had scrolled meanwhile. */
const lies = (x: number, y: number) => (mac ? { left: x, top: y } : { transform: `translate(${x}px, ${y}px)` });

/** Draws only the rows on screen. `min` is the narrowest a column may get; 0 means one column.
 *  `top` scrolls along above the rows. `id` remembers how far down it was. `down` fills one column
 *  after the other, for a short list with an order, and only as many as it's long enough for. */
export function Rows(p: { id: string; n: number; height: (w: number) => number; min?: number; gap?: number; /** What each song is filed under, for the headings in a list with several columns. */ sign?: (i: number) => Sign; /** For the scroller at the side, where it knows more than `sign`. */ skip?: Skips; top?: ReactNode; empty?: ReactNode; className?: string; children: (i: number, w: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), head = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(ref), headH = useSize(head).h;
  // Kept out of React: most of what's scrolled changes nothing that's drawn.
  const down = useRef(0), [, redraw] = useState(0);
  const { gap = 0 } = p, pad = 12, apart = gap || LANE;
  const inner = Math.max(0, w - pad * 2);
  const usual = p.min ? Math.max(1, Math.floor((inner + apart) / (p.min + apart))) : 1, wide = (inner - apart * (usual - 1)) / usual;
  // What's above the rows can change while they're scrolled. That's no reason for another size.
  const above = useRef(headH);
  if (down.current <= 1) above.current = headH;
  // Asked only with another size: it makes the browser lay out the page right then.
  const bar = useMemo(() => selbar(), [h]);
  const tall = useSteady(h && h + bar), room = tall - above.current - FOOT, tiles = gap > 0;
  const lined = w && h && tiles ? lineup(inner, room, wide, p.min!, p.height(0) + gap, gap) : null;
  const cols = lined?.cols ?? usual, cw = lined?.cw ?? wide, step = lined?.step ?? cw + apart, rh = lined?.rh ?? (tiles ? p.height(cw) + gap : evenly(room, p.height(cw)));
  // Songs read down each column, covers from left to right.
  const first = Math.floor(room / rh + 0.01), most = Math.floor(tall / rh) - 1;
  const parts = useMemo(() => (tiles ? null : blocks(p.n, cols, first, most, p.sign)), [tiles, p.n, cols, first, most, p.sign]);
  const rows = parts ? rowsIn(parts) : Math.ceil(p.n / cols);
  useLayoutEffect(() => {
    if (!h || !ref.current) return;
    ref.current.scrollTop = depth.get(p.id);
    down.current = ref.current.scrollTop;
    redraw((n) => n + 1);
  }, [p.id, h > 0]);
  // With another size, what was on top stays there.
  const was = useRef<{ rh: number; cols: number; parts: Block[] | null }>(null);
  useLayoutEffect(() => {
    if (!w || !h) return;
    const o = was.current;
    was.current = { rh, cols, parts };
    if (!o || !p.n || (o.rh === rh && o.cols === cols)) return;
    const el = ref.current!, far = el.scrollTop - headH;
    if (far > 0) el.scrollTop = headH + rh * (parts && o.parts ? rowOf(parts, songAt(o.parts, Math.round(far / o.rh))) : ((far / o.rh) * o.cols) / cols);
  });
  // Where the scroller goes for a song: to the heading it's under, or to its own row, below the fade.
  const block = (i: number) => parts?.find((b) => i < b.from + b.n), under = (b?: Block) => !!b?.title && b.rows <= most;
  const spot = (i: number) => { const b = block(i); return Math.max(0, headH + rh * (!parts ? Math.floor(i / cols) : under(b) ? b!.row : rowOf(parts, i)) - (parseFloat(getComputedStyle(ref.current!).scrollPaddingTop) || 0)); };
  // When that isn't the first thing in the row, it lights up for a moment.
  const [lit, setLit] = useState(-1);
  useEffect(() => {
    if (lit < 0) return;
    const t = setTimeout(() => setLit(-1), 1700);
    return () => clearTimeout(t);
  }, [lit]);
  const drawn = useRef<Span>(null), where = () => span(down.current - headH, h, rh, rows, drawn.current), { from, to } = where();
  useLayoutEffect(() => void (drawn.current = { from, to }));
  const scrolled = (top: number) => {
    const was = down.current, o = drawn.current;
    depth.set(p.id, (down.current = top));
    const s = where();
    if (!o || s.from !== o.from || s.to !== o.to || was <= 1 !== top <= 1) redraw((n) => n + 1);
  };
  // What was drawn before and hasn't changed is handed to React as it was, which then leaves it alone.
  // Only the rows that come in are work. The page around it makes new `children` whenever they'd differ.
  const kept = useRef<{ children: unknown; cw: number; all: Map<string, ReactNode> }>(null), keep = new Map<string, ReactNode>();
  const old = kept.current?.children === p.children && kept.current.cw === cw ? kept.current.all : undefined;
  useLayoutEffect(() => void (kept.current = { children: p.children, cw, all: keep }));
  const cells: ReactNode[] = [];
  const put = (i: number, c: number, r: number) => {
    const later = CATCHES && lined && r >= lined.rows && r < lined.rows + 2, x = pad + c * step, y = r * rh, high = tiles ? p.height(cw) : rh, k = `${i}|${x}|${y}|${high}|${i === lit}|${later}`;
    const cell = old?.get(k) ?? <div key={i} className={i === lit ? "cell landed" : "cell"} data-later={later ? "" : undefined} style={{ ...lies(x, y), width: cw, height: high }}>{p.children(i, cw)}</div>;
    keep.set(k, cell);
    cells.push(cell);
  };
  if (w && !parts) for (let i = from * cols; i < Math.min(p.n, to * cols); i++) put(i, i % cols, Math.floor(i / cols));
  for (const b of (w && parts) || []) {
    const top = b.row + (b.title ? 1 : 0);
    if (b.row >= to || top + b.rows <= from) continue;
    if (b.title) cells.push(<h3 key={`h${b.from}`} className="cell filed" style={{ ...lies(pad, b.row * rh), width: inner, height: rh }}>{b.title}</h3>);
    for (let c = 0; c * b.rows < b.n; c++) {
      if (c) cells.push(<i key={`l${b.from}|${c}`} className="cell between" style={{ ...lies(pad + c * step - (LANE + 1) / 2, top * rh), height: b.rows * rh }} />);
      for (let r = Math.max(0, from - top); r < Math.min(b.rows, b.n - c * b.rows, to - top); r++) put(b.from + c * b.rows + r, c, top + r);
    }
  }
  return (<>
    <div className={`rows ${p.className ?? ""} ${p.n ? "" : "bare"}`} ref={ref} tabIndex={-1} onScroll={(e) => scrolled(e.currentTarget.scrollTop)}>
      <div ref={head}>{p.top}</div>
      {p.n ? <div className="run" style={{ height: rows * rh + pad }}>{cells}</div> : p.empty}
      <Lined at={lined || (!tiles && room > rh * 3) ? tall - FOOT : undefined} marked={!!lined} />
    </div>
    {h > 0 && rows * rh > h * 2.5 && <Dock list={ref} n={p.n} sign={p.skip?.sign} usual={p.sign} unit={p.skip?.unit} h={h} spot={spot} onGo={(i) => setLit(parts ? (under(block(i)) && block(i)!.from !== i ? i : -1) : i % cols ? i : -1)} />}
  </>);
}
