// What was played: how much, what, when and where. All from Hum's own history on this PC.
import { useMemo, useState } from "react";
import { Cover, Dot, Segments } from "./bits";
import { hoursText, playedAlbums, stats, type Bar, type Span, type Top } from "./finding";
import { openAlbum } from "./record";
import { go, openArtist, use } from "./store";
import type { Item } from "./types";

const none: Item[] = [];
let lastSpan: Span = "month", lastTop: "artists" | "tops" | "tunes" = "artists";
const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;

export function Stats() {
  const history = use((s) => s.history), albums = use((s) => s.lists.albums?.items) ?? none, artists = use((s) => s.lists.artists?.items) ?? none;
  const [span, setSpan] = useState(lastSpan), [top, setTop] = useState(lastTop);
  const s = useMemo(() => stats(history, albums, span, undefined, artists), [history, albums, span, artists]);
  const played = useMemo(() => playedAlbums(albums, history).size, [albums, history]);
  const open = (t: Top) => (top === "artists" ? openArtist(t.t, t.play.al) : openAlbum({ ...t.play, t: "" }));
  const list = s[top], most = list[0]?.n ?? 1;
  return (
    <div className="rows stats">
      <header className="tools">
        <h1>Stats<Dot /></h1><span className="grow" />
        <Segments label="Time" value={span} onChange={(v) => setSpan((lastSpan = v))} options={[["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All time"]]} />
      </header>
      {!s.songs ? <div className="empty"><p>{history.length ? "Nothing played in this time." : "What you play from now on is counted here, in every room, while hum is running."}</p></div> : (
        <>
          <dl className="figures">
            <div><dt>listened</dt><dd>{hoursText(s.seconds)}</dd></div>
            <div><dt>{s.songs === 1 ? "song" : "songs"}</dt><dd>{s.songs.toLocaleString()}</dd></div>
            <div><dt>different albums</dt><dd>{s.albums.toLocaleString()}</dd></div>
            <div><dt>albums for the first time</dt><dd>{s.first.toLocaleString()}</dd></div>
          </dl>
          {s.untimed > 0 && <p className="note">Listening time leaves out {plural(s.untimed, "song")} played before hum kept the time.</p>}
        </>
      )}
      {albums.length > 0 && (
        <section className="card">
          <header><h2>You’ve played {played.toLocaleString()} of your {albums.length.toLocaleString()} albums</h2>{played < albums.length && <button className="link" onClick={() => go({ at: "dig" })}>Dig into the other {(albums.length - played).toLocaleString()}</button>}</header>
          <div className="meter"><i style={{ width: `${(played / albums.length) * 100}%` }} /></div>
        </section>
      )}
      {s.songs > 0 && (
        <div className="cards">
          <section className="card">
            <header><h2>Most played</h2><Segments label="Most played" value={top} onChange={(v) => setTop((lastTop = v))} options={[["artists", "Artists"], ["tops", "Albums"], ["tunes", "Songs"]]} /></header>
            <ol className="top">
              {list.map((t) => (
                <li key={`${t.t}|${t.s}|${t.play.al}`}><button onClick={() => open(t)} title={`${t.t}: ${plural(t.n, "play")}`}>
                  <Cover k={t.k} size={40} />
                  <span><b>{t.t}</b>{t.s && <small>{t.s}</small>}<i style={{ width: `${(t.n / most) * 100}%` }} /></span>
                  <em>{t.n.toLocaleString()}</em>
                </button></li>
              ))}
            </ol>
          </section>
          <Chart title="Time of day" note="Songs started in each hour" bars={s.hours} />
          <Chart title={`Songs each ${s.over.by}`} note={s.rooms.slice(0, 3).map(([z, n]) => `${z} ${n.toLocaleString()}`).join(", ")} bars={s.over.bars} />
        </div>
      )}
    </div>
  );
}

function Chart({ title, note, bars }: { title: string; note: string; bars: Bar[] }) {
  const [at, setAt] = useState<number | null>(null), most = Math.max(1, ...bars.map((b) => b.v));
  return (
    <section className="card chart">
      <header><h2>{title}</h2></header>
      <small aria-live="polite">{at == null ? note : `${bars[at].name}: ${plural(bars[at].v, "song")}`}</small>
      <div className="bars" onPointerLeave={() => setAt(null)}>
        {bars.map((b, i) => <span key={b.name} role="img" aria-label={`${b.name}: ${plural(b.v, "song")}`} className={at === i ? "at" : ""} onPointerEnter={() => setAt(i)}><i style={{ height: `${(b.v / most) * 100}%` }} /><small>{b.label}</small></span>)}
      </div>
    </section>
  );
}
