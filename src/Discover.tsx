// Discover's pages, and Dig, which goes through the albums one sleeve at a time.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Cover, Dot, Segments } from "./bits";
import { useDiary } from "./diary";
import { fits, forgotten, mixed, mixing, mixName, onlyOnes, PLAIN, today } from "./finding";
import { Front } from "./Front";
import { dig, digging, useGenres } from "./Genres";
import { Lined } from "./Lined";
import { Icon } from "./Icon";
import { DeepCuts, MoreLikeThis, Together, Unfinished, useShared } from "./Inside";
import { NewArtists, NewReleases, Online, StartFrom } from "./Outside";
import { FEATURES } from "./places";
import { LostAlbums, OldPlaylists } from "./Rediscover";
import { go, openArtist, play, save, use, useSetting } from "./store";
import { menuFor, openItem } from "./things";
import type { Item, Step, Way } from "./types";
import { AlbumGrid, albumRef, none, radio, ToDiscover, useScroll, useSorted } from "./ways";

/** Where Discover starts, or one of the pages behind it. */
export function Discover({ way }: { way?: Way }) {
  const albums = use((s) => s.lists.albums?.items.length);
  if (!way) return <Front />;
  if (!albums) return <div className="empty"><p>Your albums show up here once hum has read them from Roon.</p></div>;
  return <Feature key={way} way={way} />;
}

/** The tab each page was on, for coming back to it. */
const tabs = new Map<Way, number>();

function Feature({ way }: { way: Way }) {
  const f = FEATURES.find((x) => x.id === way)!, l = usePages()[way], [tab, setTab] = useState(tabs.get(way) ?? 0), at = Math.min(tab, l.length - 1), scroll = useScroll(`${way} ${at}`);
  return (
    <div className="rows discover feature" ref={scroll}>
      <header>
        <ToDiscover />
        <div><h1>{f.title}<Dot /></h1>{l.length > 1 && <Segments label={f.title} value={String(at)} options={l.map((p, i) => [String(i), p.name] as [string, string])} onChange={(v) => (tabs.set(way, +v), setTab(+v))} />}</div>
        <p>{l[at].note}</p>
      </header>
      <Fragment key={at}>{l[at].page}<Lined /></Fragment>
    </div>
  );
}

type Tab = { name: string; note: string; page: ReactNode };
function usePages(): Record<Way, Tab[]> {
  const { albums, unplayed } = useSorted(), history = use((s) => s.history), shared = useShared(albums), dated = useDiary(), artists = use((s) => s.lists.artists?.items) ?? none;
  const old = useMemo(() => forgotten(albums, history, Date.now() / 1000), [albums, history]), single = useMemo(() => mixed(onlyOnes(albums, artists), today() + 1), [albums, artists]);
  const like: Tab[] = [{ name: "What’s playing", note: "Albums in your library close to what’s playing, or was played last", page: <MoreLikeThis albums={albums} /> }];
  if (shared) like.push({ name: "Played together", note: "Hop from one artist to the next through the albums they share", page: <Together albums={albums} /> });
  const again: Tab[] = [{ name: "Lost albums", note: "Not on your newest playlists, not played in hum lately, and in a new order every day. Artists you hear a lot come last.", page: <LostAlbums albums={albums} /> }];
  if (dated.length) again.push({ name: "Old playlists", note: "Songs that didn’t make it onto your newer playlists", page: <OldPlaylists /> });
  if (history.length) again.push({ name: "Left halfway", note: "Albums you started and didn’t get to the end of", page: <Unfinished albums={albums} /> });
  if (old.length) again.push({ name: "Not lately", note: "Ones you played a lot in hum, but not in the last two months", page: <AlbumGrid id="old" l={old} /> });
  return {
    again,
    unplayed: [
      { name: "All of them", note: "Albums hum hasn’t heard you play, in a new order every day", page: <Chance id="unplayed" l={unplayed} /> },
      { name: "One-album artists", note: "You have a single album by each of these", page: <Chance id="single" l={single} /> },
    ],
    like,
    cuts: [{ name: "", note: "Songs you haven’t played, from the artists you play most", page: <DeepCuts /> }],
    releases: [{ name: "", note: "Out in the last month, from artists you like and others like them", page: <Online><NewReleases /></Online> }],
    artists: [
      { name: "Picked for you", note: "Artists you don’t have, found because people who play yours also play them. Only artist names are looked up online. What you play stays on this PC.", page: <Online><NewArtists /></Online> },
      { name: "Start from an artist", note: "Go outward from one you like, step by step", page: <Online><StartFrom /></Online> },
    ],
  };
}

/** Albums to pick from, or to leave to chance. */
function Chance({ id, l }: { id: string; l: Item[] }) {
  if (!l.length) return <p className="note">{id === "single" ? "You have more than one album by everyone." : "You’ve played every album you have."}</p>;
  return (
    <>
      <p className="acts wrap">
        <button className="btn main" onClick={() => play([albumRef(l[Math.floor(Math.random() * l.length)])])}>Play one at random</button>
        <button className="btn" title="Ten whole albums picked at random, one after the other" onClick={() => radio(l, false)}>Album radio</button>
        <button className="btn" title="The songs of ten albums picked at random, mixed" onClick={() => radio(l, true)}>Shuffle</button>
      </p>
      <AlbumGrid id={id} l={l} />
    </>
  );
}

// ---- Dig ----

export function Dig() {
  const { albums, played, unplayed, rest } = useSorted(), genres = useGenres(albums);
  const [{ mix, at }, setAt] = useState(digging), aside = useSetting<Step[]>("aside", []);
  const [way, setWay] = useState<"on" | "back">("on");
  // Playing something moves it to the played ones; the pile must not change under your hands.
  const order = useRef<{ l: Item[]; eras?: unknown }>({ l: [] }), eras = useDiary();
  if (order.current.l.length !== albums.length || order.current.eras !== eras) order.current = { l: [...unplayed, ...rest], eras };
  const pile = useMemo(() => (mixing(mix) ? order.current.l.filter((a) => fits(mix, genres.up)(genres.of.get(a.i) ?? [])) : order.current.l), [mix, genres, albums, eras]);
  const move = (to: Partial<typeof digging>) => {
    const d = { mix, at, ...to };
    setWay(d.at < at && d.mix === mix ? "back" : "on");
    setAt(dig(d.mix, d.at));
  };
  const n = pile.length, i = Math.min(at, Math.max(0, n - 1)), cur = pile[i];
  const next = () => n && move({ at: (i + 1) % n }), prev = () => i && move({ at: i - 1 });
  const same = (s: Step) => s.t === cur?.t && s.s === cur?.s, kept = aside.some(same);
  const keep = () => save("aside", kept ? aside.filter((s) => !same(s)) : [{ t: cur.t, s: cur.s }, ...aside].slice(0, 100));
  const press = useRef({ next, prev });
  press.current = { next, prev };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.shiftKey || e.metaKey || (e.target as HTMLElement).matches?.("input,select,[role=menuitem]")) return;
      if (e.key === "ArrowRight") press.current.next();
      if (e.key === "ArrowLeft") press.current.prev();
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
  }, []);
  const mine = cur ? (genres.of.get(cur.i) ?? []) : [], like = mine[0];
  const only = mix.add.length === 1 && !mix.not.length ? mix.add[0] : "", one = (g: string) => move({ mix: g ? { ...PLAIN, add: [g] } : PLAIN, at: 0 }), some = mixing(mix);
  const put = useMemo(() => {
    const by = new Map(albums.map((a) => [`${a.t}\u0001${a.s ?? ""}`, a]));
    return aside.flatMap((s) => by.get(`${s.t}\u0001${s.s ?? ""}`) ?? []);
  }, [aside, albums]);
  if (!cur) return <div className="empty"><p>{albums.length ? "No albums in this mix." : "Your albums show up here once hum has read them from Roon."}</p>{some && <p className="acts"><button className="btn" onClick={() => go({ at: "mix" })}>Change the mix</button><button className="btn" onClick={() => one("")}>Every genre</button></p>}</div>;
  return (
    <div className="dig">
      <ToDiscover />
      <header className="tools">
        <h1>Dig<Dot /></h1><small className="count">{(i + 1).toLocaleString()} of {n.toLocaleString()}</small><span className="grow" />
        {genres.names.length > 0 && (
          <>
            {some && !only && <span className="mixed" title={mixName(mix, genres.up)}>{mixName(mix, genres.up)}</span>}
            <button className={`btn ${some && !only ? "on" : ""}`} onClick={() => go({ at: "mix" })}>Mix genres</button>
            <select aria-label="Genre" title="One genre" value={some && !only ? "mix" : only} onChange={(e) => one(e.target.value)}>{some && !only && <option value="mix" disabled>Your mix</option>}<option value="">Every genre</option>{[...genres.names].sort().map((g) => <option key={g}>{g}</option>)}</select>
          </>
        )}
      </header>
      <section className="crate" onContextMenu={(e) => menuFor(e, albumRef(cur), cur)}>
        <div className="sleeves">
          {[2, 1].map((d) => n > d && <span key={d} className={`under u${d}`}><Cover k={pile[(i + d) % n].k} size={420} /></span>)}
          <button key={cur.i} className={`top-sleeve ${way}`} aria-label={`Open ${cur.t}`} title="Open the album" onClick={() => openItem(albumRef(cur), cur)}><Cover k={cur.k} size={520} /></button>
        </div>
        <div className="about">
          <h2 title={cur.t}>{cur.t}</h2>
          {cur.s && <button className="link big" onClick={() => openArtist(cur.s!, cur.t)}>{cur.s}</button>}
          <p className="note">{[mine.slice(0, 2).join(", "), played.has(cur.i) ? "Played before" : "Not played yet"].filter(Boolean).join(". ")}.</p>
          <p className="acts">
            <button className="btn main" onClick={() => play([albumRef(cur)])}><Icon name="play" size={18} />Play</button>
            <button className="btn" onClick={() => play([albumRef(cur)], "queue")}>Add to end of queue</button>
          </p>
          <p className="acts">
            <button className="btn" onClick={next}>Next sleeve</button>
            <button className="btn" disabled={!i} onClick={prev}>Back</button>
            <button className="btn" onClick={keep}>{kept ? "Take it back" : "Put aside"}</button>
            {some ? <button className="btn" onClick={() => one("")}>Every genre</button> : like && <button className="btn" onClick={() => one(like)}>More {like}</button>}
          </p>
        </div>
      </section>
      <section className="aside">
        <header><h2>Put aside</h2><small>{put.length ? `${put.length} to come back to` : "Keep sleeves here that you want to come back to"}</small></header>
        <div>{put.map((a) => <button key={a.i} aria-label={`Open ${a.t}`} title={`${a.t}, ${a.s ?? ""}`} onContextMenu={(e) => menuFor(e, albumRef(a), a)} onClick={() => openItem(albumRef(a), a)}><Cover k={a.k} size={58} /></button>)}</div>
      </section>
    </div>
  );
}
