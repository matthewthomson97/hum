// Ways into the music: Discover, with its rows of albums, Dig, one sleeve at a time, and what's
// new from outside the library.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { call } from "./api";
import { Cover, Dot, Field, Popup, useSize } from "./bits";
import { ideas, mixed, onlyOnes, playedAlbums, seeds, since, suited, taste, today, type Idea } from "./discover";
import { Icon } from "./Icon";
import { plain } from "./logic";
import { get, go, openArtist, play, save, set, setting, use, useSetting } from "./store";
import { Append, openItem, step, Tile, under } from "./things";
import type { Item, Near, Page, Ref, Release, Step } from "./types";

const albumRef = (i: Item): Ref => ({ h: "albums", path: [step(i)] });
const none: Item[] = [];
const random = <T,>(l: T[]) => l[Math.floor(Math.random() * l.length)];

/** As many tiles as fit side by side, in one row. */
function Strip({ n, min = 150, most = 12, extra = 0, children }: { n: number; min?: number; most?: number; extra?: number; children: (i: number, w: number) => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), { w } = useSize(ref), gap = 8;
  const cols = Math.min(most, Math.max(2, Math.floor((w + gap) / (min + gap)))), cw = (w - gap * (cols - 1)) / cols;
  return (
    <div className="strip" ref={ref} style={{ "--cols": cols } as CSSProperties}>
      {w > 0 && Array.from({ length: Math.min(n, cols) }, (_, i) => <div key={i} style={{ height: cw + 46 + extra }}>{children(i, cw)}</div>)}
    </div>
  );
}
function Shelf({ title, note, more, children }: { title: string; note: string; more?: ReactNode; children: ReactNode }) {
  return <section className="disc-row"><header><h2>{title}</h2><small>{note}</small>{more}</header>{children}</section>;
}

/** Albums never played while hum. was listening come first, then the rest, each in a new order daily. */
function useSorted() {
  const albums = use((s) => s.lists.albums?.items) ?? none, history = use((s) => s.history);
  return useMemo(() => {
    const seed = today(), played = playedAlbums(albums, history);
    return { albums, played, unplayed: mixed(albums.filter((a) => !played.has(a.i)), seed), rest: mixed(albums.filter((a) => played.has(a.i)), seed) };
  }, [albums, history]);
}

export function Discover() {
  const { albums, unplayed } = useSorted(), tiles = useSetting("tiles", 170), on = useSetting("newmusic", true);
  const single = useMemo(() => mixed(onlyOnes(albums), today() + 1), [albums]);
  const pile = unplayed.length > 2 ? unplayed : albums;
  if (!albums.length) return <div className="empty"><p>Your albums show up here once hum. has read them from Roon.</p></div>;
  const strip = (l: Item[]) => <Strip n={l.length} min={tiles - 20}>{(i, w) => <Tile item={l[i]} at={albumRef(l[i])} w={w} />}</Strip>;
  return (
    <div className="rows discover">
      <section className="digin">
        <button className="pile" aria-label="Start digging" tabIndex={-1} onClick={() => go({ at: "dig" })}>{pile.slice(0, 3).map((a) => <Cover key={a.i} k={a.k} size={200} />)}</button>
        <div>
          <h1>Dig through your library<Dot /></h1>
          <p>One sleeve at a time from your {albums.length.toLocaleString()} albums, starting with the ones you haven’t played in hum.</p>
          <p className="acts">
            <button className="btn main" onClick={() => go({ at: "dig" })}>Start digging</button>
            <button className="btn" onClick={() => play([albumRef(random(albums))])}>Play a random album</button>
            <button className="btn" title="Whole albums picked at random, one after the other" onClick={() => play([...albums].sort(() => Math.random() - 0.5).slice(0, 10).map(albumRef))}>Album radio</button>
          </p>
        </div>
      </section>
      {unplayed.length > 0 && <Shelf title="Not played yet" note="Albums hum. hasn’t heard you play. New picks each day.">{strip(unplayed)}</Shelf>}
      {single.length > 0 && <Shelf title="One-album artists" note="You have a single album by each of these.">{strip(single)}</Shelf>}
      {on && <Newcomers />}
    </div>
  );
}

// ---- Dig ----

/** Where the digging had got to, for coming back to it. */
let dug = { genre: "", at: 0 };
type Genres = { names: string[]; of: number[][] };
function useGenres(albums: Item[]) {
  const [g, set] = useState<Genres>({ names: [], of: [] }), n = use((s) => s.genresRead);
  useEffect(() => {
    let stop = false;
    call<Genres>("genremap").then((r) => !stop && set(r), () => {});
    return () => void (stop = true);
  }, [n, albums]);
  return useMemo(() => {
    const of = new Map(albums.map((a, i) => [a.i, (g.of[i] ?? []).map((x) => g.names[x])])), n = new Map<string, number>();
    for (const l of of.values()) for (const x of l) n.set(x, (n.get(x) ?? 0) + 1);
    return { of, names: [...n].sort((a, b) => b[1] - a[1]).map(([x]) => x) };
  }, [g, albums]);
}

export function Dig() {
  const { albums, played, unplayed, rest } = useSorted(), genres = useGenres(albums);
  const [{ genre, at }, setAt] = useState(dug), aside = useSetting<Step[]>("aside", []);
  const [way, setWay] = useState<"on" | "back">("on");
  // Playing something moves it to the played ones; the pile must not change under your hands.
  const order = useRef<Item[]>([]);
  if (order.current.length !== albums.length) order.current = [...unplayed, ...rest];
  const pile = useMemo(() => (genre ? order.current.filter((a) => genres.of.get(a.i)?.includes(genre)) : order.current), [genre, genres, albums]);
  const move = (to: Partial<typeof dug>) => {
    dug = { genre, at, ...to };
    setWay(dug.at < at && dug.genre === genre ? "back" : "on");
    setAt(dug);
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
  const few = genres.names.slice(0, 5), shown = genre && !few.includes(genre) ? [...few.slice(0, 4), genre] : few;
  const put = useMemo(() => {
    const by = new Map(albums.map((a) => [`${a.t}\u0001${a.s ?? ""}`, a]));
    return aside.flatMap((s) => by.get(`${s.t}\u0001${s.s ?? ""}`) ?? []);
  }, [aside, albums]);
  if (!cur) return <div className="empty"><p>{albums.length ? "No albums in this genre." : "Your albums show up here once hum. has read them from Roon."}</p>{genre && <button className="btn" onClick={() => move({ genre: "", at: 0 })}>Every genre</button>}</div>;
  return (
    <div className="dig">
      <header className="tools">
        <h1>Dig<Dot /></h1><small className="count">{(i + 1).toLocaleString()} of {n.toLocaleString()}</small><span className="grow" />
        {genres.names.length > 0 && (
          <>
            <span className="chips">{["", ...shown].map((g) => <button key={g} className={`btn ${g === genre ? "main" : ""}`} aria-pressed={g === genre} onClick={() => move({ genre: g, at: 0 })}>{g || "Everything"}</button>)}</span>
            {genres.names.length > 5 && <select aria-label="Genre" title="Every genre" value={genre} onChange={(e) => move({ genre: e.target.value, at: 0 })}><option value="">Every genre</option>{[...genres.names].sort().map((g) => <option key={g}>{g}</option>)}</select>}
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
            {genre ? <button className="btn" onClick={() => move({ genre: "", at: 0 })}>Every genre</button> : like && <button className="btn" onClick={() => move({ genre: like, at: 0 })}>More {like}</button>}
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

// ---- Outside the library ----

type Found = { q: string; groups: { title: string; step: Step; items: Item[] }[] };
type Pick = { item: Item; at: Ref; idea?: Idea; why?: string };
/** Looks an album up in Roon, which also searches TIDAL or Qobuz: only what can be played is shown. */
async function lookUp(q: string, fits: (i: Item) => boolean): Promise<{ item: Item; at: Ref } | undefined> {
  const r = await call<Found>("search", { q, each: 12 }), g = r.groups.find((x) => /^albums$/i.test(x.title)), item = g?.items.find(fits);
  return g && item ? { item, at: under({ h: "search", input: r.q, path: [g.step] }, item) } : undefined;
}
const by = (i: Item, name: string) => (i.s ?? "").split(/, | \/ | & /).concat(i.s ?? "").some((x) => plain(x.trim()) === plain(name));

/** What suggestions are built from: the listening, playlists, or both. */
type Sources = { plays: boolean; lists: Step[] };
const USUAL: Sources = { plays: true, lists: [] };
function useSources(): Sources {
  const s = useSetting("sources", USUAL);
  // With no playlists there's only the listening left.
  return s.lists.length ? s : USUAL;
}

type News = { picks: Pick[]; fresh: Pick[]; busy: boolean; error: string };
let news: News = { picks: [], fresh: [], busy: false, error: "" };
let sought = "", turn = 0;
const heard = new Set<() => void>();
const tell = (p: Partial<News>) => ((news = { ...news, ...p }), heard.forEach((h) => h()));

const read = new Map<string, Item[]>();
/** The songs of a playlist, read from Roon once. One that's gone counts as empty. */
async function songs(s: Step): Promise<Item[]> {
  const k = s.t;
  if (!read.has(k)) read.set(k, (await call<Page>("peek", { ref: { h: "playlists", path: [s] } })).items.filter((i) => i.s));
  return read.get(k)!;
}

/** Goes through the artists one by one, showing what it finds as it goes. Once a day is enough,
 *  or when the suggestions are to be built from something else. */
async function seek(src: Sources, again = false) {
  const want = JSON.stringify([today(), src]);
  if (sought === want && !again) return;
  sought = want;
  const me = ++turn, going = () => me === turn && setting("newmusic", true);
  const say = (p: Partial<News>) => me === turn && tell(p);
  tell({ busy: true, error: "", picks: [], fresh: [] });
  const { lists, history } = get(), mine = lists.artists?.items ?? none, hidden = () => setting<string[]>("notforme", []);
  try {
    const read = [];
    for (const l of src.lists) read.push(await songs(l).catch(() => none));
    const liked = taste(src.plays ? history : [], read, mine, Date.now() / 1000);
    const near = new Map<string, Near[]>(), tried = new Set<string>(), all = () => ideas(near, liked, mine, hidden());
    const find = async (most: number) => {
      for (const idea of all()) {
        if (news.picks.length >= most || !going()) return;
        if (tried.has(idea.name)) continue;
        tried.add(idea.name);
        const f = await lookUp(idea.name, (i) => by(i, idea.name)).catch(() => undefined);
        if (f) say({ picks: [...news.picks, { ...f, idea }] });
      }
    };
    let failed = "", misses = 0;
    for (const [n, name] of seeds(liked, src.lists.length ? [] : mine, 16, today()).entries()) {
      if (!going()) return;
      // One that fails is left out; it matters only when none of them work.
      const l = await call<Near[]>("near", { artist: name }).catch((e) => ((failed = String(e)), misses++, [] as Near[]));
      if (misses > 2 && !near.size) throw failed;
      if (l.length) near.set(name, l);
      if (n === 3) await find(4);
    }
    await find(12);
    // The reasons can have grown since the first few were found.
    const now = all(), whole = new Map(now.map((x) => [x.name, x]));
    say({ picks: news.picks.map((p) => ({ ...p, idea: whole.get(p.idea!.name) ?? p.idea })) });
    const out = await call<Release[]>("fresh", { names: [...[...liked.values()].map((l) => l.name), ...now.map((x) => x.name)] }).catch((e) => {
      if (!news.picks.length) throw e;
      return [] as Release[];
    });
    for (const r of suited(out, liked, now, src.plays ? mine : [], hidden()).slice(0, 40)) {
      if (news.fresh.length >= 12 || !going()) break;
      const f = await lookUp(`${r.a} ${r.t}`, (i) => plain(i.t) === plain(r.t) && by(i, r.a)).catch(() => undefined);
      if (f) say({ fresh: [...news.fresh, { ...f, why: `${since(r.on)}${r.like ? `, like ${r.like}` : ""}` }] });
    }
  } catch (e) {
    if (me === turn) sought = "";
    say({ error: String(e) });
  } finally {
    say({ busy: false });
  }
}

function useNews() {
  const [, redraw] = useState(0), hidden = useSetting<string[]>("notforme", []), on = useSetting("newmusic", true), src = useSources();
  const some = use((s) => !!s.lists.artists?.items.length), connected = use((s) => s.status.status === "connected");
  useEffect(() => {
    const h = () => redraw((n) => n + 1);
    heard.add(h);
    return () => void heard.delete(h);
  }, []);
  const key = JSON.stringify(src);
  useEffect(() => {
    if (on && connected && some) seek(src);
  }, [on, connected, some, key]);
  const out = new Set(hidden.map(plain));
  return { ...news, picks: news.picks.filter((p) => !out.has(plain(p.idea!.name))), again: () => seek(src, true) };
}
const why = (i: Idea) => `Because of ${i.because.slice(0, 2).join(" and ")}`;

/** Which playlists to build suggestions from. */
export function PlaylistPicker() {
  const lists = use((s) => s.lists.playlists?.items) ?? none, src = useSources(), [q, setQ] = useState("");
  const same = (s: Step, i: Item) => s.t === i.t, shown = lists.filter((l) => plain(l.t).includes(plain(q)));
  const flip = (i: Item) => save("sources", { ...src, lists: src.lists.some((s) => same(s, i)) ? src.lists.filter((s) => !same(s, i)) : [...src.lists, step(i)] });
  return (
    <Popup title="Build suggestions from" className="sources" onClose={() => set({ popup: null })}>
      {lists.length > 8 && <Field value={q} onChange={setQ} label="Find a playlist" />}
      <div className="pick">
        {shown.map((l) => <label key={l.i} className="check"><input type="checkbox" checked={src.lists.some((s) => same(s, l))} onChange={() => flip(l)} /><span>{l.t}</span><small>{l.s}</small></label>)}
        {!shown.length && <p className="note">{lists.length ? "Nothing matches." : "Roon has no playlists yet."}</p>}
      </div>
    </Popup>
  );
}

function BuiltFrom() {
  const src = useSources();
  return (
    <p className="acts wrap from">
      <span>Built from</span>
      <button className={`btn ${src.plays ? "on" : ""}`} aria-pressed={src.plays} disabled={!src.lists.length} onClick={() => save("sources", { ...src, plays: !src.plays })}>What I play</button>
      {src.lists.map((l) => <button key={l.t} className="btn on" title={`Leave out ${l.t}`} onClick={() => save("sources", { ...src, lists: src.lists.filter((x) => x.t !== l.t) })}><span>{l.t}</span><Icon name="close" size={13} /></button>)}
      <button className="btn" onClick={() => set({ popup: "sources" })}>{src.lists.length ? "More playlists" : "Choose playlists"}</button>
    </p>
  );
}

function Newcomers() {
  const { picks, busy, error } = useNews();
  if (!picks.length && !busy && !error) return null;
  return (
    <Shelf title="New to you" note={error || (busy && !picks.length ? "Looking for artists you don’t have…" : "Artists you don’t have, picked by what you like.")} more={<button className="link" onClick={() => go({ at: "new" })}>See all</button>}>
      {picks.length > 0 && <Strip n={picks.length} extra={20}>{(i, w) => <><Tile item={picks[i].item} at={picks[i].at} w={w} /><small className="why" title={why(picks[i].idea!)}>{why(picks[i].idea!)}</small></>}</Strip>}
    </Shelf>
  );
}

export function NewToYou() {
  const { picks, fresh, busy, error, again } = useNews(), on = useSetting("newmusic", true), hidden = useSetting<string[]>("notforme", []);
  return (
    <div className="rows discover">
      <header className="newhead">
        <h1>New to you<Dot /></h1>
        <p>Artists you don’t have, found because the people who play your artists also play them. Only artist names are looked up online. When and how often you play them stays on this PC.</p>
        {on && <BuiltFrom />}
      </header>
      {!on ? <div className="empty"><p>Looking for new music is switched off.</p><button className="btn" onClick={() => save("newmusic", true)}>Switch it on</button></div> : (
        <>
          {error && <div className="empty"><p>{error}</p><button className="btn" onClick={again}>Try again</button></div>}
          {picks.length > 0 && <section className="picks">
            {picks.map((p) => (
              <article key={p.idea!.name}>
                <button aria-label={`Open ${p.item.t}`} onClick={() => openItem(p.at, p.item)}><Cover k={p.item.k} size={120} /></button>
                <div>
                  <b title={p.item.t}>{p.item.t}</b><span>{p.idea!.name}</span><small>{why(p.idea!)}</small>
                  <p className="acts"><button className="btn main" aria-label={`Play ${p.item.t}`} onClick={() => play([p.at])}>Play</button><Append what={p.item.t} add={() => play([p.at], "queue")} /><button className="btn" title={`Don’t suggest ${p.idea!.name} again`} onClick={() => save("notforme", [...hidden, p.idea!.name])}>Not for me</button></p>
                </div>
              </article>
            ))}
          </section>}
          {busy && <p className="note looking">{picks.length ? "Still looking…" : "Looking for artists you don’t have. The first time takes about a minute."}</p>}
          {!busy && !error && !picks.length && <p className="note looking">Nothing found that Roon can play. This needs TIDAL or Qobuz in Roon.</p>}
          {fresh.length > 0 && <Shelf title="New releases for you" note="From artists you like and others like them, best matches first."><Strip n={fresh.length} extra={20}>{(i, w) => <><Tile item={fresh[i].item} at={fresh[i].at} w={w} /><small className="why" title={fresh[i].why}>{fresh[i].why}</small></>}</Strip></Shelf>}
        </>
      )}
    </div>
  );
}
