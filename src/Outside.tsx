// Music from outside the library: new releases, new artists, and going outward from one you like.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { call } from "./api";
import { Cover, Dot, Field, Popup } from "./bits";
import { credits, ideas, mixed, seeds, since, suited, taste, today, type Idea } from "./discover";
import { Icon } from "./Icon";
import { plain } from "./logic";
import { get, go, play, save, set, setting, use, useSetting } from "./store";
import { Append, openItem, step, Tile, under } from "./things";
import type { Item, Near, Page, Ref, Release, Step } from "./types";
import { none, Shelf, Strip } from "./ways";

type Found = { q: string; groups: { title: string; step: Step; items: Item[] }[] };
type Pick = { item: Item; at: Ref; idea?: Idea; why?: string };
/** Looks an album up in Roon, which also searches TIDAL or Qobuz: only what can be played is shown. */
async function lookUp(q: string, fits: (i: Item) => boolean): Promise<{ item: Item; at: Ref } | undefined> {
  const r = await call<Found>("search", { q, each: 12 }), g = r.groups.find((x) => /^albums$/i.test(x.title)), item = g?.items.find(fits);
  return g && item ? { item, at: under({ h: "search", input: r.q, path: [g.step] }, item) } : undefined;
}
const by = (i: Item, name: string) => (i.s ?? "").split(/, | \/ | & /).concat(i.s ?? "").some((x) => plain(x.trim()) === plain(name));

/** What suggestions are built from: the listening, playlists, or both. */
type Sources = { plays: boolean; lists: Step[] };
const USUAL: Sources = { plays: true, lists: [] };
function useSources(): Sources {
  const s = useSetting("sources", USUAL);
  // With no playlists there's only the listening left.
  return s.lists.length ? s : USUAL;
}

type News = { picks: Pick[]; fresh: Pick[]; busy: boolean; error: string };
const BLANK: News = { picks: [], fresh: [], busy: false, error: "" };
/** What was found, by what it was built from. */
const news = new Map<string, News>();
/** What each part of the app is after. A search nobody wants any more stops. */
const wants = new Map<string, string>();
const heard = new Set<() => void>();
const tell = (key: string, p: Partial<News>) => (news.set(key, { ...(news.get(key) ?? BLANK), ...p }), heard.forEach((h) => h()));

const read = new Map<string, Item[]>();
/** The songs of a playlist, read from Roon once. One that's gone counts as empty. */
async function songs(s: Step): Promise<Item[]> {
  const k = s.t;
  if (!read.has(k)) read.set(k, (await call<Page>("peek", { ref: { h: "playlists", path: [s] } })).items.filter((i) => i.s));
  return read.get(k)!;
}

/** Goes through the artists one by one, showing what it finds as it goes. Once a day is enough,
 *  or when the suggestions are to be built from something else. */
async function seek(who: string, src: Sources, again = false) {
  const key = keyOf(src);
  wants.set(who, key);
  if (news.has(key) && !again) return;
  const going = () => [...wants.values()].includes(key) && setting("newmusic", true);
  const say = (p: Partial<News>) => tell(key, p), got = () => news.get(key) ?? BLANK;
  say({ ...BLANK, busy: true });
  const { lists, history } = get(), mine = lists.artists?.items ?? none, hidden = () => setting<string[]>("notforme", []);
  try {
    const read = [];
    for (const l of src.lists) read.push(await songs(l).catch(() => none));
    const liked = taste(src.plays ? history : [], read, mine, Date.now() / 1000);
    const near = new Map<string, Near[]>(), tried = new Set<string>(), all = () => ideas(near, liked, mine, hidden());
    const find = async (most: number) => {
      for (const idea of all()) {
        if (got().picks.length >= most || !going()) return;
        if (tried.has(idea.name)) continue;
        tried.add(idea.name);
        const f = await lookUp(idea.name, (i) => by(i, idea.name)).catch(() => undefined);
        if (f) say({ picks: [...got().picks, { ...f, idea }] });
      }
    };
    let failed = "", misses = 0;
    for (const [n, name] of seeds(liked, src.lists.length ? [] : mine, 16, today()).entries()) {
      if (!going()) return;
      // One that fails is left out; it matters only when none of them work.
      const l = await call<Near[]>("near", { artist: name }).catch((e) => ((failed = String(e)), misses++, [] as Near[]));
      if (misses > 2 && !near.size) throw failed;
      if (l.length) near.set(name, l);
      if (n === 3) await find(4);
    }
    await find(12);
    // The reasons can have grown since the first few were found.
    const now = all(), whole = new Map(now.map((x) => [x.name, x]));
    say({ picks: got().picks.map((p) => ({ ...p, idea: whole.get(p.idea!.name) ?? p.idea })) });
    const out = await call<Release[]>("fresh", { names: [...[...liked.values()].map((l) => l.name), ...now.map((x) => x.name)] }).catch((e) => {
      if (!got().picks.length) throw e;
      return [] as Release[];
    });
    for (const r of suited(out, liked, now, src.plays ? mine : [], hidden()).slice(0, 40)) {
      if (got().fresh.length >= 12 || !going()) break;
      const f = await lookUp(`${r.a} ${r.t}`, (i) => plain(i.t) === plain(r.t) && by(i, r.a)).catch(() => undefined);
      if (f) say({ fresh: [...got().fresh, { ...f, why: `${since(r.on)}${r.like ? `, like ${r.like}` : ""}` }] });
    }
  } catch (e) {
    say({ error: String(e) });
  } finally {
    say({ busy: false });
    // Stopped halfway: begin again the next time.
    if (!going()) news.delete(key);
  }
}

const keyOf = (src: Sources) => JSON.stringify([today(), src]);
function useNews(who: string, src: Sources) {
  const [, redraw] = useState(0), hidden = useSetting<string[]>("notforme", []), on = useSetting("newmusic", true);
  const some = use((s) => !!s.lists.artists?.items.length), connected = use((s) => s.status.status === "connected");
  useEffect(() => {
    const h = () => redraw((n) => n + 1);
    heard.add(h);
    return () => void heard.delete(h);
  }, []);
  const key = keyOf(src), ready = src.plays || src.lists.length > 0;
  useEffect(() => {
    if (on && connected && some && ready) seek(who, src);
  }, [on, connected, some, key, ready]);
  const out = new Set(hidden.map(plain)), n = news.get(key) ?? BLANK;
  return { ...n, picks: n.picks.filter((p) => !out.has(plain(p.idea!.name))), again: () => seek(who, src, true) };
}
const why = (i: Idea) => `Because of ${i.because.slice(0, 2).join(" and ")}`;

/** Which playlists to build suggestions from. */
export function PlaylistPicker() {
  const lists = use((s) => s.lists.playlists?.items) ?? none, src = useSources(), [q, setQ] = useState("");
  const same = (s: Step, i: Item) => s.t === i.t, shown = lists.filter((l) => plain(l.t).includes(plain(q)));
  const flip = (i: Item) => save("sources", { ...src, lists: src.lists.some((s) => same(s, i)) ? src.lists.filter((s) => !same(s, i)) : [...src.lists, step(i)] });
  return (
    <Popup title="Build suggestions from" className="sources" onClose={() => set({ popup: null })}>
      {lists.length > 8 && <Field value={q} onChange={setQ} label="Find a playlist" />}
      <div className="pick">
        {shown.map((l) => <label key={l.i} className="check"><input type="checkbox" checked={src.lists.some((s) => same(s, l))} onChange={() => flip(l)} /><span>{l.t}</span><small>{l.s}</small></label>)}
        {!shown.length && <p className="note">{lists.length ? "Nothing matches." : "Roon has no playlists yet."}</p>}
      </div>
    </Popup>
  );
}

function Chosen({ l }: { l: Step }) {
  const src = useSources();
  return <button className="btn on" title={`Leave out ${l.t}`} onClick={() => save("sources", { ...src, lists: src.lists.filter((x) => x.t !== l.t) })}><span>{l.t}</span><Icon name="close" size={13} /></button>;
}

function BuiltFrom() {
  const src = useSources();
  return (
    <p className="acts wrap from">
      <span>Built from</span>
      <button className={`btn ${src.plays ? "on" : ""}`} aria-pressed={src.plays} disabled={!src.lists.length} onClick={() => save("sources", { ...src, plays: !src.plays })}>What I play</button>
      {src.lists.map((l) => <Chosen key={l.t} l={l} />)}
      <button className="btn" onClick={() => set({ popup: "sources" })}>{src.lists.length ? "More playlists" : "Choose playlists"}</button>
    </p>
  );
}

/** Around anything that looks things up: says so when that's switched off. */
export function Online({ children }: { children: ReactNode }) {
  if (useSetting("newmusic", true)) return children;
  return <p className="acts wrap offline"><span>Looking for music online is switched off.</span><button className="btn" onClick={() => save("newmusic", true)}>Switch it on</button></p>;
}
function State({ n, some, waiting, nothing }: { n: ReturnType<typeof useNews>; some: boolean; waiting: string; nothing: string }) {
  if (n.error) return <p className="acts wrap offline"><span>{n.error}</span><button className="btn" onClick={n.again}>Try again</button></p>;
  if (n.busy) return <p className="note looking">{some ? "Still looking…" : waiting}</p>;
  return some ? null : <p className="note looking">{nothing}</p>;
}
const NOTHING = "Nothing found that Roon can play. This needs TIDAL or Qobuz in Roon.";
const Said = ({ l, say }: { l: Pick[]; say: (p: Pick) => string }) => <Strip n={l.length} extra={20}>{(i, w) => <><Tile item={l[i].item} at={l[i].at} w={w} /><small className="why" title={say(l[i])}>{say(l[i])}</small></>}</Strip>;

export function NewReleases() {
  const n = useNews("plays", USUAL);
  return (
    <>
      {n.fresh.length > 0 && <Said l={n.fresh} say={(p) => p.why!} />}
      <State n={n} some={n.fresh.length > 0} waiting="Going through this month’s releases. The first time each day takes about a minute." nothing="Nothing new from your artists, or ones like them, in the last 30 days." />
    </>
  );
}
export function LikelyArtists() {
  const n = useNews("plays", USUAL);
  return (
    <>
      {n.picks.length > 0 && <Said l={n.picks} say={(p) => why(p.idea!)} />}
      <State n={n} some={n.picks.length > 0} waiting="Looking for artists you don’t have. The first time takes about a minute." nothing={NOTHING} />
      <p className="acts"><button className="btn" onClick={() => go({ at: "new" })}>See all, and choose what they’re built from</button></p>
    </>
  );
}
export function FromPlaylists() {
  const src = { plays: false, lists: useSources().lists }, n = useNews("lists", src);
  return (
    <>
      <p className="acts wrap from">
        {src.lists.map((l) => <Chosen key={l.t} l={l} />)}
        <button className={`btn ${src.lists.length ? "" : "main"}`} onClick={() => set({ popup: "sources" })}>{src.lists.length ? "More playlists" : "Choose playlists"}</button>
      </p>
      {src.lists.length > 0 && (
        <>
          {n.picks.length > 0 && <Said l={n.picks} say={(p) => why(p.idea!)} />}
          <State n={n} some={n.picks.length > 0} waiting="Reading the playlists and looking for artists like the ones in them. This takes about a minute." nothing={NOTHING} />
        </>
      )}
    </>
  );
}

// ---- Outward from one artist ----

/** The artists gone through so far; the last is where you are. */
let trail: string[] = [];
const around = new Map<string, { name: string; item: Item; at: Ref; mine: boolean }[]>();

export function StartFrom() {
  const [path, setPath] = useState(trail), [q, setQ] = useState(""), [, redraw] = useState(0), [state, setState] = useState("");
  const artists = use((s) => s.lists.artists?.items) ?? none, albums = use((s) => s.lists.albums?.items) ?? none;
  const history = use((s) => s.history), line = use((s) => s.zone?.now_playing?.three_line.line2);
  const here = path[path.length - 1], known = useMemo(() => new Set(artists.map((a) => plain(a.t))), [artists]);
  const to = (p: string[]) => (setPath((trail = p.slice(-12))), setQ(""));
  const first = (s?: string) => credits(s ?? "", known)[0];
  const likely = useMemo(() => {
    const top = [...taste(history, [], artists, Date.now() / 1000).values()].sort((a, b) => b.w - a.w).map((x) => x.name);
    return [...new Set([first(line), ...top, ...mixed(artists, today()).slice(0, 5).map((a) => a.t)])].filter(Boolean).slice(0, 6) as string[];
  }, [history, artists, line]);
  const found = useMemo(() => {
    if (!q) return [];
    const has = (i: Item) => plain(i.t).includes(plain(q)), begins = (a: Item, b: Item) => +plain(b.t).startsWith(plain(q)) - +plain(a.t).startsWith(plain(q));
    return [...artists.filter(has).sort(begins).slice(0, 6).map((a) => ({ name: a.t, say: a.t })), ...albums.filter((a) => a.s && has(a)).sort(begins).slice(0, 4).map((a) => ({ name: first(a.s) ?? "", say: `${a.t}, by ${a.s}` }))].filter((x) => x.name);
  }, [q, artists, albums]);
  useEffect(() => {
    if (!here || around.has(here)) return setState("");
    let stop = false;
    const l: { name: string; item: Item; at: Ref; mine: boolean }[] = [];
    (async () => {
      setState("Looking…");
      const near = await call<Near[]>("near", { artist: here });
      for (const n of near.slice(0, 18)) {
        if (stop || l.length >= 12) break;
        const own = artists.find((a) => plain(a.t) === plain(n.name));
        const f = own ? { item: own, at: { h: "artists", path: [step(own)] } as Ref } : await lookUp(n.name, (i) => by(i, n.name)).catch(() => undefined);
        if (stop || !f) continue;
        l.push({ ...f, name: n.name, mine: !!own });
        around.set(here, l);
        redraw((x) => x + 1);
      }
      if (!stop) setState(l.length ? "" : `Nobody is known to be like ${here}. Try another artist.`);
    })().catch((e) => !stop && setState(String(e)));
    return () => {
      stop = true;
      // Half a list would look like all of it the next time.
      if (l.length < 12) around.delete(here);
    };
  }, [here]);
  const l = here ? (around.get(here) ?? []) : [];
  return (
    <>
      <div className="start"><Field value={q} onChange={setQ} label="An artist or album you like" onEnter={() => found[0] && to([found[0].name])} /></div>
      <p className="acts wrap finer">
        {q ? (found.length ? found.map((f) => <button key={f.say} className="btn small" onClick={() => to([f.name])}><span>{f.say}</span></button>) : <span>Nothing in your library by that name.</span>)
          : path.length ? <>{path.map((n, i) => <button key={i} className={`btn small ${i === path.length - 1 ? "on" : ""}`} aria-current={i === path.length - 1} onClick={() => to(path.slice(0, i + 1))}><span>{n}</span></button>)}<button className="btn small" onClick={() => to([])}>Start over</button></>
          : <><span>Or start with</span>{likely.map((n) => <button key={n} className="btn small" onClick={() => to([n])}><span>{n}</span></button>)}</>}
      </p>
      {l.length > 0 && <section className="picks">{l.map((x) => (
        <article key={x.name}>
          <button aria-label={`Open ${x.item.t}`} onClick={() => openItem(x.at, x.item)}><Cover k={x.item.k} size={120} /></button>
          <div><b title={x.name}>{x.name}</b><span>{x.mine ? "In your library" : x.item.t}</span><small>{x.mine ? "" : "New to you"}</small>
            <p className="acts"><button className="btn main" aria-label={`Play ${x.name}`} onClick={() => play([x.at])}>Play</button><Append what={x.name} add={() => play([x.at], "queue")} /><button className="btn" title={`Find artists like ${x.name}`} onClick={() => to([...path.filter((p) => p !== x.name), x.name])}>Go from here</button></p>
          </div>
        </article>
      ))}</section>}
      {state && <p className="note looking">{state}</p>}
    </>
  );
}

export function NewToYou() {
  const { picks, fresh, busy, error, again } = useNews("page", useSources()), on = useSetting("newmusic", true), hidden = useSetting<string[]>("notforme", []);
  return (
    <div className="rows discover">
      <header className="newhead">
        <h1>New to you<Dot /></h1>
        <p>Artists you don’t have, found because the people who play your artists also play them. Only artist names are looked up online. When and how often you play them stays on this PC.</p>
        {on && <BuiltFrom />}
      </header>
      {!on ? <div className="empty"><p>Looking for new music is switched off.</p><button className="btn" onClick={() => save("newmusic", true)}>Switch it on</button></div> : (
        <>
          {error && <div className="empty"><p>{error}</p><button className="btn" onClick={again}>Try again</button></div>}
          {picks.length > 0 && <section className="picks">
            {picks.map((p) => (
              <article key={p.idea!.name}>
                <button aria-label={`Open ${p.item.t}`} onClick={() => openItem(p.at, p.item)}><Cover k={p.item.k} size={120} /></button>
                <div>
                  <b title={p.item.t}>{p.item.t}</b><span>{p.idea!.name}</span><small>{why(p.idea!)}</small>
                  <p className="acts"><button className="btn main" aria-label={`Play ${p.item.t}`} onClick={() => play([p.at])}>Play</button><Append what={p.item.t} add={() => play([p.at], "queue")} /><button className="btn" title={`Don’t suggest ${p.idea!.name} again`} onClick={() => save("notforme", [...hidden, p.idea!.name])}>Not for me</button></p>
                </div>
              </article>
            ))}
          </section>}
          {busy && <p className="note looking">{picks.length ? "Still looking…" : "Looking for artists you don’t have. The first time takes about a minute."}</p>}
          {!busy && !error && !picks.length && <p className="note looking">Nothing found that Roon can play. This needs TIDAL or Qobuz in Roon.</p>}
          {fresh.length > 0 && <Shelf title="New releases for you" note="From artists you like and others like them, best matches first."><Strip n={fresh.length} extra={20}>{(i, w) => <><Tile item={fresh[i].item} at={fresh[i].at} w={w} /><small className="why" title={fresh[i].why}>{fresh[i].why}</small></>}</Strip></Shelf>}
        </>
      )}
    </div>
  );
}
