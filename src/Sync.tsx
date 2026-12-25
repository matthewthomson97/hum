// Settings, Sync: history and settings kept alike on the two computers hum is on.
import { useEffect, useState } from "react";
import { ago } from "./logic";
import { OTHER } from "./platform";
import { ask, use } from "./store";

const grouped = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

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
  return t.peer ? <Paired /> : t.pairing ? <Pairing /> : <Alone />;
}

function Alone() {
  const error = use((s) => s.together?.error), [code, setCode] = useState("");
  const digits = code.replace(/\D/g, "");
  return (
    <>
      <section className="part">
        <p>With hum on your {OTHER} too, both can have the same history, stats, mood playlists and settings. They find each other on your home network and talk directly, locked with a key only those two have. Nothing goes over the internet.</p>
        {error && <p className="note" role="alert"><b>{error}</b></p>}
      </section>
      <section className="part">
        <h3>Pair them, once</h3>
        <p className="note">Open this page on both. Show a code on one, and type it on the other. It doesn't matter which.</p>
        <div className="line"><span><b>Show a code here</b><small>Then type it in hum on your {OTHER}</small></span><button className="btn" onClick={() => ask("together_show")}>Show a code</button></div>
        <form className="line" onSubmit={(e) => (e.preventDefault(), digits.length === 6 && void ask("together_type", { code: digits }))}>
          <span><b>Type a code here</b><small>The one your {OTHER} shows</small></span>
          <span className="field pin"><input aria-label={`The code your ${OTHER} shows`} value={digits.length > 3 ? grouped(digits) : digits} placeholder="000 000" inputMode="numeric" autoComplete="off" spellCheck={false} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} /></span>
          <button className="btn main" disabled={digits.length !== 6}>Pair</button>
        </form>
      </section>
      <What />
    </>
  );
}

function Pairing() {
  const t = use((s) => s.together)!, now = useNow(1000), p = t.pairing!, left = Math.max(0, Math.ceil((p.until - now) / 60));
  return (
    <section className="part">
      {p.code ? (
        <>
          <p>Type this in hum on your {OTHER}, in Settings under Sync:</p>
          <p className="code" aria-label={`Code ${[...p.code].join(" ")}`}>{grouped(p.code)}</p>
          <p className="note" role="status">{t.error ?? `Waiting for your ${OTHER}. The code is good for ${left} more minute${left === 1 ? "" : "s"}.`}</p>
        </>
      ) : (
        <p role="status">Looking for your {OTHER} on the network…</p>
      )}
      <div className="acts"><button className="btn" onClick={() => ask("together_stop")}>Cancel</button></div>
    </section>
  );
}

function Paired() {
  const t = use((s) => s.together)!, n = use((s) => s.history.length), [sure, setSure] = useState(false);
  useNow(30000);
  const state = t.on ? "In sync. What changes on one shows up on the other right away" : t.error ?? `Not there now. They catch up once both are open on your home network${t.last ? `. Last in sync ${ago(t.last)}` : ""}`;
  return (
    <>
      <section className="part">
        <div className="line">
          <span><b>{t.peer}</b><small role="status">{state}</small></span>
          {sure ? <><button className="btn" onClick={() => setSure(false)}>Keep them paired</button><button className="btn main" onClick={() => ask("together_end")}>Unpair</button></> : <button className="btn" onClick={() => setSure(true)}>Unpair</button>}
        </div>
        {sure && <p className="note">Both keep the {n.toLocaleString()} play{n === 1 ? "" : "s"} they have now, and go their own way from there.</p>}
        {t.clocks > 0 && <p className="note"><b>The clocks of the two are {t.clocks > 90 ? `${Math.round(t.clocks / 60)} minutes` : `${t.clocks} seconds`} apart.</b> Songs can count twice until both have the right time.</p>}
      </section>
      <What />
    </>
  );
}

function What() {
  return (
    <section className="part">
      <h3>What goes along</h3>
      <dl className="shares">
        <div><dt>History and stats</dt><dd>What either one heard, in every room. If both were open, a play counts once. Clearing the history clears it on both</dd></div>
        <div><dt>Mood playlists</dt><dd>All of them, saved or not. They play on both, also where the model isn't installed</dd></div>
        <div><dt>Settings</dt><dd>The left menu, your genre categories, how lists are sorted, the look, records, playlist covers, room names and what happens when you press things. The last change counts, on either. The first time, those of the hum with the longer history do</dd></div>
        <div><dt>Not these</dt><dd>Window and cover size, where panels open, burn-in protection and Drift, the room in use, connections and sign-ins, and the model for mood playlists. Each computer keeps its own</dd></div>
      </dl>
    </section>
  );
}
