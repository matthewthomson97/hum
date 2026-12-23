// What the ways into the music have in common: a row of tiles, a section that folds, albums at random.
import { useMemo, useRef, type CSSProperties, type ReactNode } from "react";
import { Cover, Fold, useSize } from "./bits";
import { mixed, playedAlbums, today } from "./discover";
import { Icon } from "./Icon";
import { get, play, save, transport, use, useSetting } from "./store";
import { step, Tile } from "./things";
import type { Item, Ref } from "./types";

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
  const tiles = useSetting("tiles", 170);
  return <Strip n={l.length} min={tiles - 20}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Strip>;
}

const OPEN = ["dig", "mix", "unplayed"];
/** One way to find music. Closed, it shows a little of what's in it; what's inside is made, and
 *  anything online asked for, only once it's opened. */
export function Way({ id, title, note, peek = none, children }: { id: string; title: string; note: string; peek?: Item[]; children: ReactNode }) {
  const list = useSetting("ways", OPEN), open = list.includes(id), was = useRef(false);
  was.current ||= open;
  return (
    <section className="way">
      <h3><button aria-expanded={open} onClick={() => save("ways", open ? list.filter((x) => x !== id) : [...list, id])}>
        <span><b>{title}</b><small>{note}</small></span>
        <span className="peek">{peek.slice(0, 4).map((a) => <Cover key={a.i} k={a.k} size={40} />)}</span>
        <Icon name="collapse" size={16} />
      </button></h3>
      <Fold open={open}><div className="inway">{was.current && children}</div></Fold>
    </section>
  );
}

export function Shelf({ title, note, more, children }: { title: string; note: string; more?: ReactNode; children: ReactNode }) {
  return <section className="disc-row"><header><h2>{title}</h2><small>{note}</small>{more}</header>{children}</section>;
}

/** Whole albums at random: one after the other, or with their songs mixed. */
export function radio(l: Item[], shuffle: boolean) {
  const z = get().zone;
  if (z && z.settings?.shuffle !== shuffle) transport("change_settings", { zone_or_output_id: z.zone_id, shuffle });
  play([...l].sort(() => Math.random() - 0.5).slice(0, 10).map(albumRef));
}

/** Albums never played while hum. was listening come first, then the rest, each in a new order daily. */
export function useSorted() {
  const albums = use((s) => s.lists.albums?.items) ?? none, history = use((s) => s.history);
  return useMemo(() => {
    const seed = today(), played = playedAlbums(albums, history);
    return { albums, played, unplayed: mixed(albums.filter((a) => !played.has(a.i)), seed), rest: mixed(albums.filter((a) => played.has(a.i)), seed) };
  }, [albums, history]);
}
