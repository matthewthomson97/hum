// TIDAL's own mixes, in its order and under its names. Its terms ask for a link to it, for its picks
// to stay apart from everything else that's suggested, and for nothing of them to be stored: they're
// kept only while hum is open.
import { useEffect, useMemo, useState } from "react";
import { call } from "./api";
import { today } from "./finding";
import { showSettings, visit } from "./Settings";
import { go, play, use } from "./store";
import { Append, Row } from "./things";
import { usePicks } from "./select";
import type { Item, Ref } from "./types";

type Mix = { id: string; title: string; sub?: string; kind: "mix" | "discovery" | "new"; songs?: number };
type Song = { t: string; s?: string };
type Found = { item: Item; at: Ref };
/** The songs of a mix as TIDAL names them, and the ones Roon has. `n` is how many were looked up. */
type Inside = { songs: Song[]; found: Found[]; n: number };

type Kept = { day: number; mixes?: Mix[]; inside: Map<string, Inside>; id?: string };
let kept: Kept = { day: 0, inside: new Map() };
const fresh = (): Kept => (kept.day === today() ? kept : (kept = { day: today(), inside: new Map() }));
/** Nothing of TIDAL's stays behind once it's disconnected. */
const forget = () => (kept = { day: 0, inside: new Map() });

/** Covers of the songs found so far, for its tile on Discover. */
export const tidalCovers = (): string[] => [...new Set([...kept.inside.values()].flatMap((x) => x.found.flatMap((f) => f.item.k ?? [])))].slice(0, 9);

export function FromTidal() {
  const t = use((s) => s.tidal), ready = !!t?.on && t.recommends;
  useEffect(() => {
    if (t && !t.on) forget();
  }, [t?.on]);
  const settings = <button className="btn" onClick={() => (showSettings("library"), go({ at: "settings" }))}>Open Settings</button>;
  if (!t) return null;
  if (!t.on) return <p className="acts wrap offline"><span>Connect hum to TIDAL to see the mixes it makes for you.</span>{settings}</p>;
  if (!ready) return <p className="acts wrap offline"><span>TIDAL hasn’t let hum see your mixes. Switch on <code>recommendations.read</code> for your app at TIDAL, then disconnect and connect again.</span>{settings}</p>;
  return (
    <>
      <Mixes />
      <p className="note">Picked for you by <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button>, and played through Roon.</p>
    </>
  );
}

function Mixes() {
  const [mixes, setMixes] = useState(fresh().mixes), [id, setId] = useState(kept.id), [error, setError] = useState(""), [turn, again] = useState(0);
  useEffect(() => {
    if (mixes) return;
    let stop = false;
    setError("");
    call<Mix[]>("tidal_mixes").then((l) => !stop && setMixes((fresh().mixes = l)), (e) => !stop && setError(String(e)));
    return () => void (stop = true);
  }, [turn]);
  if (error) return <Failed error={error} again={() => again(turn + 1)} />;
  if (!mixes) return <p className="note looking">Asking TIDAL for your mixes…</p>;
  const mix = mixes.find((m) => m.id === id) ?? mixes[0];
  if (!mix) return <p className="note looking">TIDAL has no mixes for you yet. It makes them once you’ve played enough there.</p>;
  return (
    <>
      <p className="acts wrap finer">{mixes.map((m) => <button key={m.id} className={`btn small ${m === mix ? "on" : ""}`} aria-pressed={m === mix} title={m.sub} onClick={() => setId((kept.id = m.id))}><span>{m.title}</span>{!!m.songs && <small>{m.songs}</small>}</button>)}</p>
      <Songs key={mix.id} mix={mix} />
    </>
  );
}

const Failed = ({ error, again }: { error: string; again: () => void }) => <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={again}>Try again</button></p>;

function Songs({ mix }: { mix: Mix }) {
  const [now, setNow] = useState(fresh().inside.get(mix.id)), [error, setError] = useState(""), [turn, again] = useState(0);
  useEffect(() => {
    let stop = false;
    const { inside } = fresh();
    (async () => {
      setError("");
      let i = inside.get(mix.id) ?? { songs: await call<Song[]>("tidal_mix", { id: mix.id }), found: [], n: 0 };
      const keep = (x: Inside) => (inside.set(mix.id, (i = x)), !stop && setNow(x));
      keep(i);
      // One at a time, as each is a search in Roon. Left halfway, it carries on from there the next time.
      while (!stop && i.n < i.songs.length) {
        const f = await call<Found | null>("find_song", i.songs[i.n]);
        if (!stop) keep({ ...i, found: f ? [...i.found, f] : i.found, n: i.n + 1 });
      }
    })().catch((e) => !stop && setError(String(e)));
    return () => void (stop = true);
  }, [turn]);
  const pick = usePicks(`tidal|${mix.id}`, useMemo(() => (now?.found ?? []).map((f, i) => ({ k: i, at: f.at })), [now]));
  const failed = error && <Failed error={error} again={() => again(turn + 1)} />;
  if (!now) return failed || <p className="note looking">Reading {mix.title}…</p>;
  const { songs, found, n } = now, busy = n < songs.length, refs = found.map((f) => f.at), missing = n - found.length;
  return (
    <>
      <p className="acts wrap offline">
        <button className="btn main" disabled={busy || !refs.length} onClick={() => play(refs)}>Play all</button>
        {!busy && refs.length > 0 && <Append what={mix.title} add={() => play(refs, "queue")} />}
        <span role="status">{busy ? (error ? "" : `Finding the songs in Roon, ${n} of ${songs.length}`) : !songs.length ? "TIDAL has nothing in this one right now." : !found.length ? "Roon has none of these songs. Is TIDAL signed in there?" : missing ? `${missing} ${missing === 1 ? "song isn’t" : "songs aren’t"} in Roon` : mix.sub}</span>
      </p>
      {failed}
      <div className="cuts">{found.map((f, i) => pick(i, <Row key={i} item={f.item} at={f.at} cover />))}</div>
    </>
  );
}
