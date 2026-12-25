// Everything opened from a list: an album, an artist, a playlist, a genre, any folder in Roon.
// Also Roon's own search, and what was played before.
import { Named } from "./Sounds";
import { Songs } from "./Songs";
import { useTheirs } from "./theirs";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { call } from "./api";
import { once as oneEach, peopleIn, told } from "./artists";
import { Columns, Cover, Dot, Field, IconButton, menuAt, Rows, Segments, SONGS } from "./bits";
import { AlbumPage, Facts, FewAlbums } from "./AlbumPage";
import { AboutButton } from "./Artist";
import { AddButtons } from "./Adding";
import { Copies } from "./Copies";
import { isMine } from "./wishes";
import { mixed, today } from "./finding";
import { useGenres } from "./Genres";
import { Namesakes } from "./People";
import { Lined } from "./Lined";
import { day, plays as played, signs, skips } from "./groups";
import { Icon } from "./Icon";
import { span, useHold, useListed } from "./listed";
import { ago, filter, four, heard, heardKey, isPlayAll, plain, song, sort, SORTS, type Sort } from "./logic";
import { get, clearHistory, artistOf, cached, cachedAlbum, cachedArtist, open, openAlbumPage, openArtist, openArtistPage, play, severalOf, save, say, shuffle, swap, use, useSetting, useTiles } from "./store";
import { able } from "./unplayable";
import { openAlbum, useFull } from "./record";
import { albumBy, AlbumArtists, Append, Best, KeepPlaying, openItem, performing, playable, playFromHere, playOn, playSong, Row, songMenu, SongTile, Tile, toArtists, under, whoOf } from "./things";
import { usePicks } from "./select";
import type { Far, Found, Item, Page as PageT, Ref, Route } from "./types";
import { TidalList } from "./FromTidal";
import { Offered } from "./Service";
import { offered } from "./services";
import { Popular, useTop } from "./Popular";
import { isTidal, serviceOf } from "./offer";
import { once } from "./versions";
import { Grid, Strip } from "./ways";
import { PC } from "./platform";
import { useVisit } from "./visit";

const none: Item[] = [];

/** How long to wait before Roon is asked again for songs it said there are. */
const ASKS = [1500, 3000, 6000, 12000];
export function Page({ route }: { route: Extract<Route, { at: "page" }> }) {
  const albums = use((s) => s.lists.albums?.items) ?? none;
  const several = useMemo(() => severalOf(route.ref, albums), [route.ref, albums]);
  const artists = use((s) => s.lists.artists?.items) ?? none, person = useMemo(() => artistOf(route.ref, artists), [route.ref, artists]), joined = person?.same && person;
  const names = joined?.same!.map((x) => x.i).join();
  const [page, setPage] = useState<PageT | undefined>(() => (several ? cachedAlbum(several) : joined ? cachedArtist(joined) : cached(route.ref)));
  const [error, setError] = useState("");
  const history = use((s) => s.history);
  const connected = use((s) => s.status.status === "connected");
  // What search found can be an artist of the library too, as long as only one has that name.
  const found = route.ref.h === "search" && !person && page?.items.some((i) => /^play artist$/i.test(i.t)) ? artists.filter((a) => plain(a.t) === plain(page.title)) : none;
  const theirs = person ?? (found.length === 1 ? found[0] : undefined), [look, setLook] = useVisit<"popular" | "albums" | "songs" | undefined>("look", undefined), every = useTheirs(!!theirs);
  // One that's not in the library has a page too, from search. What's popular by them comes first, if TIDAL says.
  const who = useMemo(() => theirs ?? (route.ref.h === "search" && page?.items.some((i) => /^play artist$/i.test(i.t)) ? { i: -1, t: page.title || route.title } : undefined), [theirs, page, route]);
  const star = useTop(who?.t ?? "", who?.al), tab = look ?? (star.got === null ? "albums" : "popular"), asSongs = !!theirs && tab === "songs", asTop = !!who && tab === "popular";
  const tiles = useTiles();
  const [q, setQ] = useVisit("q", "");
  const [picked, setBy] = useVisit<Sort | undefined>("by", undefined);
  const [back, setBack] = useVisit("back", false);
  const [seed, setSeed] = useVisit("seed", 1);
  const load = () => {
    setError("");
    (several ? openAlbumPage(several) : joined ? openArtistPage(joined) : open(route.ref, false, (p) => setPage((was) => (was && was.items.length > p.items.length ? was : p)))).then(setPage, (e) => setError(String(e)));
  };
  const isList = route.ref.h === "playlists" && route.ref.path.length === 1;
  const kept = useSetting<Sort>(`sort.in.${route.title}`, "roon");
  const choose = (s: Sort) => {
    setBy(s);
    if (isList && (s === "added") !== (kept === "added")) save(`sort.in.${route.title}`, s === "added" ? s : null);
  };
  // Roon can say how many songs there are and give none, which can come right a moment later.
  const lacks = page?.missing ?? 0, [asks, setAsks] = useState(0), [theirList, setTheirList] = useState<string>();
  useEffect(() => {
    if (!lacks || !connected || asks >= ASKS.length) return;
    const t = setTimeout(() => (setAsks(asks + 1), load()), ASKS[asks]);
    return () => clearTimeout(t);
  }, [lacks, connected, asks]);
  const lookThere = lacks > 0 && asks > 0 && isTidal(route.ref.path[0]?.t ?? "");
  useEffect(() => {
    if (!lookThere) return;
    let stop = false;
    void offered({ i: 0, h: "list", t: page?.title || route.title, s: `${lacks} Tracks` }).then((o) => !stop && setTheirList(o?.id));
    return () => void (stop = true);
  }, [lookThere]);
  // Shows what it had, and reads it again: playlists change.
  useEffect(() => void (connected && load()), [connected, several, names]);

  const all = page?.items ?? none;
  const everything = all.find(isPlayAll);
  const items = useMemo(() => oneEach(once(all.filter((i) => !isPlayAll(i)), albums), artists), [page, albums, artists]);
  const songs = items.length > 0 && items.every((i) => playable(i) || i.h === "header" || !i.h) && items.some(playable);
  const plays = useMemo(() => heard(history, "songs"), [history]);
  const more = !!page && !joined && page.items.length < page.total;
  const listed = useListed(isList && page ? page.title : "", page?.subtitle, items), { dates, about, has, far, released } = listed;
  const at = route.ref, isPlaylist = at.h === "playlists";
  const lists = use((s) => s.lists.playlists?.items);
  const sub = page?.subtitle ?? route.sub, title = page?.title || route.title;
  const image = useMemo(() => (isList ? (lists?.find((i) => i.t === title && i.s === sub) ?? lists?.find((i) => i.t === title))?.k : undefined) ?? page?.image ?? route.image ?? (isPlaylist && songs ? four(items) : undefined), [page, lists, items, title, sub]);
  const ofAlbum = useBest(at, title, sub, items, songs), best = isList ? listed.best : ofAlbum;
  // A playlist opens by date again if that's how it was left.
  const by = picked ?? (kept === "added" && has ? "added" : "roon");
  const shown = useMemo(() => sort(filter(items, q), by, back, { kind: "songs", seen: dates, dated: true, about, released, heard: plays, seed }), [items, q, by, back, plays, seed, dates, about, released]);
  const sign = useMemo(() => signs(shown, by, { kind: "songs", seen: dates, released, heard: plays }), [shown, by, dates, released, plays]);
  const skip = useMemo(() => ({ sign: () => skips(shown, by, { kind: "songs", seen: dates, released, heard: plays }), unit: songs ? "songs" : "items" }), [shown, by, dates, released, plays, songs]);
  const own = by !== "roon" || back || q.trim() !== "";
  const mine = shown.filter(playable);
  // The newest come first, so playing from the top needn't wait for the oldest.
  const top = !back && !q.trim() && mine.length > 500, reading = by === "added" && !listed.whole;
  const wait = by === "added" && (more || (reading && !listed.failed && !(top && listed.dated >= 500)));
  const refs = () => mine.slice(0, 500).map((i) => under(page!.ref, i));
  const numbered = items.some((i) => song(i.t).n);
  // The number Roon gives a playlist can be behind on what's in it.
  const counted = isList && songs && !more && /^[\d,.]+ tracks?$/i.test(sub ?? "") ? `${items.length.toLocaleString()} ${items.length === 1 ? "Track" : "Tracks"}` : undefined;
  const self = several ?? (at.h === "albums" && at.path.length === 1 ? albums.find((a) => a.i === at.path[0].i && a.t === at.path[0].t) : undefined) ?? (songs && numbered && !isPlaylist ? albums.find((a) => a.t === title && a.s === sub) : undefined);
  const full = useFull(self && at.h !== "search" && songs && page ? { t: song(items.find(playable)!.t).t, a: sub ?? "", al: title } : undefined);
  const whole = everything && !several && !joined ? under(page!.ref, everything) : at;
  const start = (act: "now" | "shuffle" | "next" | "queue") => {
    const put = (i: Item) => under(page!.ref, i);
    // A playlist that's still being read is shuffled once all of it is here.
    if (act === "shuffle" && songs && (own || isList) && !more) return shuffle(mine, put, title);
    if (!own || !songs) return play([act === "shuffle" && isList ? at : whole], act);
    if (act === "next" || act === "queue") return play(refs(), act);
    // All of them, however many. While dates are still being read, only the newest are in their order.
    return act === "shuffle" ? shuffle(mine, put, title) : play(able(reading ? mine.slice(0, 500) : mine, get().marks).map(put), "now", false, title);
  };
  const genres = useGenres(at.h === "genres" ? albums : none), last = at.path[at.path.length - 1]?.t;
  const within = useMemo(() => (at.h === "genres" && !songs && !items.some((i) => i.k) ? mixed(albums.filter((a) => genres.of.get(a.i)?.includes(last)), today()) : none), [albums, genres, last, songs, items]);
  // Of a streaming service, what has no cover of its own gets some from inside.
  const service = at.path.length > 1 ? serviceOf(route) : undefined, covers = !songs && (items.some((i) => i.k) || (!!service && items.length > 0));
  // Albums can be selected too: an artist's, and those of a genre.
  const albumsHere = covers && ((at.h === "artists" && at.path.length === 1) || /^albums$/i.test(at.path[at.path.length - 1]?.t ?? ""));
  // An album's songs and the albums of an artist without that many have a page of their own.
  const album = !!page && songs && numbered && !isPlaylist && !more && items.length <= 300 && items.every(playable), few = !!page && !!theirs && at.h === "artists" && covers && items.length <= 24;
  const pick = usePicks(JSON.stringify(route.ref), useMemo(() => (page && !asSongs && !asTop && !album && !few && (songs || albumsHere) ? shown.filter((i) => (songs ? playable(i) : i.h === "list")).map((i) => ({ k: i.i, at: under(page.ref, i) })) : []), [shown, page, songs, albumsHere, asSongs, asTop, album, few]), { one: songs ? "song" : "album", whole: songs && !own && !more ? whole : undefined });

  const here = useMemo(() => (page && few ? shown.filter((i) => i.h === "list").map((a) => ({ a, at: under(page.ref, a) })) : []), [page, few, shown]);
  const tabs: ["popular" | "albums" | "songs", string][] = [...(star.got !== null || look === "popular" ? [["popular", "Popular"] as ["popular", string]] : []), ["albums", "Albums"], ...(theirs ? [["songs", "Songs"] as ["songs", string]] : [])];
  const between = who && tabs.length > 1 && <Segments label="Show" value={tab} onChange={(v) => setLook(v)} options={tabs} />;
  const theirAlbums = useMemo(() => (theirs ? ((names) => albums.filter((a) => names.has(plain(a.s ?? ""))))(new Set([theirs, ...(theirs.same ?? [])].map((x) => plain(x.t)))) : none), [theirs, albums]);
  const header = (acts: ReactNode, facts?: ReactNode) => (
    <>
      <div className="hero">
        {(songs || (image && (!service || sub || page?.image))) && <Cover k={image} size={220} />}
        <div>
          <h1 title={title}>{title}</h1>
          {sub && (at.h === "albums" || numbered ? <AlbumArtists className="big" line={sub} album={title} most={30} /> : <p>{theirs ? told(theirs, every?.get(theirs.i)?.songs.length) : (counted ?? sub)}</p>)}
          {facts ?? (theirs && <Facts of={theirAlbums} />)}
          {several && <Copies a={several} />}
          {person && <Namesakes a={person} />}
          {acts}
        </div>
      </div>
    </>
  );
  if (asTop) return <Popular key={JSON.stringify(route.ref)} id={`popular ${JSON.stringify(route.ref)}`} a={who} top={star} of={theirAlbums} whole={everything ? whole : undefined} titles={who.al} header={header} between={between} />;
  if (asSongs) return <Songs a={theirs} header={header} between={between} />;
  const headed = (facts?: ReactNode) => (
    <>
      {header(<>
          {(everything || songs) && !lacks && (
            <p className="acts">
              <button className="btn main" disabled={own && (!mine.length || wait)} title={wait ? "Waiting for the dates from TIDAL" : undefined} onClick={() => start("now")}><Icon name="play" size={18} />{own && songs ? "Play in this order" : "Play"}</button>
              <button className="btn" onClick={() => start("shuffle")}>Shuffle</button>
              <button className="btn" onClick={() => start("next")}>Play next</button>
              <button className="btn" onClick={() => start("queue")}>Add to end of queue</button>
              {!own && <button className="btn" onClick={() => play([whole], "radio")}>Start radio</button>}
              {album && !self && sub && !isMine(at) && <AddButtons one="album" l={[{ t: title, s: sub }]} />}
              {full && <button className="btn" title={`You have ${full.less!.tracks.length} of its ${full.tracks.length} songs`} onClick={() => play(full.whole, "now", false, title)}>Play all {full.tracks.length} songs</button>}
              {who && <AboutButton a={who} />}
            </p>
          )}
          {wait && <p className="note">You can play in this order once hum knows when {top ? "the newest 500 songs" : "all the songs"} were added.</p>}
          {own && songs && mine.length > 500 && <p className="note">Roon takes these one at a time, so Play next and Add to end of queue take the first 500.</p>}
      </>, facts)}
      {between && items.length <= 8 && !own && <div className="tools sub">{between}</div>}
      {(items.length > 8 || own) && !album && (
        <div className="tools sub">
          {between}
          <Field id="filter" value={q} onChange={setQ} label={isPlaylist ? "Filter this playlist" : "Filter this page"} />
          <small className="count">{shown.length === items.length ? `${items.length.toLocaleString()} ${songs ? "tracks" : "items"}` : `${shown.length} of ${items.length}`}</small>
          {more && (error ? <small className="count">The rest couldn’t be read. <button className="link" onClick={load}>Try again</button></small> : <small className="count">Reading the other {(page.total - page.items.length).toLocaleString()} from Roon…</small>)}
          {reading && !more && <Reading far={far} failed={listed.failed} retry={listed.retry} />}
          {reading && !more && about?.some(Boolean) && <small className="count">Until then, the others go by when you saved them on TIDAL.</small>}
          <span className="grow" />
          {songs && <KeepPlaying />}
          <select aria-label="Sort by" title="Sort by" value={by} onChange={(e) => choose(e.target.value as Sort)}>
            {SORTS.songs.filter(([s]) => (s === "added" ? has : s === "released" ? !!released : songs || !["last", "most"].includes(s))).map(([v, t]) => <option key={v} value={v}>{v === "roon" ? (isPlaylist ? "Playlist order" : numbered ? "Album order" : t) : t}</option>)}
          </select>
          {by === "random" ? <IconButton icon="dice" label="Shuffle the order again" onClick={() => setSeed(seed + 1)} /> : <IconButton icon="up" label="Reverse the order" on={back} className={back ? "down" : ""} onClick={() => setBack(!back)} />}
        </div>
      )}
    </>
  );
  const id = JSON.stringify([route.ref, q, by, back]);
  if (album) return <AlbumPage key={id} id={id} page={page} full={full} header={headed} best={best} self={self} />;
  if (few) return <FewAlbums key={JSON.stringify(route.ref)} id={JSON.stringify(route.ref)} a={theirs} l={here} all={!own} of={theirAlbums} top={headed()} />;
  const head = headed();
  if (lacks && theirList) return <div className="rows discover theirlist">{header(null)}<TidalList id={theirList} title={title} n={lacks} /></div>;
  const empty = lacks && !error ? (
    <div className="empty"><p>{asks < ASKS.length ? `Roon says there ${lacks === 1 ? "is a song" : `are ${lacks.toLocaleString()} songs`} in here, but hasn’t given ${lacks === 1 ? "it" : "them"} yet. Asking again…` : `Roon says there ${lacks === 1 ? "is a song" : `are ${lacks.toLocaleString()} songs`} in here, but doesn’t give ${lacks === 1 ? "it" : "any of them"}.`}</p>{asks >= ASKS.length && <button className="btn" onClick={() => (setAsks(0), load())}>Try again</button>}</div>
  ) : error ? (
    <div className="empty"><p>{error}</p><button className="btn" onClick={load}>Try again</button></div>
  ) : (
    <div className="empty"><p>{!page ? "Opening…" : q ? "Nothing matches." : "There's nothing in here."}</p></div>
  );
  // Roon only says what's in a genre, so its albums are shown right away.
  if (within.length)
    return (
      <Rows key={id} id={id} n={within.length} min={tiles} gap={8} height={(w) => w + 46} top={<>{head}{shown.length > 0 && <p className="acts wrap finer ways">{shown.map((i) => <button key={i.i} className="btn small" title={i.s} onClick={() => openItem(under(page!.ref, i), i)}><span>{i.t}</span></button>)}</p>}</>}>
        {(n, w) => <Tile item={within[n]} at={{ h: "albums", path: [{ i: within[n].i, t: within[n].t, s: within[n].s }] }} w={w} />}
      </Rows>
    );
  const albumArtist = plain(sub ?? "");
  return covers ? (
    <Rows key={id} id={id} n={shown.length} min={tiles} gap={8} height={(w) => w + 46} skip={skip} top={head} empty={empty}>
      {(n, w) => pick(shown[n].i, service ? <Offered item={shown[n]} at={under(page!.ref, shown[n])} w={w} /> : <Tile item={shown[n]} at={under(page!.ref, shown[n])} w={w} />)}
    </Rows>
  ) : (
    <Rows key={id} id={id} n={shown.length} {...SONGS} sign={sign} skip={skip} height={() => (isPlaylist || !numbered ? 56 : 48)} top={head} empty={empty}>
      {(n) => {
        const i = shown[n], h = plays.get(heardKey(i, "songs"));
        if (!i.h || i.h === "header") return <h3 className="divider">{i.t}</h3>;
        // On an album, the artist is only worth a line when it isn't the album's.
        const line = numbered && plain(i.s ?? "") === albumArtist ? { ...i, s: undefined } : i;
        const meta = by === "most" && h ? `${h.n} play${h.n === 1 ? "" : "s"}` : by === "last" && h ? ago(h.last) : by === "added" && dates?.[i.i] ? ago(dates[i.i]) : by === "released" && released?.[i.i] ? String(Math.floor(released[i.i] / 10000)) : undefined;
        return pick(i.i,
          <Row item={line} at={under(page!.ref, i)} cover={!!i.k && !numbered} n={song(i.t).n ?? String(n + 1)} meta={meta} best={best?.[i.i]} by={numbered ? sub : undefined} home={numbered || (at.h === "albums" && at.path.length === 1)} al={numbered ? title : undefined} onPlay={songs && playable(i) ? () => playOn(mine, i, (x) => under(page!.ref, x), title) : undefined}
            extra={songs && mine.length > 1 ? [{ label: "Play from here", run: () => playFromHere(mine, i, (x) => under(page!.ref, x), title) }] : []} />,
        );
      }}
    </Rows>
  );
}

/** How far the dates of a playlist are, and what they're waiting for. TIDAL counts songs Roon leaves
 *  out, so there's no number to compare with Roon's. */
function Reading({ far, failed, retry }: { far?: Far; failed: string; retry: () => void }) {
  const hold = useHold(), n = far?.done ?? 0, part = Math.floor((100 * n) / Math.max(far?.total ?? 0, n, 1));
  const so = n ? `Dates of the newest ${n.toLocaleString()} songs are in, ${part}%.` : "No dates yet.";
  if (failed) return <small className="count" role="status">{so} {failed} hum tries again in a minute. <button className="link" onClick={retry}>Try now</button></small>;
  if (hold) return <small className="count" role="status">{so} TIDAL asked for a break, and hum goes on by itself in {span(hold)}.</small>;
  return <small className="count" role="status">Reading dates, newest first: {n.toLocaleString()} songs, {part}%</small>;
}

/** The best TIDAL has each song of an album in, by their place in it. */
function useBest(at: Ref, t: string, s: string | undefined, items: Item[], songs: boolean) {
  const on = use((x) => x.tidal?.on), checked = use((x) => x.tidal?.at), album = songs && at.h !== "playlists" && items.some((i) => song(i.t).n);
  const [got, setGot] = useState<{ of: Item[]; best: (string | null)[] }>();
  useEffect(() => {
    if (!on || !album) return;
    let stop = false;
    const l = items.filter(playable);
    call<(string | null)[]>("tidal_best", { t, s, items: l.map((i) => ({ ...i, t: song(i.t).t, s: i.s || s })) }).then(
      (r) => {
        const best: (string | null)[] = [];
        l.forEach((i, n) => (best[i.i] = r[n]));
        if (!stop) setGot({ of: items, best });
      },
      // It's an extra: without it, the rows are as they were.
      () => {},
    );
    return () => void (stop = true);
  }, [on, checked, items, t, s]);
  return got?.of === items ? got.best : undefined;
}

export function Search({ q }: { q: string }) {
  const [text, setText] = useState(q);
  const [got, setGot] = useState<Found>();
  const [error, setError] = useState("");
  // How many songs there's room for beside each other: only those can be selected.
  const [only, setOnly] = useState("all"), [fits, setFits] = useState(0);
  useEffect(() => setText(q), [q]);
  useEffect(() => {
    const want = text.trim();
    if (!want) return setGot(undefined);
    let stop = false;
    const t = setTimeout(() => {
      if (want !== q) swap({ at: "search", q: want });
      call<Found>("search", { q: want }).then((r) => !stop && (setGot(r), setError("")), (e) => !stop && setError(String(e)));
    }, 280);
    return () => (clearTimeout(t), void (stop = true));
  }, [text]);
  const tiles = useTiles(), root: Ref = { h: "search", input: got?.q, path: [] };
  const albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  const groups = useMemo(() => got?.groups.filter((g) => g.items.length).map((g) => ({ ...g, items: /^artists$/i.test(g.title) ? oneEach(g.items, artists) : once(g.items, albums) })) ?? [], [got, albums, artists]);
  const best = got?.best ? oneEach(once([got.best], albums), artists)[0] : undefined;
  const some = only !== "all" && groups.some((g) => g.title === only) ? groups.filter((g) => g.title === only) : groups;
  const pick = usePicks("search", useMemo(() => [
    ...(got?.best && only === "all" && playable(got.best) ? [{ k: "best", at: under(root, got.best), extra: true }] : []),
    ...some.flatMap((g) => (some.length > 1 ? g.items.slice(0, fits) : g.items).filter(playable).map((i) => ({ k: `${g.title}|${i.i}`, at: under({ ...root, path: [g.step] }, i) }))),
  ], [got, groups, only, fits]));
  return (
    <div className="rows">
      <Lined />
      <header className="tools">
        <h1>Search<Dot /></h1>
        <Field id="search" value={text} onChange={setText} label="Albums, artists, tracks, anything in Roon" autoFocus />
        <span className="grow" />
        {groups.length > 1 && <Segments label="Show" value={some.length === 1 ? only : "all"} onChange={setOnly} options={[["all", "All"], ...groups.map((g) => [g.title, g.title] as [string, string])]} />}
      </header>
      {error && <div className="empty"><p>{error}</p></div>}
      {!got && !error && <div className="empty"><p>{text.trim() ? "Searching…" : "Searches your library, and TIDAL or Qobuz if Roon is signed in to them."}</p></div>}
      {got && !groups.length && !error && <div className="empty"><p>Roon found nothing for “{got.q}”.</p></div>}
      {got?.best && only === "all" && (
        <section className="group"><h3>Best match</h3>{pick("best", <Row item={best!} at={under(root, best!)} cover />)}</section>
      )}
      {some.map((g) => {
        const tracks = g.items.some(playable), here = { ...root, path: [g.step] };
        const alone = some.length === 1, round = /artist|composer/i.test(g.title);
        return (
          <section key={g.title} className="group">
            <h3>{g.title}{g.total > (alone ? g.items.length : 4) && <button className="link" onClick={() => openItem(here, { i: g.step.i ?? 0, t: g.title, s: g.step.s, h: "list" })}>See all {g.total.toLocaleString()}</button>}</h3>
            {tracks && alone ? <Columns n={g.items.length}>{(n) => ((i) => pick(`${g.title}|${i.i}`, <Row item={i} at={under(here, i)} cover />))(g.items[n])}</Columns> : ((draw) => (alone ? <Grid id={`${g.title} ${got!.q}`} n={g.items.length}>{draw}</Grid> : <Strip n={g.items.length} min={tiles - 20} most={24} fits={tracks ? setFits : undefined}>{draw}</Strip>))(
              (n: number, w: number) => ((i) => (tracks ? pick(`${g.title}|${i.i}`, <SongTile item={i} at={under(here, i)} w={w} />) : <Tile key={i.i} item={i} at={under(here, i)} w={w} round={round} />))(g.items[n]),
            )}
          </section>
        );
      })}
    </div>
  );
}

export function History() {
  const history = use((s) => s.history), artists = use((s) => s.lists.artists?.items) ?? none, tiles = useTiles();
  const [q, setQ] = useVisit("q", "");
  const [look, setLook] = useVisit<"recent" | "songs" | "albums" | "artists">("look", "recent");
  const rows = useMemo(() => {
    const items = [...history].reverse().map((p) => ({ ...p, s: p.a, n: 0 }));
    if (look === "recent") return filter(items, q);
    const top = new Map<string, (typeof items)[0]>(), people = peopleIn(artists);
    for (const p of items) {
      const key = look === "songs" ? p.t + p.a : look === "albums" ? p.al : (people.who(p.a, p.al)?.i.toString() ?? p.a);
      const o = top.get(key) ?? { ...p, t: look === "songs" ? p.t : look === "albums" ? p.al : (people.who(p.a, p.al)?.t ?? p.a), s: look === "artists" ? "" : p.a, n: 0 };
      o.n++;
      top.set(key, o);
    }
    return filter([...top.values()].filter((o) => o.t).sort((a, b) => b.n - a.n), q);
  }, [history, look, q, artists]);
  // The history writes songs down as Roon says them. Only the last time it was played is this time.
  const line = use((s) => s.shown?.three_line), on = useMemo(() => (line && (look === "recent" || look === "songs") ? rows.findIndex((p) => p.t === line.line1 && p.a === (line.line2 ?? "") && (look === "songs" || p.al === (line.line3 ?? ""))) : -1), [rows, line, look]);
  const named = look === "recent" || look === "songs", keyOf = (p: (typeof rows)[0]) => (look === "recent" ? `${p.at}|${p.t}` : p.t + p.a);
  const pick = usePicks(`history|${look}`, useMemo(() => (named ? rows.map((p) => ({ k: keyOf(p), at: { h: "named", path: [{ t: p.t, s: p.a }] } })) : []), [rows, look]));
  const sign = useMemo(() => (look === "recent" ? (i: number) => day(rows[i].at) : (i: number) => played(rows[i].n)), [rows, look]);
  return (
    <Rows id={`history|${look}|${q}`} key={look} n={rows.length} {...(look === "albums" || look === "artists" ? { min: tiles, gap: 8, height: (w: number) => w + 66, skip: { sign: () => sign, unit: look } } : { ...SONGS, sign, height: () => 56 })}
      top={
        <header className="tools">
          <h1>History<Dot /></h1>
          <Segments label="Show" value={look} onChange={setLook} options={[["recent", "Recent"], ["songs", "Top songs"], ["albums", "Top albums"], ["artists", "Top artists"]]} />
          <span className="grow" />
          <Field id="filter" value={q} onChange={setQ} label="Filter history" />
          <IconButton icon="more" label="More" onClick={(e) => menuAt(e, [{ label: get().together?.peers.length ? `Clear history on ${get().together!.peers.length > 1 ? "all" : "both"} computers` : `Clear history on this ${PC}`, run: () => clearHistory().then(() => say("History cleared")) }])} />
        </header>
      }
      empty={<div className="empty"><p>{history.length ? "Nothing matches." : "What you play from now on shows up here, in every room, while hum is running."}</p></div>}>
      {(n, w) => {
        const p = rows[n], songs = look === "recent" || look === "songs", goto = () => (look === "artists" ? openArtist(p.a, p.al) : look === "albums" ? openAlbum({ ...p, t: "" }) : playSong(p));
        if (!songs)
          return (
            <div className={`tile ${look === "artists" ? "round" : ""}`} onContextMenu={(e) => menuAt(e, [{ label: "Open", run: () => void goto() }, ...(look === "albums" ? toArtists(albumBy(p.a), p.al) : [])].filter((x) => !!x))}>
              <button className="open" aria-label={`Open ${p.t}`} onClick={() => void goto()}><Cover k={p.k} size={w - 20} /><b title={p.t}>{p.t}</b>{p.s && <small title={p.s}>{p.s}</small>}<small>{p.n} play{p.n === 1 ? "" : "s"}</small></button>
            </div>
          );
        const now = n === on;
        return pick(keyOf(p),
          <div className={`row ${now ? "playing" : ""}`} onDoubleClick={goto} onContextMenu={(e) => menuAt(e, [...songMenu(p), { label: "Go to album", more: p.al, run: () => openAlbum(p) }, ...toArtists(performing(p), p.al)])}>
            <button className="lead" aria-label={`Play ${p.t}`} onClick={goto}><Cover k={p.k} size={40} /><Icon name="play" size={16} /></button>
            <span className="name"><Named on={now}><b title={p.t}>{p.t}</b></Named><small title={p.s}>{songs ? whoOf({ t: p.t, a: p.a, al: p.al, k: p.k }) : p.s}</small></span>
            {songs && <span className="from">{p.al && <button className="link" title={p.al} onClick={() => void openAlbum(p)}>{p.al}</button>}</span>}
            {songs && <Best t={p.t} a={p.a} al={p.al} />}
            <small className="meta">{look === "recent" ? `${ago(p.at)} · ${p.z}` : `${p.n} play${p.n === 1 ? "" : "s"}`}</small>
            {songs && <Append what={p.t} add={() => playSong(p, "queue")} />}
          </div>,
        );
      }}
    </Rows>
  );
}