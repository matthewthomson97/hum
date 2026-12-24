// Ways into the library that start from what's playing or what has been played.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { call } from "./api";
import { peopleIn } from "./artists";
import { useHurry } from "./background";
import { Cover } from "./bits";
import { againCuts, dealCuts, moreCuts, named, tracks, useCuts } from "./cuts";
import { begun, closest, credits, lastOn, mixed, today, together } from "./finding";
import { useGenres } from "./Genres";
import { Icon } from "./Icon";
import { plain } from "./logic";
import { go, play, use, useSetting } from "./store";
import { AlbumArtists, Append, menuFor, openItem, Tile } from "./things";
import type { Item, Near, Ref } from "./types";
import { AlbumGrid, albumRef, Grid, none, SongGrid } from "./ways";

/** Who and what is playing. With nothing on, what was played last. */
export function useWho(): { who: string; album: string; now: boolean } {
  const line = use((s) => s.zone?.now_playing?.three_line), last = use((s) => s.history[s.history.length - 1]), artists = use((s) => s.lists.artists?.items) ?? none;
  const n = line ?? (last && { line2: last.a, line3: last.al });
  return { who: credits(n?.line2 ?? "", peopleIn(artists).names)[0] ?? "", album: n?.line3 ?? "", now: !!line };
}

/** Around the artist that's playing, within the library: those played by the same people first,
 *  then the ones in the same genres. Without `look`, nothing is looked up online for it. */
export function useLike(albums: Item[], look: boolean): { who: string; now: boolean; l: Item[]; /** Why it goes by genre alone. */ error: string; again: () => void } {
  const { who, album, now } = useWho(), artists = use((s) => s.lists.artists?.items) ?? none, online = useSetting("newmusic", true) && look;
  const genres = useGenres(albums), [near, setNear] = useState<{ of: string; l: Near[]; error?: string }>({ of: "", l: [] }), [n, setN] = useState(0);
  const people = peopleIn(artists), known = people.names;
  useEffect(() => {
    let stop = false;
    if (who && online) call<Near[]>("near", { artist: who }).then((l) => !stop && setNear({ of: who, l }), (e) => !stop && setNear({ of: who, l: [], error: String(e) }));
    return () => void (stop = true);
  }, [who, online, n]);
  const l = useMemo(() => {
    if (!who) return none;
    // Not those of somebody else with the same name.
    const me = people.who(who, album), his = albums.filter((a) => credits(a.s ?? "", known).some((x) => plain(x) === plain(who) && people.who(x, a.t) === me));
    const here = his.find((a) => plain(a.t) === plain(album));
    const from = [...new Set((here ? [here] : his).flatMap((a) => genres.of.get(a.i) ?? []))];
    // One album from each artist, or a favourite would fill the row.
    const seen = new Set([plain(who)]), out: Item[] = [];
    for (const { a } of closest(mixed(albums, today()), from, genres.of, genres.n, near.of === who ? near.l : [], known)) {
      const by = credits(a.s ?? "", known).map(plain);
      if (by.some((x) => seen.has(x))) continue;
      by.forEach((x) => seen.add(x));
      if (out.push(a) === 40) break;
    }
    return out;
  }, [who, album, albums, genres, near, known]);
  return { who, now, l, error: (online && near.of === who && near.error) || "", again: () => setN(n + 1) };
}

export function MoreLikeThis({ albums }: { albums: Item[] }) {
  const { who, now, l, error, again } = useLike(albums, true);
  if (!who) return <p className="note">Play something, and albums like it show up here.</p>;
  return (
    <>
      <p className="acts wrap offline because"><span>{now ? `Because ${who} is playing.` : `Because you played ${who} last.`}</span>{l.length > 1 && <><button className="btn small main" onClick={() => play(l.slice(0, 12).map(albumRef))}>Play these</button><button className="btn small" onClick={() => play(l.slice(0, 12).map(albumRef), "queue")}>Add to end of queue</button></>}</p>
      {error && <p className="acts wrap offline"><span>Couldn’t look up who’s played by the same people, so this goes by genre only.</span><button className="btn" onClick={again}>Try again</button></p>}
      {l.length ? <AlbumGrid id="like" l={l} fill={l.length} /> : <p className="acts wrap offline"><span>Nothing else in your library is close to this.</span><button className="btn" onClick={() => go({ at: "discover", way: "artists" })}>Look for new artists</button><button className="btn" onClick={() => go({ at: "discover", way: "unplayed" })}>Albums you haven’t played</button></p>}
    </>
  );
}

/** Songs never played, from the artists played most: big covers, and more of them further down. */
export function DeepCuts() {
  const { songs, busy } = useCuts(), refs = songs.slice(0, 60).map((x) => x.at);
  useHurry("cuts");
  useEffect(() => void dealCuts(), []);
  return (
    <>
      <p className="acts wrap offline">
        <button className="btn main" disabled={!refs.length} onClick={() => play(refs)}>Play these</button>
        <button className="btn" disabled={!refs.length} onClick={againCuts}>Deal again</button>
        <span role="status">{songs.length ? "" : busy ? "Looking through albums by the artists you play most…" : "You’ve heard it all. Play some more, and this fills up again."}</span>
      </p>
      {songs.length > 0 && <SongGrid id="cuts" l={songs} fill={40} more={moreCuts} />}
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
      <section className="now-pick" onContextMenu={(e) => menuFor(e, albumRef(a), a)}>
        <Cover k={a.k} size={60} className="blurred" />
        <div className="front-of"><button aria-label={`Open ${a.t}`} title="Open the album" onClick={() => openItem(albumRef(a), a)}><Cover k={a.k} size={260} /></button></div>
        <div className="what">
          <p className="forwhen">You stopped here {lastOn(first.at)}</p>
          <h2 title={a.t}>{a.t}</h2>
          {a.s && <AlbumArtists className="big" line={a.s} album={a.t} />}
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
