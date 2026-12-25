// Adding songs and albums to the library or a playlist. Roon lets nobody but its own apps do that, so
// it's done on TIDAL, which Roon follows. TIDAL has to have been told that hum may: see tidal/add.rs.
import { useEffect, useMemo, useRef, useState } from "react";
import { outcome, type Added, type Wish } from "./wishes";
import { call } from "./api";
import { Cover, Field, Popup } from "./bits";
import { Icon } from "./Icon";
import { plain } from "./logic";
import { showSettings, visit } from "./Settings";
import { ask, get, go, say, set, setting, use, type MenuItem } from "./store";

export type Adding = { l: Wish[]; one: "song" | "album"; /** They were meant for the library, and not for a playlist. */ library?: boolean; /** What a new playlist for them would be called. */ name?: string; /** Hears that something went in. */ done?: () => void };
type Choice = { id: string; t: string; n: number };
type To = "library" | { list: string } | { new: string };

const may = () => !!get().tidal?.on && !!get().tidal?.adds;
/** Until hum may add, a panel asks to sign in for it. */
const open = (a: Adding) => set({ popup: "adding", adding: a });

async function add(a: Adding, to: To, where?: string) {
  say(where ? `Adding to “${where}”…` : "Adding to your library…");
  try {
    const r = await call<Added>("tidal_add", { items: a.l, albums: a.one === "album", to }), said = outcome(r, a.l, a.one, where);
    say(said.text, said.bad, 7000);
    if (r.added || r.already) a.done?.();
  } catch (e) {
    say(String(e), true);
  }
}
/** Puts a whole list of songs on a playlist: a new one by this name, or one that's there. */
export const saveList = (l: Wish[], name: string) => open({ l, one: "song", name });
const toLibrary = (a: Adding) => (may() ? void add(a, "library") : open({ ...a, library: true }));

/** For a menu. `mine` leaves out the library, for what's in it. */
export function addLines(l: Wish[], one: Adding["one"], mine = false, done?: () => void): MenuItem[] {
  if (!l.length) return [];
  const a: Adding = { l, one, done }, them = l.length > 1 ? `${l.length.toLocaleString()} ${one}s ` : "";
  return [...(mine ? [] : [{ label: `Add ${them}to library`, run: () => toLibrary(a) }]), { label: `Add ${them}to playlist…`, run: () => open(a) }];
}
/** The same as buttons, where it's clear how many there are. */
export function AddButtons({ l, one, mine, done }: { l: Wish[]; one: Adding["one"]; mine?: boolean; done?: () => void }) {
  return <>{addLines(l, one, mine, done).map((x, n) => <button key={n} className="btn" onClick={x!.run}>{x!.label.replace(/^Add .* to /, "Add to ")}</button>)}</>;
}

/** Signs in to TIDAL once more, for all that hum can do with it. What was read stays. */
export function SignInAgain({ main }: { main?: boolean }) {
  const waiting = use((s) => s.tidal?.waiting), asked = useRef(false);
  // Still here after signing in: a scope was left out. Without a word, the button would seem to do nothing.
  useEffect(() => {
    if (waiting) return void (asked.current = true);
    const t = get().tidal;
    if (asked.current && t?.on && !t.error && !(t.adds && t.recommends)) say(`TIDAL left something out. In your TIDAL app, switch on ${[!t.adds && "collection.write, playlists.write and search.read", !t.recommends && "recommendations.read"].filter(Boolean).join(", and ")}, save, and sign in again.`, true);
    asked.current = false;
  }, [waiting]);
  if (waiting) return <button className="btn" onClick={() => ((asked.current = false), ask("tidal_cancel"))}>Cancel sign-in</button>;
  return <button className={`btn ${main ? "main" : ""}`} onClick={() => call<string>("tidal_connect", { id: setting("tidal.id", "") }).then(visit, (e) => say(String(e), true))}>Sign in again</button>;
}

/** Chooses the playlist, or says what's needed first. */
export function AddPanel() {
  const a = use((s) => s.adding), t = use((s) => s.tidal), can = !!t?.on && t.adds, close = () => set({ popup: null });
  // Once it's allowed, what was asked for goes ahead.
  useEffect(() => {
    if (can && a?.library) close(), void add(a, "library");
  }, [can, a]);
  if (!a) return null;
  const what = a.l.length === 1 ? `“${a.l[0].t}”` : `${a.l.length.toLocaleString()} ${a.one}s`;
  return (
    <Popup title={can ? `Add ${what} to` : `Add ${what}`} className="sources adder" onClose={close}>
      {can ? <Lists a={a} close={close} /> : (
        <>
          <p className="note" role="status">{t?.waiting ? "Waiting for you to sign in, in your browser." : (t?.error ?? (t?.on ? "Sign in to TIDAL once more, so that hum can add to your library and playlists." : "hum adds to your library and playlists through TIDAL."))}</p>
          <p className="acts">{t?.on ? <SignInAgain main /> : <button className="btn main" onClick={() => (showSettings("library"), go({ at: "settings" }), close())}>Connect hum to TIDAL</button>}</p>
        </>
      )}
    </Popup>
  );
}

function Lists({ a, close }: { a: Adding; close: () => void }) {
  const [l, setL] = useState<Choice[]>(), [error, setError] = useState(""), [q, setQ] = useState(a.name ?? ""), [turn, again] = useState(0), roon = use((s) => s.lists.playlists?.items);
  useEffect(() => {
    let stop = false;
    setError("");
    call<Choice[]>("tidal_lists").then((l) => !stop && setL(l), (e) => !stop && setError(String(e)));
    return () => void (stop = true);
  }, [turn]);
  const covers = useMemo(() => new Map(roon?.map((p) => [plain(p.t), p.k])), [roon]), name = q.trim();
  const shown = l?.filter((x) => plain(x.t).includes(plain(name))) ?? [], fresh = !!l && !!name && !l.some((x) => x.t.toLowerCase() === name.toLowerCase());
  const put = (to: To, where: string) => (close(), void add(a, to, where));
  const enter = () => (shown.length ? put({ list: shown[0].id }, shown[0].t) : fresh && put({ new: name }, name));
  return (
    <>
      <Field value={q} onChange={setQ} label="Find a playlist, or name a new one" autoFocus onEnter={enter} />
      <div className="pick">
        {shown.map((x) => <button key={x.id} className="choice" onClick={() => put({ list: x.id }, x.t)}><Cover k={covers.get(plain(x.t))} size={40} /><b>{x.t}</b><small>{x.n === 1 ? "1 song" : `${x.n.toLocaleString()} songs`}</small></button>)}
        {fresh && <button className="choice" onClick={() => put({ new: name }, name)}><i><Icon name="plus" size={18} /></i><b>New playlist “{name}”</b></button>}
        {!l && !error && <p className="note" role="status">Getting your playlists from TIDAL…</p>}
        {l && !l.length && !name && <p className="note">You have no playlists of your own on TIDAL yet. Type a name to make one.</p>}
        {error && <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={() => again(turn + 1)}>Try again</button></p>}
      </div>
    </>
  );
}
