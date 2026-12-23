// Ways into the music: Discover, with a section to unfold for each, and Dig, one sleeve at a time.
import { useEffect, useMemo, useRef, useState } from "react";
import { Cover, Dot } from "./bits";
import { fits, forgotten, latest, mixed, mixing, mixName, onlyOnes, PLAIN, rare, rightNow, today } from "./discover";
import { dig, digging, MixTeaser, useGenres } from "./Genres";
import { FromTidal } from "./FromTidal";
import { Icon } from "./Icon";
import { DeepCuts, MoreLikeThis, Together, Unfinished, usePlayed, useShared } from "./Inside";
import { FromPlaylists, LikelyArtists, NewReleases, Online, StartFrom } from "./Outside";
import { go, openArtist, play, save, use, useSetting } from "./store";
import { openItem } from "./things";
import type { Item, Step } from "./types";
import { Albums, albumRef, radio, useSorted, Way } from "./ways";

export function Discover() {
  const { albums, played, unplayed } = useSorted(), history = use((s) => s.history);
  const single = useMemo(() => mixed(onlyOnes(albums), today() + 1), [albums]);
  const list = use((s) => s.lists.albums), fresh = useMemo(() => latest(albums, list?.added ?? list?.seen), [albums, list]);
  const old = useMemo(() => forgotten(albums, history, Date.now() / 1000), [albums, history]);
  const usual = useMemo(() => rightNow(albums, history, new Date()), [albums, history]), some = usePlayed(albums), shared = useShared(albums);
  const pile = unplayed.length > 2 ? unplayed : albums;
  if (!albums.length) return <div className="empty"><p>Your albums show up here once hum. has read them from Roon.</p></div>;
  return (
    <div className="rows discover">
      <h1>Discover<Dot /></h1>
      <div className="ways">
        <h2>In your library</h2>
        <Way id="dig" title="Dig" note="Your albums, one sleeve at a time" peek={pile.slice(4)}>
          <div className="digin">
            <button className="pile" aria-label="Start digging" tabIndex={-1} onClick={() => go({ at: "dig" })}>{pile.slice(0, 3).map((a) => <Cover key={a.i} k={a.k} size={200} />)}</button>
            <div>
              <p>Flip through your {albums.length.toLocaleString()} albums, starting with the ones you haven’t played in hum. Put aside the ones to come back to.</p>
              <p className="acts"><button className="btn main" onClick={() => (dig(PLAIN), go({ at: "dig" }))}>Start digging</button></p>
            </div>
          </div>
        </Way>
        <Way id="mix" title="Mix genres" note="Add some together, leave others out"><MixTeaser albums={albums} /></Way>
        {fresh.length > 0 && <Way id="added" title="Recently added" note={list?.added ? "By when you added them on TIDAL" : "Albums that came in since hum. first read your library"} peek={fresh}><Albums l={fresh} /></Way>}
        {unplayed.length > 0 && <Way id="unplayed" title="Not played yet" note="Albums hum. hasn’t heard you play, new picks each day" peek={unplayed}><Albums l={unplayed} /></Way>}
        <Way id="like" title="More like this" note="Albums close to what’s playing now"><MoreLikeThis albums={albums} /></Way>
        {usual.length > 0 && <Way id="now" title="Right now" note="What you tend to play at this time of day" peek={usual}><Albums l={usual} /></Way>}
        {some && <Way id="cuts" title="Deep cuts" note="Songs you haven’t played, from the artists you play most"><DeepCuts albums={albums} /></Way>}
        {some && <Way id="unfinished" title="Unfinished" note="Albums you started and didn’t get to the end of"><Unfinished albums={albums} /></Way>}
        {old.length > 0 && <Way id="forgotten" title="Forgotten" note="Played before, but not in the last two months" peek={old}><Albums l={old} /></Way>}
        {single.length > 0 && <Way id="single" title="One-album artists" note="You have a single album by each of these" peek={single}><Albums l={single} /></Way>}
        {shared && <Way id="together" title="Played together" note="Hop between artists who share an album"><Together albums={albums} /></Way>}
        <Way id="rare" title="Off your usual path" note="Genres you have but hardly play"><Rare albums={albums} played={played} unplayed={unplayed} /></Way>
        <Way id="surprise" title="Surprise me" note="Leave it to chance"><Surprise albums={albums} /></Way>
      </div>
      <div className="ways">
        <h2>Beyond your library</h2>
        <Way id="releases" title="New releases for you" note="From artists you like, and others like them"><Online><NewReleases /></Online></Way>
        <Way id="artists" title="Artists you might like" note="Not in your library, picked by what you play"><Online><LikelyArtists /></Online></Way>
        <Way id="lists" title="From your playlists" note="Choose some, and find artists that go with them"><Online><FromPlaylists /></Online></Way>
        <Way id="tidal" title="From TIDAL" note="The mixes TIDAL makes for you"><FromTidal /></Way>
        <Way id="start" title="Start from an artist" note="Go outward from one you like, step by step"><Online><StartFrom /></Online></Way>
      </div>
    </div>
  );
}

function Rare({ albums, played, unplayed }: { albums: Item[]; played: Set<number>; unplayed: Item[] }) {
  const genres = useGenres(albums), l = useMemo(() => rare(genres.of, played, today()).slice(0, 6), [genres, played]);
  const [pick, setPick] = useState(""), at = l.includes(pick) ? pick : l[0];
  if (!at) return <p className="note">hum. is still reading your genres from Roon. This takes a minute the first time.</p>;
  const has = (a: Item) => genres.of.get(a.i)?.includes(at), fresh = unplayed.filter(has);
  return (
    <>
      <p className="acts wrap finer">{l.map((g) => <button key={g} className={`btn small ${g === at ? "on" : ""}`} aria-pressed={g === at} onClick={() => setPick(g)}><span>{g}</span><small>{genres.n.get(g)?.toLocaleString()}</small></button>)}</p>
      <Albums l={fresh.length ? fresh : albums.filter(has)} />
      <p className="acts"><button className="btn" onClick={() => (dig({ ...PLAIN, add: [at] }), go({ at: "dig" }))}>Dig through {at}</button></p>
    </>
  );
}

function Surprise({ albums }: { albums: Item[] }) {
  const [deal, again] = useState(() => Math.floor(Math.random() * 1e6)), l = useMemo(() => mixed(albums, deal).slice(0, 12), [albums, deal]);
  return (
    <>
      <Albums l={l} />
      <p className="acts wrap">
        <button className="btn main" onClick={() => play([albumRef(albums[Math.floor(Math.random() * albums.length)])])}>Play a random album</button>
        <button className="btn" title="Ten whole albums picked at random, one after the other" onClick={() => radio(albums, false)}>Album radio</button>
        <button className="btn" title="The songs of ten albums picked at random, mixed" onClick={() => radio(albums, true)}>Shuffle</button>
        <button className="btn" onClick={() => again(deal + 1)}>Deal again</button>
      </p>
    </>
  );
}

// ---- Dig ----

export function Dig() {
  const { albums, played, unplayed, rest } = useSorted(), genres = useGenres(albums);
  const [{ mix, at }, setAt] = useState(digging), aside = useSetting<Step[]>("aside", []);
  const [way, setWay] = useState<"on" | "back">("on");
  // Playing something moves it to the played ones; the pile must not change under your hands.
  const order = useRef<Item[]>([]);
  if (order.current.length !== albums.length) order.current = [...unplayed, ...rest];
  const pile = useMemo(() => (mixing(mix) ? order.current.filter((a) => fits(mix, genres.up)(genres.of.get(a.i) ?? [])) : order.current), [mix, genres, albums]);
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
  if (!cur) return <div className="empty"><p>{albums.length ? "No albums in this mix." : "Your albums show up here once hum. has read them from Roon."}</p>{some && <p className="acts"><button className="btn" onClick={() => go({ at: "mix" })}>Change the mix</button><button className="btn" onClick={() => one("")}>Every genre</button></p>}</div>;
  return (
    <div className="dig">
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
      <section className="crate">
        <div className="sleeves">
          {[2, 1].map((d) => n > d && <span key={d} className={`under u${d}`}><Cover k={pile[(i + d) % n].k} size={420} /></span>)}
          <button key={cur.i} className={`top-sleeve ${way}`} aria-label={`Open ${cur.t}`} title="Open the album" onClick={() => openItem(albumRef(cur), cur)}><Cover k={cur.k} size={520} /></button>
        </div>
        <div className="about">
          <h2 title={cur.t}>{cur.t}</h2>
          {cur.s && <button className="link big" onClick={() => openArtist(cur.s!)}>{cur.s}</button>}
          <p className="note">{[mine.slice(0, 2).join(", "), played.has(cur.i) ? "Played before" : "Not played yet"].filter(Boolean).join(". ")}.</p>
          <p className="acts">
            <button className="btn main" onClick={() => play([albumRef(cur)])}><Icon name="play" size={18} />Play</button>
            <button className="btn" onClick={() => play([albumRef(cur)], "queue")}>Add to end of queue</button>
            <button className="btn" onClick={next}>Next sleeve</button>
            <button className="btn" disabled={!i} onClick={prev}>Back</button>
          </p>
          <p className="acts">
            <button className="btn" onClick={keep}>{kept ? "Take it back" : "Put aside"}</button>
            {some ? <button className="btn" onClick={() => one("")}>Every genre</button> : like && <button className="btn" onClick={() => one(like)}>More {like}</button>}
          </p>
        </div>
      </section>
      <section className="aside">
        <header><h2>Put aside</h2><small>{put.length ? `${put.length} to come back to` : "Keep sleeves here that you want to come back to"}</small></header>
        <div>{put.map((a) => <button key={a.i} aria-label={`Open ${a.t}`} title={`${a.t}, ${a.s ?? ""}`} onClick={() => openItem(albumRef(a), a)}><Cover k={a.k} size={58} /></button>)}</div>
      </section>
    </div>
  );
}
