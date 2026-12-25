// What was played: how much, what, when and where, and all of it can be narrowed down further by
// clicking on it. All from hum's own history on this PC.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from "react";
import { call } from "./api";
import { Columns, Cover, Dot, menuAt, Rows, Segments, useSize } from "./bits";
import { finder, playedAlbums } from "./finding";
import { Lined } from "./Lined";
import { day } from "./groups";
import { Icon } from "./Icon";
import { ago, plain } from "./logic";
import { Recap } from "./Recap";
import { openAlbum } from "./record";
import { REPLAY, replay } from "./replay";
import { Speaker, useRooms } from "./Speaker";
import { lookFor, outName } from "./speakers";
import { back, get, go, openArtist, play, use, type MenuItem } from "./store";
import { albumsIn, always, amounts, artistCut, artistKey, artistsIn, byMonth, byTime, calendar, dayName, clock, coversIn, finished, hoursText, minutesOf, moments, mostly, over, shares, songsIn, sums, waiting, within, type Bar, type Cell, type Cut, type Share, type Span, type Sums, type Told, type Top, type What } from "./tally";
import { albumBy, Append, Artists, performing, playSong, songMenu, toArtists } from "./things";
import { toneOf, useFaces, useNarrowed, useTold } from "./told";
import type { Play } from "./types";
import { albumRef, Albums, useScroll } from "./ways";

let lastSpan: Span = "month";
const SPANS: [Span, string][] = [["week", "Week"], ["month", "Month"], ["year", "Year"], ["all", "All time"]];
export const IN: Record<Span, string> = { week: "this week", month: "this month", year: "this year", all: "so far" };
export const plural = (n: number, w: string) => `${n.toLocaleString()} ${w}${n === 1 ? "" : "s"}`;
const percent = (part: number) => (part > 0 && part < 0.01 ? "under 1%" : `${Math.round(part * 100)}%`);
const NO_CUTS: Cut[] = [];
type Lib = ReturnType<typeof useTold>["lib"];

const toCuts = (cuts: Cut[], list?: What) => {
  const to = { at: "stats" as const, ...(cuts.length ? { cuts } : {}), ...(list ? { list } : {}) }, { routes } = get();
  // One step up is often where someone came from.
  if (JSON.stringify(routes[routes.length - 2]) === JSON.stringify(to)) back();
  else go(to);
};

export function Stats({ cuts = NO_CUTS, list }: { cuts?: Cut[]; list?: What }) {
  const [span, setSpan] = useState(lastSpan), [recap, setRecap] = useState(false), told = useTold(), { all, tones, lib, called } = told;
  const now = useNarrowed(all, tones, span, cuts, lib.people), { l, before, since } = now, s = useMemo(() => sums(l, before), [l, before]);
  const skips = useSkips(all, cuts, now.a, now.b, lib.people), scroll = useScroll(`stats|${JSON.stringify(cuts)}`);
  const more = (...c: Cut[]) => toCuts([...cuts, ...c]), see = (w: What) => toCuts(cuts, w);
  const timed = cuts.some((c) => c.by === "time"), here = cuts[cuts.length - 1];
  const head = (
    <header className="tools">
      {!here && !list ? <h1>Stats<Dot /></h1> : <Crumbs cuts={cuts} list={list} called={called} />}
      <span className="grow" />
      {!timed && <Segments label="Time" value={span} onChange={(v) => setSpan((lastSpan = v))} options={SPANS} />}
    </header>
  );
  if (list) return <Behind list={list} s={s} l={l} skips={skips} head={head} id={JSON.stringify([cuts, list, span])} more={more} />;
  const has = (by: Cut["by"]) => cuts.some((c) => c.by === by), song = has("song"), when = timed ? "" : ` ${IN[span]}`;
  const empty = <div className="empty"><p>{!all.length ? "What you play from now on is counted here, in every room, while hum is running." : here ? `Nothing here${when}.` : "Nothing played in this time."}</p>{all.length > 0 && <p className="note">hum has counted since {dayName(since)}.</p>}</div>;
  return (
    <div className="rows stats" ref={scroll}>
      {head}
      <Lined />
      {here && <Hero cut={here} cuts={cuts} s={s} l={l} called={called} lib={told.lib} />}
      {!s.songs ? empty : (
        <>
          {!here && <Lead s={s} l={l} span={span} more={more} onRecap={s.songs >= 10 ? () => setRecap(true) : undefined} />}
          <Figures s={s} l={l} since={before[0] ?? l[0]} skips={skips} drilled={!!here} dated={!timed} song={song} album={has("album")} see={see} />
          {(s.untimed > 0 || now.a < since) && <p className="note">{now.a < since && !here ? `hum has counted since ${dayName(since)}. ` : ""}{s.untimed > 0 && `Listening time leaves out ${plural(s.untimed, "song")} played before hum kept the time.`}</p>}
          {!song && (
            <div className="cards tops">
              {(!has("artist") || s.artists.length > 1) && !has("album") && <TopCard title={has("artist") ? "Together with" : "Top artists"} what="artists" l={has("artist") ? s.artists.filter((t) => !cuts.some((c) => c.by === "artist" && artistKey(c, lib.people) === t.key)) : s.artists} faces see={see} more={more} />}
              <TopCard title="Top songs" what="songs" l={s.tunes} see={see} more={more} />
              {!has("album") && <TopCard title="Top albums" what="albums" l={s.albums} see={see} more={more} />}
            </div>
          )}
          <div className="cards">
            {!has("album") && !song && <GenreCard l={l} told={told} cut={cuts.find((c) => c.by === "genre" || c.by === "kind")} more={more} />}
            <Hours hours={s.hours} narrowed={has("hours")} more={more} />
            <Days l={l} a={now.a} b={now.b} since={since} more={more} />
          </div>
          <div className="cards">
            {!timed && !song && (span === "year" || span === "all") && <Months l={l} tones={tones} called={called} more={more} />}
            {!song && <Moments l={l} before={before} now={now.now} more={more} />}
            <div className="column"><Rooms l={l} more={more} /><Sound l={l} more={more} /></div>
            {!song && <Ends l={l} skips={skips} see={see} more={more} />}
            {!here && <Collected all={all} lib={lib} />}
          </div>
          {here && !has("song") && <Unplayed cut={here} told={told} />}
          {here && <Log l={l} more={more} song={song} />}
        </>
      )}
      {!here && lib.albums.length > 0 && <Dug all={all} albums={lib.albums} />}
      {recap && <Recap span={span} told={told} now={now} s={s} onClose={() => setRecap(false)} />}
    </div>
  );
}

/** What was passed over, in the same cut. Only read when Stats is open. */
function useSkips(all: Told[], cuts: Cut[], a: number, b: number, people: Lib["people"]): Play[] {
  const [l, set] = useState<Play[]>([]);
  useEffect(() => {
    let stop = false;
    call<Play[]>("skips").then((r) => !stop && set(r), () => {});
    return () => void (stop = true);
  }, [all]);
  return useMemo(() => {
    const ok = (p: Play) => cuts.every((c) => (c.by === "artist" ? p.a.split(/, | \/ /).some((x) => artistKey({ name: x, al: p.al }, people) === artistKey(c, people)) : c.by === "song" ? plain(p.t) === plain(c.name) && plain(p.a) === plain(c.a) : c.by === "album" ? plain(p.al) === plain(c.name) : c.by === "room" ? p.z === c.name : c.by === "time" ? true : c.by === "hours" ? ((h) => h >= c.from && h < c.to)(new Date(p.at * 1000).getHours()) : false));
    return l.filter((p) => p.at >= a && p.at < b && ok(p));
  }, [l, cuts, a, b, people]);
}
const skipped = (l: Play[]): Top[] => songsIn(l.map((p) => ({ p, who: [p.a], keys: [plain(p.a)], al: "", tune: `${plain(p.t)}\u0001${plain(p.a)}`, genres: [], kinds: [], sound: "" })));

// ---- Getting in and out ----

const nameOf = (c: Cut, called: (n: string) => string) => (c.by === "kind" ? called(c.name) : c.by === "room" ? roomCalled(c.name) : c.name);
const roomCalled = (name: string) => outName({ output_id: "", display_name: name }, {});
const BEHIND: Record<What, string> = { plays: "Songs played", time: "Listened to longest", artists: "Artists", albums: "Albums", songs: "Songs", first: "Albums for the first time", skipped: "Skipped", finished: "Always played to the end" };

function Crumbs({ cuts, list, called }: { cuts: Cut[]; list?: What; called: (n: string) => string }) {
  return (
    <nav className="crumbs" aria-label="Where you are">
      <button className="up" onClick={() => toCuts([])}>Stats</button>
      {cuts.map((c, i) => (i < cuts.length - 1 || list ? <button key={i} className="up" onClick={() => toCuts(cuts.slice(0, i + 1))}><Icon name="ahead" size={13} />{nameOf(c, called)}</button> : null))}
    </nav>
  );
}

function Hero({ cut: c, cuts, s, l, called, lib }: { cut: Cut; cuts: Cut[]; s: Sums; l: Told[]; called: (n: string) => string; lib: Lib }) {
  const faces = useFaces(), zones = use((x) => x.zones), rooms = useRooms();
  const at = l[l.length - 1], covers = coversIn(l), k = c.by === "artist" ? (faces.get(artistKey(c, lib.people)) ?? s.tunes[0]?.k ?? covers[0]) : c.by === "album" || c.by === "song" ? covers[0] : undefined;
  const mine = useMemo(() => (c.by === "album" ? finder(lib.albums)({ t: "", al: c.name, a: c.a, z: "", at: 0 }) : undefined), [c, lib.albums]);
  // A day in the order it went, and anything else by what was played most.
  const order = c.by === "time" || c.by === "hours" ? [...new Map([...l].map((e) => [e.tune, e.p])).values()] : s.tunes.map((t) => t.play);
  const n = Math.min(REPLAY, order.length), what = c.by === "album" && mine ? "Play the album" : c.by === "song" || n === 1 ? "Play" : n < order.length ? `Play the first ${n} songs` : `Play these ${n} songs`;
  const start = (act: "now" | "queue") => (c.by === "album" && mine ? play([albumRef(mine)], act) : c.by === "song" ? playSong({ t: c.name, a: c.a }, act) : replay(order, act));
  const zone = zones.find((z) => z.display_name === c.name);
  return (
    <div className="hero">
      {c.by === "room" ? <span className="pictogram"><Speaker look={zone ? rooms.look(zone.outputs[0]) : lookFor(c.name)} size={84} /></span> : (k || c.by === "artist") && <Cover k={k} or={covers} size={180} className={c.by === "artist" ? "round" : ""} />}
      <div>
        <h1>{nameOf(c, called)}</h1>
        {"a" in c && <p>{at?.who.join(", ") || c.a}</p>}
        {cuts.length > 1 && <p className="note">{cuts.slice(0, -1).map((x) => nameOf(x, called)).join(", ")}</p>}
        <p className="acts">
          {(order.length > 0 || c.by === "song") && <button className="btn main" onClick={() => start("now")}><Icon name="play" size={18} />{what}</button>}
          {(order.length > 0 || c.by === "song") && <button className="btn" onClick={() => start("queue")}>Add to end of queue</button>}
          {c.by === "artist" && <button className="btn" onClick={() => openArtist(c.name, c.al)}>Open artist</button>}
          {(c.by === "album" || c.by === "song") && (c.by === "album" || at?.p.al) && <button className="btn" onClick={() => void openAlbum(c.by === "album" ? { t: "", a: c.a, al: c.name, k } : { t: c.name, a: c.a, al: at.p.al, k })}>Open album</button>}
        </p>
      </div>
    </div>
  );
}

// ---- The top of the page ----

/** The time in one sentence, with everything in it to click on. */
function Lead({ s, l, span, more, onRecap }: { s: Sums; l: Told[]; span: Span; more: (...c: Cut[]) => void; onRecap?: () => void }) {
  const part = mostly(s.hours), [a, b] = s.artists, [t] = s.tunes, tie = b && a.n === b.n && s.artists[2]?.n !== a.n, days = new Set(l.map((e) => new Date(e.p.at * 1000).toDateString())).size;
  const word = (x: ReactNode, c: Cut) => <button onClick={() => more(c)}>{x}</button>;
  return (
    <section className="lead-line">
      <p>
        {plural(s.songs, "song")} on {plural(days, "day")} {IN[span]}{part && s.songs > 4 && <>, mostly {word(part.when, { by: "hours", name: part.name, from: part.from, to: part.to })}</>}.{" "}
        {a && a.n > 1 && (tie ? <>{word(a.t, a.cut)} and {word(b.t, b.cut)} share the top spot. </> : (!b || a.n > b.n) && <>Nobody came on more than {word(a.t, a.cut)}. </>)}
        {t && t.n > 1 && t.n > (s.tunes[1]?.n ?? 0) && <>You kept going back to {word(t.t, t.cut)}.</>}
      </p>
      {onRecap && <button className="btn main" onClick={onRecap}><Icon name="play" size={18} />{span === "all" ? "Play your story so far" : `Play your ${span}`}</button>}
    </section>
  );
}

function Figures({ s, l, since, skips, drilled, dated, song, album, see }: { s: Sums; l: Told[]; /** The first play there ever was. */ since: Told; skips: Play[]; drilled: boolean; dated: boolean; song: boolean; album: boolean; see: (w: What) => void }) {
  const one = (n: ReactNode, what: string, w?: What) => (w ? <button key={what} onClick={() => see(w)}><b>{n}</b><span>{what}</span></button> : <div key={what}><b>{n}</b><span>{what}</span></div>);
  const first = since.p.at, last = l[l.length - 1]?.p.at, ends = song ? l.filter((e) => e.p.d) : [];
  return (
    <div className="figures">
      {one(minutesOf(s.seconds).toLocaleString(), minutesOf(s.seconds) < 60 ? `${minutesOf(s.seconds) === 1 ? "minute" : "minutes"} listened` : `minutes, or ${hoursText(s.seconds)}`, song ? undefined : "time")}
      {one(s.songs.toLocaleString(), s.songs === 1 ? "play" : "plays", "plays")}
      {!song && one(s.tunes.length.toLocaleString(), s.tunes.length === 1 ? "song" : "different songs", "songs")}
      {!song && !album && s.artists.length > 1 && one(s.artists.length.toLocaleString(), s.artists.length === 1 ? "artist" : "artists", "artists")}
      {!song && !album && one(s.albums.length.toLocaleString(), s.albums.length === 1 ? "album" : "different albums", "albums")}
      {!drilled && s.first.length > 0 && one(s.first.length.toLocaleString(), s.first.length === 1 ? "album for the first time" : "albums for the first time", "first")}
      {drilled && dated && one(ago(first), `first played, ${clock(first)}`)}
      {drilled && dated && one(ago(last), `last played, ${clock(last)}`)}
      {ends.length > 0 && one(`${ends.filter((e) => finished(e.p)).length} of ${ends.length}`, "times heard to the end")}
      {skips.length > 0 && one(skips.length.toLocaleString(), "skipped", "skipped")}
    </div>
  );
}

function menuOf(t: Top): MenuItem[] {
  const song: MenuItem[] = t.cut.by === "song" ? [...songMenu(t.play), null] : [], who = t.cut.by === "artist" ? [t.t] : t.cut.by === "song" ? performing(t.play) : albumBy(t.s ?? t.play.a);
  return [...song, ...(t.cut.by === "artist" ? [] : [{ label: "Go to album", more: t.play.al, run: () => void openAlbum(t.cut.by === "song" ? t.play : { ...t.play, t: "" }) }]), ...toArtists(who, t.play.al)];
}

const MOST = 6;
function TopCard({ title, what, l, faces, see, more }: { title: string; what: What; l: Top[]; faces?: boolean; see: (w: What) => void; more: (...c: Cut[]) => void }) {
  const pics = useFaces();
  if (!l.length) return null;
  const most = l[0].n;
  return (
    <section className="card">
      <header><h2>{title}</h2>{l.length > MOST && <button className="link" onClick={() => see(what)}>See all {l.length.toLocaleString()}</button>}</header>
      <ol className="top">
        {l.slice(0, MOST).map((t, i) => (
          <li key={t.key} className={i ? "" : "one"}><button onClick={() => more(t.cut)} onContextMenu={(e) => menuAt(e, menuOf(t))} title={`${t.t}: ${plural(t.n, "play")}, ${hoursText(t.sec)}`}>
            <strong>{i + 1}</strong>
            <Cover k={(faces && pics.get(t.key)) || t.k} or={t.k ? [t.k, ...t.or] : t.or} size={i ? 44 : 128} className={faces ? "round" : ""} />
            <span><b>{t.t}</b>{t.s && <small>{t.s}</small>}<i style={{ width: `${(t.n / most) * 100}%` }} /></span>
            <em>{t.n.toLocaleString()}{!i && <small>{t.n === 1 ? "play" : "plays"}</small>}</em>
          </button></li>
        ))}
      </ol>
    </section>
  );
}

// ---- Charts ----

/** What the mouse is on, in words. It fades from one to the next like everything else. */
const Reading = ({ children }: { children: string }) => <small className="reading" aria-live="polite"><span key={children}>{children}</span></small>;

const TURN = Math.PI * 2, spot = (r: number, a: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
/** The genres as a record: each has its part of the way round. */
export function Disc({ list, tones, called, covers, at, onAt, onPick }: { list: Share[]; tones: Record<string, number>; called: (n: string) => string; /** The first that can be shown is the label. */ covers: string[]; at?: string; onAt?: (n?: string) => void; onPick?: (n: string) => void }) {
  // In the order of the colours, which is what keeps neighbours easy to tell apart.
  const l = [...list].sort((a, b) => (tones[a.name] ?? 99) - (tones[b.name] ?? 99));
  let a = 0;
  return (
    <div className={`genredisc ${at == null ? "" : "picked"}`} onPointerLeave={() => onAt?.()}>
      <svg viewBox="-100 -100 200 200" role="img" aria-label={list.map((x) => `${called(x.name)} ${percent(x.part)}`).join(", ")}>
        {l.map((x) => {
          const from = a, to = (a += x.part * TURN), big = to - from > Math.PI ? 1 : 0, whole = x.part > 0.999;
          const d = whole ? `M0 -99A99 99 0 1 1 0 99A99 99 0 1 1 0 -99M0 -37A37 37 0 1 0 0 37A37 37 0 1 0 0 -37` : `M${spot(99, from)}A99 99 0 ${big} 1 ${spot(99, to)}L${spot(37, to)}A37 37 0 ${big} 0 ${spot(37, from)}Z`;
          return <path key={x.name} d={d} style={{ fill: toneOf(tones, x.name) }} className={at === x.name ? "at" : ""} onPointerEnter={() => onAt?.(x.name)} onClick={() => onPick?.(x.name)} />;
        })}
      </svg>
      <span className="grooves" />
      <Cover k={covers[0]} or={covers} size={150} className="round" />
    </div>
  );
}

function GenreCard({ l, told: { tones, lib, called }, cut, more }: { l: Told[]; told: ReturnType<typeof useTold>; cut?: Cut; more: (...c: Cut[]) => void }) {
  const [at, setAt] = useState<string>(), { list, none, of } = useMemo(() => shares(l, tones), [l, tones]);
  const inside = useMemo(() => (cut ? within(l, lib.genres, cut.name, tones) : []), [cut, l, lib, tones]);
  if (cut) {
    if (!inside.length) return null;
    return (
      <section className="card">
        <header><h2>Inside {called(cut.name).toLowerCase() === "other genres" ? "the other genres" : cut.name}</h2><small>Some songs are in several</small></header>
        <ol className="top inside" style={{ "--tone": toneOf(tones, cut.name) } as CSSProperties}>
          {inside.slice(0, 10).map((x) => <li key={x.name}><button onClick={() => more({ by: "genre", name: x.name })}><span><b>{x.name}</b><i style={{ width: `${(x.n / inside[0].n) * 100}%` }} /></span><em>{x.n.toLocaleString()}</em></button></li>)}
        </ol>
      </section>
    );
  }
  if (!list.length) return null;
  const pick = (name: string) => more({ by: "kind", name }), show = at ?? list[0].name, covers = coversIn(l, (e) => (show ? e.kinds.includes(show) : e.kinds.some((x) => !(x in tones))));
  return (
    <section className="card shares">
      <header><h2>Genres</h2></header>
      <div className="around">
        <Disc list={list} tones={tones} called={called} covers={covers} at={at} onAt={setAt} onPick={pick} />
        <ul className={`legend ${at == null ? "" : "picked"}`} onPointerLeave={() => setAt(undefined)}>
          {list.map((x) => (
            <li key={x.name}><button className={at === x.name ? "at" : ""} onPointerEnter={() => setAt(x.name)} onFocus={() => setAt(x.name)} onBlur={() => setAt(undefined)} onClick={() => pick(x.name)}>
              <i style={{ background: toneOf(tones, x.name) }} /><b title={called(x.name)}>{called(x.name)}</b><em>{percent(x.part)}</em>
            </button></li>
          ))}
        </ul>
      </div>
      <p className="note">By the genres Roon gives an album. A song in two of them counts half for each.{none > 0 && ` ${plural(none, "song")} of ${(none + of).toLocaleString()} ${none === 1 ? "isn’t" : "aren’t"} in here, because the album isn’t in your library or has no genre.`}</p>
    </section>
  );
}

/** A line through all the hours that never goes above or below what's there. */
export function swell(v: number[], w: number, h: number): string {
  const n = v.length, most = Math.max(1, ...v), x = (i: number) => ((i + 0.5) / n) * w, y = v.map((a) => h - (a / most) * h);
  const slope = y.map((_, i) => {
    const a = i ? y[i] - y[i - 1] : 0, b = i < n - 1 ? y[i + 1] - y[i] : 0;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  });
  let d = `M0 ${y[0].toFixed(1)}L${x(0).toFixed(1)} ${y[0].toFixed(1)}`;
  for (let i = 1; i < n; i++) {
    const s = (x(i) - x(i - 1)) / 3;
    d += `C${(x(i - 1) + s).toFixed(1)} ${(y[i - 1] + slope[i - 1] / 3).toFixed(1)} ${(x(i) - s).toFixed(1)} ${(y[i] - slope[i] / 3).toFixed(1)} ${x(i).toFixed(1)} ${y[i].toFixed(1)}`;
  }
  return `${d}L${w} ${y[n - 1].toFixed(1)}`;
}
const hourName = (h: number) => `${h}:00 to ${h + 1}:00`;

function Hours({ hours, narrowed, more }: { hours: number[]; narrowed: boolean; more: (...c: Cut[]) => void }) {
  const box = useRef<HTMLDivElement>(null), { w, h } = useSize(box), [at, setAt] = useState<number>(), most = Math.max(1, ...hours), top = hours.indexOf(most);
  const tall = Math.max(0, h - 12);
  const line = useMemo(() => swell(hours, w, tall), [hours, w, tall]);
  if (hours.filter(Boolean).length < 2 && narrowed) return null;
  return (
    <section className="card chart">
      <header><h2>Time of day</h2></header>
      <Reading>{at == null ? `Most around ${top}:00` : `${hourName(at)}: ${plural(hours[at], "song")}`}</Reading>
      <div className="day" onPointerLeave={() => setAt(undefined)}>
        <div className="sea" ref={box}>
          {w > 0 && <svg width={w} height={h}><g transform="translate(0 10)"><path className="water" d={`${line}V${tall + 2}H0Z`} /><path className="line" d={line} /></g></svg>}
          {hours.map((v, i) => (
            <button key={i} disabled={!v} className={at === i ? "at" : ""} aria-label={`${hourName(i)}: ${plural(v, "song")}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(undefined)} onClick={() => more({ by: "hours", name: hourName(i), from: i, to: i + 1 })}>
              <i style={{ top: 10 + tall - (v / most) * tall }} />
            </button>
          ))}
        </div>
        <div className="ticks">{[0, 6, 12, 18].map((x) => <small key={x}>{x}:00</small>)}</div>
      </div>
    </section>
  );
}

const WEEK = Array.from({ length: 7 }, (_, i) => new Date(2024, 0, 1 + i).toLocaleDateString(undefined, { weekday: "short" }));
function Days({ l, a, b, since, more }: { l: Told[]; a: number; b: number; since: number; more: (...c: Cut[]) => void }) {
  const long = (b - a) / 86400, start = Math.max(a, Math.min(since, b - 86400));
  // Weeks from Monday for about a month, and bars for less or more than that.
  const cells = useMemo(() => (long > 9 && long < 45 ? calendar(l, a, b, since) : undefined), [l, a, b, since, long]);
  const bars = useMemo(() => (cells ? undefined : over(l, long > 45 ? start : a, b)), [cells, l, a, b, start, long]);
  if (long < 1.1) return null;
  const cut = (x: { name: string; from: number; to: number }): Cut => ({ by: "time", name: x.name, from: x.from, to: x.to });
  return cells ? <Calendar cells={cells} onPick={(c) => more(cut(c))} /> : <Chart title={`Songs each ${bars!.by}`} bars={bars!.bars} onPick={(x) => more(cut(x))} />;
}

function Calendar({ cells, onPick }: { cells: Cell[]; onPick: (c: Cell) => void }) {
  const [at, setAt] = useState<Cell>(), most = Math.max(1, ...cells.map((c) => c.n)), n = cells.filter((c) => c.n).length;
  return (
    <section className="card chart">
      <header><h2>Day by day</h2></header>
      <Reading>{at ? `${at.name}: ${plural(at.n, "song")}${at.sec ? `, ${hoursText(at.sec)}` : ""}` : `Music on ${plural(n, "day")}`}</Reading>
      <div className="calendar" onPointerLeave={() => setAt(undefined)}>
        {WEEK.map((d) => <small key={d}>{d}</small>)}
        {cells.map((c) => (
          <button key={c.from} disabled={!c.n} className={c.out ? "out" : ""} aria-label={`${c.name}: ${plural(c.n, "song")}`} onPointerEnter={() => setAt(c.n ? c : undefined)} onFocus={() => setAt(c)} onBlur={() => setAt(undefined)} onClick={() => onPick(c)}>
            {c.n > 0 && <i style={{ "--r": Math.sqrt(c.n / most) } as CSSProperties} />}
            <span className={c.n / most > 0.1 ? "on" : ""}>{c.day}</span>{c.month && <small>{c.month}</small>}
          </button>
        ))}
      </div>
    </section>
  );
}

function Chart({ title, bars, onPick }: { title: string; bars: Bar[]; onPick: (b: Bar) => void }) {
  const [at, setAt] = useState<number>(), most = Math.max(1, ...bars.map((b) => b.v)), top = bars.reduce((a, b) => (b.v > a.v ? b : a), bars[0]);
  return (
    <section className="card chart">
      <header><h2>{title}</h2></header>
      <Reading>{at != null ? `${bars[at].name}: ${plural(bars[at].v, "song")}` : `Most: ${top.name}, ${plural(top.v, "song")}`}</Reading>
      <div className={`bars ${at == null ? "" : "picked"}`} onPointerLeave={() => setAt(undefined)}>
        {bars.map((b, i) => <button key={b.from} disabled={!b.v} aria-label={`${b.name}: ${plural(b.v, "song")}`} className={at === i ? "at" : ""} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(undefined)} onClick={() => onPick(b)}><i style={{ height: `${(b.v / most) * 100}%` }} /><small>{b.label}</small></button>)}
      </div>
    </section>
  );
}

/** How the taste moves from month to month. There's nothing to compare before the second one. */
function Months({ l, tones, called, more }: { l: Told[]; tones: Record<string, number>; called: (n: string) => string; more: (...c: Cut[]) => void }) {
  const [at, setAt] = useState<{ m: number; name: string }>(), months = useMemo(() => byMonth(l, tones), [l, tones]);
  if (months.filter((m) => m.of).length < 2) return null;
  const names = [...new Set(months.flatMap((m) => m.list.map((x) => x.name)))].sort((a, b) => (tones[a] ?? 99) - (tones[b] ?? 99)), on = at && months[at.m], part = on?.list.find((x) => x.name === at!.name);
  return (
    <section className="card chart">
      <header><h2>From month to month</h2></header>
      <Reading>{on && part ? `${on.name}: ${called(part.name)} ${percent(part.part)}` : "Each month’s genres, and who you played most"}</Reading>
      <div className={`months ${at ? "picked" : ""}`} onPointerLeave={() => setAt(undefined)}>
        {months.map((m, i) => (
          <button key={m.name} aria-label={`${m.name}: ${m.list.map((x) => `${called(x.name)} ${percent(x.part)}`).join(", ")}`} onClick={() => more({ by: "time", name: m.name, from: m.from, to: m.to })}>
            <span>{[...m.list].sort((a, b) => (tones[b.name] ?? 99) - (tones[a.name] ?? 99)).map((x) => <i key={x.name} className={at?.name === x.name ? "at" : ""} style={{ flexGrow: x.part, background: toneOf(tones, x.name) }} onPointerEnter={() => setAt({ m: i, name: x.name })} />)}</span>
            {m.artist && <small title={m.artist.t}>{m.artist.t}</small>}<b>{m.label}</b>
          </button>
        ))}
      </div>
      <p className="keys-to">{names.map((x) => <span key={x}><i style={{ background: toneOf(tones, x) }} />{called(x)}</span>)}</p>
    </section>
  );
}

// ---- The rest ----

function Moments({ l, before, now, more }: { l: Told[]; before: Told[]; now: Date; more: (...c: Cut[]) => void }) {
  const list = useMemo(() => moments(l, before, now), [l, before, now]);
  if (!list.length) return null;
  return (
    <section className="card">
      <header><h2>Moments</h2></header>
      <ul className="moments">{list.map((m) => <li key={m.id}><button onClick={() => more(...m.cut)}><Cover k={m.k} size={52} /><span><b>{m.title}</b><small>{m.text}</small></span></button></li>)}</ul>
    </section>
  );
}

function Rooms({ l, more }: { l: Told[]; more: (...c: Cut[]) => void }) {
  const zones = use((s) => s.zones), { room, look } = useRooms();
  // By time, unless hum doesn't know the time for one of them: then by songs, so the bars never disagree with the figures.
  const [list, of] = useMemo(() => {
    const all = amounts(l, (e) => e.p.z), of = all.every((r) => r.sec) ? "sec" : "n";
    return [all.sort((a, b) => b[of] - a[of]), of] as const;
  }, [l]);
  if (list.length < 2) return null;
  return (
    <section className="card">
      <header><h2>Where</h2></header>
      <ol className="top rooms">
        {list.slice(0, MOST).map((r) => {
          const z = zones.find((x) => x.display_name === r.name);
          return <li key={r.name}><button onClick={() => more({ by: "room", name: r.name })}><Speaker look={z ? look(z.outputs[0]) : lookFor(r.name)} size={36} /><span><b>{room(z) ?? roomCalled(r.name)}</b><i style={{ width: `${(r[of] / list[0][of]) * 100}%` }} /></span><em>{of === "sec" ? hoursText(r.sec) : plural(r.n, "song")}</em></button></li>;
        })}
      </ol>
    </section>
  );
}

const QUALITY: Record<string, string> = { "Hi-Res": "q-high", "CD quality": "q-lossless", Compressed: "q-lossy" };
function Sound({ l, more }: { l: Told[]; more: (...c: Cut[]) => void }) {
  const list = useMemo(() => amounts(l, (e) => e.sound), [l]), of = list.reduce((a, x) => a + x.n, 0);
  if (list.length < 2) return null;
  return (
    <section className="card">
      <header><h2>Sound quality</h2><small>{of < l.length ? `Known for ${of.toLocaleString()} of ${plural(l.length, "song")}, with stream quality on` : "What Roon played it from"}</small></header>
      <ol className="top">{list.map((x) => <li key={x.name}><button className={QUALITY[x.name]} onClick={() => more({ by: "sound", name: x.name })}><span><b>{x.name}</b><i style={{ width: `${(x.n / list[0].n) * 100}%`, background: "var(--q)" }} /></span><em>{percent(x.n / of)}</em></button></li>)}</ol>
    </section>
  );
}

/** Songs that were passed over, and those that never are. */
function Ends({ l, skips, see, more }: { l: Told[]; skips: Play[]; see: (w: What) => void; more: (...c: Cut[]) => void }) {
  const left = useMemo(() => skipped(skips), [skips]), whole = useMemo(() => always(l), [l]);
  const part = (title: string, list: Top[], w: What, say: (t: Top) => string) => list.length > 0 && (
    <section className="card"><header><h2>{title}</h2>{list.length > MOST && <button className="link" onClick={() => see(w)}>See all {list.length.toLocaleString()}</button>}</header>
      <ol className="top">{list.slice(0, MOST).map((t) => <li key={t.key}><button onClick={() => more(t.cut)}><Cover k={t.k} or={t.or} size={44} /><span><b>{t.t}</b><small>{t.s}</small></span><em>{say(t)}</em></button></li>)}</ol></section>
  );
  return <>{part("Skipped most", left, "skipped", (t) => `${t.n}×`)}{part("Always to the end", whole, "finished", (t) => `${t.n}×`)}</>;
}

/** Whose albums there are most of, and how many of those have been played. */
function Collected({ all, lib }: { all: Told[]; lib: Lib }) {
  const pics = useFaces();
  const list = useMemo(() => {
    const m = new Map<string, { key: string; t: string; al: string; k?: string; n: number; played: number }>(), heard = new Set(all.flatMap((e) => (e.item ? [e.item.i] : [])));
    for (const a of lib.albums) {
      if (!a.s || /^various artists$/i.test(a.s)) continue;
      const key = artistKey({ name: a.s, al: a.t }, lib.people), o = m.get(key) ?? { key, t: lib.people?.who(a.s, a.t)?.t ?? a.s, al: a.t, k: a.k, n: 0, played: 0 };
      o.n++;
      if (heard.has(a.i)) o.played++;
      m.set(key, o);
    }
    return [...m.values()].sort((a, b) => b.n - a.n).slice(0, MOST);
  }, [all, lib]);
  if (!list.length || list[0].n < 2) return null;
  return (
    <section className="card">
      <header><h2>Most collected</h2><small>Albums played, out of those you have</small></header>
      <ol className="top">{list.map((x) => <li key={x.key}><button onClick={() => openArtist(x.t, x.al)}><Cover k={pics.get(x.key) ?? x.k} size={44} className="round" /><span><b>{x.t}</b><i className="of" style={{ width: `${(x.n / list[0].n) * 100}%`, "--far": `${(x.played / x.n) * 100}%` } as CSSProperties} /></span><em>{x.played.toLocaleString()} of {x.n.toLocaleString()}</em></button></li>)}</ol>
    </section>
  );
}

function Dug({ all, albums }: { all: Told[]; albums: { i: number }[] }) {
  const played = useMemo(() => new Set(all.flatMap((e) => (e.item ? [e.item.i] : []))).size, [all]);
  return (
    <section className="card">
      <header><h2>You’ve played {played.toLocaleString()} of your {albums.length.toLocaleString()} albums</h2>{played < albums.length && <button className="link" onClick={() => go({ at: "dig" })}>Dig into the other {(albums.length - played).toLocaleString()}</button>}</header>
      <div className="meter"><i style={{ width: `${(played / albums.length) * 100}%` }} /></div>
    </section>
  );
}

function Unplayed({ cut, told: { lib } }: { cut: Cut; told: ReturnType<typeof useTold> }) {
  const history = use((s) => s.history), w = useMemo(() => waiting(lib.albums, playedAlbums(lib.albums, history), cut, lib), [lib, history, cut]);
  if (!w?.l.length) return null;
  return <section className="disc-row"><header><h2>Not played yet</h2><small>{w.l.length.toLocaleString()} of the {plural(w.of, "album")} you have</small></header><Albums l={w.l} /></section>;
}

/** Each time something was played, the latest first. */
function Log({ l, more, song }: { l: Told[]; more: (...c: Cut[]) => void; song: boolean }) {
  const [n, setN] = useState(36), shown = useMemo(() => [...l].reverse().slice(0, n), [l, n]), sign = useMemo(() => (i: number) => day(shown[i].p.at), [shown]);
  return (
    <section className="log">
      <header><h2>{song ? "Every time" : "What was played"}</h2></header>
      <Columns n={shown.length} min={620} sign={sign}>{(i) => <Line key={`${shown[i].p.at}|${i}`} e={shown[i]} more={more} />}</Columns>
      {n < l.length && <p className="acts"><button className="btn" onClick={() => setN(n + 60)}>Show more</button><small>{shown.length.toLocaleString()} of {l.length.toLocaleString()}</small></p>}
    </section>
  );
}

function Line({ e: told, more }: { e: Told; more: (...c: Cut[]) => void }) {
  const { p, who } = told;
  return (
    <div className="row" onDoubleClick={() => void playSong(p)} onContextMenu={(e: MouseEvent) => menuAt(e, [...songMenu(p), null, { label: "Go to album", more: p.al, run: () => void openAlbum(p) }, ...toArtists(who.length ? who : [p.a], p.al)])}>
      <button className="lead" aria-label={`Play ${p.t}`} onClick={() => void playSong(p)}><Cover k={p.k} size={40} /><Icon name="play" size={16} /></button>
      <span className="name"><button className="link title" title={`Stats of ${p.t}`} onClick={() => more({ by: "song", name: p.t, a: p.a })}>{p.t}</button><Artists names={who} title={`Stats of ${who.join(", ")}`} to={(n) => more(artistCut(told, n))} /></span>
      <span className="from">{p.al && <button className="link" title={`Stats of ${p.al}`} onClick={() => more({ by: "album", name: p.al, a: p.a })}>{p.al}</button>}</span>
      <small className="meta" title={`${dayName(p.at)}, ${clock(p.at)}`}>{new Date(p.at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" })}, {clock(p.at)}, {roomCalled(p.z)}</small>
      <Append what={p.t} add={() => playSong(p, "queue")} />
    </div>
  );
}

/** The list behind a number, however long, in as many columns as fit. */
function Behind({ list, s, l, skips, head, id, more }: { list: What; s: Sums; l: Told[]; skips: Play[]; head: ReactNode; id: string; more: (...c: Cut[]) => void }) {
  const pics = useFaces();
  const rows = useMemo<Top[]>(() => (list === "time" ? byTime(s.tunes) : list === "songs" ? s.tunes : list === "artists" ? artistsIn(l) : list === "albums" ? albumsIn(l) : list === "first" ? s.first : list === "skipped" ? skipped(skips) : list === "finished" ? always(l) : []), [list, s, l, skips]);
  const plays = useMemo(() => (list === "plays" ? [...l].reverse() : []), [list, l]), n = rows.length + plays.length;
  const sign = useMemo(() => (plays.length ? (i: number) => day(plays[i].p.at) : undefined), [plays]);
  return (
    <Rows key={id} id={`stats|${id}`} n={n} height={() => 60} min={620} sign={sign} top={<>{head}<div className="behind"><h2>{BEHIND[list]}</h2><small className="count">{n.toLocaleString()}</small>{n > 0 && !["artists", "albums", "first"].includes(list) && <button className="btn small" onClick={() => void replay(plays.length ? [...new Map(plays.map((e) => [e.tune, e.p])).values()] : rows.map((t) => t.play))}><Icon name="play" size={15} />Play {n > REPLAY ? `the first ${REPLAY}` : "these"}</button>}</div></>}
      empty={<div className="empty"><p>Nothing in this time.</p></div>}>
      {(i) => {
        if (plays.length) return <Line e={plays[i]} more={more} />;
        const t = rows[i], isSong = t.cut.by === "song", open = () => more(t.cut);
        return (
          <div className="row" onContextMenu={(e) => menuAt(e, menuOf(t))}>
            {list !== "first" && <span className="rank">{i + 1}</span>}
            <button className="lead" aria-label={isSong ? `Play ${t.t}` : `Stats of ${t.t}`} onClick={isSong ? () => void playSong(t.play) : open}><Cover k={(list === "artists" && pics.get(t.key)) || t.k} or={t.k ? [t.k, ...t.or] : t.or} size={40} className={list === "artists" ? "round" : ""} />{isSong && <Icon name="play" size={16} />}</button>
            <span className="name"><button className="link title" title={`Stats of ${t.t}`} onClick={open}>{t.t}</button>{t.s && <small>{t.s}</small>}</span>
            <small className="meta">{list === "skipped" ? `${t.n}×` : list === "time" ? `${hoursText(t.sec)}, ${plural(t.n, "play")}` : `${plural(t.n, "play")}${t.sec ? `, ${hoursText(t.sec)}` : ""}`}</small>
            {isSong && <Append what={t.t} add={() => playSong(t.play, "queue")} />}
          </div>
        );
      }}
    </Rows>
  );
}
