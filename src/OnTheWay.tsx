// Above the library's songs and albums: what's saved on TIDAL and not in Roon yet. Songs can be played
// already, as Roon's search has all of TIDAL. They move into the list by themselves.
import { useState } from "react";
import { addLines } from "./Adding";
import { Columns, Cover, IconButton, menuAt } from "./bits";
import { Icon } from "./Icon";
import { Named } from "./Sounds";
import { ago, song } from "./logic";
import { go, lookFor, use, type MenuItem } from "./store";
import { Append, Artists, Best, playSong, songMenu, usePlaying, whoOf } from "./things";
import type { Coming, Kind } from "./types";

const MOST = 6;
export function OnTheWay({ kind }: { kind: "tracks" | "albums" }) {
  const l = use((s) => s.coming[kind]), [all, setAll] = useState(false), n = all ? l.length : Math.min(MOST, l.length);
  if (!l.length) return null;
  return (
    <section className="ontheway">
      <h3 className="filed">On the way from TIDAL<small>{kind === "tracks" && "You can play these already. "}They join the list once Roon has them.</small></h3>
      <Columns n={n}>{(i) => <One key={`${l[i].t}|${l[i].s}|${l[i].at}`} c={l[i]} album={kind === "albums"} />}</Columns>
      {n < l.length && <button className="btn small" onClick={() => setAll(true)}>Show all {l.length}</button>}
    </section>
  );
}

function One({ c, album }: { c: Coming; album: boolean }) {
  const { t } = song(c.t), al = c.al ?? undefined, find = () => go({ at: "search", q: `${c.t} ${c.s}` });
  const start = album ? find : () => void playSong({ t, a: c.s });
  const playing = usePlaying(!album && { t, a: c.s, al });
  const lines: MenuItem[] = album ? [{ label: "Find in Roon", run: find }] : [...songMenu({ t, a: c.s }), null, ...addLines([{ t, s: c.s, al }], "song", true), { label: "Find in Roon", run: find }];
  return (
    <div className={`row ${playing ? "playing" : ""}`} onContextMenu={(e) => menuAt(e, lines)} onDoubleClick={start}>
      <button className="lead" aria-label={album ? `Find ${t}` : `Play ${t}`} onClick={start}><Cover k={c.k ?? undefined} size={40} /><Icon name={album ? "search" : "play"} size={16} /></button>
      <span className="name"><Named on={playing}><b title={t}>{t}</b></Named><Artists names={album ? [c.s] : whoOf({ t, a: c.s, al }).split(", ")} title={c.s} album={al} /></span>
      {!album && <span className="from">{al && <small title={al}>{al}</small>}</span>}
      <Best t={t} a={c.s} al={al} tidal={c.best} />
      <small className="meta">{ago(c.at)}</small>
      {!album && <Append what={t} add={() => playSong({ t, a: c.s }, "queue")} />}
      <IconButton icon="more" label={`More for ${t}`} size={18} onClick={(e) => menuAt(e, lines)} />
    </div>
  );
}

/** Looks on TIDAL and in Roon at once. */
export function LookButton({ kind }: { kind: Kind }) {
  const [on, setOn] = useState(false), reading = use((s) => !!s.indexing[kind]), tidal = use((s) => !!s.tidal?.on), busy = on || reading;
  return <IconButton icon="refresh" className={busy ? "looking" : ""} disabled={busy} label={busy ? "Looking for new music…" : tidal ? "Look for new music on TIDAL and in Roon" : "Look for changes in Roon"} onClick={() => (setOn(true), void lookFor(kind).finally(() => setOn(false)))} />;
}
