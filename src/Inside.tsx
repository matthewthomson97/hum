// Ways into the library that start from what's playing or what has been played.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { call } from "./api";
import { peopleIn } from "./artists";
import { Cover } from "./bits";
import { nowEras, readDiary } from "./diary";
import { alike, begun, credits, lastOn, mixed, taste, today, together } from "./finding";
import { isNow } from "./eras";
import { useGenres } from "./Genres";
import { Icon } from "./Icon";
import { plain, song } from "./logic";
import { openArtist, play, use, useSetting } from "./store";
import { Append, openItem, playable, Row, Tile, under } from "./things";
import { usePicks } from "./select";
import type { Item, Near, Page, Ref } from "./types";
import { AlbumGrid, albumRef, Grid, none } from "./ways";

/** An album's songs, read from Roon in the background. */
async function tracks(a: Item): Promise<{ item: Item; at: Ref }[]> {
  const p = await call<Page>("peek", { ref: albumRef(a) });
  return p.items.filter((i) => playable(i) && !/^play album$/i.test(i.t)).map((item) => ({ item, at: under(p.ref, item) }));
}
const named = (t: string) => plain(song(t).t);

/** Around the artist that's playing, within the library: those played by the same people first,
 *  then the ones in the same genres. Without `look`, nothing is looked up online for it. */
export function useLike(albums: Item[], look: boolean): { who: string; now: boolean; l: Item[] } {
  const line = use((s) => s.zone?.now_playing?.three_line), last = use((s) => s.history[s.history.length - 1]);
  // With nothing on, it goes by what was played last.
  const n = line ?? (last && { line2: last.a, line3: last.al }), artists = use((s) => s.lists.artists?.items) ?? none, online = useSetting("newmusic", true) && look;
  const genres = useGenres(albums), [near, setNear] = useState<{ of: string; l: Near[] }>({ of: "", l: [] });
  const people = peopleIn(artists), known = people.names, who = credits(n?.line2 ?? "", known)[0] ?? "";
  useEffect(() => {
    let stop = false;
    if (who && online) call<Near[]>("near", { artist: who }).then((l) => !stop && setNear({ of: who, l }), () => {});
    return () => void (stop = true);
  }, [who, online]);
  const album = n?.line3 ?? "";
  const l = useMemo(() => {
    if (!who) return none;
    // Not those of somebody else with the same name.
    const me = people.who(who, album), his = albums.filter((a) => credits(a.s ?? "", known).some((x) => plain(x) === plain(who) && people.who(x, a.t) === me));
    const here = his.find((a) => plain(a.t) === plain(album));
    const from = (here ? [here] : his).flatMap((a) => genres.of.get(a.i) ?? []), same = alike([...new Set(from)], genres.of, genres.n), top = Math.max(1e-9, ...same.values());
    const by = new Map((near.of === who ? near.l : []).map((x) => [plain(x.name), x.score]));
    const score = (a: Item) => (same.get(a.i) ?? 0) / top + 2 * Math.max(0, ...credits(a.s ?? "", known).map((x) => by.get(plain(x)) ?? 0));
    // One album from each artist, or a favourite would fill the row.
    const seen = new Set([plain(who)]), out: Item[] = [];
    for (const { a } of mixed(albums, today()).map((a) => ({ a, w: score(a) })).filter((x) => x.w > 0.2).sort((x, y) => y.w - x.w)) {
      const by = credits(a.s ?? "", known).map(plain);
      if (by.some((x) => seen.has(x))) continue;
      by.forEach((x) => seen.add(x));
      if (out.push(a) === 12) break;
    }
    return out;
  }, [who, album, albums, genres, near, known]);
  return { who, now: !!line, l };
}

export function MoreLikeThis({ albums }: { albums: Item[] }) {
  const { who, now, l } = useLike(albums, true);
  if (!who) return <p className="note">Play something, and albums like it show up here.</p>;
  return (
    <>
      <p className="note">{now ? `Because ${who} is playing.` : `Because you played ${who} last.`}</p>
      {l.length ? <AlbumGrid id="like" l={l} /> : <p className="note">Nothing else in your library is close to this.</p>}
      {l.length > 1 && <p className="acts"><button className="btn main" onClick={() => play(l.map(albumRef))}>Play these</button><button className="btn" onClick={() => play(l.map(albumRef), "queue")}>Add to end of queue</button></p>}
    </>
  );
}

type Song = { item: Item; at: Ref };
/** Songs never played, from the artists played most: a few albums of each are looked through. */
export function DeepCuts({ albums }: { albums: Item[] }) {
  const history = use((s) => s.history), artists = use((s) => s.lists.artists?.items) ?? none, [deal, again] = useState(0);
  const [l, setL] = useState<Song[]>([]), [busy, setBusy] = useState(true);
  useEffect(() => {
    let stop = false;
    (async () => {
      setBusy(true);
      setL([]);
      const people = peopleIn(artists), known = people.names, played = new Set(history.flatMap((p) => credits(p.a, known).map((c) => people.who(c, p.al)))), heard = new Set(history.map((p) => `${plain(p.t)}\u0001${plain(p.al)}`)), out: Song[] = [];
      await readDiary();
      const now = nowEras().filter((e) => isNow(e, new Date())).map((e) => e.songs), listed = new Set(now.flat().map((x) => `${named(x.t)}\u0001${plain(x.s ?? "")}`));
      // Of two people with one name, the one that's played.
      const mine = (c: string, al: string) => played.has(people.who(c, al)) || !played.has(people.who(c));
      const top = [...taste(history, now, artists, Date.now() / 1000).values()].sort((a, b) => b.w - a.w).slice(0, 40);
      for (const t of mixed(top.map((x, i) => ({ i, t: x.name })), today() + deal)) {
        if (stop || out.length >= 10) break;
        const a = mixed(albums.filter((x) => credits(x.s ?? "", known).some((c) => plain(c) === plain(t.t) && mine(c, x.t))), today() + deal)[0];
        if (!a) continue;
        const songs = (await tracks(a).catch(() => [])).filter((x) => !heard.has(`${named(x.item.t)}\u0001${plain(a.t)}`) && !listed.has(`${named(x.item.t)}\u0001${plain(x.item.s ?? a.s ?? "")}`));
        const picks = mixed(songs.map((x, i) => ({ ...x.item, i, x })), today() + deal).slice(0, 2);
        out.push(...picks.map(({ x }) => ({ at: x.at, item: { ...x.item, k: x.item.k ?? a.k, s: x.item.s ?? a.s } })));
        if (!stop) setL([...out]);
      }
      if (!stop) setBusy(false);
    })();
    return () => void (stop = true);
    // Not again for each song that's played.
  }, [albums, deal, history.length > 0]);
  const pick = usePicks("cuts", useMemo(() => l.map((x) => ({ k: `${x.item.t}|${x.item.s}`, at: x.at })), [l]));
  return (
    <>
      <div className="cuts">{l.map((x) => pick(`${x.item.t}|${x.item.s}`, <Row key={`${x.item.t}|${x.item.s}`} item={x.item} at={x.at} cover />))}</div>
      {!l.length && <p className="note">{busy ? "Looking through albums by the artists you play most…" : "You’ve heard it all. Play some more, and this fills up again."}</p>}
      {l.length > 0 && <p className="acts"><button className="btn main" disabled={busy} onClick={() => play(l.map((x) => x.at))}>Play these</button><button className="btn" disabled={busy} onClick={() => again(deal + 1)}>Deal again</button></p>}
    </>
  );
}

type Half = { album: Item; left: Ref[]; all: number; at: number };
/** What was found the last time, to show while looking again. */
let halves: Half[] = [];

/** Albums that were left partway, to carry on with from the first song not heard. */
export function Unfinished({ albums }: { albums: Item[] }) {
  const history = use((s) => s.history), playing = use((s) => s.zone?.now_playing?.three_line.line3);
  const [l, setL] = useState(halves), [busy, setBusy] = useState(true);
  useEffect(() => {
    let stop = false;
    (async () => {
      const out: Half[] = [], some = halves.length > 0;
      for (const b of begun(albums, history).slice(0, 60)) {
        if (stop || out.length >= 24) break;
        const all = await tracks(b.album).catch(() => []), left = all.filter((x) => !b.heard.has(named(x.item.t)));
        if (!left.length || left.length === all.length) continue;
        out.push({ album: b.album, left: left.map((x) => x.at), all: all.length, at: b.at });
        if (!stop && !some) setL([...out]);
      }
      if (!stop) (setL((halves = out)), setBusy(false));
    })();
    return () => void (stop = true);
  }, [albums, history.length > 0]);
  const [first, ...rest] = l.filter((x) => plain(x.album.t) !== plain(playing ?? ""));
  if (!first) return <p className="note">{busy ? "Looking at the albums you started…" : "No albums left partway."}</p>;
  const a = first.album, n = first.left.length;
  return (
    <>
      <section className="now-pick">
        <Cover k={a.k} size={60} className="blurred" />
        <div className="front-of"><button aria-label={`Open ${a.t}`} title="Open the album" onClick={() => openItem(albumRef(a), a)}><Cover k={a.k} size={260} /></button></div>
        <div className="what">
          <p className="forwhen">You stopped here {lastOn(first.at)}</p>
          <h2 title={a.t}>{a.t}</h2>
          {a.s && <button className="link big" onClick={() => openArtist(a.s!, a.t)}>{a.s}</button>}
          <Heard x={first} />
          <p className="acts wrap"><button className="btn main" onClick={() => play(first.left)}><Icon name="play" size={18} />Carry on, {n} {n === 1 ? "song" : "songs"} left</button><Append what={`the rest of ${a.t}`} add={() => play(first.left, "queue")} /></p>
        </div>
      </section>
      {rest.length > 0 && <Grid id="half" n={rest.length} extra={70}>{(i, w) => <><Tile item={rest[i].album} at={albumRef(rest[i].album)} w={w} /><Heard x={rest[i]} /><button className="btn small carry" title="Play the songs you haven’t heard" aria-label={`Carry on with ${rest[i].album.t}`} onClick={() => play(rest[i].left)}>Carry on</button></>}</Grid>}
    </>
  );
}
const Heard = ({ x }: { x: Half }) => <p className="heard"><i style={{ "--far": `${(1 - x.left.length / x.all) * 100}%` } as CSSProperties} /><small>{x.all - x.left.length} of {x.all} songs heard</small></p>;

/** From one artist to the next through the albums they share. */
export function Together({ albums }: { albums: Item[] }) {
  const artists = use((s) => s.lists.artists?.items) ?? none, web = useMemo(() => together(albums, artists), [albums, artists]);
  const [at, setAt] = useState("");
  const here = web.get(plain(at)), most = useMemo(() => [...web.values()].sort((a, b) => b.with.size - a.with.size).slice(0, 14), [web]);
  const l = here ? [...new Set([...here.with.values()].flat())] : [];
  const chips = here ? [...here.with].sort((a, b) => (web.get(plain(b[0]))?.with.size ?? 0) - (web.get(plain(a[0]))?.with.size ?? 0)).slice(0, 14).map(([name]) => ({ name, n: web.get(plain(name))?.with.size ?? 0 })) : most.map((o) => ({ name: o.name, n: o.with.size }));
  return (
    <>
      <p className="acts wrap finer">
        <span>{here ? `${here.name}, with` : "Start with"}</span>
        {chips.map((c) => <button key={c.name} className="btn small" title={`${c.n} to go on to`} onClick={() => setAt(c.name)}><span>{c.name}</span><small>{c.n}</small></button>)}
        {here && <button className="btn small" onClick={() => setAt("")}>Start over</button>}
      </p>
      {l.length > 0 && <AlbumGrid key={at} id="together" l={l} />}
    </>
  );
}

/** Whether there's an album shared by two artists at all. */
export const useShared = (albums: Item[]) => {
  const artists = use((s) => s.lists.artists?.items) ?? none;
  return useMemo(() => together(albums, artists).size > 2, [albums, artists]);
};
