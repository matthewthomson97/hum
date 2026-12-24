// The songs of an artist, on their page beside their albums: every one in the library they're on,
// also as a guest on somebody else's album, and from albums that aren't there as a whole.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { peopleIn, songsBy } from "./artists";
import { Field, IconButton, Rows, SONGS } from "./bits";
import { signs, skips } from "./groups";
import { Icon } from "./Icon";
import { meta, rootOf } from "./Library";
import { filter, heard, song, sort, SORTS, type Sort } from "./logic";
import { albumOf } from "./record";
import { usePicks } from "./select";
import { MOST, need, play, refresh, save, shuffle, use, useSetting } from "./store";
import { KeepPlaying, playFromHere, playOn, Row, under } from "./things";
import type { Act, Item } from "./types";
import { oncePerAlbum } from "./versions";

const none: Item[] = [];
const root = rootOf("tracks");

export function Songs({ a, header, between }: { a: Item; /** The top of the page, around the buttons. */ header: (acts: ReactNode) => ReactNode; /** The switch back to the albums. */ between: ReactNode }) {
  const list = use((s) => s.lists.tracks), busy = use((s) => s.indexing.tracks), error = use((s) => s.listError.tracks), history = use((s) => s.history);
  const albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  useEffect(() => need("tracks"), []);
  const [q, setQ] = useState(""), [wide, setWide] = useState(false), [seed, setSeed] = useState(1);
  const { songs, also } = useMemo(() => songsBy(a, oncePerAlbum(list?.items ?? none, albums), peopleIn(artists), (i) => albumOf({ t: song(i.t).t, a: i.s ?? "", k: i.k })), [a, list, albums, artists]);
  const all = useMemo(() => (wide ? [...songs, ...also] : songs), [songs, also, wide]);

  // The same dates as in Tracks. One order for every artist, as it's a matter of taste.
  const want = useSetting<Sort>("sort.theirs", "roon"), back = useSetting("back.theirs", false), when = list?.added ?? list?.seen, dates = list?.released?.some(Boolean) ? list.released : undefined;
  const by = (want === "added" && !when) || (want === "released" && !dates) ? "roon" : want;
  const plays = useMemo(() => heard(history, "tracks"), [history]);
  const how = useMemo(() => ({ kind: "tracks" as const, seen: when, released: dates, heard: plays }), [when, dates, plays]);
  const shown = useMemo(() => sort(filter(all, q), by, back, { ...how, dated: !!list?.added, seed }), [all, q, by, back, how, seed]);
  const sign = useMemo(() => signs(shown, by, how), [shown, by, how]), skip = useMemo(() => ({ sign: () => skips(shown, by, how), unit: "songs" }), [shown, by, how]);
  const id = `theirs|${a.i}|${a.t}`, pick = usePicks(id, useMemo(() => shown.map((i) => ({ k: i.i, at: under(root, i) })), [shown]));

  const put = (i: Item) => under(root, i);
  // Played, they all follow, however many. Roon takes no more than so many in its queue at once.
  const start = (act: Act) => void (act === "shuffle" ? shuffle(shown, put, a.t) : act === "now" ? play(shown.map(put), act, false, a.t) : play(shown.slice(0, MOST).map(put), act));
  const off = !shown.length, reading = !list?.items.length && !error;
  return (
    <Rows key={`${id}|${q}|${by}|${back}|${wide}`} id={`${id}|${q}|${by}|${back}|${wide}`} n={shown.length} {...SONGS} sign={sign} skip={skip} height={() => 56}
      top={
        <>
          {header(
            <>
              <p className="acts">
                <button className="btn main" disabled={off} onClick={() => start("now")}><Icon name="play" size={18} />Play</button>
                <button className="btn" disabled={off} onClick={() => start("shuffle")}>Shuffle</button>
                <button className="btn" disabled={off} onClick={() => start("next")}>Play next</button>
                <button className="btn" disabled={off} onClick={() => start("queue")}>Add to end of queue</button>
              </p>
              {shown.length > MOST && <p className="note">Roon takes these one at a time, so Play next and Add to end of queue take the first {MOST}.</p>}
            </>,
          )}
          <div className="tools sub theirs">
            {between}
            <Field id="filter" value={q} onChange={setQ} label="Filter these songs" />
            {!reading && <small className="count">{shown.length === all.length ? `${all.length.toLocaleString()} ${all.length === 1 ? "song" : "songs"}` : `${shown.length} of ${all.length}`}</small>}
            {also.length > 0 && <button className={`btn ${wide ? "on" : ""}`} aria-pressed={wide} title={`Songs by others with ${a.t} in Roon's credits. It doesn't say as what: writers and producers are in there too.`} onClick={() => setWide(!wide)}><span><span className="roomy">In the credits of </span>{also.length.toLocaleString()} more</span></button>}
            <span className="grow" />
            <KeepPlaying />
            <select aria-label="Sort by" title="Sort by" value={by} onChange={(e) => save("sort.theirs", e.target.value)}>
              {SORTS.tracks.filter(([v]) => (v !== "added" || when) && (v !== "released" || dates)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
            {by === "random" ? <IconButton icon="dice" label="Shuffle the order again" onClick={() => setSeed(seed + 1)} /> : <IconButton icon="up" label="Reverse the order" on={back} className={back ? "down" : ""} onClick={() => save("back.theirs", !back)} />}
          </div>
        </>
      }
      empty={
        <div className="empty">
          <p>{reading ? `Reading your songs from Roon${busy ? `: ${busy.done.toLocaleString()} of ${busy.total.toLocaleString()}` : ""}…` : !list?.items.length ? error : q ? "Nothing matches." : `None of the songs in your library are by ${a.t}.`}</p>
          {!list?.items.length && error && <button className="btn" onClick={() => refresh("tracks")}>Try again</button>}
        </div>
      }>
      {(n) => pick(shown[n].i, <Row item={shown[n]} at={under(root, shown[n])} cover onPlay={() => playOn(shown, shown[n], put, a.t)} extra={shown.length > 1 ? [{ label: "Play from here", run: () => playFromHere(shown, shown[n], put, a.t) }] : []} meta={meta(shown[n], "tracks", by, when, dates, plays)} best={list?.best?.[shown[n].i]} />)}
    </Rows>
  );
}
