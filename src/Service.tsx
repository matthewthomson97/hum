// The page of a streaming service, such as TIDAL: everything Roon offers from it, a row of covers for
// each part. TIDAL's also has the mixes it makes, which hum asks TIDAL for itself.
import { Lined } from "./Lined";
import { useMemo, useState } from "react";
import { Dot } from "./bits";
import { FromTidal, MixTiles } from "./FromTidal";
import { four, isPlayAll } from "./logic";
import { inside, isTidal, pageOf, serviceRef } from "./offer";
import { useGlance } from "./services";
import { usePicks } from "./select";
import { showSettings } from "./Settings";
import { go, use, useTiles } from "./store";
import { playable, Row, Tile, under } from "./things";
import type { Item, Ref } from "./types";
import { once } from "./versions";
import { none, Strip, Up, useScroll } from "./ways";

export function Service({ t, mixes }: { t: string; mixes?: true }) {
  const scroll = useScroll(`service ${t} ${mixes ?? ""}`), tidal = use((s) => s.tidal), [turn, again] = useState(0);
  const at = serviceRef(t), { page, error } = useGlance(mixes ? undefined : at, turn), gone = use((s) => !!s.roon && !s.roon.services.some((x) => x.t === t));
  if (mixes)
    return (
      <div className="rows discover feature" ref={scroll}>
        <header><Up to={{ at: "service", t }}>{t}</Up><div><h1>Your mixes<Dot /></h1></div><p>The mixes TIDAL makes for you</p></header>
        <FromTidal />
        <Lined />
      </div>
    );
  const parts = page?.items.filter((i) => !i.prompt && i.h && i.h !== "header" && !isPlayAll(i)) ?? none, lists = parts.filter((i) => i.h === "list" && !i.k), loose = parts.filter((i) => !lists.includes(i));
  return (
    <div className="rows discover service" ref={scroll}>
      <header className="fronthead"><h1>{t}<Dot /></h1></header>
      {isTidal(t) && tidal?.on && <section className="disc-row"><header><h2>Your mixes</h2><button className="link" onClick={() => go({ at: "service", t, mixes: true })}>See all</button></header><MixTiles open={() => go({ at: "service", t, mixes: true })} /></section>}
      {loose.length > 0 && <section className="disc-row"><Some at={page!.ref} items={loose} /></section>}
      {lists.map((i) => <Part key={`${i.i} ${i.t}`} at={at} item={i} />)}
      {!parts.length && (error || gone || page ? (
        <p className="acts wrap offline"><span>{gone ? `Roon isn’t signed in to ${t} any more.` : error || `Roon has nothing from ${t} right now.`}</span>{!gone && <button className="btn" onClick={() => again(turn + 1)}>Try again</button>}</p>
      ) : <p className="note looking">Asking Roon what {t} has…</p>)}
      {isTidal(t) && tidal && !tidal.on && <p className="acts wrap offline"><span>Connect hum to TIDAL to see the mixes it makes for you here too.</span><button className="btn" onClick={() => (showSettings("library"), go({ at: "settings" }))}>Open Settings</button></p>}
      <Lined />
    </div>
  );
}

/** One part of what a service has. What's empty isn't there. */
function Part({ at, item }: { at: Ref; item: Item }) {
  const [turn, again] = useState(0), route = pageOf(at, item), { page, error } = useGlance(route.ref, turn), items = page && inside(page);
  if (items && !items.length && !error) return null;
  return (
    <section className="disc-row">
      <header><h2><button onClick={() => go(route)}>{item.t}</button></h2>{item.s && <small>{item.s}</small>}{!!items?.length && <button className="link" onClick={() => go(route)}>See all</button>}</header>
      {items?.length ? <Some at={page!.ref} items={items} /> : error ? <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={() => again(turn + 1)}>Try again</button></p> : <Waiting />}
    </section>
  );
}

/** As many as fit in a row, or a few songs. */
function Some({ at, items }: { at: Ref; items: Item[] }) {
  const albums = use((s) => s.lists.albums?.items) ?? none, l = useMemo(() => once(items, albums), [items, albums]), tiles = useTiles();
  const songs = useMemo(() => (l.every(playable) ? l.slice(0, 9) : none), [l]), pick = usePicks(`some ${JSON.stringify(at)}`, useMemo(() => songs.map((i) => ({ k: i.i, at: under(at, i) })), [songs]));
  if (songs.length) return <div className="cuts">{songs.map((i) => pick(i.i, <Row item={i} at={under(at, i)} cover />))}</div>;
  const open = l.filter((i) => !playable(i));
  return <Strip n={open.length} min={tiles - 20}>{(i, w) => <Offered key={open[i].i} item={open[i]} at={under(at, open[i])} w={w} />}</Strip>;
}
/** Keeps the place of a row that's being read, so that nothing jumps when it's there. */
const Waiting = () => {
  const tiles = useTiles();
  return <Strip n={99} min={tiles - 20}>{() => <div className="tile coming"><span className="open"><span className="cover" /></span></div>}</Strip>;
};

/** Something a service has. A list without a cover shows a few from inside. */
export function Offered({ item, at, w }: { item: Item; at: Ref; w: number }) {
  const bare = !item.k && item.h === "list", { page } = useGlance(bare ? at : undefined);
  const first = useMemo(() => page && inside(page), [page]), deeper = first?.find((i) => i.h === "list" && !i.k);
  // A list of lists: the first of those has some.
  const { page: next } = useGlance(bare && first && !first.some((i) => i.k) && deeper ? under(page!.ref, deeper) : undefined);
  const k = item.k ?? (first && (four(first) ?? (next && four(inside(next)))));
  return <Tile item={k === item.k ? item : { ...item, k }} at={at} w={w} round={/^artists$/i.test(at.path[at.path.length - 2]?.t ?? "")} />;
}
