// Albums, songs and the rest as they appear in lists, and what a click on them does.
import { Fragment, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { addLines } from "./Adding";
import { isAlbum, isMine, wishOf } from "./wishes";
import { Icon, type IconName } from "./Icon";
import { Cover, menuAt } from "./bits";
import { entries, peopleIn } from "./artists";
import { Named } from "./Sounds";
import { isSame } from "./versions";
import { useBest } from "./best";
import { able, markOf, why } from "./unplayable";
import { namesIn, performersIn, plain, song } from "./logic";
import { Ring } from "./Ring";
import { albumOf, openAlbum } from "./record";
import { ask, chooseSleeve, get, go, openArtist, play, save, say, set, setting, use, useSetting, useStarting, type MenuItem } from "./store";
import type { Act, Found, Item, Ref } from "./types";

/** For an artist who stands for several, the way to the one in front: Roon only knows that by its own line. */
export const step = (i: Item) => ((x) => ({ i: x.i, t: x.t, s: x.s }))(i.same?.[0] ?? i);
export const under = (r: Ref, i: Item): Ref => i.at ?? ({ ...r, path: [...r.path, step(i)] });
export const playable = (i: Item) => i.h === "action_list" || i.h === "action";

export function openItem(ref: Ref, i: Item) {
  // A radio station can only be played. For songs, Settings says what a click does.
  if (playable(i)) play([ref], i.h === "action" ? "now" : setting<Act>("tap", "now"));
  else go({ at: "page", ref, title: i.t, sub: i.s, image: i.k });
}

/** Plays a song in a list, and what comes after it there. With that switched off, or when Settings
 *  has a click do something else, it's only the song. */
export function playOn(l: Item[], i: Item, at: (i: Item) => Ref, from: string) {
  if (i.h !== "action_list" || !setting("playon", true) || setting<Act>("tap", "now") !== "now") return openItem(at(i), i);
  return playFromHere(l, i, at, from);
}
export const playFromHere = (l: Item[], i: Item, at: (i: Item) => Ref, from: string) => void play([i, ...able(l.slice(l.indexOf(i) + 1).filter((x) => x.h === "action_list"), get().marks)].map(at), "now", false, from);
/** Switches that on and off, above a list of songs. */
export function KeepPlaying() {
  const on = useSetting("playon", true), tap = useSetting<Act>("tap", "now");
  if (tap !== "now") return null;
  return <button className={`btn ${on ? "on" : ""}`} aria-pressed={on} title={on ? "Clicking a song plays it and goes on with the songs below it, in this order. Click to play only the song itself" : "Clicking a song plays only that one. Click to go on with the songs below it"} onClick={() => void save("playon", !on)}>Keep playing</button>;
}

/** What Roon has yet to pick up from TIDAL fades in and out. */
const onWay = (i: Item) => (i.way === undefined ? "" : "onway"), wayHint = (i: Item) => (i.way === undefined ? undefined : "On its way from TIDAL to your library in Roon. You can play it already");

/** One of the library's artists, and not something of theirs. */
const isArtist = (ref: Ref, i: Item) => ref.h === "artists" && ref.path.length === 1 && !playable(i);

const ACTS: [Act, string][] = [["now", "Play now"], ["shuffle", "Shuffle"], ["next", "Play next"], ["queue", "Add to end of queue"], ["radio", "Start radio"]];
/** The way to the album a song is on. Which one that is is only looked up once it's clicked. */
function toAlbum(l: { t: string; a: string; al?: string; k?: string }): MenuItem {
  return { label: "Go to album", more: l.al || albumOf(l)?.t, run: () => void openAlbum(l) };
}
/** The way to everybody in a line, each on their own. */
export const toArtists = (names: string[], album?: string): MenuItem[] => names.slice(0, 6).map((s) => ({ label: `Go to ${s}`, run: () => openArtist(s, album) }));
/** `al` is a song's album where that's known, and false on the album's own page. */
export function itemMenu(ref: Ref, i: Item, extra: MenuItem[] = [], al?: string | false, by?: string): MenuItem[] {
  const isSong = playable(i), radio = i.h === "action";
  const acts = ACTS.filter(([a]) => (radio ? a === "now" : !(isSong && a === "shuffle"))).map(([a, label]) => ({ label, run: () => void play([ref], a) }));
  const more: MenuItem[] = [...extra];
  const mine = i.way !== undefined || isMine(ref), album = isAlbum(ref, i), wish = (isSong && !radio) || album ? wishOf(ref, by, al || undefined) : undefined;
  if (wish) more.push(...addLines([album ? { t: i.t, s: wish.s } : wish], album ? "album" : "song", mine));
  if (!isSong) more.push({ label: "Open", run: () => openItem(ref, i) });
  if (isSong && !radio && al !== false) more.push(toAlbum({ t: i.t, a: i.s ?? "", al, k: i.k }));
  if (i.s && (isSong ? !radio : ref.h === "albums" || /albums/i.test(ref.path[0]?.t ?? ""))) {
    more.push(...toArtists(isSong ? performing({ t: i.t, a: i.s, al: al || undefined, k: i.k }, by) : albumBy(i.s), isSong ? al || undefined : i.t));
  }
  const list = ref.h === "playlists" && ref.path.length === 1 ? get().lists.playlists?.items.find((p) => p.t === i.t) : undefined;
  if (list?.was) {
    const mine = !!list.k?.startsWith("own:");
    more.push({ label: mine ? "Use the original cover" : "Use hum’s cover", run: () => chooseSleeve(i.t, !mine) });
  }
  if (isArtist(ref, i)) more.push({ label: "Same as another artist…", run: () => set({ popup: "people", person: get().lists.artists?.items.find((a) => entries(a).some((x) => x.i === step(i).i)) }) });
  return more.length ? [...acts, null, ...more] : acts;
}

/** The same menu, where something is shown in a way of its own. */
export const menuFor = (e: MouseEvent, ref: Ref, i: Item, extra?: MenuItem[]) => menuAt(e, itemMenu(ref, i, extra));

const none: Item[] = [];
type Song = { t: string; a: string };
/** A song that's only known by its name, from the queue or the history. Songs have no address of
 *  their own in Roon, so it's found again by searching. */
export async function playSong({ t, a }: Song, act: Act = "now", quiet = false): Promise<boolean> {
  let r: Found | undefined;
  // Title and artist together first; some names only turn up by the title alone.
  for (const q of [`${t} ${a}`, t]) {
    r = await ask<Found>("search", { q, each: 20 });
    const g = r?.groups.find((x) => /^tracks$/i.test(x.title)), same = g?.items.filter((x) => plain(song(x.t).t) === plain(song(t).t)) ?? [];
    const i = same.find((x) => plain(x.s ?? "") === plain(a)) ?? same[0];
    if (g && i) return play([{ h: "search", input: r!.q, path: [g.step, step(i)] }], act, quiet);
  }
  if (r && !quiet) say(`Couldn't find “${t}” in Roon.`, true);
  return false;
}
export const songMenu = (p: Song): MenuItem[] => ACTS.filter(([a]) => a === "now" || a === "next" || a === "queue").map(([a, label]) => ({ label, run: () => void playSong(p, a) }));
/** For what's playing now, or waiting in the queue. */
export const songLines = (l: { line1: string; line2?: string; line3?: string }, k?: string): MenuItem[] => [...songMenu({ t: l.line1, a: l.line2 ?? "" }), null, ...(l.line2 ? addLines([{ t: song(l.line1).t, s: l.line2, al: l.line3 }], "song") : []), toAlbum({ t: l.line1, a: l.line2 ?? "", al: l.line3, k }), ...toArtists(performing({ t: l.line1, a: l.line2 ?? "", al: l.line3, k }), l.line3)];
export const lineMenu = (e: MouseEvent, l: { line1: string; line2?: string; line3?: string }, k?: string) => menuAt(e, songLines(l, k));

/** Adds to the end of the queue in one click, and says so where it was clicked. */
export function Append({ what, add }: { what: string; add: () => Promise<boolean> }) {
  const [at, setAt] = useState<"" | "busy" | "done">(""), used = useRef(false);
  useEffect(() => {
    if (at !== "done") return;
    const t = setTimeout(() => setAt(""), 1600);
    return () => clearTimeout(t);
  }, [at]);
  return (
    <button className={`ib append ${at} ${used.current ? "used" : ""}`} aria-label={`Add ${what} to end of queue`} title="Add to end of queue" disabled={at === "busy"} onDoubleClick={(e) => e.stopPropagation()}
      onClick={async () => ((used.current = true), setAt("busy"), setAt((await add()) ? "done" : ""))}>
      <Ring on={at === "busy"} playing={at === "done"} />
      <Icon key={at} name={at === "done" ? "check" : "append"} size={18} />
    </button>
  );
}

/** Whether this very song is the one playing. */
export const usePlaying = (w: false | { t: string; a?: string; al?: string; k?: string }) => use((s) => !!w && !!s.shown && isSame(s.shown.three_line, w, !!w.k && w.k === s.shown.image_key));

/** Whether an album is the one playing, in any of its versions. */
export const isOn = (i: Item, k?: string) => !!k && (i.k === k || !!i.v?.some((x) => x.k === k));

export function Tile({ item, at, w, round, note, onPlay }: { item: Item; at: Ref; w: number; round?: boolean; /** What to say under its name, in place of who it's by. */ note?: string; onPlay?: () => void }) {
  // An artist can have the cover of an album, so it goes by name.
  const playing = use((s) => (round ? !!s.shown?.three_line.line2?.split(/, | \/ /).includes(item.t) : isOn(item, s.shown?.image_key)));
  const menu = (e: MouseEvent) => menuAt(e, itemMenu(at, item));
  // The same ripple as the big play button, until it's heard.
  const [busy, setBusy] = useState(false), [mine, setMine] = useState(false), starting = useStarting();
  const start = async () => (setBusy(true), setMine(true), await (onPlay ? onPlay() : play([at])), setBusy(false));
  useEffect(() => void (!busy && !starting && setMine(false)), [busy, starting]);
  return (
    <div className={`tile ${playing ? "playing" : ""} ${round ? "round" : ""} ${onWay(item)}`} title={wayHint(item)} onContextMenu={menu}>
      <button className="open" onClick={onPlay ?? (() => openItem(at, item))} aria-label={`${item.t}${item.s ? `, ${item.s}` : ""}`}>
        <Cover k={item.k} size={w - 20} />
        <Named on={playing}><b title={item.t}>{item.t}</b></Named>
        <small title={note ?? item.s}>{note ?? item.s}</small>
      </button>
      <span className="quick" style={{ top: w - 58 }}>
        <button aria-label={`More for ${item.t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
        <button className="go" aria-label={`Play ${item.t}`} title="Play" onClick={start}><Icon name="play" size={18} /><Ring on={busy || (mine && starting)} playing={playing} /></button>
      </span>
    </div>
  );
}

/** A song as a large cover, with who it's by underneath. */
export function SongTile({ item, at, w }: { item: Item; at: Ref; w: number }) {
  const { t } = song(item.t), artists = use((s) => s.lists.artists?.items);
  const now = usePlaying({ t, a: item.s, k: item.k });
  const by = useMemo(() => performing({ t, a: item.s ?? "", k: item.k }), [artists, item.s, t, item.k]), who = by.join(", ");
  const menu = (e: MouseEvent) => menuAt(e, itemMenu(at, item));
  const [busy, setBusy] = useState(false), [mine, setMine] = useState(false), starting = useStarting();
  const start = async () => (setBusy(true), setMine(true), await play([at], setting<Act>("tap", "now")), setBusy(false));
  useEffect(() => void (!busy && !starting && setMine(false)), [busy, starting]);
  return (
    <div className={`tile tune ${now ? "playing" : ""}`} onContextMenu={menu}>
      <button className="open" onClick={start} aria-label={`Play ${t}${who ? `, ${who}` : ""}`}>
        <Cover k={item.k} size={w - 20} />
        <Named on={now}><b title={t}>{t}</b></Named>
      </button>
      <Artists names={by} title={item.s} album={() => albumOf({ t, a: item.s ?? "", k: item.k })?.t} />
      <span className="quick" style={{ top: w - 58 }}>
        <Append what={t} add={() => play([at], "queue")} />
        <button aria-label={`More for ${t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
        <button className="go" aria-label={`Play ${t}`} title="Play" onClick={start}><Icon name="play" size={18} /><Ring on={busy || (mine && starting)} playing={now} /></button>
      </span>
    </div>
  );
}

/** The quality a song can be had in, on its row, or a sign that it most likely can't be played.
 *  Nothing where it isn't known. */
export function Best({ t, a, al, tidal }: { t: string; a?: string; al?: string; tidal?: string | null }) {
  const l = useBest({ t, a: a ?? "", al }, tidal), mark = use((s) => markOf(s.marks, t, a ?? ""));
  if (mark) return <span className="best"><span className="cant" role="img" aria-label={why(mark)} title={why(mark)}><Icon name="cant" size={16} /></span></span>;
  return l.length ? <span className="best">{l.map((x) => <small key={x.t} className={`tag q-${x.q}`} title={x.about}>{x.t}</small>)}</span> : null;
}

/** The people to show under a song. Roon also names its writers and producers, often first. */
export const whoOf = (l: Credited, lead?: string): string => performing(l, lead).join(", ");
type Credited = { t: string; a: string; al?: string; k?: string };
/** The same people, one by one. */
export function performing(l: Credited, lead = albumOf(l)?.s): string[] {
  return l.a ? performersIn(l.a, l.t, lead, peopleIn(get().lists.artists?.items ?? none).names) : [];
}
/** Everybody an album is by. */
export const albumBy = (line: string): string[] => namesIn(line, peopleIn(get().lists.artists?.items ?? none).names, line);

/** Who something is by, where each name opens that artist. */
export function Artists({ names, album, title, className = "", most = 3, melt, to }: { names: string[]; /** Tells people with one name apart. */ album?: string | (() => string | undefined); title?: string; className?: string; /** How many there's room for. */ most?: number; melt?: string; /** Where a name goes, if not to the artist's page. */ to?: (n: number) => void }) {
  const open = (n: string, i: number) => to ? to(i) : openArtist(n, typeof album === "function" ? album() : album), all = names.join(", ");
  if (!names.length) return null;
  if (names.length === 1) return <button className={`link ${className}`} data-melt={melt} title={title ?? all} onClick={() => open(all, 0)}>{all}</button>;
  return (
    <span className={`link several ${className}`} data-melt={melt} title={title ?? all}>
      {names.slice(0, most).map((n, i) => <Fragment key={i}>{i > 0 && <i>, </i>}<button onClick={() => open(n, i)}>{n}</button></Fragment>)}
      {names.length > most && <i>, …</i>}
    </span>
  );
}
/** The same for an album. */
export function AlbumArtists({ line, ...rest }: { line: string; album: string; className?: string; most?: number }) {
  const artists = use((s) => s.lists.artists?.items);
  return <Artists names={useMemo(() => albumBy(line), [artists, line])} {...rest} />;
}

/** For what isn't a song and has no cover: a genre, or a way further in. */
const sign = (i: Item, at: Ref): IconName => (/^albums$/i.test(i.t) ? "disc" : /^artists$/i.test(i.t) ? "person" : at.h === "genres" ? "tag" : "folder");

type RowProps = {
  item: Item; at: Ref; n?: string; cover?: boolean; extra?: MenuItem[]; onPlay?: () => void; meta?: string;
  /** What TIDAL has it in. */
  best?: string | null;
  /** Whose album it's on. */
  by?: string;
  /** The album it's on, where the list knows. */
  al?: string;
  /** On that album's own page, which needn't say so on every song. */
  home?: boolean;
  /** What to say in place of the album, for a song from outside the library. */
  fresh?: string;
};
export function Row({ item, at, n, cover, extra, onPlay, meta, best, by, al, home, fresh }: RowProps) {
  const { t } = song(item.t), isSong = playable(item) && item.h !== "action", albums = use((s) => s.lists.albums?.items), artists = use((s) => s.lists.artists?.items);
  const mine = useMemo(() => (isSong && !home ? albumOf({ t, a: item.s ?? "", al, k: item.k }) : undefined), [albums, isSong, home, t, item.s, al, item.k]);
  const who = useMemo(() => (isSong ? performing({ t, a: item.s ?? "" }, by ?? mine?.s) : []), [artists, mine, isSong, t, item.s, by]), on = al ?? mine?.t;
  const album = !isSong && at.h === "albums" && at.path.length === 1, heard = usePlaying(isSong && { t, a: item.s ?? by, al: on, k: item.k }), now = use((s) => album && isOn(item, s.shown?.image_key)) || heard;
  const go = onPlay ?? (() => openItem(at, item));
  const menu = (e: MouseEvent) => menuAt(e, itemMenu(at, item, extra, home ? false : al, by));
  return (
    <div className={`row ${now ? "playing" : ""} ${onWay(item)}`} title={wayHint(item)} onContextMenu={menu} onDoubleClick={() => playable(item) && go()}>
      <button className="lead" aria-label={playable(item) ? `Play ${t}` : `Open ${t}`} onClick={go}>
        {cover ? <Cover k={item.k} size={40} /> : <i>{playable(item) ? n : <Icon name={sign(item, at)} size={18} />}</i>}
        {playable(item) && <Icon name="play" size={16} />}
      </button>
      <span className="name" onClick={() => !playable(item) && go()}>
        <Named on={now}><b title={t}>{t}</b></Named>
        {isSong ? <Artists names={who} title={item.s} album={on} /> : item.s && <small>{item.s}</small>}
      </span>
      {isSong && !home && <span className="from">{fresh ? <small className="newto"><i className="dot" />{fresh}</small> : on && <button className="link" title={on} onClick={() => void openAlbum({ t, a: item.s ?? "", al: on, k: item.k })}>{on}</button>}</span>}
      {isSong && <Best a={item.s ?? by} t={t} al={on} tidal={best} />}
      {meta && <small className="meta">{meta}</small>}
      {(playable(item) ? isSong : at.path.length === 1 && /^(albums|playlists)$/.test(at.h)) && <Append what={t} add={() => play([at], "queue")} />}
      <button className="ib" aria-label={`More for ${t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
    </div>
  );
}

/** The song playing: its artist and album open their pages. Named are those who play on it, as in
 *  the lists, and not its writers and producers; the tooltip has them all. */
export function Credits({ t, artist, album, melts }: { t: string; artist?: string; album?: string; melts?: boolean }) {
  const albums = use((s) => s.lists.albums?.items), artists = use((s) => s.lists.artists?.items);
  const who = useMemo(() => performing({ t, a: artist ?? "", al: album }), [t, artist, album, albums, artists]);
  return (
    <>
      <Artists className="artist" names={who} title={artist} album={album} melt={melts ? `artist ${artist}` : undefined} />
      {album && <button className="link album" data-melt={melts ? `album ${album}` : undefined} title={album} onClick={() => void openAlbum({ t: "", a: artist ?? "", al: album })}>{album}</button>}
    </>
  );
}
