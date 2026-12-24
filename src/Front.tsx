// The way into Discover, in two layouts: a wall of tiles that fills the window, or a front page to
// scroll. Both have an album for right now, and a picture made of covers for each page behind it.
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Cover, Dot, Segments, useSize } from "./bits";
import { useCuts } from "./cuts";
import { useDiary } from "./diary";
import { day, latest, mixed, offers, remember, today, type Offer } from "./finding";
import { useGenres } from "./Genres";
import { Icon } from "./Icon";
import { useLike } from "./Inside";
import { useFound } from "./Outside";
import { usePlaces, type Feature } from "./places";
import { behind, bubbles, fan, scattered, sleeves, tiled, type Placed } from "./pictures";
import { useLost } from "./Rediscover";
import type { Lost } from "./eras";
import { go, openArtist, play, save, setting, use, useSetting } from "./store";
import { Append, menuFor, openItem, SongTile, Tile } from "./things";
import type { Item } from "./types";
import { Albums, albumRef, Shelf, Strip, useScroll, useSorted } from "./ways";

export type Layout = "wall" | "front";
export const LAYOUTS: [Layout, string][] = [["wall", "Wall of tiles"], ["front", "Front page"]];

export function Front() {
  const { albums } = useSorted(), layout = useSetting<Layout>("discover", "wall"), scroll = useScroll(`discover ${layout}`);
  if (!albums.length) return <div className="empty"><p>Your albums show up here once hum has read them from Roon.</p></div>;
  return (
    <div className={`rows discover ${layout}`} ref={scroll}>
      <header className="fronthead">
        <h1>Discover<Dot /></h1>
        <Segments label="Layout" value={layout} options={LAYOUTS} onChange={(v) => save("discover", v)} />
      </header>
      {layout === "wall" ? <Wall /> : <Page />}
    </div>
  );
}

function Wall() {
  const box = useRef<HTMLDivElement>(null), { w, h } = useSize(box), l = usePlaces(), pictures = usePictures();
  // Everything fits at once, unless the window is too small for that.
  const whole = w >= 820 && h >= 480, wide = whole && w >= 1500, cols = wide ? 4 : whole ? 3 : w >= 560 ? 3 : 2;
  const rows = Math.ceil(l.length / cols), first = wide ? Math.round(Math.max(380, Math.min(w * 0.25, h - 490))) : Math.round(Math.max(290, Math.min(w * 0.34, h - 210)));
  // On a wide window there's a row of music under the tiles, so that they needn't be taller than what's in them.
  const side = w - first - GAP, n = Math.max(4, Math.floor((side + 8) / 190)), under = wide && h >= 640 ? (side - 8 * (n - 1)) / n + 88 : 0;
  const tile = { w: whole ? (side - GAP * (cols - 1)) / cols : (w - GAP * (cols - 1)) / cols, h: whole ? (h - (under && under + GAP) - GAP * (rows - 1)) / rows : LOW };
  return (
    <div className={`mosaic ${whole ? "whole" : ""}`} ref={box}>
      {w > 0 && (
        <div style={whole ? { gridTemplateColumns: `${first}px repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))${under ? ` ${under}px` : ""}` } : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: LOW }}>
          <Now tall={whole} rows={rows + (under ? 1 : 0)} more={h >= first + 390} />
          <Doors l={l} cols={cols} tile={tile} pictures={pictures} />
          {under > 0 && <Few n={n} />}
        </div>
      )}
    </div>
  );
}

/** Something from each of the pages, to play right from the wall. */
function Few({ n }: { n: number }) {
  const { albums, unplayed } = useSorted(), gone = useLost(albums), { fresh } = useFound(), { songs } = useCuts();
  const found = useMemo(() => {
    const not = shown && nameOf(shown.album), some = (from: Item[]) => from.filter((a) => a.k && nameOf(a) !== not);
    const album = (from: string) => (a: Item) => ({ from, key: nameOf(a), draw: (w: number) => <Tile item={a} at={albumRef(a)} w={w} /> });
    // Not the ones the tiles above have on them already.
    const kinds = [
      some(gone.map((x) => x.album)).slice(12, 12 + n).map(album("Rediscover")),
      songs.slice(4, 4 + n).map((x, i) => ({ from: "Deep cuts", key: `cut ${i}`, draw: (w: number) => <SongTile item={x.item} at={x.at} w={w} /> })),
      some(unplayed).slice(24, 24 + n).map(album("Not played yet")),
      fresh.slice(0, n).map((x, i) => ({ from: "New releases", key: `new ${i}`, draw: (w: number) => <Tile item={x.item} at={x.at} w={w} /> })),
    ];
    const turns = Array.from({ length: n }, (_, i) => kinds.flatMap((k) => k[i] ?? [])).flat();
    return [...new Map(turns.map((x) => [x.key, x])).values()].slice(0, n);
  }, [gone, songs, unplayed, fresh, n]);
  // What's in the row stays where it is, so that a click never lands on something else. When there's
  // more room the rest goes behind it, and what's found later is there the next time.
  const row = useRef(found);
  if (row.current.length < n) row.current = [...row.current, ...found.filter((x) => !row.current.some((o) => o.key === x.key))].slice(0, n);
  const l = row.current.slice(0, n);
  return <div className="few"><Strip n={l.length} min={182} extra={20}>{(i, w) => <Fragment key={l[i].key}>{l[i].draw(w)}<small className="why">{l[i].from}</small></Fragment>}</Strip></div>;
}

function Page() {
  const { albums } = useSorted(), list = use((s) => s.lists.albums), l = usePlaces(), pictures = usePictures();
  const fresh = useMemo(() => latest(albums, list?.added ?? list?.seen), [albums, list]);
  return (
    <>
      <Now />
      {fresh.length > 0 && <Shelf title="Recently added" note={list?.added ? "By when you added them on TIDAL" : "Since hum first read your library"}><Albums l={fresh} /></Shelf>}
      <Part title="Your library" l={l.filter((f) => !f.out)} pictures={pictures} />
      <Part title="Something new" l={l.filter((f) => f.out)} pictures={pictures} />
    </>
  );
}

function Part({ title, l, pictures }: { title: string; l: Feature[]; pictures: Pictures }) {
  const box = useRef<HTMLDivElement>(null), { w } = useSize(box), cols = Math.min(l.length, w >= 1700 ? 6 : w >= 560 ? 3 : 2), high = Math.max(LOW, Math.min(340, w / cols / 1.4));
  return (
    <section className="disc-row">
      <header><h2>{title}</h2></header>
      <div className="doors" ref={box} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: high }}>{w > 0 && <Doors l={l} cols={cols} tile={{ w: (w - GAP * (cols - 1)) / cols, h: high }} pictures={pictures} />}</div>
    </section>
  );
}

/** Between the tiles, and how tall they are where they don't fill the window. */
const GAP = 12, LOW = 180;

/** The tiles. When they don't fill the last row, the first and the last get wider. */
function Doors({ l, cols, tile, pictures }: { l: Feature[]; cols: number; tile: { w: number; h: number }; pictures: Pictures }) {
  const spare = Math.ceil(l.length / cols) * cols - l.length, both = spare > 1 && l.length > 1, small = tile.w < 210 || tile.h < 200;
  return l.map((f, i) => {
    const { bg, note, draw } = pictures[f.id], span = 1 + (i === l.length - 1 ? spare - (both ? 1 : 0) : i === 0 && both ? 1 : 0);
    // What's left for the picture above the name: it's laid out anew for every shape.
    const w = tile.w * span + GAP * (span - 1) - 2 * EDGE, h = Math.max(60, tile.h - EDGE - (small ? 50 : 76));
    return (
      <button key={f.id} className={`door ${small ? "small" : ""}`} style={span > 1 ? { gridColumn: `span ${span}` } : undefined} onClick={() => go(f.route)}>
        <Cover k={bg} size={60} className="blurred" />
        <span className={`stage p-${f.id}`} style={{ height: h }}>{draw((w / h) * 100).map((p, n) => <At key={n} {...p} wide={(w / h) * 100} px={h} />)}</span>
        <span className="cap"><b>{f.title}</b><small>{note ?? f.note}</small></span>
      </button>
    );
  });
}
const EDGE = 18;

// ---- For right now ----

const part = (h: number) => (h < 5 ? "tonight" : h < 12 ? "this morning" : h < 17 ? "this afternoon" : h < 22 ? "this evening" : "tonight");
/** The one that was there, for coming back to it. */
let shown: Offer | undefined;
const NONE: Record<string, number> = {}, nameOf = (a: Item) => `${a.t}\u0001${a.s ?? ""}`;

function Now({ tall, rows, more }: { tall?: boolean; rows?: number; /** Whether there's room for a few others too. */ more?: boolean }) {
  const { albums } = useSorted(), history = use((s) => s.history), list = use((s) => s.lists.albums), found = useLost(albums), [{ n, of }, setTurn] = useState<{ n: number; of?: Offer[] }>({ n: 0 });
  // TIDAL's dates are only for sorting by them, so what's new here goes by hum's own record.
  const seen = list?.added ? undefined : list?.seen, hour = new Date().getHours(), eras = useDiary();
  // It holds still while playing changes the history, until the hour or the library does.
  const l = useMemo(() => {
    const was = setting("offered", NONE), held = new Set(albums.filter((a) => (was[nameOf(a)] ?? day()) < day()).map((a) => a.i));
    const why = (x: Lost): Offer => ({ album: x.album, why: `${x.say}, and not heard in hum lately.` }), told = found.filter((x) => x.say);
    const out = offers(albums, history, new Date(), seen, { first: [told.filter((x) => x.why).map(why), told.filter((x) => !x.why).map(why)], held }), keep = shown && albums.find((a) => nameOf(a) === nameOf(shown!.album));
    return keep ? [{ ...shown!, album: keep }, ...out.filter((o) => o.album.i !== keep.i)] : out;
  }, [albums, eras, history.length > 0, seen, list?.added, hour]);
  // A new list begins with the one that's there.
  const i = of === l ? n : 0, cur = l[i];
  // What has been put forward once stays away for a while, from tomorrow on.
  useEffect(() => {
    if (cur) (shown = cur), save("offered", remember(setting("offered", NONE), nameOf(cur.album)));
  }, [cur && nameOf(cur.album)]);
  if (!cur) return null;
  const { album: a, why } = cur, others = [1, 2, 3].map((k) => l[(i + k) % l.length]);
  return (
    <section className={`now-pick ${tall ? "tall" : ""}`} style={tall ? { gridRow: `1 / span ${rows}` } : undefined} aria-label={`For ${part(hour)}`} onContextMenu={(e) => menuFor(e, albumRef(a), a)}>
      <Cover k={a.k} size={60} className="blurred" />
      <div className="front-of"><button key={a.i} aria-label={`Open ${a.t}`} title="Open the album" onClick={() => openItem(albumRef(a), a)}><Cover k={a.k} size={tall ? 560 : 320} /></button></div>
      <div className="what">
        <p className="forwhen">For {part(hour)}</p>
        <h2 title={a.t}>{a.t}</h2>
        {a.s && <button className="link big" onClick={() => openArtist(a.s!, a.t)}>{a.s}</button>}
        <p className="because">{why}</p>
        <p className="acts wrap">
          <button className="btn main" onClick={() => play([albumRef(a)])}><Icon name="play" size={18} />Play</button>
          <Append what={a.t} add={() => play([albumRef(a)], "queue")} />
          {l.length > 1 && <button className="btn" onClick={() => setTurn({ n: (i + 1) % l.length, of: l })}>Something else</button>}
        </p>
      </div>
      {(!tall || more) && l.length > 3 && <div className="others"><p>Or one of these</p>{others.map(({ album: o }) => <button key={o.i} title={o.t} onContextMenu={(e) => (e.stopPropagation(), menuFor(e, albumRef(o), o))} onClick={() => openItem(albumRef(o), o)}><Cover k={o.k} size={220} /><b>{o.t}</b><small>{o.s}</small></button>)}</div>}
    </section>
  );
}

// ---- The pictures ----

type Pictures = Record<Feature["id"], { bg?: string; note?: string; draw: (wide: number) => Placed[] }>;
/** A cover in a picture that's 100 high and `wide` wide. */
function At({ k, x, y, w, turn = 0, z, dim, round, ring, record, wide, px }: Placed & { wide: number; px: number }) {
  const style: CSSProperties = { left: `${(x / wide) * 100}%`, top: `${y}%`, width: `${(w / wide) * 100}%`, transform: `translate(-50%, -50%) rotate(${turn}deg)`, zIndex: z, filter: dim ? `brightness(${dim})` : undefined };
  return <span className={`at ${round ? "round" : ""} ${ring ? "ringed" : ""}`} style={style}>{record ? <i className="platter" /> : <Cover k={k} size={(w / 100) * px} />}</span>;
}

function usePictures(): Pictures {
  const { albums, unplayed, rest } = useSorted(), genres = useGenres(albums), like = useLike(albums, false), found = useFound(), gone = useLost(albums);
  const playing = use((s) => s.zone?.now_playing), fresh = found.fresh.flatMap((x) => x.item.k ?? []);
  return useMemo(() => {
    const some = (n: number, from = albums) => mixed(from.length ? from : albums, today() + n).flatMap((a) => a.k ?? []);
    const pile = some(0, unplayed), old = some(1, rest.length < 20 ? albums : rest), back = gone.flatMap((x) => x.album.k ?? []), any = some(2);
    // One from each of the largest genres.
    const all = mixed(albums, today() + 2), kinds = genres.names.filter((g) => !genres.up.has(g)).slice(0, 12).flatMap((g) => all.find((a) => a.k && genres.of.get(a.i)?.includes(g))?.k ?? []);
    const near = [...new Set([playing?.image_key, ...like.l.map((a) => a.k), ...any.slice(5, 20)].flatMap((k) => k ?? []))];
    return {
      dig: { bg: pile[0], draw: (w) => fan(pile, w) },
      mix: { bg: kinds[0], draw: (w) => bubbles([...new Set([...kinds, ...any])], w, 0, 2) },
      again: { bg: back[0], draw: (w) => behind(back, w) },
      unplayed: { bg: pile[12], draw: (w) => tiled(pile.slice(12), w) },
      like: { bg: near[0], note: like.who ? `Close to ${like.who}` : undefined, draw: (w) => behind(near, w, true) },
      cuts: { bg: old[1], draw: (w) => sleeves(old.slice(1), w) },
      releases: { bg: fresh[0], note: fresh.length ? `${fresh.length} in the last month` : undefined, draw: (w) => scattered(fresh, w) },
      artists: { bg: found.picks[0], draw: (w) => bubbles(found.picks, w, 1) },
    };
  }, [albums, unplayed.length, genres, like.l, playing?.image_key, playing?.three_line.line3, fresh.join(), found.picks.join(), gone]);
}
