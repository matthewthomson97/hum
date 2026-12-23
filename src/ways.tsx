// What the ways into the music have in common: rows and grids of tiles, albums at random.
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { useSize } from "./bits";
import { useFamiliar, useKnown } from "./diary";
import { credits, mixed, playedAlbums, today } from "./finding";
import { Icon } from "./Icon";
import { plain, same } from "./logic";
import { back, get, go, play, transport, use, useTiles } from "./store";
import { step, Tile } from "./things";
import type { Item, Ref, Route } from "./types";

export const albumRef = (i: Item): Ref => ({ h: "albums", path: [step(i)] });
export const none: Item[] = [];

/** As many tiles as fit side by side, in one row. */
export function Strip({ n, min = 150, most = 12, extra = 0, children }: { n: number; min?: number; most?: number; extra?: number; children: (i: number, w: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), gap = 8;
  const cols = Math.min(most, Math.max(2, Math.floor((w + gap) / (min + gap)))), cw = (w - gap * (cols - 1)) / cols;
  return (
    <div className="strip" ref={ref} style={{ "--cols": cols } as CSSProperties}>
      {w > 0 && Array.from({ length: Math.min(n, cols) }, (_, i) => <div key={i} style={{ height: cw + 46 + extra }}>{children(i, cw)}</div>)}
    </div>
  );
}
export function Albums({ l }: { l: Item[] }) {
  const tiles = useTiles();
  return <Strip n={l.length} min={tiles - 20}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Strip>;
}

/** All of them, a screenful or two at a time. `id` remembers how many were asked for. */
export function Grid({ id, n, extra = 0, children }: { id: string; n: number; extra?: number; children: (i: number, w: number) => ReactNode }) {
  const min = useTiles() - 20, ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), gap = 8, [all, setAll] = useState(asked.get(id) ?? 1);
  const cols = Math.max(2, Math.floor((w + gap) / (min + gap))), cw = (w - gap * (cols - 1)) / cols, shown = Math.min(n, cols * Math.max(4, Math.ceil(48 / cols)) * all);
  return (
    <>
      <div className="strip many" ref={ref} style={{ "--cols": cols } as CSSProperties}>
        {w > 0 && Array.from({ length: shown }, (_, i) => <div key={i} style={{ height: cw + 46 + extra }}>{children(i, cw)}</div>)}
      </div>
      {shown < n && w > 0 && <p className="acts"><button className="btn" onClick={() => (asked.set(id, all + 1), setAll(all + 1))}>Show more</button><small>{shown.toLocaleString()} of {n.toLocaleString()}</small></p>}
    </>
  );
}
const asked = new Map<string, number>();
export const AlbumGrid = ({ id, l }: { id: string; l: Item[] }) => <Grid id={id} n={l.length}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Grid>;

const scrolls = new Map<string, number>();
/** Remembers how far down a page was, for coming back to it. */
export function useScroll(id: string) {
  const ref = useRef<HTMLDivElement>(null), [drawn, setDrawn] = useState(false);
  // What's sized by the window is drawn in a second go; before that there's nothing to scroll.
  useLayoutEffect(() => setDrawn(true), []);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !drawn) return;
    el.scrollTop = scrolls.get(id) ?? 0;
    const keep = () => scrolls.set(id, el.scrollTop);
    el.addEventListener("scroll", keep, { passive: true });
    return () => el.removeEventListener("scroll", keep);
  }, [id, drawn]);
  return ref;
}

/** To the page this one is behind. */
export function Up({ to, children }: { to: Route; children: ReactNode }) {
  const from = use((s) => s.routes[s.routes.length - 2]);
  return <button className="up" onClick={() => (from && (from.at === "page" && to.at === "page" ? JSON.stringify(from.ref) === JSON.stringify(to.ref) : same(from, to)) ? back() : go(to))}><Icon name="back" size={15} />{children}</button>;
}
/** Back to Discover, from one of its pages. */
export const ToDiscover = () => <Up to={{ at: "discover" }}>Discover</Up>;

export function Shelf({ title, note, more, children }: { title: string; note: string; more?: ReactNode; children: ReactNode }) {
  return <section className="disc-row"><header><h2>{title}</h2><small>{note}</small>{more}</header>{children}</section>;
}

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
