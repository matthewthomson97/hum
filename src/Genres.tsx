// The genres as bubbles: add some together, leave others out, and see what's there.
import { Lined } from "./Lined";
import { useEffect, useMemo, useRef, useState } from "react";
import { call } from "./api";
import { Dot, Field, Segments, useSize } from "./bits";
import { breakable, counts, fits, mixing, mixName, pack, PLAIN, rare, today, turn, type Mix, type Up, mixed } from "./finding";
import { plain } from "./logic";
import { go, save, use, useSetting, useTiles } from "./store";
import { Tile } from "./things";
import type { Item } from "./types";
import { albumRef, radio, Strip, ToDiscover, useSorted } from "./ways";

/** The mix, and how far Dig had got through it, for coming back to them. */
export let digging: { mix: Mix; at: number } = { mix: PLAIN, at: 0 };
export const dig = (mix: Mix, at = 0) => (digging = { mix, at });

type Genres = { names: string[]; up?: (number | null)[]; of: number[][] };
export function useGenres(albums: Item[]) {
  const [g, set] = useState<Genres>({ names: [], of: [] }), n = use((s) => s.genresRead);
  useEffect(() => {
    let stop = false;
    call<Genres>("genremap").then((r) => !stop && set(r), () => {});
    return () => void (stop = true);
  }, [n, albums]);
  return useMemo(() => {
    const of = new Map(albums.map((a) => [a.i, (g.of[a.i] ?? []).map((x) => g.names[x])])), n = new Map<string, number>();
    for (const l of of.values()) for (const x of l) n.set(x, (n.get(x) ?? 0) + 1);
    const up: Up = new Map(g.names.flatMap((x, i) => (g.up?.[i] == null ? [] : [[x, g.names[g.up[i]!]] as [string, string]])));
    return { of, n, up, names: [...n].sort((a, b) => b[1] - a[1]).map(([x]) => x) };
  }, [g, albums]);
}

/** A cover for each genre, from an album in it that no other has. Others every day. */
export function useGenreCovers(albums: Item[], genres: ReturnType<typeof useGenres>): Map<string, string> {
  return useMemo(() => {
    const out = new Map<string, string>(), used = new Set<string>(), by = new Map<string, string[]>();
    for (const a of mixed(albums.filter((x) => x.k), today())) for (const g of genres.of.get(a.i) ?? []) by.set(g, [...(by.get(g) ?? []), a.k!].slice(0, 40));
    // The smallest choose first, as they have the least to choose from.
    for (const g of [...genres.names].reverse()) {
      const k = by.get(g)?.find((x) => !used.has(x)) ?? by.get(g)?.[0];
      if (k) (out.set(g, k), used.add(k));
    }
    return out;
  }, [albums, genres]);
}

const listed = (albums: Item[], g: ReturnType<typeof useGenres>) => g.names.filter((x) => !g.up.has(x)).map((name) => ({ name, n: g.n.get(name) ?? 0 })).filter((x) => x.n > 0 && albums.length);

function Bubbles({ genres, albums, mix, h, onTurn }: { genres: ReturnType<typeof useGenres>; albums: Item[]; mix: Mix; h: number; onTurn: (g: string) => void }) {
  const box = useRef<HTMLDivElement>(null), { w } = useSize(box);
  // Sized by the whole library, so nothing moves while you choose.
  const l = useMemo(() => {
    // Gathered in the middle of a wide window, instead of strung out along it.
    const wide = Math.min(w, h * 3), left = (w - wide) / 2;
    return pack(listed(albums, genres), wide, h).map((b) => ({ ...b, x: b.x + left }));
  }, [genres, albums, w, h]);
  const left = useMemo(() => counts(mix, genres.up, [...genres.of.values()]), [mix, genres]);
  return (
    <div className="bubbles" ref={box} style={{ height: h }} role="group" aria-label="Genres">
      {l.map((b) => {
        const on = mix.add.includes(b.name), off = mix.not.includes(b.name), n = left.get(b.name) ?? 0;
        return (
          <button key={b.name} className={`bubble ${on ? "in" : off ? "out" : n ? "" : "gone"}`} style={{ left: b.x - b.r, top: b.y - b.r, width: b.r * 2, height: b.r * 2, fontSize: b.font }}
            aria-label={`${b.name}, ${n} albums, ${on ? "added" : off ? "left out" : "not chosen"}`} title={on ? "Click to leave it out" : off ? "Click to clear it" : "Click to add it"} disabled={!on && !off && !n} onClick={() => onTurn(b.name)}>
            <b>{breakable(b.name).split("/").map((x, i) => <span key={i}>{i > 0 && <>/<wbr /></>}{x}</span>)}</b>{b.r > 32 && <small>{off ? "out" : n.toLocaleString()}</small>}
          </button>
        );
      })}
    </div>
  );
}

export function Mixer() {
  const { albums, played, unplayed, rest } = useSorted(), genres = useGenres(albums), tiles = useTiles(), saved = useSetting<Mix[]>("mixes", []);
  const [mix, setMix] = useState(digging.mix), [q, setQ] = useState(""), page = useRef<HTMLDivElement>(null), { h } = useSize(page);
  const change = (m: Mix) => (dig(m), setMix(m));
  const found = useMemo(() => {
    const ok = fits(mix, genres.up);
    return [...unplayed, ...rest].filter((a) => ok(genres.of.get(a.i) ?? []));
  }, [mix, genres, unplayed, rest]);
  const some = mixing(mix), name = mixName(mix, genres.up), same = (m: Mix) => JSON.stringify(m) === JSON.stringify(mix), kept = saved.some(same);
  const left = useMemo(() => counts(mix, genres.up, [...genres.of.values()]), [mix, genres]);
  // The smaller genres of what's chosen, with those already picked first; or what the search finds.
  const finer = useMemo(() => {
    const chosen = (g: string) => mix.add.includes(g) || mix.not.includes(g);
    if (q) return genres.names.filter((g) => plain(g).includes(plain(q))).slice(0, 40);
    const l = genres.names.filter((g) => genres.up.has(g) && (chosen(g) || mix.add.includes(genres.up.get(g)!)));
    return [...l.filter(chosen), ...l.filter((g) => !chosen(g))].slice(0, 40);
  }, [q, mix, genres]);
  const seldom = useMemo(() => rare(genres.of, played, today()).slice(0, 6), [genres, played]);
  if (!genres.names.length) return <div className="rows mixer" ref={page}><ToDiscover /><div className="empty"><p>{albums.length ? "hum is still reading your genres from Roon. This takes a minute the first time." : "Your albums show up here once hum has read them from Roon."}</p></div></div>;
  return (
    <div className="rows mixer" ref={page}>
      <Lined />
      <ToDiscover />
      <header className="tools">
        <h1>Mix genres<Dot /></h1><span className="grow" />
        <Field value={q} onChange={setQ} label="Find a genre" />
        <Segments label="Albums in" value={mix.all ? "all" : "any"} onChange={(v) => change({ ...mix, all: v === "all" })} options={[["any", "Any of them"], ["all", "All of them"]]} />
      </header>
      {saved.length > 0 && (
        <p className="acts wrap finer"><span>Saved</span>{saved.map((m) => {
          const t = mixName(m, genres.up);
          return <button key={JSON.stringify(m)} className={`btn small ${same(m) ? "on" : ""}`} title={t} aria-pressed={same(m)} onClick={() => change(m)}><span>{t}</span></button>;
        })}</p>
      )}
      <Bubbles genres={genres} albums={albums} mix={mix} h={Math.max(220, Math.min(620, h - 400))} onTurn={(g) => change(turn(mix, g))} />
      <p className="acts wrap finer">
        <span>{q ? (finer.length ? "Found" : "No genre by that name") : finer.length ? "Go finer" : "Click a genre to add it, again to leave it out, and once more to clear it."}</span>
        {finer.map((g) => {
          const on = mix.add.includes(g), off = mix.not.includes(g), n = left.get(g) ?? 0;
          return <button key={g} className={`btn small ${on ? "main" : off ? "out" : ""}`} aria-label={`${g}, ${n} albums, ${on ? "added" : off ? "left out" : "not chosen"}`} disabled={!on && !off && !n} onClick={() => change(turn(mix, g))}><span>{g}</span><small>{off ? "out" : n.toLocaleString()}</small></button>;
        })}
      </p>
      {!some && !q && seldom.length > 0 && <p className="acts wrap finer"><span>You hardly play</span>{seldom.map((g) => <button key={g} className="btn small" onClick={() => change({ ...PLAIN, add: [g] })}><span>{g}</span><small>{genres.n.get(g)?.toLocaleString()}</small></button>)}</p>}
      <section className="result">
        <header>
          <div><h2 aria-live="polite">{found.length.toLocaleString()} album{found.length === 1 ? "" : "s"}</h2><p title={name}>{name}</p></div>
          <p className="acts wrap">
            <button className="btn main" disabled={!found.length} onClick={() => go({ at: "dig" })}>Dig through them</button>
            <button className="btn" disabled={!found.length} title="Ten whole albums picked at random, one after the other" onClick={() => radio(found, false)}>Album radio</button>
            <button className="btn" disabled={!found.length} title="The songs of ten albums picked at random, mixed" onClick={() => radio(found, true)}>Shuffle</button>
            {some && <button className="btn" onClick={() => save("mixes", kept ? saved.filter((m) => !same(m)) : [mix, ...saved].slice(0, 20))}>{kept ? "Forget this mix" : "Save this mix"}</button>}
            {some && <button className="btn" onClick={() => change({ ...PLAIN, all: mix.all })}>Clear</button>}
          </p>
        </header>
        {found.length > 0 ? <Strip n={found.length} min={tiles - 20}>{(i, w) => <Tile key={found[i].i} item={found[i]} at={albumRef(found[i])} w={w} />}</Strip> : <p className="note">Nothing is in {mix.all && mix.add.length > 1 ? "all of these at once. Try “Any of them”." : "this mix."}</p>}
      </section>
    </div>
  );
}
