// Settings, Sync: history and settings kept alike on all the computers hum is on.
import { useEffect, useRef, useState } from "react";
import { ago } from "./logic";
import { CALLS, OTHER, PC } from "./platform";
import { ask, use } from "./store";
import type { Peer } from "./types";

const grouped = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

const plays = (n: number) => `${n.toLocaleString()} play${n === 1 ? "" : "s"}`;

/** Draws again now and then, for what's told as time that has passed. */
function useNow(ms: number) {
  const [now, set] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => set(Date.now() / 1000), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function SyncPage() {
  const t = use((s) => s.together);
  if (!t) return null;
  return t.pairing ? <Pairing /> : t.peers.length ? <Paired /> : <Alone />;
}

function Alone() {
  return (
    <>
      <section className="part">
        <p>With hum on more than one computer, all of them can have the same history, stats, mood playlists and settings. They find each other on your home network and talk directly, locked with keys only they have. Nothing goes over the internet.</p>
      </section>
      <section className="part">
        <h3>Pair them, once</h3>
        <p className="note">Open this page on both. Show a code on one, and type it on the other. It doesn't matter which.</p>
        <Code />
      </section>
      <What />
    </>
  );
}

/** Both ways to pair with another computer. */
function Code() {
  const error = use((s) => s.together?.error), [code, setCode] = useState("");
  const digits = code.replace(/\D/g, "");
  return (
    <>
      {error && <p className="note" role="alert"><b>{error}</b></p>}
      <div className="line"><span><b>Show a code here</b><small>Then type it in hum on {CALLS ? `your ${OTHER}` : "the other computer"}</small></span><button className="btn" onClick={() => ask("together_show")}>Show a code</button></div>
      <form className="line" onSubmit={(e) => (e.preventDefault(), digits.length === 6 && void ask("together_type", { code: digits }))}>
        <span><b>Type a code here</b><small>The one the other computer shows</small></span>
        <span className="field pin"><input aria-label="The code the other computer shows" value={digits.length > 3 ? grouped(digits) : digits} placeholder="000 000" inputMode="numeric" autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /></span>
        <button className="btn main" disabled={digits.length !== 6}>Pair</button>
      </form>
      {CALLS && <div className="line"><span><b>Is the other one a {PC} too?</b><small>Then this {PC} has to let it in, and the firewall may ask you about hum. Show the code on the one that's on most</small></span><button className="btn" onClick={() => ask("together_show", { pc: true })}>Show a code for a {PC}</button></div>}
    </>
  );
}

function Pairing() {
  const t = use((s) => s.together)!, now = useNow(1000), p = t.pairing!, left = Math.max(0, Math.ceil((p.until - now) / 60));
  const top = useRef<HTMLElement>(null);
  // In a low window the button that led here is further down than the code.
  useEffect(() => void top.current?.closest(".setpage")?.parentElement?.scrollTo(0, 0), []);
  return (
    <section className="part" ref={top}>
      {p.code ? (
        <>
          <p>Type this in hum on the other computer, in Settings under Sync:</p>
          <p className="code" aria-label={`Code ${[...p.code].join(" ")}`}>{grouped(p.code)}</p>
          <p className="note" role="status">{t.error ?? `Waiting for the other computer. The code is good for ${left} more minute${left === 1 ? "" : "s"}.`}</p>
          {p.pc && <p className="note">If the firewall asks whether hum may be reached on your network, allow it. Otherwise the other {PC} can't find this one. If you said no before, you can change it in the firewall's list of allowed apps.</p>}
        </>
      ) : (
        <p role="status">Looking for the other computer on the network…</p>
      )}
      <div className="acts"><button className="btn" onClick={() => ask("together_stop")}>Cancel</button></div>
    </section>
  );
}

/** How things stand with one of them. */
export function standing(p: Peer, all: number): string {
  if (p.on) return p.old ? "In sync, but its hum only knows about two computers. Update it there to get the others' plays too" : "In sync";
  if (p.error) return p.error;
  if (p.through) return `Kept in sync through the others, as two ${PC}s don't connect directly`;
  if (!p.met && all > 1) return "Not connected to this one yet. That happens by itself once all are open on your home network";
  return `Not there now. ${all > 1 ? "It catches up" : "They catch up"} once both are open on your home network${p.last ? `. Last in sync ${ago(p.last)}` : ""}`;
}

function Paired() {
  const t = use((s) => s.together)!, l = t.peers, two = l.length === 1, [adding, setAdding] = useState(false);
  useNow(30000);
  return (
    <>
      <section className="part">
        {l.map((p) => <Other key={p.id} p={p} />)}
        {!two && <Leave />}
      </section>
      <section className="part">
        {adding || t.error ? (
          <>
            <h3>Add another computer</h3>
            <p className="note">Open this page on both. The new one then syncs with all of them, not only this {PC}.</p>
            <Code />
            <div className="acts"><button className="btn" onClick={() => (setAdding(false), t.error && void ask("together_stop"))}>Not now</button></div>
          </>
        ) : (
          <div className="line"><span><b>Another computer</b><small>Up to 20 others, all with the same history and settings</small></span><button className="btn" onClick={() => setAdding(true)}>Add another</button></div>
        )}
      </section>
      <What />
    </>
  );
}

function Other({ p }: { p: Peer }) {
  const all = use((s) => s.together!.peers.length), n = use((s) => s.history.length), [sure, setSure] = useState(false), two = all === 1;
  return (
    <>
      <div className="line">
        <span><b>{p.name}</b><small role="status">{standing(p, all)}</small></span>
        {sure ? <><button className="btn" onClick={() => setSure(false)}>{two ? "Keep them paired" : "Keep it"}</button><button className="btn main" onClick={() => ask("together_remove", { id: p.id })}>{two ? "Unpair" : "Take it out"}</button></> : <button className="btn" aria-label={`${two ? "Unpair" : "Take out"} ${p.name}`} onClick={() => setSure(true)}>{two ? "Unpair" : "Take out"}</button>}
      </div>
      {sure && <p className="note">{two ? `Both keep the ${plays(n)} they have now, and go their own way from there.` : `It's taken out on all of them. It keeps the ${plays(n)} there are now and goes its own way, and so do the others.`}</p>}
      {p.clocks > 0 && <p className="note"><b>Its clock and this one are {p.clocks > 90 ? `${Math.round(p.clocks / 60)} minutes` : `${p.clocks} seconds`} apart.</b> Songs can count twice until both have the right time.</p>}
    </>
  );
}

function Leave() {
  const n = use((s) => s.history.length), [sure, setSure] = useState(false);
  return (
    <>
      <div className="line">
        <span><b>This {PC}</b><small>{sure ? `It keeps the ${plays(n)} there are now and goes its own way. The others stay in sync` : "In sync with the ones above"}</small></span>
        {sure ? <><button className="btn" onClick={() => setSure(false)}>Stay</button><button className="btn main" onClick={() => ask("together_end")}>Leave</button></> : <button className="btn" onClick={() => setSure(true)}>Leave</button>}
      </div>
    </>
  );
}

function What() {
  return (
    <section className="part">
      <h3>What goes along</h3>
      <dl className="along">
        <div><dt>History and stats</dt><dd>What any of them heard, in every room. If several were open, a play counts once. Clearing the history clears it on all of them</dd></div>
        <div><dt>Mood playlists</dt><dd>All of them, saved or not. They play everywhere, also where the model isn't installed</dd></div>
        <div><dt>Settings</dt><dd>The left menu, your genre categories, how lists are sorted, the look, records, playlist covers, room names and what happens when you press things. The last change counts, wherever you make it. The first time, those of the hum with the longer history do</dd></div>
        <div><dt>Not these</dt><dd>Window and cover size, where panels open, burn-in protection and Drift, the room in use, connections and sign-ins, and the model for mood playlists. Each computer keeps its own</dd></div>
      </dl>
    </section>
  );
}
