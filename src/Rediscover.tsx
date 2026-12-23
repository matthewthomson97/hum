// Music that has been out of sight: albums not heard in ages, and what was on older playlists.
import { useMemo, useState } from "react";
import { useHurry } from "./background";
import { Popup } from "./bits";
import { dated, useDiary, useFamiliar, useKnown, useNotDated, type Kept } from "./diary";
import { finder, mixed, today } from "./finding";
import { addedIn, gone, isNow, lost, travel, type Lost } from "./eras";
import { play, save, set, use } from "./store";
import { Append, Tile } from "./things";
import type { Item } from "./types";
import { albumRef, Grid, radio, SongGrid } from "./ways";

/** See `lost`. */
export function useLost(albums: Item[]): Lost[] {
  const eras = useDiary(), fam = useFamiliar(), known = useKnown(), history = use((s) => s.history), added = use((s) => s.lists.albums?.added);
  return useMemo(() => {
    const find = finder(albums), last = new Map<number, number>();
    for (const p of history) {
      const a = find(p);
      if (a) last.set(a.i, Math.max(last.get(a.i) ?? 0, p.at));
    }
    return lost(albums, { eras, history, last, fam, known, added, now: new Date(), seed: today() });
  }, [albums, eras, fam, known, history, added]);
}

const UNKNOWN = -1;
export function LostAlbums({ albums }: { albums: Item[] }) {
  useHurry("again");
  const l = useLost(albums), [year, setYear] = useState(0);
  const years = useMemo(() => {
    const n = new Map<number, number>();
    for (const x of l) if (x.year) n.set(x.year, (n.get(x.year) ?? 0) + 1);
    return [...n].sort((a, b) => a[0] - b[0]);
  }, [l]);
  const at = year === UNKNOWN || years.some(([y]) => y === year) ? year : 0, without = l.filter((x) => !x.year), shown = !at ? l : at === UNKNOWN ? without : l.filter((x) => x.year === at);
  const months = shown.some((x) => x.added);
  if (!l.length) return <p className="note">Nothing is lost: you’ve heard all of it lately.</p>;
  // The first of them are those with the most reason to be here.
  const some = shown.slice(0, 200).map((x) => x.album);
  return (
    <>
      <p className="acts wrap">
        <button className="btn main" onClick={() => play([albumRef(some[Math.floor(Math.random() * Math.min(40, some.length))])])}>Play one of these</button>
        <button className="btn" title="Ten whole albums of these, one after the other" onClick={() => radio(some, false)}>Album radio</button>
        <button className="btn" title="The songs of ten of these albums, mixed" onClick={() => radio(some, true)}>Shuffle</button>
      </p>
      {years.length > 1 && (
        <p className="acts wrap finer">
          <span>From</span>
          <button className={`btn small ${at ? "" : "on"}`} aria-pressed={!at} onClick={() => setYear(0)}>Any year</button>
          {years.map(([y, n]) => <button key={y} className={`btn small ${y === at ? "on" : ""}`} aria-pressed={y === at} onClick={() => setYear(y)}><span>{y}</span><small>{n.toLocaleString()}</small></button>)}
          {without.length > 0 && <button className={`btn small ${at === UNKNOWN ? "on" : ""}`} aria-pressed={at === UNKNOWN} title="Not on your playlists named after a time, and TIDAL doesn’t say when you added them" onClick={() => setYear(UNKNOWN)}><span>Not known</span><small>{without.length.toLocaleString()}</small></button>}
        </p>
      )}
      <Grid key={at} id={`lost ${at}`} n={shown.length} extra={months ? 40 : 20}>{(i, w) => <><Tile item={shown[i].album} at={albumRef(shown[i].album)} w={w} />{shown[i].added && <small className="why">{shown[i].added}</small>}{shown[i].why && <small className="why" title={shown[i].say ?? shown[i].why}>{shown[i].why}</small>}</>}</Grid>
    </>
  );
}

/** The playlist being looked at, for coming back to it. */
let chosen = "";

export function OldPlaylists() {
  useHurry("again");
  const eras = useDiary(), fam = useFamiliar(), known = useKnown(), history = use((s) => s.history), [name, setName] = useState(chosen), [deal, again] = useState(0);
  const old = useMemo(() => {
    const now = new Date();
    return eras.filter((e) => !isNow(e, now)).map((e) => ({ ...e, songs: gone(e, eras, history, fam, known, now, today() + deal) as Kept[] })).filter((e) => e.songs.length);
  }, [eras, history, fam, known, deal]);
  // A different one every day, until one is chosen.
  const e = old.find((x) => x.name === name) ?? mixed(old.map((x, i) => ({ i, t: x.name, x })), today())[0]?.x;
  const l = useMemo(() => (e?.songs ?? []).slice(0, 30).map((s) => ({ item: s, at: s.at, note: s.added && addedIn(s.added) })), [e]), refs = l.map((s) => s.at);
  const choose = <button className="btn" onClick={() => set({ popup: "eras" })}>Which playlists count</button>;
  if (!old.length) return <><p className="note">Nothing here yet. Everything on your playlists named after a time, like JAN-JUN 2026, is on your newest ones too, or they’re all recent.</p><p className="acts">{choose}</p></>;
  return (
    <>
      <p className="acts wrap finer">{old.map((x) => <button key={x.name} className={`btn small ${x === e ? "on" : ""}`} aria-pressed={x === e} onClick={() => setName((chosen = x.name))}><span>{x.name}</span><small>{x.songs.length}</small></button>)}</p>
      <p className="acts wrap">
        <button className="btn main" onClick={() => play(refs)}>Play these</button>
        <Append what={`these songs from ${e.name}`} add={() => play(refs, "queue")} />
        {e.songs.length > l.length && <button className="btn" onClick={() => again(deal + 1)}>Other songs</button>}
        {old.length > 1 && <button className="btn" title="A few songs from each of these playlists, from the oldest to the newest" onClick={() => play(travel(old).map((s) => s.at))}>Time travel</button>}
        {choose}
      </p>
      <SongGrid key={e.name} id={`old|${e.name}`} l={l} fill={30} />
    </>
  );
}

/** Which of the playlists named after a time to go by. */
export function EraPicker() {
  const lists = use((s) => s.lists.playlists), off = useNotDated(), l = useMemo(() => dated(lists), [lists]), now = new Date();
  return (
    <Popup title="Playlists that say what you played when" className="sources" onClose={() => set({ popup: null })}>
      <p className="note">Playlists named after a time, like JAN-JUN 2026. The ones you edited lately count as what you play now. The others are where forgotten music comes from.</p>
      <div className="pick">
        {l.map(({ item, ...e }) => <label key={item.i} className="check"><input type="checkbox" checked={!off.includes(item.t)} onChange={() => save("notdated", off.includes(item.t) ? off.filter((x) => x !== item.t) : [...off, item.t])} /><span>{item.t}</span><small>{isNow(e, now) ? "Now" : "Older"}</small></label>)}
      </div>
    </Popup>
  );
}
