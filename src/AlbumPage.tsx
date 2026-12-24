// An album's page: when it came out, its genres, every song on it whether added or not, and where to
// go from there. An artist with only a few albums gets the same kind of page.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { call } from "./api";
import { peopleIn } from "./artists";
import { useSize } from "./bits";
import { discs, lasting, released } from "./discs";
import { alike, credits, mixed, today } from "./finding";
import { wayTo } from "./GenrePage";
import { useGenres } from "./Genres";
import { Lined } from "./Lined";
import { plain, song } from "./logic";
import type { Rec } from "./record";
import { usePicks } from "./select";
import { go, openArtist, use, useTiles } from "./store";
import { playable, playFromHere, playOn, Row, Tile, under } from "./things";
import type { Found, Item, Page, Ref } from "./types";
import { bare } from "./versions";
import { albumRef, none, Strip, useScroll } from "./ways";

/** What's known, in a line, and under it the genres of some albums. Each opens its page. */
export function Facts({ l, of }: { l?: (string | undefined)[]; of: Item[] }) {
  const albums = use((s) => s.lists.albums?.items) ?? none, g = useGenres(albums, true), known = l?.filter((x) => !!x) ?? [];
  const some = useMemo(() => {
    const n = new Map<string, number>();
    for (const a of of) for (const x of g.of.get(a.i) ?? []) n.set(x, (n.get(x) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([x]) => x);
  }, [g, of]);
  const line = (l: ReactNode[]) => l.length > 0 && <p className="facts">{l.map((x, i) => <Fragment key={i}>{i > 0 && <i />}{x}</Fragment>)}</p>;
  return <>{line(known.map((x) => <span>{x}</span>))}{line(some.map((x) => <button className="link" title={`Open ${x}`} onClick={() => go({ at: "page", ref: wayTo(x, g.up), title: x })}>{x}</button>))}</>;
}

/** Songs in as many columns as there's room and reason for, all about as long, read downwards. */
export function Tracks({ n, high = 48, children }: { n: number; /** Of each. */ high?: number; children: (i: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), cols = Math.max(1, Math.min(Math.floor(w / 620), Math.ceil(n / 5))), rows = Math.ceil(n / cols);
  return (
    <div ref={ref} className="columns tracks" style={{ gridTemplate: `repeat(${rows}, ${high}px) / repeat(${cols}, minmax(0, 1fr))` }}>
      {w > 0 && Array.from({ length: n }, (_, i) => children(i))}
      {Array.from({ length: Math.ceil(n / rows) - 1 }, (_, c) => <i key={`l${c}`} className="between" style={{ left: `${((c + 1) * 100) / cols}%` }} />)}
    </div>
  );
}

type Other = { a: Item; at: Ref; out: true };
/** What search found by each artist, for coming back. Roon is only asked, nothing else. */
const found = new Map<string, Other[]>();
/** What Roon has by an artist and the library doesn't. */
export function useOthers(artist: string, had: Item[]): Other[] {
  const [l, setL] = useState<Other[]>(found.get(artist) ?? []);
  useEffect(() => {
    setL(found.get(artist) ?? []);
    if (!artist || found.has(artist)) return;
    let stop = false;
    // The page itself comes first.
    const t = setTimeout(() => call<Found>("search", { q: artist, each: 48 }).then((f) => {
      const g = f.groups.find((x) => /^albums$/i.test(x.title)), out = g?.items.filter((i) => plain(i.s ?? "") === plain(artist)).map((a) => ({ a, at: under({ h: "search", input: f.q, path: [g.step] }, a), out: true as const })) ?? [];
      if (found.size > 100) found.clear();
      found.set(artist, out);
      if (!stop) setL(out);
    }, () => {}), 600);
    return () => (clearTimeout(t), void (stop = true));
  }, [artist]);
  return useMemo(() => {
    const names = new Set(had.map((a) => plain(a.t)));
    return l.filter((o) => !names.has(plain(o.a.t)) && names.add(plain(o.a.t)));
  }, [l, had]);
}
/** Albums of the library in the same genres, one of each artist. */
function useNear(from: Item[], artist: string) {
  const albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums);
  return useMemo(() => {
    const same = alike([...new Set(from.flatMap((a) => genres.of.get(a.i) ?? []))], genres.of, genres.n), seen = new Set([plain(artist)]), has = new Set(from), w = (a: Item) => same.get(a.i) ?? 0;
    return mixed(albums, today()).filter((a) => w(a) > 0 && !has.has(a)).sort((x, y) => w(y) - w(x)).filter((a) => !seen.has(plain(a.s ?? "")) && seen.add(plain(a.s ?? ""))).slice(0, 24);
  }, [from, albums, genres, artist]);
}

/** Where to go from here: more by them, and what's like it in the library. */
function Onward({ artist, now, mine, near: from, title }: { artist: string; /** The album this is about. */ now: Item[]; mine: Item[]; near: Item[]; title: string }) {
  const tiles = useTiles(), had = useMemo(() => [...now, ...mine], [now, mine]), others = useOthers(artist, had), near = useNear(from, artist);
  const all: { a: Item; at: Ref; out?: boolean }[] = [...mine.map((a) => ({ a, at: albumRef(a) })), ...others];
  return (
    <>
      {all.length > 0 && <section className="group"><h3>More by {artist}<button className="link" onClick={() => openArtist(artist, title)}>Go to {artist}</button></h3><Strip n={all.length} min={tiles - 20} most={24}>{(i, w) => <Other key={i} {...all[i]} w={w} />}</Strip></section>}
      <Near l={near}>Close to this in your library</Near>
    </>
  );
}
const Other = ({ a, at, out, w }: { a: Item; at: Ref; out?: boolean; w: number }) => <Tile item={a} at={at} w={w} note={out ? "Not in your library" : undefined} />;
function Near({ l, children }: { l: Item[]; children: ReactNode }) {
  const tiles = useTiles();
  return l.length > 0 && <section className="group"><h3>{children}</h3><Strip n={l.length} min={tiles - 20} most={24}>{(i, w) => <Tile key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} />}</Strip></section>;
}

export function AlbumPage({ id, page, full, header, best, self }: { id: string; page: Page; /** The album as it came out, when only some of its songs are in the library. */ full?: Rec; header: (facts: ReactNode) => ReactNode; best?: (string | null)[]; /** The same album in the library. */ self?: Item }) {
  const scroll = useScroll(id), list = use((s) => s.lists.albums), albums = list?.items ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  const people = peopleIn(artists), sub = page.subtitle ?? "", artist = credits(sub, people.names)[0] ?? sub, now = useMemo(() => (self ? [self] : none), [self]);
  const songs = useMemo(() => {
    const mine = page.items.filter(playable).filter((i) => i.h === "action_list" && !/^play album$/i.test(i.t)).map((i) => ({ ...i, at: under(page.ref, i) }));
    if (!full) return mine.map((i) => ({ i, has: true }));
    // One's own copy of the songs that were added: what's known of those goes by it.
    const by = new Map(mine.map((i) => [bare(i.t), i]));
    return full.tracks.map((t, n) => ((own) => ({ i: own ?? t, has: !!own }))(full.have?.[n] ? by.get(bare(t.t)) : undefined));
  }, [page, full]);
  const l = useMemo(() => songs.map((x) => x.i), [songs]), at = (i: Item) => i.at!;
  const pick = usePicks(id, useMemo(() => l.map((i, n) => ({ k: n, at: i.at! })), [l]), { whole: full ? undefined : page.ref });
  const theirs = useMemo(() => {
    const me = people.who(artist, page.title);
    return artist && plain(artist) !== "various artists" ? albums.filter((a) => a !== self && credits(a.s ?? "", people.names).some((x) => plain(x) === plain(artist) && people.who(x, a.t) === me)) : none;
  }, [albums, artists, artist, self, page.title]);
  const facts = [released(self && list?.released?.[self.i]), `${l.length} ${l.length === 1 ? "song" : "songs"}`, lasting(self && list?.length?.[self.i])];
  const parts = discs(l.map((i) => song(i.t).n));
  return (
    <div className="rows albumpage" ref={scroll}>
      <Lined />
      {header(<Facts l={facts} of={now} />)}
      {parts.map((d) => (
        <Fragment key={d.from}>
          {d.disc && <h3 className="divider">Disc {d.disc}</h3>}
          <Tracks n={d.n}>
            {(k) => {
              const n = d.from + k, { i, has } = songs[n];
              return (
                <div key={n} className={has ? undefined : "absent"} title={has ? undefined : "Not in your library. You can still play it"}>
                  {pick(n, <Row item={plain(i.s ?? "") === plain(sub) ? { ...i, s: undefined } : i} at={at(i)} n={song(i.t).n?.replace(/^\d+-/, "") ?? String(k + 1)} best={has ? best?.[i.i] : undefined} by={sub} home al={page.title} onPlay={() => playOn(l, i, at, page.title)}
                    extra={l.length > 1 ? [{ label: "Play from here", run: () => playFromHere(l, i, at, page.title) }] : []} />)}
                </div>
              );
            }}
          </Tracks>
        </Fragment>
      ))}
      <Onward artist={plain(artist) === "various artists" ? "" : artist} now={now} mine={theirs} near={now} title={page.title} />
    </div>
  );
}

/** An artist with a handful of albums: those, then what else there is by them, then others like them. */
export function FewAlbums({ id, a, l, all: plainly, of, top }: { id: string; a: Item; /** Their albums, each with its way there. */ l: { a: Item; at: Ref }[]; /** Not filtered or in an order of one's own. */ all: boolean; /** The same in the library. */ of: Item[]; top: ReactNode }) {
  const scroll = useScroll(id), tiles = useTiles(), others = useOthers(a.t, of), near = useNear(of, a.t), all: { a: Item; at: Ref; out?: boolean }[] = [...l, ...(plainly ? others : [])];
  const pick = usePicks(id, useMemo(() => l.map((x) => ({ k: x.a.i, at: x.at })), [l]), { one: "album" });
  return (
    <div className="rows albumpage" ref={scroll}>
      <Lined />
      {top}
      {!all.length && <div className="empty"><p>Nothing matches.</p></div>}
      <section className="group"><Strip whole n={all.length} min={tiles - 20} most={24}>{(i, w) => (all[i].out ? <Other key={i} {...all[i]} w={w} /> : pick(all[i].a.i, <Other {...all[i]} w={w} />))}</Strip></section>
      <Near l={plainly ? near : none}>Close to {a.t} in your library</Near>
    </div>
  );
}
