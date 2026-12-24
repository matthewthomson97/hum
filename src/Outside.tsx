// Music from outside the library: new releases, new artists, and going outward from one you like.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { call } from "./api";
import { peopleIn } from "./artists";
import { slowly, useHurry } from "./background";
import { Cover, Field, Popup } from "./bits";
import { nowEras, readDiary, useDiary } from "./diary";
import { credits, day, ideas, mixed, seeds, remember, since, suited, taste, today, type Idea } from "./finding";
import { isNow } from "./eras";
import { Icon } from "./Icon";
import { useWho } from "./Inside";
import { plain } from "./logic";
import { Wave } from "./Mark";
import { AlsoLiked } from "./Popular";
import { get, play, save, set, setting, use, useSetting } from "./store";
import { Append, menuFor, openItem, step, Tile } from "./things";
import type { Item, Near, Page, Ref, Release, Step } from "./types";
import { Grid, none } from "./ways";
import { useVisit } from "./visit";

type Found = { item: Item; at: Ref };
type Pick = Found & { idea?: Idea; why?: string };
/** An album in Roon, which also searches TIDAL or Qobuz, by exactly this artist. Nothing when what's
 *  there is by somebody else with the same name, or when they're only a guest on other people's. */
const lookUp = (x: { id: string; name: string }) => call<Found | null>("album_by", { name: x.name, id: x.id });

/** What suggestions are built from: the listening, playlists, or both. */
type Sources = { plays: boolean; lists: Step[] };
const USUAL: Sources = { plays: true, lists: [] };
function useSources(): Sources {
  const s = useSetting("sources", USUAL);
  // With no playlists there's only the listening left.
  return s.lists.length ? s : USUAL;
}

type News = { picks: Pick[]; fresh: Pick[]; busy: boolean; error: string; /** What it's going through, and how far it is. */ far?: string };
const BLANK: News = { picks: [], fresh: [], busy: false, error: "" };
/** What was found, by what it was built from. */
const news = new Map<string, News>();
/** What each part of the app is after. A search nobody wants any more stops. */
const wants = new Map<string, string>();
const heard = new Set<() => void>();
const tell = (key: string, p: Partial<News>) => (news.set(key, { ...(news.get(key) ?? BLANK), ...p }), heard.forEach((h) => h()));

const read = new Map<string, Item[]>();
/** The songs of a playlist, read from Roon once. One that's gone counts as empty. */
async function songs(s: Step, slow: <T>(ask: () => Promise<T>) => Promise<T>): Promise<Item[]> {
  const k = s.t;
  if (!read.has(k)) read.set(k, (await slow(() => call<Page>("peek", { ref: { h: "playlists", path: [s] } }))).items.filter((i) => i.s));
  return read.get(k)!;
}

/** Goes through the artists one by one, showing what it finds as it goes. Once a day is enough,
 *  or when the suggestions are to be built from something else. */
async function seek(who: string, src: Sources, again = false) {
  const key = keyOf(src), slow = <T,>(ask: () => Promise<T>) => slowly(key, ask);
  wants.set(who, key);
  if (news.has(key) && !again) return;
  const going = () => [...wants.values()].includes(key) && setting("newmusic", true);
  const say = (p: Partial<News>) => tell(key, p), got = () => news.get(key) ?? BLANK;
  say({ ...BLANK, busy: true });
  const { lists, history } = get(), mine = lists.artists?.items ?? none, hidden = () => setting<string[]>("notforme", []);
  try {
    // The newest playlists named after a time say what's listened to now, also from before hum.
    if (src.plays) await readDiary();
    const read: Item[][] = src.plays ? nowEras().filter((e) => isNow(e, new Date())).map((e) => e.songs) : [];
    // Those suggested on an earlier day make way for others.
    const met = setting<Record<string, number>>("met", {}), old = (x: Idea) => (met[plain(x.name)] ?? day()) < day();
    for (const l of src.lists) read.push(await songs(l, slow).catch(() => none));
    const liked = taste(src.plays ? history : [], read, mine, Date.now() / 1000);
    const near = new Map<string, Near[]>(), tried = new Set<string>(), all = () => ((l) => [...l.filter((x) => !old(x)), ...l.filter(old)])(ideas(near, liked, mine, hidden()));
    const find = async (most: number) => {
      for (const idea of all()) {
        if (got().picks.length >= most || !going()) return;
        if (tried.has(idea.id)) continue;
        tried.add(idea.id);
        const f = await slow(() => lookUp(idea)).catch(() => null);
        if (!f) continue;
        say({ picks: [...got().picks, { ...f, idea }] });
        save("met", remember(setting<Record<string, number>>("met", {}), plain(idea.name)));
      }
    };
    let failed = "", misses = 0;
    const from = seeds(liked, src.lists.length ? [] : mine, 16, today());
    for (const [n, name] of from.entries()) {
      if (!going()) return;
      say({ far: `Finding artists like ${name}, ${n + 1} of ${from.length}` });
      // One that fails is left out; it matters only when none of them work.
      const l = await slow(() => call<Near[]>("near", { artist: name })).catch((e) => ((failed = String(e)), misses++, [] as Near[]));
      if (misses > 2 && !near.size) throw failed;
      if (l.length) near.set(name, l);
      if (n === 3) await find(4);
    }
    say({ far: "Checking which of them Roon can play" });
    await find(15);
    // The reasons can have grown since the first few were found.
    const now = all(), whole = new Map(now.map((x) => [x.id, x]));
    say({ picks: got().picks.map((p) => ({ ...p, idea: whole.get(p.idea!.id) ?? p.idea })) });
    say({ far: "Reading this month’s releases" });
    const out = await slow(() => call<Release[]>("fresh", { names: [...[...liked.values()].map((l) => l.name), ...now.map((x) => x.name)] })).catch((e) => {
      if (!got().picks.length) throw e;
      return [] as Release[];
    });
    const some = suited(out, liked, now, src.plays ? mine : [], hidden()).slice(0, 40);
    for (const [n, r] of some.entries()) {
      if (got().fresh.length >= 30 || !going()) break;
      say({ far: `Looking for new releases in Roon, ${n + 1} of ${some.length}` });
      const f = await slow(() => call<Found | null>("release_by", { release: r, id: r.id })).catch(() => null);
      if (f) say({ fresh: [...got().fresh, { ...f, why: `${since(r.on)}${r.like ? `, like ${r.like}` : ""}` }] });
    }
  } catch (e) {
    say({ error: String(e) });
  } finally {
    say({ busy: false, far: undefined });
    // Stopped halfway: begin again the next time.
    if (!going()) news.delete(key);
  }
}

/** Looks ahead of time, for when the pages are opened. */
export function lookAhead() {
  if (!setting("newmusic", true) || !get().lists.artists?.items.length) return;
  const src = setting("sources", USUAL);
  // What went wrong the last time is tried again.
  void seek("plays", USUAL, !!news.get(keyOf(USUAL))?.error);
  if (src.lists.length) void seek("page", src, !!news.get(keyOf(src))?.error);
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
    <Popup title="Build suggestions from" own className="sources" onClose={() => set({ popup: null })}>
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
  const src = useSources(), now = useDiary().filter((e) => isNow(e, new Date())).slice(0, 2).map((e) => e.name);
  return (
    <p className="acts wrap from">
      <span>Built from</span>
      <button className={`btn ${src.plays ? "on" : ""}`} aria-pressed={src.plays} disabled={!src.lists.length} onClick={() => save("sources", { ...src, plays: !src.plays })}>What I play</button>
      {src.lists.map((l) => <Chosen key={l.t} l={l} />)}
      <button className="btn" onClick={() => set({ popup: "sources" })}>{src.lists.length ? "More playlists" : "Choose playlists"}</button>
      {src.plays && now.length > 0 && <small>{now.join(" and ")} {now.length > 1 ? "count" : "counts"} as what you play</small>}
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
  if (n.busy) return <p className="note looking" role="status">{!some && <Wave on />}{some ? "Still looking." : waiting}{n.far && <small>{n.far}</small>}</p>;
  return some ? null : <p className="note looking">{nothing}</p>;
}
const NOTHING = "Nothing found that Roon can play. This needs TIDAL or Qobuz in Roon.";

/** Covers of what has been found, for the tiles on Discover. */
export function useFound() {
  useHurry(keyOf(USUAL));
  const n = useNews("plays", USUAL), covers = (l: Pick[]) => l.flatMap((p) => p.item.k ?? []);
  return { fresh: n.fresh, picks: covers(n.picks) };
}

export function NewReleases() {
  const n = useNews("plays", USUAL);
  useHurry(keyOf(USUAL));
  return (
    <>
      {n.fresh.length > 0 && <Grid id="releases" n={n.fresh.length} extra={20} fill={24}>{(i, w) => <><Tile item={n.fresh[i].item} at={n.fresh[i].at} w={w} /><small className="why" title={n.fresh[i].why}>{n.fresh[i].why}</small></>}</Grid>}
      <State n={n} some={n.fresh.length > 0} waiting="Going through this month’s releases. The first time each day takes a minute or two." nothing="Nothing new from your artists, or ones like them, in the last 30 days." />
    </>
  );
}
// ---- Close to what's playing ----

type Beyond = { l: (Found & { name: string })[]; busy: boolean; error: string };
/** An album by each artist like this one who isn't in the library, the closest first. */
const beyond = new Map<string, Beyond>();
/** Whose page is open: a search for anyone else stops. */
let after = "";
async function seekLike(who: string) {
  const had = beyond.get(who);
  if (had && (had.busy || !had.error)) return;
  const b: Beyond = { l: [], busy: true, error: "" }, say = (p: Partial<Beyond>) => (Object.assign(b, p), heard.forEach((h) => h()));
  beyond.set(who, b);
  const slow = <T,>(ask: () => Promise<T>) => slowly(`like ${who}`, ask), own = peopleIn(get().lists.artists?.items ?? none), not = new Set(setting<string[]>("notforme", []).map(plain));
  try {
    const near = (await slow(() => call<Near[]>("near", { artist: who }))).filter((n) => !own.who(n.name) && !not.has(plain(n.name)));
    let failed = "", misses = 0;
    for (const n of near.slice(0, 45)) {
      if (b.l.length >= 24 || after !== who) break;
      const f = await slow(() => lookUp(n)).catch((e) => ((failed = String(e)), misses++, null));
      if (f) say({ l: [...b.l, { ...f, name: n.name }] });
      // One that fails is left out, but not when none of them work.
      if (misses > 2 && !b.l.length) throw failed;
    }
  } catch (e) {
    say({ error: String(e) });
  } finally {
    say({ busy: false });
    // Left halfway: begin again the next time. What was read about each artist is kept, so that's quick.
    if (after !== who && b.l.length < 24) beyond.delete(who);
  }
}

/** Music from outside the library around the artist that's playing. */
export function LikeNew() {
  const { who, now } = useWho(), [from, setFrom] = useVisit("like", who), [, redraw] = useState(0), connected = use((s) => s.status.status === "connected");
  // Playing something from here leaves the page as it is, rather than swapping it for others.
  const stays = from !== who && !!beyond.get(from)?.l.some((x) => plain(x.name) === plain(who)), of = stays ? from : who;
  useEffect(() => void (of !== from && setFrom(of)), [of, from]);
  useEffect(() => {
    const h = () => redraw((n) => n + 1);
    heard.add(h);
    return () => void heard.delete(h);
  }, []);
  useEffect(() => {
    if (!of || !connected) return;
    after = of;
    void seekLike(of);
    return () => void (after = "");
  }, [of, connected]);
  useHurry(`like ${of}`);
  const { l, busy, error } = beyond.get(of) ?? { l: [], busy: true, error: "" }, refs = l.slice(0, 12).map((x) => x.at);
  if (!of) return <p className="note">Play something, and new music like it shows up here.</p>;
  return (
    <>
      <p className="acts wrap offline because"><span>{stays ? `Like ${of}.` : now ? `Because ${of} is playing.` : `Because you played ${of} last.`}</span>{stays && <button className="btn small" onClick={() => setFrom(who)}>More like {who}</button>}{l.length > 1 && <><button className="btn small main" onClick={() => play(refs)}>Play these</button><button className="btn small" onClick={() => play(refs, "queue")}>Add to end of queue</button></>}</p>
      {l.length > 0 && <Grid id="beyond" n={l.length} fill={24}>{(i, w) => <Tile key={l[i].name} item={l[i].item} at={l[i].at} w={w} />}</Grid>}
      {error ? <p className="acts wrap offline"><span>{error}</span><button className="btn" onClick={() => void seekLike(of)}>Try again</button></p>
        : busy ? <p className="note looking" role="status">{!l.length && <Wave on />}{l.length ? "Still looking." : `Looking for artists like ${of}. The first time takes up to a minute.`}</p>
        : !l.length && <p className="note looking">Found nobody new like {of} that Roon can play. This needs TIDAL or Qobuz in Roon.</p>}
      {!busy && <AlsoLiked name={of} but={l.map((x) => plain(x.name))} />}
    </>
  );
}

// ---- Outward from one artist ----

const around = new Map<string, { name: string; item: Item; at: Ref; mine: boolean }[]>();

export function StartFrom() {
  // The artists gone through so far; the last is where you are.
  const [path, setPath] = useVisit<string[]>("trail", []), [q, setQ] = useState(""), [, redraw] = useState(0), [state, setState] = useState("");
  const artists = use((s) => s.lists.artists?.items) ?? none, albums = use((s) => s.lists.albums?.items) ?? none;
  const history = use((s) => s.history), line = use((s) => s.zone?.now_playing?.three_line.line2);
  const here = path[path.length - 1], people = peopleIn(artists), known = people.names;
  const to = (p: string[]) => (setPath(p.slice(-12)), setQ(""));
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
        const own = people.who(n.name);
        const f = own ? { item: own, at: { h: "artists", path: [step(own)] } as Ref } : await lookUp(n).catch(() => null);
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
        <article key={x.name} onContextMenu={(e) => menuFor(e, x.at, x.item)}>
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

/** Built from what's played, from playlists, or both. */
export function NewArtists() {
  const src = useSources(), n = useNews("page", src), hidden = useSetting<string[]>("notforme", []);
  useHurry(keyOf(src));
  return (
    <>
      <BuiltFrom />
      {n.picks.length > 0 && <section className="picks">
        {n.picks.map((p) => (
          <article key={p.idea!.name} onContextMenu={(e) => menuFor(e, p.at, p.item, [{ label: `Don’t suggest ${p.idea!.name} again`, run: () => save("notforme", [...hidden, p.idea!.name]) }])}>
            <button aria-label={`Open ${p.item.t}`} onClick={() => openItem(p.at, p.item)}><Cover k={p.item.k} size={120} /></button>
            <div>
              <b title={p.item.t}>{p.item.t}</b><span>{p.idea!.name}</span><small>{why(p.idea!)}</small>
              <p className="acts"><button className="btn main" aria-label={`Play ${p.item.t}`} onClick={() => play([p.at])}>Play</button><Append what={p.item.t} add={() => play([p.at], "queue")} /><button className="btn" title={`Don’t suggest ${p.idea!.name} again`} onClick={() => save("notforme", [...hidden, p.idea!.name])}>Not for me</button></p>
            </div>
          </article>
        ))}
      </section>}
      <State n={n} some={n.picks.length > 0} waiting="Looking for artists you don’t have. The first time takes a minute or two." nothing={NOTHING} />
    </>
  );
}
