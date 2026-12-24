// What the ways into the music have in common: rows and grids of tiles, albums at random.
import { Icon } from "./Icon";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode, type RefObject } from "react";
import { useSize } from "./bits";
import { useFamiliar, useKnown } from "./diary";
import { credits, fitting, mixed, playedAlbums, today } from "./finding";
import { FOOT, lineup, selbar, stacked } from "./lineup";
import { plain, same } from "./logic";
import { back, get, go, play, transport, use, useTiles } from "./store";
import { usePicks } from "./select";
import { SongTile, step, Tile } from "./things";
import type { Item, Ref, Route } from "./types";
import { depth, useVisit } from "./visit";

export const albumRef = (i: Item): Ref => ({ h: "albums", path: [step(i)] });
export const none: Item[] = [];

/** As many tiles as fit side by side, in one row. */
export function Strip({ n, min = 150, most = 12, extra = 0, whole, fits, children }: { n: number; min?: number; most?: number; /** All of them, in as many rows as that takes. */ whole?: boolean; extra?: number; /** Hears how many that is. */ fits?: (n: number) => void; children: (i: number, w: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), gap = 8, high = useStacked(ref, min * 1.1, 46 + extra);
  const usual = Math.floor((w + gap) / (min + gap)), cols = Math.min(most, Math.max(2, high ? Math.ceil((w + gap) / (high + gap)) : usual)), cw = (w - gap * (cols - 1)) / cols;
  useEffect(() => void (w > 0 && fits?.(cols)), [w > 0, cols, fits]);
  return (
    <div className="strip" ref={ref} style={{ "--cols": cols, "--tile": `${cw + 46}px` } as CSSProperties}>
      {w > 0 && Array.from({ length: whole ? n : Math.min(n, cols) }, (_, i) => <div key={i} style={{ height: cw + 46 + extra }}>{children(i, cw)}</div>)}
    </div>
  );
}
export function Albums({ l }: { l: Item[] }) {
  const tiles = useTiles();
  return <Strip n={l.length} min={tiles - 20}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Strip>;
}

/** All of them, a screenful or two at a time. `id` remembers how many were asked for. */
type GridProps = {
  id: string; n: number; extra?: number; children: (i: number, w: number) => ReactNode;
  /** How many should fill the window: covers grow until they do, where there's room. */
  fill?: number;
  /** Fetches more when the end comes near; then there's no button for it. */
  more?: () => void;
};
export function Grid({ id, n, extra = 0, fill, more, children }: GridProps) {
  const min = useTiles() - 20, ref = useRef<HTMLDivElement>(null), end = useRef<HTMLDivElement>(null), { w } = useSize(ref), gap = 8, room = useRoom(ref), [all, setAll] = useVisit(`more ${id}`, 1);
  const usual = fitting(w, room, fill ?? 0, 60 + extra, min, gap), wide = (w - gap * (usual - 1)) / usual, lined = w && room ? lineup(w, room, wide, min, 60 + extra, gap) : null;
  const cols = lined?.cols ?? usual, cw = lined?.cw ?? wide, shown = fill ? n : Math.min(n, cols * Math.max(4, Math.ceil(48 / cols)) * all);
  useEffect(() => {
    if (!more || !end.current) return;
    const o = new IntersectionObserver((l) => l.some((x) => x.isIntersecting) && more(), { root: end.current.closest(".rows"), rootMargin: "900px" });
    o.observe(end.current);
    return () => o.disconnect();
  }, [n, more]);
  return (
    <>
      <div className="strip many" ref={ref} style={{ "--cols": cols, "--tile": `${cw + 46}px`, ...(lined && { gridTemplateColumns: `repeat(${cols}, ${cw}px)`, justifyContent: "space-between", rowGap: lined.rh - cw - 46 - extra }) } as CSSProperties}>
        {w > 0 && Array.from({ length: shown }, (_, i) => <div key={i} {...(extra && WHOLE)} style={{ height: cw + 46 + extra }}>{children(i, cw)}</div>)}
      </div>
      {more && <div ref={end} />}
      {shown < n && w > 0 && <p className="acts"><button className="btn" onClick={() => setAll(all + 1)}>Show more</button><small>{shown.toLocaleString()} of {n.toLocaleString()}</small></p>}
    </>
  );
}
/** The lines under a cover belong to it: they light up along with it, and do the same when clicked. */
const under = (e: MouseEvent) => (e.target as Element).closest(".why") && e.currentTarget.querySelector<HTMLElement>(".tile");
const WHOLE = {
  className: "whole-tile",
  onClick: (e: MouseEvent) => !e.ctrlKey && !e.shiftKey && under(e) && under(e)!.querySelector<HTMLElement>(".open")?.click(),
  onContextMenu: (e: MouseEvent) => under(e) && under(e)!.dispatchEvent(new window.MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY })),
};
/** Calls `read` whenever what's around `el` on its page changes size, or something comes in between. */
function follow(el: Element, page: Element, read: () => void) {
  const size = new ResizeObserver(read), all = () => {
    size.observe(page);
    for (let x: Element | null = el; x && x !== page; x = x.parentElement) for (const s of x.parentElement?.children ?? []) if (s !== el) size.observe(s);
  };
  const kids = new MutationObserver(() => (all(), read()));
  all();
  for (let x = el.parentElement; x; x = x === page ? null : x.parentElement) kids.observe(x, { childList: true });
  return () => (size.disconnect(), kids.disconnect());
}
/** With several strips on a page, how wide their covers can be for only whole ones to show. */
function useStacked(ref: RefObject<HTMLElement | null>, want: number, under: number) {
  const [high, setHigh] = useState<number>();
  useLayoutEffect(() => {
    const page = ref.current?.closest<HTMLElement>(".rows");
    if (!page) return;
    let had = 0;
    const read = () => {
      const now = page.clientHeight + selbar();
      if (Math.abs(now - had) < 2 && (page.scrollTop > 1 || selbar())) return;
      had = now;
      const l = page.querySelectorAll(".strip:not(.many)"), [a, b] = [l[0], l[1]].map((x) => x?.getBoundingClientRect());
      // Without covers yet, there's no telling where the next strip begins.
      if (!b) setHigh(undefined);
      else if (a.height > under) setHigh(stacked(had - FOOT - (a.top - page.getBoundingClientRect().top + page.scrollTop), l.length, want, under, b.top - a.bottom));
    };
    read();
    return follow(ref.current!, page, read);
  }, [want, under]);
  return high;
}
/** The height between where this begins and the bottom of the page it's on. */
export function useRoom(ref: RefObject<HTMLElement | null>) {
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current, page = el?.closest<HTMLElement>(".rows");
    if (!el || !page) return;
    // Once it's scrolled, the size stays.
    let had = 0;
    const read = () => {
      const now = page.clientHeight + selbar();
      if (Math.abs(now - had) < 2 && (page.scrollTop > 1 || selbar())) return;
      had = now;
      setRoom(had - (el.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop) - FOOT);
    };
    read();
    return follow(el, page, read);
  }, []);
  return room;
}
type Tune = { item: Item; at: Ref; /** Said underneath. */ note?: string | 0 };
export function SongGrid({ l, ...p }: { id: string; l: Tune[]; fill: number; more?: () => void }) {
  // By name, as places shift when more are found. The same song twice is told apart by its turn.
  const picks = useMemo(() => {
    const turns = new Map<string, number>();
    return l.map(({ item, at }) => {
      const k = `${item.t}|${item.s}`, n = turns.get(k) ?? 0;
      turns.set(k, n + 1);
      return { k: `${k}|${n}`, at };
    });
  }, [l]);
  const pick = usePicks(p.id, picks), extra = l.some((x) => x.note) ? 20 : 0;
  return <Grid {...p} n={l.length} extra={extra}>{(i, w) => <>{pick(picks[i].k, <SongTile item={l[i].item} at={l[i].at} w={w} />)}{l[i].note && <small className="why">{l[i].note}</small>}</>}</Grid>;
}

export const AlbumGrid = ({ id, l, fill }: { id: string; l: Item[]; fill?: number }) => <Grid id={id} n={l.length} fill={fill}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Grid>;

/** Remembers how far down a page was, for coming back to it. */
export function useScroll(id: string) {
  const [el, ref] = useState<HTMLDivElement | null>(null), [drawn, setDrawn] = useState(0);
  // What's sized by the window is drawn in a second go; before that there's nothing to scroll.
  useLayoutEffect(() => setDrawn(1), []);
  useLayoutEffect(() => {
    if (!el || !drawn) return;
    const want = depth.get(id), own = ["wheel", "pointerdown", "keydown"], until = performance.now() + 500;
    el.scrollTop = want;
    // Some things only get their height once others have theirs. Those come first, before anything shows.
    if (el.scrollTop < want - 1 && drawn < 5) return setDrawn(drawn + 1);
    // What still comes in after that doesn't push it from its place, until somebody scrolls.
    let frame = 0;
    const hold = () => {
      if (Math.abs(el.scrollTop - want) > 1) el.scrollTop = want;
      frame = performance.now() < until ? requestAnimationFrame(hold) : 0;
    };
    const free = () => (cancelAnimationFrame(frame), (frame = 0));
    if (want) frame = requestAnimationFrame(hold);
    const keep = () => frame || depth.set(id, el.scrollTop);
    el.addEventListener("scroll", keep, { passive: true });
    for (const e of own) el.addEventListener(e, free, { passive: true });
    return () => {
      free();
      el.removeEventListener("scroll", keep);
      for (const e of own) el.removeEventListener(e, free);
    };
  }, [id, drawn, el]);
  return ref;
}

/** To the page this one is behind. */
export function Up({ to, children }: { to: Route; children: ReactNode }) {
  const from = use((s) => s.routes[s.routes.length - 2]);
  return <button className="up" onClick={() => (from && (from.at === "page" && to.at === "page" ? JSON.stringify(from.ref) === JSON.stringify(to.ref) : same(from, to)) ? back() : go(to))}><Icon name="back" size={15} />{children}</button>;
}
/** Back to Discover, from one of its pages. */
export const ToDiscover = () => <Up to={{ at: "discover" }}>Discover</Up>;

/** Whole albums at random: one after the other, or with their songs mixed. */
export function radio(l: Item[], shuffle: boolean) {
  const z = get().zone;
  if (z && z.settings?.shuffle !== shuffle) transport("change_settings", { zone_or_output_id: z.zone_id, shuffle });
  play([...l].sort(() => Math.random() - 0.5).slice(0, 10).map(albumRef));
}

/** Albums never played while hum was listening come first, then the rest, each in a new order
 *  daily. Among the unplayed, artists who are around a lot anyway wait until last. */
export function useSorted() {
  const albums = use((s) => s.lists.albums?.items) ?? none, history = use((s) => s.history), fam = useFamiliar(), known = useKnown();
  return useMemo(() => {
    const seed = today(), played = playedAlbums(albums, history), usual = (a: Item) => credits(a.s ?? "", known).some((c) => fam.has(plain(c)));
    const l = mixed(albums.filter((a) => !played.has(a.i)), seed);
    return { albums, played, unplayed: [...l.filter((a) => !usual(a)), ...l.filter(usual)], rest: mixed(albums.filter((a) => played.has(a.i)), seed) };
  }, [albums, history, fam, known]);
}
