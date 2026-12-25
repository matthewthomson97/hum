// The library: covers, a shelf of spines or a plain list, filtered and sorted any way you like.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { art } from "./api";
import { Cover, Dot, Field, IconButton, Leaving, Rows, Segments, SONGS, menuAt, useSize } from "./bits";
import { heardBy, told } from "./artists";
import { signs, skips } from "./groups";
import { Icon } from "./Icon";
import { withComing } from "./coming";
import { LookButton } from "./LookButton";
import { settle, still } from "./motion";
import { heardAlbums } from "./plays";
import { useHeardSongs } from "./useplays";
import { ago, filter, plain, sort, song, SORTS, type Heard, type Sort } from "./logic";
import { get, cached, go, need, open, play, refresh, save, say, shuffle, use, useSetting, useTiles } from "./store";
import { able } from "./unplayable";
import { oncePerAlbum } from "./versions";
import { isOn, itemMenu, KeepPlaying, openItem, playable, playOn, Row, step, Tile } from "./things";
import { usePicks } from "./select";
import { sideways, span, type Span } from "./span";
import { useTheirs } from "./theirs";
import type { Item, Kind, Page, Ref } from "./types";
import { useVisit } from "./visit";

export const TITLES: Record<Kind, string> = { albums: "Albums", artists: "Artists", playlists: "Playlists", tracks: "Tracks", genres: "Genres", composers: "Composers", radio: "Live radio" };
export const rootOf = (kind: Kind): Ref =>
  kind === "tracks" ? { h: "browse", path: [{ t: "Library" }, { t: "Tracks" }] } : { h: kind === "radio" ? "internet_radio" : kind, path: [] };
const at = (kind: Kind, i: Item): Ref => i.at ?? ({ ...rootOf(kind), path: [...rootOf(kind).path, step(i)] });

let seed = Math.floor(Math.random() * 1e9);

const none: Item[] = [];
export function Library({ kind }: { kind: Kind }) {
  const all = use((s) => s.lists[kind]), albums = use((s) => s.lists.albums?.items) ?? none;
  // With an album there twice, its songs are too.
  const mine = useMemo(() => (all && kind === "tracks" ? { ...all, items: oncePerAlbum(all.items, albums) } : all), [all, kind === "tracks" && albums]);
  // And what Roon has yet to pick up from TIDAL.
  const coming = use((s) => (kind === "tracks" || kind === "albums" ? s.coming[kind] : undefined)), list = useMemo(() => (mine && coming ? withComing(mine, coming) : mine), [mine, coming]);
  const busy = use((s) => s.indexing[kind]);
  const error = use((s) => s.listError[kind]);
  const history = use((s) => s.history), composers = use((s) => !!s.roon?.composers);
  const look = useSetting<string>(`view.${kind}`, kind === "tracks" ? "list" : "grid");
  const want = useSetting<Sort>(`sort.${kind}`, "roon");
  // Only TIDAL knows when songs and playlists were added. For albums hum keeps a record of its own.
  const when = list?.added ?? list?.seen, dates = list?.released?.some(Boolean) ? list.released : undefined;
  const by = (want === "added" && !when) || (want === "released" && !dates) ? "roon" : want;
  const back = useSetting(`back.${kind}`, false);
  const tiles = useTiles();
  const [q, setQ] = useVisit("q", "");
  const [round, setRound] = useState(seed);
  const [genre, setGenre] = useState<{ name: string; keep: Set<string> | null }>();
  const [inside, setInside] = useState(false);
  useEffect(() => void ((kind === "tracks" || kind === "composers") && need(kind)), [kind]);

  const songsHeard = useHeardSongs(), plays = useMemo(() => (kind === "artists" ? heardBy(history, list?.items ?? []) : kind === "tracks" ? songsHeard : heardAlbums(history, list?.items ?? [])), [history, kind, list, kind === "tracks" && songsHeard]);
  const shown = useMemo(() => {
    let l = list?.items ?? [];
    if (genre?.keep) l = l.filter((i) => genre.keep!.has(`${i.t}\u0001${i.s ?? ""}`));
    return sort(filter(l, q), by, back, { kind, seen: when, dated: !!list?.added, released: dates, heard: plays, seed: round });
  }, [list, q, by, back, plays, round, genre, kind]);

  const sign = useMemo(() => signs(shown, by, { kind, seen: when, released: dates, heard: plays }), [shown, by, kind, when, dates, plays]);
  const skip = useMemo(() => ({ sign: () => skips(shown, by, { kind, seen: when, released: dates, heard: plays }), unit: kind === "tracks" ? "songs" : kind === "radio" ? "stations" : kind }), [shown, by, kind, when, dates, plays]);

  const once = useRef(false);
  useLayoutEffect(() => {
    if (once.current) settle(document.querySelector(".lib .run, .shelfbox"));
    once.current = true;
  }, [look, by, back, round, genre?.keep]);

  const songs = usePlaylistSongs(kind === "playlists" && inside, q);
  const found = songs && q.trim() ? songs.hits : [];
  const can = kind === "tracks" || kind === "albums" || kind === "playlists";
  const pick = usePicks(kind, useMemo(() => (can && look !== "shelf" ? shown.map((i) => ({ k: i.i, at: at(kind, i) })) : []), [shown, kind, can, look]), { one: ({ tracks: "song", albums: "album", playlists: "playlist" } as Record<string, string>)[kind] });
  const pickFound = usePicks("found", useMemo(() => found.slice(0, 200).map((h, n) => ({ k: n, at: { ...h.ref, path: [...h.ref.path, step(h.item)] } })), [songs, q]));
  const id = `${kind}|${look}|${by}|${back}|${q}|${genre?.name}|${round}`;
  const total = list?.items.length ?? 0;

  const theirs = useTheirs(kind === "artists"), named = (i: Item) => (kind === "artists" ? { ...i, s: told(i, theirs?.get(i.i)?.songs.length) } : i);
  const onPlay = (i: Item) => (kind === "tracks" ? () => playOn(shown, i, (x) => at(kind, x), TITLES.tracks) : undefined);
  const tools = (
    <header className="tools">
      <h1>{TITLES[kind]}<Dot /></h1>
      {(kind === "composers" || (kind === "artists" && composers)) && <Segments label="Show" value={kind} onChange={(k) => go({ at: "list", kind: k })} options={[["artists", "Artists"], ["composers", "Composers"]]} />}
      <small className="count">{busy ? `Reading ${busy.done.toLocaleString()} of ${busy.total.toLocaleString()}` : shown.length === total ? total.toLocaleString() : `${shown.length.toLocaleString()} of ${total.toLocaleString()}`}</small>
      <span className="grow" />
      <Field id="filter" value={q} onChange={setQ} label={kind === "playlists" && inside ? "Filter playlists and songs" : `Filter ${TITLES[kind].toLowerCase()}`} />
      {kind === "albums" && <GenreFilter value={genre} onChange={setGenre} />}
      {kind === "playlists" && <button className={`btn ${inside ? "on" : ""}`} aria-pressed={inside} title="Look through the songs in every playlist too" onClick={() => setInside(!inside)}>Search inside</button>}
      <select aria-label="Sort by" title="Sort by" value={by} onChange={(e) => save(`sort.${kind}`, e.target.value)}>
        {SORTS[kind].filter(([v]) => (v !== "added" || when) && (v !== "released" || dates)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <span className="end">
        {by === "random" ? (
          <IconButton icon="dice" label="Shuffle the order again" onClick={() => setRound((seed = Math.floor(Math.random() * 1e9)))} />
        ) : (
          <IconButton icon="up" label={back ? "Reversed: click for the usual order" : "Reverse the order"} on={back} className={back ? "down" : ""} onClick={() => save(`back.${kind}`, !back)} />
        )}
        {kind === "tracks" && <KeepPlaying />}
        {kind === "tracks" && shown.length > 0 && <><button className="btn" title="From the top to the end of the list" onClick={() => void play(able(shown, get().marks).map((i) => at(kind, i)), "now", false, TITLES.tracks)}><Icon name="play" size={16} />{by === "roon" && !back && shown.length === total ? "Play" : <span>Play<span className="roomy"> in this order</span></span>}</button><button className="btn" title="All of these in a random order. Songs you heard or skipped in the last four weeks are less likely to come soon" onClick={() => void shuffle(shown, (i) => at(kind, i), TITLES.tracks)}>Shuffle</button></>}
        <Segments label="Layout" value={look} onChange={(v) => save(`view.${kind}`, v)} options={[["grid", "Covers", "grid"], ...(kind === "albums" ? [["shelf", "Shelf", "shelf"] as ["shelf", string, "shelf"]] : []), ["list", "List", "list"]]} />
        <LookButton kind={kind} />
        <IconButton icon="more" label="More" onClick={(e) => menuAt(e, [
          { label: kind === "albums" ? "Play a random album" : "Play something random", run: () => shown.length && play([at(kind, shown[Math.floor(Math.random() * shown.length)])]) },
          ...(kind === "albums" && list?.items.some((i) => i.v) ? [{ label: "Albums you have more than once", run: () => go({ at: "copies" }) }] : []),
          ...(kind === "artists" && list?.items.some((i) => i.al) ? [{ label: "Artists with the same name", run: () => go({ at: "namesakes" }) }] : []),
        ])} />
      </span>
    </header>
  );

  const empty = found.length ? null : <Empty kind={kind} busy={!!busy || (!all && !error)} error={error} filtered={total > 0} clear={() => (setQ(""), setGenre(undefined))} />;
  if (look === "shelf" && shown.length)
    return <>{tools}<Shelf key={id} items={shown} kind={kind} /></>;
  return (
    <>
      {tools}
      {songs && songs.done < songs.total && <p className="note">Reading playlists: {songs.done} of {songs.total}</p>}
      {found.length > 0 && (
        <div className="found">
          <h3>{found.length > 200 ? "More than 200 songs" : `${found.length} song${found.length === 1 ? "" : "s"}`} in your playlists</h3>
          {found.slice(0, 200).map((h, n) => pickFound(n, (
            <Row key={n} item={h.item} at={{ ...h.ref, path: [...h.ref.path, step(h.item)] }} cover meta={h.list} extra={[{ label: `Open ${h.list}`, run: () => go({ at: "page", ref: h.ref, title: h.list }) }]} />
          )))}
        </div>
      )}
      {look === "list" ? (
        <Rows key={id} id={id} n={shown.length} {...SONGS} sign={sign} skip={skip} height={() => 56} empty={empty}>
          {(n) => pick(shown[n].i, <Row item={named(shown[n])} at={at(kind, shown[n])} al={shown[n].on} cover meta={meta(shown[n], by, when, dates, plays)} best={list?.best?.[shown[n].i]} onPlay={onPlay(shown[n])} />)}
        </Rows>
      ) : (
        <Rows key={id} id={id} n={shown.length} min={tiles} gap={8} height={(w) => w + 46} skip={skip} empty={empty}>
          {(n, w) => pick(shown[n].i, <Tile item={named(shown[n])} at={at(kind, shown[n])} w={w} round={kind === "artists" || kind === "composers"} onPlay={onPlay(shown[n])} />)}
        </Rows>
      )}
    </>
  );
}

/** What a list is sorted by, shown at the end of the row. */
export function meta(i: Item, by: Sort, seen: number[] | undefined, dates: number[] | undefined, plays: Heard) {
  const h = plays.of(i);
  if (by === "most" && h) return `${h.n} play${h.n === 1 ? "" : "s"}`;
  if (by === "last" && h) return ago(h.last);
  if (by === "released" && dates?.[i.i]) return String(Math.floor(dates[i.i] / 10000));
  if (by === "added" && seen?.[i.i]) return ago(seen[i.i]);
}

function Empty({ kind, busy, error, filtered, clear }: { kind: Kind; busy: boolean; error?: string; filtered: boolean; clear: () => void }) {
  if (busy) return <div className="empty"><p>Reading your {TITLES[kind].toLowerCase()} from Roon…</p></div>;
  if (error) return <div className="empty"><p>{error}</p><button className="btn" onClick={() => refresh(kind)}>Try again</button></div>;
  if (filtered) return <div className="empty"><p>Nothing matches.</p><button className="btn" onClick={clear}>Clear the filter</button></div>;
  return <div className="empty"><p>Nothing here yet.</p><button className="btn" onClick={() => refresh(kind)}>Look again</button></div>;
}

/** Roon lists the albums of each genre, so picking one keeps only those. */
function GenreFilter({ value, onChange }: { value?: { name: string; keep: Set<string> | null }; onChange: (v?: { name: string; keep: Set<string> | null }) => void }) {
  const genres = use((s) => s.lists.genres?.items);
  const want = useRef("");
  if (!genres?.length) return null;
  const choose = async (name: string) => {
    want.current = name;
    const g = genres.find((x) => x.t === name);
    if (!g) return onChange(undefined);
    onChange({ name, keep: null });
    try {
      const top: Ref = { h: "genres", path: [step(g)] };
      const page = cached(top) ?? (await open(top, true));
      const albums = page.items.find((i) => /^albums$/i.test(i.t));
      const items = albums ? (await open({ ...top, path: [...top.path, step(albums)] }, true)).items : page.items.filter((i) => i.h === "list" && i.k);
      if (want.current === name) onChange({ name, keep: new Set(items.map((i) => `${i.t}\u0001${i.s ?? ""}`)) });
    } catch (e) {
      say(String(e), true);
      onChange(undefined);
    }
  };
  return (
    <select aria-label="Genre" title="Genre" value={value?.name ?? ""} onChange={(e) => choose(e.target.value)}>
      <option value="">Every genre</option>
      {genres.map((g) => <option key={g.i} value={g.t}>{g.t}</option>)}
    </select>
  );
}

// ---- Finding a song in the playlists ----

const lists = new Map<string, Page>();
/** Reads the playlists one at a time, in the background, the first time it's switched on. */
function usePlaylistSongs(on: boolean, q: string) {
  const all = use((s) => s.lists.playlists?.items);
  const [done, setDone] = useState(0);
  useEffect(() => {
    if (!on || !all) return;
    let stop = false;
    (async () => {
      for (const [n, p] of all.entries()) {
        const key = `${p.t}\u0001${p.s}`;
        if (!lists.has(key)) {
          try {
            lists.set(key, await open({ h: "playlists", path: [step(p)] }, true));
          } catch { /* gone, or offline: the others may still work */ }
        }
        if (stop) return;
        setDone(n + 1);
      }
    })();
    return () => void (stop = true);
  }, [on, all]);
  return useMemo(() => {
    if (!on || !all) return null;
    const words = plain(q).trim();
    const hits: { item: Item; ref: Ref; list: string }[] = [];
    if (words)
      for (const p of all) {
        const page = lists.get(`${p.t}\u0001${p.s}`);
        if (page && hits.length <= 200) for (const item of filter(page.items.filter((i) => i.s && playable(i)), q)) hits.push({ item, ref: page.ref, list: p.t });
      }
    return { hits, done, total: all.length };
  }, [on, all, q, done]);
}

// ---- The shelf ----

const SPINE = 68;
/** The side of an album: its cover blurred and darkened, over a soft reflection of the little
 *  cover at the foot. Drawn once, so that a shelf full of them scrolls easily. */
function Spine({ k, tall }: { k?: string; tall: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!k) return;
    const img = new Image();
    img.onload = () => {
      const c = ref.current, x = c?.getContext("2d");
      if (!c || !x) return;
      const S = SPINE, side = tall * 1.8;
      [c.width, c.height] = [S, tall];
      x.filter = "blur(16px) brightness(.52) saturate(1.25)";
      x.drawImage(img, (S - side) / 2, (tall - side) / 2, side, side);
      const soft = document.createElement("canvas"), y = soft.getContext("2d")!;
      [soft.width, soft.height] = [S, 2 * S];
      y.filter = "blur(5px) brightness(.85)";
      // Wider than the spine, so the blur has something to take from past the edges.
      const big = S * 1.3, off = (S - big) / 2;
      y.drawImage(img, off, S, big, big);
      y.scale(1, -1);
      y.drawImage(img, off, -S, big, big);
      y.setTransform(1, 0, 0, 1, 0, 0);
      y.filter = "none";
      y.globalCompositeOperation = "destination-in";
      const fade = y.createLinearGradient(0, 0, 0, 2 * S);
      fade.addColorStop(0, "transparent");
      fade.addColorStop(0.66, "#000");
      y.fillStyle = fade;
      y.fillRect(0, 0, S, 2 * S);
      x.filter = "none";
      x.drawImage(soft, 0, tall - 2 * S);
    };
    img.src = art(k, 120);
    return () => void (img.onload = null);
  }, [k, tall]);
  return <canvas ref={ref} width={1} height={1} />;
}

function Shelf({ items, kind }: { items: Item[]; kind: Kind }) {
  const box = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  // Kept out of React, as in Rows: it only draws again when other spines come into sight.
  const along = useRef(0), pulled = useRef<HTMLDivElement>(null), [, redraw] = useState(0), [turned] = useState(sideways);
  useEffect(() => () => void turned.stop(), [turned]);
  const playing = use((s) => s.zone?.now_playing?.image_key);
  const [out, setOut] = useState(() => Math.max(0, items.findIndex((i) => isOn(i, playing))));
  // The text under the shelf needs about 170 pixels, and less in a low window, where it's smaller.
  const tall = Math.max(110, Math.min(560, h - (h < 420 ? 122 : 190)));
  const it = items[out];
  useEffect(() => {
    const el = box.current?.firstElementChild;
    if (el && h) el.scrollLeft = out * SPINE - (w - tall) / 2;
  }, [h > 0]);
  const drawn = useRef<Span>(null), where = () => span(along.current - tall, w + tall, SPINE, items.length, drawn.current), { from, to } = where();
  useLayoutEffect(() => void (drawn.current = { from, to }));
  const under = () => `${Math.max(24, out * SPINE - along.current)}px`;
  const scrolled = (x: number) => {
    along.current = x;
    pulled.current?.style.setProperty("--at", under());
    const s = where();
    if (s.from !== drawn.current?.from || s.to !== drawn.current.to) redraw((n) => n + 1);
  };
  const left = (i: number) => i * SPINE + (i > out ? tall - SPINE : 0);
  const move = (by: number) => {
    const n = Math.min(items.length - 1, Math.max(0, out + by));
    turned.stop();
    setOut(n);
    box.current?.firstElementChild?.scrollTo({ left: n * SPINE - (w - tall) / 2, behavior: still() ? "auto" : "smooth" });
  };
  /** Takes one out, and moves the shelf along if it wouldn't all be in sight. */
  const pull = (n: number) => {
    turned.stop();
    setOut(n);
    const x = along.current, seen = n * SPINE - x, off = seen < 24 ? seen - 24 : Math.max(0, seen + tall + 24 - w);
    if (off) box.current?.firstElementChild?.scrollTo({ left: x + off, behavior: still() ? "auto" : "smooth" });
  };
  return (
    <div className="shelfbox" ref={box}>
      <div className="shelf" tabIndex={0} role="listbox" aria-label="Album shelf" style={{ height: tall + 34 }} onScroll={(e) => scrolled(e.currentTarget.scrollLeft)}
        onWheel={(e) => !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && turned.wheel(e.currentTarget, e, still())}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") move(1);
          else if (e.key === "ArrowLeft") move(-1);
          else if (e.key === "Enter") play([at(kind, it)]);
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}>
        <div style={{ width: (items.length - 1) * SPINE + tall, height: tall, position: "relative" }}>
          {items.slice(from, to).map((i, n) => {
            const me = from + n, open = me === out;
            return (
              <button key={i.i} role="option" aria-selected={open} aria-label={`${i.t}, ${i.s ?? ""}`} className={`spine ${open ? "open" : ""}`} tabIndex={-1}
                style={{ transform: `translateX(${left(me)}px)`, width: open ? tall : SPINE, height: tall }}
                onClick={() => (open ? openItem(at(kind, i), i) : pull(me))} onDoubleClick={() => play([at(kind, i)])} onContextMenu={(e) => menuAt(e, itemMenu(at(kind, i), i))}>
                {/* The little cover at the foot is as wide as the spine, so when that widens it grows into
                    the whole cover, and a sharper picture of the same lands on top. */}
                <Spine k={i.k} tall={tall} />
                <Cover k={i.k} size={60} className="foot" />
                <Leaving>{open && <Cover k={i.k} size={tall} className="front" />}</Leaving>
                <b>{i.t}</b>
              </button>
            );
          })}
          <i className="board" />
        </div>
      </div>
      {it && (
        <div className="pulled" ref={pulled} key={it.i} style={{ "--at": under() } as React.CSSProperties}>
          <div><h2>{song(it.t).t}</h2><p>{it.s}</p></div>
          <button className="btn main" onClick={() => play([at(kind, it)])}><Icon name="play" size={18} />Play</button>
          <button className="btn" onClick={() => play([at(kind, it)], "queue")}>Add to end of queue</button>
          <button className="btn" onClick={() => openItem(at(kind, it), it)}>Track list</button>
        </div>
      )}
    </div>
  );
}
