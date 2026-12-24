// The first tab of an artist's page: what other people play by them, in the library or not. The order
// comes from TIDAL, which doesn't say how often anything is played. Everything here plays through Roon.
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { call } from "./api";
import { AboutButton } from "./Artist";
import { Tracks, useOthers } from "./AlbumPage";
import { peopleIn } from "./artists";
import { Cover } from "./bits";
import { Icon } from "./Icon";
import { Lined } from "./Lined";
import { span, useHold } from "./listed";
import { plain } from "./logic";
import { Wave } from "./Mark";
import { openAlbum } from "./record";
import { usePicks } from "./select";
import { visit } from "./Settings";
import { get, go, openArtist, play, shuffle, use, useTiles } from "./store";
import { playFromHere, playOn, Row, step, Tile } from "./things";
import type { Act, Found, Item, Ref } from "./types";
import { able } from "./unplayable";
import { useTheirs } from "./theirs";
import { bare } from "./versions";
import { useVisit } from "./visit";
import { albumRef, none, Strip, useScroll } from "./ways";

type Hit = { t: string; s: string; al?: string; k?: string; best?: string; out: number; kind?: string };
type Works = { albums: Hit[]; like: { t: string; k?: string }[] };
/** What's known: nothing yet, what TIDAL said, or null when it doesn't know them. */
type Asked<T> = { got?: T | null; error: string; again: () => void };

/** What was read, until hum closes or is disconnected from TIDAL. */
const kept = new Map<string, unknown>();
/** `name` is empty when there's nothing to ask. `titles` are of their albums, where several share the name. */
function useStar<T>(cmd: "tidal_top" | "tidal_works", name: string, titles?: string[]): Asked<T> {
  const on = use((s) => s.tidal?.on), connected = use((s) => s.status.status === "connected"), key = JSON.stringify([cmd, name, titles]);
  const [, redraw] = useState(0), [failed, setFailed] = useState({ key: "", error: "" }), [n, setN] = useState(0);
  if (!on) kept.clear();
  useEffect(() => {
    if (!on || !connected || !name || kept.has(key)) return;
    let stop = false;
    setFailed({ key: "", error: "" });
    call<T | null>(cmd, { artist: name, titles }).then((r) => (kept.set(key, r), !stop && redraw((x) => x + 1)), (e) => !stop && setFailed({ key, error: String(e) }));
    return () => void (stop = true);
  }, [on, connected, key, n]);
  return { got: on ? (kept.get(key) as T | null | undefined) : null, error: failed.key === key ? failed.error : "", again: () => setN(n + 1) };
}
export const useTop = (name: string, titles?: string[]) => useStar<Hit[]>("tidal_top", name, titles);

/** Songs are found in Roon by their name once they're played. */
const asItem = (h: Hit, i: number): Item => ({ i, t: h.t, s: h.s, k: h.k, h: "action_list", at: { h: "named", path: [{ t: h.t, s: h.s }] } });
const at = (i: Item) => i.at!;
const FIRST = 10;

/** Opens an artist's page, also when they're not in the library. */
async function openAnyone(name: string) {
  if (peopleIn(get().lists.artists?.items ?? none).who(name)) return openArtist(name);
  const { routes, now } = get(), f = await call<Found>("search", { q: name, each: 12 }).catch(() => undefined);
  // Something else was opened in the meantime.
  if (get().routes !== routes || get().now !== now) return;
  const g = f?.groups.find((x) => /^artists$/i.test(x.title)), i = g?.items.find((x) => plain(x.t) === plain(name));
  if (g && i) go({ at: "page", ref: { h: "search", input: f!.q, path: [g.step, step(i)] }, title: i.t, sub: i.s, image: i.k });
  else openArtist(name);
}

export function Popular({ id, a, top, of, whole, titles, header, between }: { id: string; a: Item; top: Asked<Hit[]>; /** Their albums in the library. */ of: Item[]; /** Everything by them in Roon, for its radio. */ whole?: Ref; titles?: string[]; header: (acts: ReactNode) => ReactNode; between: ReactNode }) {
  const scroll = useScroll(id), [all, setAll] = useVisit("popular all", false), mine = useTheirs(a.i >= 0)?.get(a.i);
  const works = useStar<Works>("tidal_works", top.got ? a.t : "", titles);
  const songs = top.got ?? [], l = useMemo(() => songs.map(asItem), [top.got]), shown = all ? l : l.slice(0, FIRST);
  const had = useMemo(() => new Set([...(mine?.songs ?? []), ...(mine?.also ?? [])].map((i) => bare(i.t))), [mine]);
  const pick = usePicks(id, useMemo(() => shown.map((i) => ({ k: i.i, at: at(i) })), [l, all]));
  const start = (act: Act) => void (act === "shuffle" ? shuffle(l, at, a.t) : act === "now" ? play(able(l, get().marks).map(at), act, false, a.t) : play(shown.map(at), act));
  const off = !l.length, kinds = (single: boolean) => (works.got?.albums ?? []).filter((x) => (x.kind === "SINGLE" || x.kind === "EP") === single);
  const albums = useMemo(() => kinds(false), [works.got]), singles = useMemo(() => kinds(true).sort((x, y) => y.out - x.out), [works.got]);
  return (
    <div className="rows albumpage popular" ref={scroll}>
      <Lined />
      {header(
        <p className="acts">
          <button className="btn main" disabled={off} title={`Plays the most popular songs by ${a.t}`} onClick={() => start("now")}><Icon name="play" size={18} />Play</button>
          <button className="btn" disabled={off} onClick={() => start("shuffle")}>Shuffle</button>
          <button className="btn" disabled={off} onClick={() => start("next")}>Play next</button>
          <button className="btn" disabled={off} onClick={() => start("queue")}>Add to end of queue</button>
          {whole && <button className="btn" onClick={() => play([whole], "radio")}>Start radio</button>}
          <AboutButton a={a} />
        </p>,
      )}
      <div className="tools sub">{between}</div>
      {off && <Waiting name={a.t} top={top} />}
      {!off && (
        <section className="group hits">
          <h3>Popular songs{l.length > FIRST && <button className="link" onClick={() => setAll(!all)}>{all ? `Show ${FIRST}` : `Show ${l.length}`}</button>}</h3>
          <Tracks n={shown.length} high={56}>
            {(n) => {
              const i = shown[n];
              return pick(i.i, <Row item={i} at={at(i)} n={String(n + 1)} cover al={songs[i.i].al} best={songs[i.i].best} meta={had.has(bare(i.t)) ? "In your library" : undefined} onPlay={() => playOn(l, i, at, a.t)} extra={[{ label: "Play from here", run: () => playFromHere(l, i, at, a.t) }]} />);
            }}
          </Tracks>
        </section>
      )}
      <Discs l={albums} name={a.t} of={of}>Popular albums</Discs>
      <Discs l={singles} name={a.t} of={of}>EPs and singles</Discs>
      <Alike l={works.got?.like ?? []} name={a.t} />
      {works.error && <p className="acts wrap offline"><span>{works.error}</span><button className="btn" onClick={works.again}>Try again</button></p>}
      {!off && <p className="note source">What’s popular is by plays on <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button>. It plays through Roon.</p>}
    </div>
  );
}

/** Who else the listeners of an artist play, for those who aren't in the library. Nothing without TIDAL. */
export function AlsoLiked({ name, but }: { name: string; /** Those shown already. */ but: string[] }) {
  const works = useStar<Works>("tidal_works", name), artists = use((s) => s.lists.artists?.items) ?? none, people = peopleIn(artists), l = (works.got?.like ?? []).filter((x) => !people.who(x.t) && !but.includes(plain(x.t)));
  return l.length > 0 && <><Alike l={l} name={name} /><p className="note source">These artists come from <button className="link" onClick={() => visit("https://tidal.com")}>TIDAL</button>. They play through Roon.</p></>;
}

function Waiting({ name, top }: { name: string; top: Asked<Hit[]> }) {
  const hold = useHold();
  if (top.error) return <p className="acts wrap offline"><span>{top.error}</span><button className="btn" onClick={top.again}>Try again</button></p>;
  if (top.got === null) return <p className="note looking">TIDAL doesn’t say what’s popular by {name}, or several artists have this name and hum can’t tell which one this is.</p>;
  if (top.got) return <p className="note looking">TIDAL has no songs by {name}.</p>;
  return <p className="note looking" role="status"><Wave on />{hold ? `TIDAL asked for a break. hum goes on by itself in ${span(hold)}.` : `Asking TIDAL what’s popular by ${name}…`}</p>;
}

/** Their albums, each opening what Roon has by that name. */
function Discs({ l, name, of, children }: { l: Hit[]; name: string; of: Item[]; children: string }) {
  const tiles = useTiles(), [all, setAll] = useVisit(`all ${children}`, false), [fits, setFits] = useState(0), others = useOthers(name, of);
  const known = useMemo(() => {
    const m = new Map<string, { a: Item; at: Ref; mine?: boolean }>();
    for (const o of others) m.set(bare(o.a.t), o);
    for (const a of of) m.set(bare(a.t), { a, at: albumRef(a), mine: true });
    return m;
  }, [others, of]);
  if (!l.length) return null;
  return (
    <section className="group">
      <h3>{children}{(all || (fits > 0 && l.length > fits)) && <button className="link" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${l.length}`}</button>}</h3>
      <Strip n={l.length} min={tiles - 20} most={24} whole={all} fits={setFits}>
        {(i, w) => {
          const h = l[i], x = known.get(bare(h.t)), note = [h.out ? String(Math.floor(h.out / 10000)) : "", x?.mine ? "In your library" : ""].filter(Boolean).join(" · ");
          if (x) return <Tile key={i} item={x.mine ? x.a : { ...x.a, k: h.k ?? x.a.k }} at={x.at} w={w} note={note} />;
          return <Plain key={i} t={h.t} k={h.k} w={w} note={note} open={() => void openAlbum({ t: "", a: h.s || name, al: h.t })} />;
        }}
      </Strip>
    </section>
  );
}

function Alike({ l, name }: { l: Works["like"]; name: string }) {
  const tiles = useTiles(), artists = use((s) => s.lists.artists?.items) ?? none, people = peopleIn(artists);
  return l.length > 0 && <section className="group"><h3>Fans of {name} also like</h3><Strip n={l.length} min={tiles - 20} most={24}>{(i, w) => <Plain key={l[i].t} round t={l[i].t} k={l[i].k} w={w} note={people.who(l[i].t) ? "In your library" : ""} open={() => void openAnyone(l[i].t)} />}</Strip></section>;
}

/** A cover for something that's looked up in Roon once it's opened. */
const Plain = ({ t, k, w, note, round, open }: { t: string; k?: string; w: number; note: string; round?: boolean; open: () => void }) => (
  <div className={`tile ${round ? "round" : ""}`}>
    <button className="open" aria-label={`Open ${t}`} onClick={open}><Cover k={k} size={w - 20} /><b title={t}>{t}</b><small>{note || "\u00a0"}</small></button>
  </div>
);
