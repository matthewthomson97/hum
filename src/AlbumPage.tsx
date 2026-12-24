// An album's page: what it is, what's written about it, every song on it whether added or not, and
// where to go from there.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { call } from "./api";
import { playFromHere, Row, Tile, under } from "./things";
import { useSize } from "./bits";
import { wayTo } from "./GenrePage";
import { alike, credits, mixed, today } from "./finding";
import { useGenres } from "./Genres";
import { peopleIn } from "./artists";
import { plain, song } from "./logic";
import { Lined } from "./Lined";
import type { Rec } from "./record";
import { go, use, useTiles } from "./store";
import type { Found, Item, Page, Ref } from "./types";
import { bare } from "./versions";
import { albumRef, none, Strip } from "./ways";

export type About = { /** "24 January 2025", "Dualtone" and so on, the most telling first. */ facts: string[]; text?: string[]; of?: string; from?: string };

/** The first lines beside the title, and the rest over the whole width once asked for. */
export function useAbout(a?: About) {
  const [open, setOpen] = useState(false);
  if (!a?.text?.length) return { short: null, long: null };
  const more = <p className="source"><button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show less" : "Read more"}</button><small>{a.from}</small></p>;
  return {
    short: open ? null : <div className="about"><h3>{a.of}</h3><p className="first">{a.text.slice(0, 2).join(" ")}</p>{more}</div>,
    long: open ? <div className="about whole"><h3>{a.of}</h3><div className="text">{a.text.map((p) => <p key={p}>{p}</p>)}</div>{more}</div> : null,
  };
}

/** Songs in as many columns as there's room for, all of about the same length, read downwards. */
function Tracks({ n, children }: { n: number; children: (i: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), cols = Math.max(1, Math.min(Math.floor(w / 620), Math.ceil(n / 5))), rows = Math.ceil(n / cols);
  return (
    <div ref={ref} className="columns tracks" style={{ gridTemplate: `repeat(${rows}, 48px) / repeat(${cols}, minmax(0, 1fr))` }}>
      {w > 0 && Array.from({ length: n }, (_, i) => children(i))}
      {Array.from({ length: Math.ceil(n / rows) - 1 }, (_, c) => <i key={`l${c}`} className="between" style={{ left: `${((c + 1) * 100) / cols}%` }} />)}
    </div>
  );
}

/** What else there is by them: in the library, then what Roon knows of besides. */
export function useMore(artist: string, but: string) {
  const albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none, known = peopleIn(artists).names;
  const [others, setOthers] = useState<(Item & { at: Ref })[]>([]);
  const mine = useMemo(() => albums.filter((a) => plain(a.t) !== plain(but) && credits(a.s ?? "", known).some((x) => plain(x) === plain(artist))), [albums, artist, but]);
  useEffect(() => {
    let stop = false;
    call<Found>("search", { q: artist, each: 24 }).then((f) => {
      const g = f.groups.find((x) => /^albums$/i.test(x.title));
      if (!stop && g) setOthers(g.items.filter((i) => plain(i.s ?? "") === plain(artist)).map((i) => ({ ...i, at: under({ h: "search", input: f.q, path: [g.step] }, i) })));
    }, () => {});
    return () => void (stop = true);
  }, [artist]);
  const had = new Set([but, ...mine.map((a) => a.t)].map(plain));
  return { mine, others: others.filter((o) => !had.has(plain(o.t)) && had.add(plain(o.t))) };
}
/** Albums of the library in the same genres, one of each artist. */
export function useNear(from: Item[], artist: string) {
  const albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums);
  return useMemo(() => {
    const same = alike([...new Set(from.flatMap((a) => genres.of.get(a.i) ?? []))], genres.of, genres.n), seen = new Set([plain(artist)]);
    return mixed(albums, today()).filter((a) => (same.get(a.i) ?? 0) > 0).sort((x, y) => same.get(y.i)! - same.get(x.i)!).filter((a) => !seen.has(plain(a.s ?? "")) && seen.add(plain(a.s ?? ""))).slice(0, 24);
  }, [from, albums, genres, artist]);
}

export function Onward({ artist, but, from }: { artist: string; but?: string; from: Item[] }) {
  const tiles = useTiles(), { mine, others } = useMore(artist, but ?? ""), near = useNear(from, artist), all = [...mine.map((a) => ({ a, at: albumRef(a), out: false })), ...others.map((a) => ({ a: a as Item, at: a.at, out: true }))];
  return (
    <>
      {all.length > 0 && <section className="group">{but && <h3>More by {artist}</h3>}<Strip n={all.length} min={tiles - 20} most={16}>{(i, w) => <Tile key={i} item={all[i].out ? { ...all[i].a, s: "Not in your library" } : all[i].a} at={all[i].at} w={w} />}</Strip></section>}
      {near.length > 0 && <section className="group"><h3>{but ? "Close to this in your library" : `Close to ${artist} in your library`}</h3><Strip n={near.length} min={tiles - 20} most={16}>{(i, w) => <Tile key={i} item={near[i]} at={albumRef(near[i])} w={w} />}</Strip></section>}
    </>
  );
}

export function AlbumPage({ page, items, full, header, best, about, self }: { page: Page; items: Item[]; full?: Rec; header: (extra: { facts?: ReactNode; short: ReactNode }) => ReactNode; best?: (string | null)[]; about?: About; self?: Item }) {
  const from = useMemo(() => (self ? [self] : none), [self]), { short, long } = useAbout(about), artist = page.subtitle ?? "";
  const mine = new Map(items.map((i) => [bare(i.t), i]));
  // With the whole album known, its order, and one's own copy of the songs that were added.
  const all = full ? full.tracks.map((t, n) => ({ i: (full.have?.[n] && mine.get(bare(t.t))) || t, n: String(n + 1), has: !!full.have?.[n] })) : items.map((i, n) => ({ i, n: song(i.t).n ?? String(n + 1), has: true }));
  const at = (i: Item) => (i.at ? i.at : under(page.ref, i)), list = all.map((x) => x.i);
  return (
    <div className="rows albumpage">
      <Lined />
      {header({ facts: <Facts l={about?.facts ?? []} of={from} />, short })}
      {long}
      <Tracks n={all.length}>{(n) => { const x = all[n]; return <div key={n} className={x.has ? "" : "absent"} title={x.has ? undefined : "Not in your library. Click its number to play it"}><Row item={{ ...x.i, s: plain(x.i.s ?? "") === plain(artist) ? undefined : x.i.s }} at={at(x.i)} n={x.n} by={artist} home al={page.title} best={x.has ? best?.[x.i.i] : undefined} onPlay={() => playFromHere(list, x.i, at, page.title)} /></div>; }}</Tracks>
      <Onward artist={artist} but={page.title} from={from} />
    </div>
  );
}

/** What's known in a line, and the genres, the most telling first. A genre opens its page. */
export function Facts({ l, of }: { l: string[]; of: Item[] }) {
  const albums = use((s) => s.lists.albums?.items) ?? none, g = useGenres(albums, true), n = new Map<string, number>();
  for (const a of of) for (const x of g.of.get(a.i) ?? []) n.set(x, (n.get(x) ?? 0) + 1);
  const some = [...n].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([x]) => x);
  return (
    <>
      {l.length > 0 && <p className="facts">{l.map((x, i) => <Fragment key={x}>{i > 0 && <i />}<span>{x}</span></Fragment>)}</p>}
      {some.length > 0 && <p className="facts">{some.map((x, i) => <Fragment key={x}>{i > 0 && <i />}<button className="link" onClick={() => go({ at: "page", ref: wayTo(x, g.up), title: x })}>{x}</button></Fragment>)}</p>}
    </>
  );
}
