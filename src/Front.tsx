// The way into Discover, in two layouts: a wall of tiles that fills the window, or a front page to
// scroll. Both have an album for right now, and a picture made of covers for each page behind it.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Cover, Dot, Segments, useSize } from "./bits";
import { useDiary } from "./diary";
import { day, latest, mixed, offers, remember, today, type Offer } from "./finding";
import { useTidalCovers } from "./FromTidal";
import { useGenres } from "./Genres";
import { Icon } from "./Icon";
import { useLike } from "./Inside";
import { useFound } from "./Outside";
import { usePlaces, type Feature } from "./places";
import { useLost } from "./Rediscover";
import type { Lost } from "./eras";
import { go, openArtist, play, save, setting, use, useSetting } from "./store";
import { Append, openItem } from "./things";
import type { Item } from "./types";
import { Albums, albumRef, Shelf, useScroll, useSorted } from "./ways";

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
  const whole = w >= 820 && h >= 480, cols = whole ? (w >= 1700 ? 5 : 3) : w >= 560 ? 3 : 2;
  const rows = Math.ceil(l.length / cols);
  return (
    <div className={`mosaic ${whole ? "whole" : ""}`} ref={box}>
      {w > 0 && (
        <div style={whole ? { gridTemplateColumns: `${cols > 3 ? 1.9 : 1.55}fr repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` } : { gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: 180 }}>
          <Now tall={whole} rows={rows} />
          <Doors l={l} cols={cols} pictures={pictures} />
        </div>
      )}
    </div>
  );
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
  const box = useRef<HTMLDivElement>(null), { w } = useSize(box), cols = Math.min(l.length, w >= 1700 ? 6 : w >= 560 ? 3 : 2);
  return (
    <section className="disc-row">
      <header><h2>{title}</h2></header>
      <div className="doors" ref={box} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: Math.max(170, Math.min(380, w / cols / 1.25)) }}>{w > 0 && <Doors l={l} cols={cols} pictures={pictures} />}</div>
    </section>
  );
}

/** The tiles. When they don't fill the last row, the first gets taller and the last wider. */
function Doors({ l, cols, pictures }: { l: Feature[]; cols: number; pictures: Pictures }) {
  const spare = Math.ceil(l.length / cols) * cols - l.length, tall = spare > 0 && l.length > cols;
  return l.map((f, i) => {
    const { bg, note, pic } = pictures[f.id], wide = 1 + spare - (tall ? 1 : 0);
    return (
      <button key={f.id} className="door" style={i === 0 && tall ? { gridRow: "span 2" } : i === l.length - 1 && wide > 1 ? { gridColumn: `span ${wide}` } : undefined} onClick={() => go(f.route)}>
        <Cover k={bg} size={60} className="blurred" />
        <span className="pic"><span className={`stage p-${f.id}`}>{pic}</span></span>
        <span className="cap"><b>{f.title}</b><small>{note ?? f.note}</small></span>
      </button>
    );
  });
}

// ---- For right now ----

const part = (h: number) => (h < 5 ? "tonight" : h < 12 ? "this morning" : h < 17 ? "this afternoon" : h < 22 ? "this evening" : "tonight");
/** The one that was there, for coming back to it. */
let shown: Offer | undefined;
const NONE: Record<string, number> = {}, nameOf = (a: Item) => `${a.t}\u0001${a.s ?? ""}`;

function Now({ tall, rows }: { tall?: boolean; rows?: number }) {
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
    <section className={`now-pick ${tall ? "tall" : ""}`} style={tall ? { gridRow: `1 / span ${rows}` } : undefined} aria-label={`For ${part(hour)}`}>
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
      {!tall && l.length > 3 && <div className="others"><p>Or one of these</p>{others.map(({ album: o }) => <button key={o.i} title={o.t} onClick={() => openItem(albumRef(o), o)}><Cover k={o.k} size={220} /><b>{o.t}</b><small>{o.s}</small></button>)}</div>}
    </section>
  );
}

// ---- The pictures ----

type Pictures = Record<Feature["id"], { bg?: string; note?: string; pic: ReactNode }>;
/** A cover on the stage: where its middle is and how wide it is, in percent, and how far it's turned. */
function At({ k, x, y, w, turn = 0, z, round, ring }: { k?: string; x: number; y: number; w: number; turn?: number; z?: number; round?: boolean; ring?: boolean }) {
  const style: CSSProperties = { left: `${x}%`, top: `${y}%`, width: `${w}%`, transform: `translate(-50%, -50%) rotate(${turn}deg)`, zIndex: z };
  return <span className={`at ${round ? "round" : ""} ${ring ? "ringed" : ""}`} style={style}><Cover k={k} size={(w / 100) * 220} /></span>;
}

function usePictures(): Pictures {
  const { albums, unplayed, rest } = useSorted(), genres = useGenres(albums), like = useLike(albums, false), found = useFound(), tidal = useTidalCovers(), gone = useLost(albums);
  const playing = use((s) => s.zone?.now_playing);
  return useMemo(() => {
    const some = (n: number, from = albums) => mixed(from.length ? from : albums, today() + n).filter((a) => a.k);
    const pile = some(0, unplayed), old = some(1, rest), back = gone.filter((x) => x.album.k), of = (g: string) => (a: Item) => genres.of.get(a.i)?.includes(g), any = some(2);
    // One from each of the largest genres.
    const kinds = genres.names.filter((g) => !genres.up.has(g)).slice(0, 5).map((g, i) => any.find(of(g)) ?? any[i]), kind = [0, 1, 2, 3, 4].map((i) => (kinds[i] ?? any[i])?.k);
    const near = [playing?.image_key, ...like.l.map((a) => a.k), ...any.slice(5).map((a) => a.k)].filter(Boolean), t = tidal;
    return {
      dig: { bg: pile[0]?.k, pic: [[22, 46, -13], [78, 46, 13], [35, 52, -6], [65, 52, 6], [50, 60, 0]].map(([x, w, turn], i, l) => <At key={i} k={pile[l.length - 1 - i]?.k} x={x} y={i === 4 ? 45 : i > 1 ? 47 : 50} w={w} turn={turn} z={i} />) },
      mix: { bg: kind[0], pic: [[32, 40, 48], [71, 32, 34], [70, 66, 30], [28, 76, 22], [48, 74, 17]].map(([x, y, w], i) => <At key={i} k={kind[i]} x={x} y={y} w={w} round ring={i < 2} />) },
      again: { bg: back[0]?.album.k, pic: [[80, 26, 34], [66, 36, 46], [40, 52, 62]].map(([x, y, w], i) => <At key={i} k={back[2 - i]?.album.k} x={x} y={y} w={w} z={i} />) },
      unplayed: { bg: pile[5]?.k, pic: [[27, 24], [73, 24], [27, 70], [73, 70]].map(([x, y], i) => <At key={i} k={pile[5 + i]?.k} x={x} y={y} w={43} />) },
      like: { bg: near[0], note: like.who ? `Close to ${like.who}` : undefined, pic: [[28, 38, 50], [53, 46, 42], [74, 54, 34], [91, 61, 26]].map(([x, y, w], i) => <At key={i} k={near[i]} x={x} y={y} w={w} round z={4 - i} />) },
      cuts: { bg: old[1]?.k, pic: <><i className="platter" /><At k={old[1]?.k} x={36} y={44} w={64} /></> },
      releases: { bg: found.fresh[0], note: found.fresh.length ? `${found.fresh.length} in the last month` : undefined, pic: <><At k={found.fresh[1]} x={71} y={34} w={46} turn={7} /><At k={found.fresh[0]} x={40} y={48} w={62} turn={-4} /></> },
      artists: { bg: found.picks[0], pic: [[16, 30, 26], [86, 28, 24], [16, 72, 22], [85, 68, 28], [50, 42, 48]].map(([x, y, w], i) => <At key={i} k={found.picks[(i + 1) % 5]} x={x} y={y} w={w} round />) },
      tidal: { bg: t[0], pic: Array.from({ length: 9 }, (_, i) => <At key={i} k={t[i]} x={19 + (i % 3) * 31} y={20 + Math.floor(i / 3) * 31} w={29} />) },
    };
  }, [albums, unplayed.length, genres, like.l, playing?.image_key, playing?.three_line.line3, found.fresh.join(), found.picks.join(), tidal.join(), gone]);
}
