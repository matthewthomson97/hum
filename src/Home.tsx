// Where hum opens: the way back to what's played now. What was forgotten or never heard is Discover's.
import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { Cover, Dot, menuAt } from "./bits";
import { carryOn, dayOf, onRepeat, type Going } from "./carryon";
import { named, tracks, type Song } from "./cuts";
import { dated, useDiary, useNotDated } from "./diary";
import { isNow, type Lost } from "./eras";
import { latest, today } from "./finding";
import { Icon } from "./Icon";
import { Lined } from "./Lined";
import { song } from "./logic";
import { useLost } from "./Rediscover";
import type { Recent } from "./recent";
import { Ring } from "./Ring";
import { Sounds } from "./Sounds";
import { go, openArtist, play, save, setting, use, useSetting, useStarting, useTiles } from "./store";
import { Append, isOn, itemMenu, lineMenu, menuFor, openItem, playSong, step, usePlaying, whoOf } from "./things";
import type { Act, Item, Ref } from "./types";
import { albumRef, none, Strip, useScroll } from "./ways";

/** More than fit side by side in any window. */
const MOST = 24;
const NOTHING: Recent = {};
const listRef = (i: Item): Ref => ({ h: "playlists", path: [step(i)] });

export function Home() {
  const albums = use((s) => s.lists.albums?.items) ?? none, scroll = useScroll("home");
  if (!albums.length) return <div className="empty"><p>Your music shows up here once hum has read it from Roon.</p></div>;
  return (
    <div className="rows home" ref={scroll}>
      <h1>Home<Dot /></h1>
      <CarryOn albums={albums} />
      <div className="homemid">
        <Often />
        <Half />
        <Forgotten albums={albums} />
      </div>
      <Added albums={albums} />
      <Lined />
    </div>
  );
}

function Part({ title, more, to, className, children }: { title: string; more: string; to: () => void; className?: string; children: ReactNode }) {
  return <section className={className} aria-label={title}><header><h2>{title}</h2><button className="link" onClick={to}>{more}<Icon name="ahead" size={14} /></button></header>{children}</section>;
}
const useCovers = () => Math.min(184, useTiles() - 20);

// ---- Carry on ----

/** hum's wave as far as an album was heard, and a plain line after it. */
const WAVE = Array.from({ length: 121 }, (_, i) => `${i ? "L" : "M"}${(i / 1.2).toFixed(2)} ${(5 - 2.6 * Math.sin((i / 6) * Math.PI)).toFixed(2)}`);
const Heard = ({ part }: { part: number }) => <svg className="heardwave" viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true"><path className="rest" d={`M${part * 100} 5H100`} /><path d={WAVE.slice(0, Math.round(part * 120) + 1).join("")} /></svg>;

/** The songs of albums that were looked into, for coming back to them. */
const known = new Map<string, Song[]>(), nameOf = (a: Item) => `${a.t}\u0001${a.s ?? ""}`;

function CarryOn({ albums }: { albums: Item[] }) {
  const history = use((s) => s.history), playlists = use((s) => s.lists.playlists?.items) ?? none, recent = useSetting<Recent>("recent", NOTHING).playlists;
  const l = useMemo(() => carryOn(albums, history, playlists, recent ?? [], MOST), [albums, history, playlists, recent]);
  // How many songs there are only the album itself says. Only what shows is looked into.
  const [cols, setCols] = useState(0), [, read] = useState(0);
  useEffect(() => {
    let stop = false;
    void (async () => {
      for (const { kind, item, heard } of l.slice(0, cols)) {
        if (stop) return;
        if (kind !== "albums" || !heard.size || known.has(nameOf(item))) continue;
        const songs = await tracks(item).catch(() => undefined);
        if (songs) known.set(nameOf(item), songs);
        if (songs && !stop) read((n) => n + 1);
      }
    })();
    return () => void (stop = true);
  }, [l, cols]);
  const min = useCovers();
  if (!l.length) return null;
  return <Part title="Carry on" more="History" to={() => go({ at: "history" })}><Strip n={l.length} min={min} most={MOST} extra={36} fits={setCols}>{(i, w) => <Resume key={`${l[i].kind}${l[i].item.i}`} g={l[i]} w={w} />}</Strip></Part>;
}

function Resume({ g: { kind, item, at, heard, passing }, w }: { g: Going; w: number }) {
  const list = kind === "playlists", all = list ? undefined : known.get(nameOf(item)), left = all?.filter((x) => !heard.has(named(x.item.t))) ?? [], part = all && left.length && left.length < all.length ? 1 - left.length / all.length : 0;
  const ref = list ? listRef(item) : albumRef(item), when = at && !passing ? dayOf(at) : "";
  return <Sleeve item={item} at={ref} w={w} by={list ? "Playlist" : item.s} note={part ? `${all!.length - left.length} of ${all!.length} songs` : when} title={part ? `${when}. Play goes on with the ${left.length === 1 ? "last song" : `${left.length} songs left`}` : undefined} refs={part ? left.map((x) => x.at) : undefined} under={part ? <Heard part={part} /> : <span className="heardwave" />} />;
}

/** A cover with a line more than in the library. `refs` is what Play puts on, when that isn't all of it. */
function Sleeve({ item, at, w, by, note, title, refs, under }: { item: Item; at: Ref; w: number; by?: string; note?: string; title?: string; refs?: Ref[]; under?: ReactNode }) {
  const playing = use((s) => at.h === "albums" && isOn(item, s.shown?.image_key)), [busy, setBusy] = useState(false), [mine, setMine] = useState(false), starting = useStarting();
  const start = async () => (setBusy(true), setMine(true), await play(refs ?? [at]), setBusy(false));
  useEffect(() => void (!busy && !starting && setMine(false)), [busy, starting]);
  const menu = (e: MouseEvent) => menuAt(e, [...(refs ? [{ label: note ? "Carry on," : "Carry on", more: note, run: () => void start() }] : []), ...itemMenu(at, item)]);
  return (
    <div className={`tile ${playing ? "playing" : ""}`} onContextMenu={menu}>
      <button className="open" onClick={() => openItem(at, item)} aria-label={[item.t, by, note].filter(Boolean).join(", ")}>
        <Cover k={item.k} size={w - 20}><Sounds on={playing} calm /></Cover>
        {under}
        <b title={item.t}>{item.t}</b><small title={by}>{by}</small><small title={title}>{note}</small>
      </button>
      <span className="quick" style={{ top: w - 58 }}>
        <button aria-label={`More for ${item.t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
        <button className="go" aria-label={refs ? `Carry on with ${item.t}` : `Play ${item.t}`} title={refs ? "Carry on" : "Play"} onClick={start}><Icon name="play" size={18} /><Ring on={busy || (mine && starting)} playing={playing} /></button>
      </span>
    </div>
  );
}

// ---- Songs ----

function Line({ t, a, al, k, end, start }: { t: string; a: string; al?: string; k?: string; end?: string; start: () => void }) {
  const on = usePlaying({ t, a, al, k }), artists = use((s) => s.lists.artists?.items), who = useMemo(() => whoOf({ t, a, al, k }), [artists, t, a, al, k]);
  return (
    <li className={`homesong ${on ? "playing" : ""}`} onContextMenu={(e) => lineMenu(e, { line1: t, line2: a, line3: al }, k)} onDoubleClick={start}>
      <button className="lead" aria-label={`Play ${t}`} onClick={start}><Cover k={k} size={48}><Sounds on={on} /></Cover><Icon name="play" size={16} /></button>
      <span className="name"><b title={t}>{t}</b>{who && <button className="link" title={a} onClick={() => openArtist(who, al)}>{who}</button>}</span>
      <small className="end">{end}</small>
    </li>
  );
}

function Often() {
  const history = use((s) => s.history), l = useMemo(() => onRepeat(history, Date.now() / 1000), [history]);
  if (!l.length) return null;
  return <Part className="often" title="On repeat" more="Stats" to={() => go({ at: "stats" })}><ol>{l.map(({ p, n }) => <Line key={`${p.t}\u0001${p.a}`} t={song(p.t).t} a={p.a} al={p.al} k={p.k} end={`${n} plays`} start={() => void playSong(p, setting<Act>("tap", "now"))} />)}</ol></Part>;
}

/** The playlist named after the time that it is now, with what came onto it last. */
function Half() {
  const lists = use((s) => s.lists.playlists), eras = useDiary(), not = useNotDated();
  const now = useMemo(() => dated(lists).find((d) => !not.includes(d.item.t) && isNow(d, new Date())), [lists, not]);
  const l = useMemo(() => {
    // New songs go at the end, so without dates the last are the newest.
    const songs = [...(eras.find((e) => e.name === now?.item.t)?.songs ?? [])].reverse();
    return songs.sort((a, b) => (b.added ?? 0) - (a.added ?? 0)).slice(0, 10);
  }, [eras, now]);
  if (!now) return null;
  const { item } = now, at = listRef(item);
  return (
    <Part className="half" title={item.t} more="Open playlist" to={() => openItem(at, item)}>
      <div>
        <div className="lot" onContextMenu={(e) => menuFor(e, at, item)}>
          <button className="big" aria-label={`Open ${item.t}`} title={item.s} onClick={() => openItem(at, item)}><Cover k={item.k} size={244} /></button>
          <p className="acts"><button className="btn main" onClick={() => play([at])}><Icon name="play" size={18} />Play</button><button className="btn" onClick={() => play([at], "shuffle")}><Icon name="shuffle" size={18} />Shuffle</button></p>
        </div>
        <ol aria-label="Added last">{l.map((s) => <Line key={`${s.i} ${s.t}`} t={song(s.t).t} a={s.s ?? ""} k={s.k} end={s.added ? dayOf(s.added) : undefined} start={() => void play([s.at], setting<Act>("tap", "now"))} />)}</ol>
      </div>
    </Part>
  );
}

// ---- One from Discover ----

/** The one of the day, for coming back to it. Playing it doesn't take it away. */
let kept: { day: number; x: Lost } | undefined;

function Forgotten({ albums }: { albums: Item[] }) {
  const lists = use((s) => s.lists.playlists), eras = useDiary(), found = useLost(albums), [, again] = useState(0);
  // The first few of these are what Discover opens with.
  const l = useMemo(() => ((some) => (some.length > 4 ? some.slice(3) : some))(found.some((x) => x.say) ? found.filter((x) => x.say) : found), [found]);
  // What's on the older playlists is the best reason there is, so it waits for those.
  const waits = !lists || (!eras.length && dated(lists).length > 0), held = kept?.day === today() ? kept.x : undefined, x = (held && albums.some((a) => nameOf(a) === nameOf(held.album)) && held) || (waits ? undefined : l[0]);
  useEffect(() => {
    if (x) kept = { day: today(), x };
  }, [x]);
  if (!x) return waits ? <section className="lost" /> : null;
  const a = x.album, at = albumRef(a);
  const other = () => {
    const i = l.findIndex((y) => nameOf(y.album) === nameOf(a));
    kept = { day: today(), x: l[(i + 1) % l.length] };
    again((n) => n + 1);
  };
  return (
    <Part className="lost" title={x.say ? "Forgotten about this?" : "From your library"} more="Discover" to={() => go({ at: "discover" })}>
      <div onContextMenu={(e) => menuFor(e, at, a)}>
        <button className="big" aria-label={`Open ${a.t}`} title="Open the album" onClick={() => openItem(at, a)}><Cover k={a.k} size={296} /></button>
        <div className="what">
          <h3 title={a.t}>{a.t}</h3>
          {a.s && <button className="link big" onClick={() => openArtist(a.s!, a.t)}>{a.s}</button>}
          <p>{x.say ? `${x.say}, and not heard in hum lately.` : `${x.why}.`}</p>
          <p className="acts wrap"><button className="btn main" onClick={() => play([at])}><Icon name="play" size={18} />Play</button><Append what={a.t} add={() => play([at], "queue")} />{l.length > 1 && <button className="btn" onClick={other}>Something else</button>}</p>
        </div>
      </div>
    </Part>
  );
}

// ---- Just added ----

function Added({ albums }: { albums: Item[] }) {
  const list = use((s) => s.lists.albums), when = list?.added ?? list?.seen, l = useMemo(() => latest(albums, when).slice(0, MOST), [albums, when]), min = useCovers();
  if (!when || !l.length) return null;
  const all = () => (save("sort.albums", "added"), save("back.albums", false), go({ at: "list", kind: "albums" }));
  return <Part title="Just added" more="All, newest first" to={all}><Strip n={l.length} min={min} most={MOST} extra={18}>{(i, w) => <Sleeve key={l[i].i} item={l[i]} at={albumRef(l[i])} w={w} by={l[i].s} note={dayOf(when[l[i].i])} />}</Strip></Part>;
}
