// TIDAL's own mixes, in its order and under its names. Its terms ask for a link to it, for its picks
// to stay apart from everything else that's suggested, and for nothing of them to be stored: they're
// kept only while hum is open.
import { useEffect, useSyncExternalStore } from "react";
import { call } from "./api";
import { hurry, insist, slowly, useHurry } from "./background";
import { Cover } from "./bits";
import { Icon } from "./Icon";
import { four, plain, song } from "./logic";
import { sleeveKey } from "./sleeve";
import { showSettings, visit } from "./Settings";
import { get, go, play, putOn, use, useTiles } from "./store";
import { Append } from "./things";
import type { Item, Ref } from "./types";
import { SongGrid, Strip } from "./ways";

type Mix = { id: string; title: string; sub?: string; kind: "mix" | "discovery" | "new" | "list"; songs?: number };
type Song = { t: string; s?: string };
type Found = { item: Item; at: Ref };

type Kept = {
  mixes?: Mix[]; /** When TIDAL was last asked for them. */ at: number;
  /** The songs of each mix as TIDAL names them, and those whose list has to be read again. */
  songs: Map<string, Song[]>; stale: Set<string>;
  /** What Roon has each song as, or null when it doesn't have it. */
  found: Map<string, Found | null>;
  id?: string; error: string;
  /** Playlists of TIDAL's own that were opened because Roon gives none of their songs, the last one first. */
  lists: Mix[]; /** The one that's open now. */ open?: string;
};
const blank = (): Kept => ({ at: 0, songs: new Map(), stale: new Set(), found: new Map(), error: "", lists: [] });
let kept = blank(), going = false, version = 0;
const heard = new Set<() => void>(), listen = (f: () => void) => (heard.add(f), () => void heard.delete(f));
const tell = () => (version++, heard.forEach((f) => f()));
const useKept = () => (useSyncExternalStore(listen, () => version), kept);
/** Nothing of TIDAL's stays behind once it's disconnected. */
const forget = () => ((kept = blank()), (adding = []), insist("tidal", false), tell());
const nameOf = (s: Song) => `${s.t}\u0001${s.s ?? ""}`;
/** The songs from the first on that have been looked up, and what was found of them. */
function inside(id: string) {
  const songs = kept.songs.get(id), n = songs?.findIndex((s) => !kept.found.has(nameOf(s))) ?? 0, upTo = n < 0 ? songs!.length : n;
  return songs && { songs, n: upTo, found: songs.slice(0, upTo).flatMap((s) => kept.found.get(nameOf(s)) ?? []) };
}


/** Those of its songs that Roon has, as far as they've been looked up. */
const foundOf = (k: Kept, songs: Song[] = []): Item[] => songs.flatMap((s) => k.found.get(nameOf(s))?.item ?? []);

/** Whether there's enough for the picture of a mix, or nothing left to look up. */
const pictured = (k: Kept, id: string) => {
  const songs = k.songs.get(id);
  return !!songs && (!!four(foundOf(k, songs))?.includes("+") || songs.every((s) => k.found.has(nameOf(s))));
};

/** TIDAL makes new ones now and then; asking is cheap, and only what changed is looked up again. */
const HOUR = 3600e3;
/** The next thing to find out: the mixes, the songs of one, or one song in Roon. The mix that's
 *  open or being played comes first. */
async function next(k: Kept): Promise<boolean> {
  const picks = !!get().tidal?.recommends;
  if (picks && !k.lists.some((m) => m.id === k.open) && (!k.mixes || Date.now() - k.at > HOUR)) {
    const l = await call<Mix[]>("tidal_mixes");
    [k.mixes, k.at, k.stale] = [l, Date.now(), new Set(l.map((m) => m.id))];
    return true;
  }
  const first = [adding[0]?.id, k.open, k.id], all = [...k.lists, ...(k.mixes ?? [])], order = [...all].sort((a, b) => +first.includes(b.id) - +first.includes(a.id));
  // Then enough of each for the picture on its tile, and only then all the rest.
  for (const [m, whole] of [...order.map((m) => [m, first.includes(m.id)] as const), ...order.map((m) => [m, true] as const)]) {
    const songs = k.songs.get(m.id);
    if (!songs || k.stale.has(m.id)) {
      k.songs.set(m.id, await call<Song[]>("tidal_mix", { id: m.id }));
      k.stale.delete(m.id);
      return true;
    }
    const s = whole || !pictured(k, m.id) ? songs.find((x) => !k.found.has(nameOf(x))) : undefined;
    if (s) return k.found.set(nameOf(s), await call<Found | null>("find_song", { t: s.t, s: s.s ?? "" })), true;
  }
  // What's in none of them any more goes.
  const names = new Set([...all.flatMap((m) => k.songs.get(m.id) ?? []), ...adding.flatMap((a) => a.songs)].map(nameOf)), still = new Set(all.map((m) => m.id));
  for (const x of k.found.keys()) if (!names.has(x)) k.found.delete(x);
  for (const x of k.songs.keys()) if (!still.has(x)) k.songs.delete(x);
  return false;
}
/** Gets all of them ready, a step at a time. */
export async function readMixes() {
  const t = get().tidal;
  if (t && !t.on && kept.at) forget();
  if (going || !t?.on || (!t.recommends && !kept.lists.length)) return;
  going = true;
  const k = kept;
  k.error = "";
  try {
    while (k === kept && (await slowly("tidal", () => next(k)))) (tell(), void feed());
  } catch (e) {
    k.error = String(e);
  } finally {
    going = false;
    tell();
  }
  if (k !== kept) void readMixes();
}

// ---- Playing one that isn't all there yet ----

type Adding = { id: string; songs: Song[]; at: number; zone: string; since: number; n: number; names: Set<string> };
/** Mixes being played whose other songs join the queue as they're found, in TIDAL's order. */
let adding: Adding[] = [], feeding = false;
/** Whether something else was put on since, here or in another app. */
function replaced(a: Adding) {
  const s = get();
  if (a.n !== putOn.n) return true;
  return s.zone?.zone_id === a.zone && s.queue.length > 0 && Date.now() - a.since > 15000 && !s.queue.some((q) => a.names.has(plain(song(q.two_line.line1).t)));
}
async function feed() {
  if (feeding) return;
  feeding = true;
  while (adding.length) {
    const [a] = adding, s = a.songs[a.at];
    if (!s || replaced(a)) {
      adding = adding.slice(1);
      if (!adding.length) insist("tidal", false);
      tell();
      continue;
    }
    const f = kept.found.get(nameOf(s));
    if (f === undefined) break;
    a.at++;
    if (!f) continue;
    a.names.add(plain(song(f.item.t).t));
    await call("play", { refs: [f.at], act: "queue", zone: a.zone }).catch(() => {});
  }
  feeding = false;
}
/** Plays or adds what's there, and sees to the rest. */
async function playMix(id: string, act: "now" | "queue"): Promise<boolean> {
  const x = inside(id), zone = get().zone?.zone_id;
  if (!x) return false;
  const ok = await play(x.found.map((f) => f.at), act);
  if (ok && zone && x.n < x.songs.length) {
    adding = [...adding.filter((a) => a.id !== id || a.zone !== zone), { id, songs: x.songs, at: x.n, zone, since: Date.now(), n: putOn.n, names: new Set(x.found.map((f) => plain(song(f.item.t).t))) }];
    insist("tidal", true);
    void readMixes();
    void feed();
  }
  return ok;
}

/** The mixes as covers, each opening the page they're on. */
export function MixTiles({ open }: { open: () => void }) {
  const { mixes } = useKept(), tiles = useTiles();
  // It goes first until every one has its picture; the rest of the songs can wait.
  const bare = !mixes || mixes.some((m) => !pictured(kept, m.id));
  useEffect(() => void readMixes(), []);
  useEffect(() => {
    if (!bare) return;
    hurry("tidal", true);
    return () => hurry("tidal", false);
  }, [bare]);
  if (!mixes?.length) return <FromTidal />;
  return (
    <>
      <Strip n={mixes.length} min={tiles - 20}>
        {(i, w) => {
          const m = mixes[i], some = foundOf(kept, kept.songs.get(m.id));
          return (
            <div className="tile">
              <button className="open" aria-label={m.title} title={m.sub} onClick={() => ((kept.id = m.id), open())}>
                <Cover k={four(some) ?? sleeveKey(m.title, [])} size={w - 20} />
                <b>{m.title}</b>
                <small>{m.sub}</small>
              </button>
              {some.length > 0 && <span className="quick" style={{ top: w - 58 }}><button className="go" aria-label={`Play ${m.title}`} title="Play" onClick={() => void playMix(m.id, "now")}><Icon name="play" size={18} /></button></span>}
            </div>
          );
        }}
      </Strip>
      {credit}
    </>
  );
}
const credit = <p className="note">Picked for you by <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button>, and played through Roon.</p>;

/** The songs of a playlist of TIDAL's own, for one that Roon shows without them. */
export function TidalList({ id, title, n }: { id: string; title: string; n: number }) {
  const { lists, error } = useKept(), list = lists.find((m) => m.id === id);
  useHurry("tidal");
  useEffect(() => {
    const k = kept, playing = new Set(adding.map((a) => a.id));
    k.open = id;
    // The last few stay, and those still being added to the queue.
    k.lists = [{ id, title, kind: "list" as const, songs: n }, ...k.lists.filter((m) => m.id !== id)].filter((m, i) => i < 5 || playing.has(m.id));
    tell();
    void readMixes();
    return () => void (k.open === id && (k.open = undefined));
  }, [id]);
  return (
    <>
      <p className="note">Roon isn’t giving the songs of this playlist, so they come from <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button> and play through Roon.</p>
      {list && <Songs key={id} mix={list} />}
      {error && <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={() => void readMixes()}>Try again</button></p>}
    </>
  );
}

export function FromTidal() {
  const t = use((s) => s.tidal), ready = !!t?.on && t.recommends;
  const settings = <button className="btn" onClick={() => (showSettings("library"), go({ at: "settings" }))}>Open Settings</button>;
  if (!t) return null;
  if (!t.on) return <p className="acts wrap offline"><span>Connect hum to TIDAL to see the mixes it makes for you.</span>{settings}</p>;
  if (!ready) return <p className="acts wrap offline"><span>TIDAL hasn’t let hum see your mixes. Switch on <code>recommendations.read</code> for your app at TIDAL, then disconnect and connect again.</span>{settings}</p>;
  return (
    <>
      <Mixes />
      {credit}
    </>
  );
}

function Mixes() {
  const { mixes, id, error } = useKept();
  useHurry("tidal");
  useEffect(() => void readMixes(), []);
  const failed = error && <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={() => void readMixes()}>Try again</button></p>;
  if (!mixes) return failed || <p className="note looking">Asking TIDAL for your mixes…</p>;
  const mix = mixes.find((m) => m.id === id) ?? mixes[0];
  if (!mix) return <p className="note looking">TIDAL has no mixes for you yet. It makes them once you’ve played enough there.</p>;
  kept.id = mix.id;
  return (
    <>
      <p className="acts wrap finer">{mixes.map((m) => <button key={m.id} className={`btn small ${m === mix ? "on" : ""}`} aria-pressed={m === mix} title={m.sub} onClick={() => ((kept.id = m.id), tell())}><span>{m.title}</span>{!!m.songs && <small>{m.songs}</small>}</button>)}</p>
      <Songs key={mix.id} mix={mix} />
      {failed}
    </>
  );
}

function Songs({ mix }: { mix: Mix }) {
  const now = inside(mix.id);
  if (!now) return kept.error ? null : <p className="note looking">Reading {mix.title}…</p>;
  const { songs, found, n } = now, busy = n < songs.length, missing = n - found.length, more = adding.some((a) => a.id === mix.id);
  return (
    <>
      <p className="acts wrap offline">
        <button className="btn main" title={busy ? "Starts with the songs found so far. The others follow as they’re found" : undefined} disabled={!found.length} onClick={() => void playMix(mix.id, "now")}>Play all</button>
        {found.length > 0 && <Append what={mix.title} add={() => playMix(mix.id, "queue")} />}
        <span role="status">{busy ? (kept.error ? "" : `Finding the songs in Roon, ${n} of ${songs.length}${more ? ". They join the queue as they’re found" : ""}`) : !songs.length ? "TIDAL has nothing in this one right now." : !found.length ? "Roon has none of these songs. Is TIDAL signed in there?" : missing ? `${missing} ${missing === 1 ? "song isn’t" : "songs aren’t"} in Roon` : mix.sub}</span>
      </p>
      <SongGrid id={`tidal|${mix.id}`} l={found} fill={songs.length} />
    </>
  );
}
