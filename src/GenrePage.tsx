// The genres in the library: the smaller ones under the large ones they're part of, or all of them
// together, and categories of your own made out of them.
import { useMemo, useState } from "react";
import { Cover, Dot, Field, IconButton, Popup, Segments, menuAt } from "./bits";
import { faces, fits, mixed, sections, today } from "./finding";
import { useGenreCovers, useGenres } from "./Genres";
import { Icon } from "./Icon";
import { Lined } from "./Lined";
import { plain } from "./logic";
import { go, refresh, save, say, set, use, useSetting, useTiles } from "./store";
import { Tile } from "./things";
import type { Item, Own, Ref } from "./types";
import { AlbumGrid, Grid, none, radio, Strip, Up, useScroll } from "./ways";

type G = ReturnType<typeof useGenres>;
const NONE: Own[] = [];
const said = (n: number) => `${n.toLocaleString()} album${n === 1 ? "" : "s"}`;

/** The way to a genre in Roon: through the larger ones it's part of. */
export function wayTo(g: string, up: G["up"]): Ref {
  const path = [{ t: g }];
  for (let x = up.get(g); x && path.length < 9; x = up.get(x)) path.unshift({ t: x });
  return { h: "genres", path };
}

const kept = { q: "", open: [] as string[] };

export function GenrePage() {
  const albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums, true), covers = useGenreCovers(albums, genres), tiles = useTiles(), scroll = useScroll("genres");
  const how = useSetting<"grouped" | "all">("genres.how", "grouped"), own = useSetting("genres.own", NONE), by = useSetting<"count" | "title">("genres.by", "count");
  const [q, search] = useState(kept.q), [open, unfold] = useState(kept.open);
  // For coming back to it.
  const setQ = (v: string) => search((kept.q = v)), setOpen = (l: string[]) => unfold((kept.open = l));
  const { large, rest } = useMemo(() => sections(by === "title" ? { ...genres, names: [...genres.names].sort((a, b) => a.localeCompare(b)) } : genres), [genres, by]);
  const ok = (g: string) => plain(g).includes(plain(q.trim())), all = useMemo(() => genres.names.filter(ok).sort((a, b) => (by === "title" ? a.localeCompare(b) : 0)), [genres, q, by]);
  const tile = (g: string, w: number) => <Tile key={g} item={{ i: -1, t: g, s: said(genres.n.get(g) ?? 0), k: covers.get(g), h: "list" }} at={wayTo(g, genres.up)} w={w} />;
  if (!genres.names.length) return <div className="empty"><p>{albums.length ? "hum is still reading your genres from Roon. This takes a minute the first time." : "Your genres show up here once hum has read your albums from Roon."}</p></div>;
  const flat = how === "all" || !!q.trim();
  return (
    <div className="rows genres" ref={scroll}>
      <Lined />
      <header className="tools">
        <h1>Genres<Dot /></h1>
        <small className="count">{flat && all.length !== genres.names.length ? `${all.length} of ${genres.names.length}` : genres.names.length}</small><span className="grow" />
        <Field id="filter" value={q} onChange={setQ} label="Filter genres" />
        <select aria-label="Sort by" title="Sort by" value={by} onChange={(e) => save("genres.by", e.target.value)}><option value="count">Most albums</option><option value="title">Name</option></select>
        <Segments label="Show" value={how} onChange={(v) => save("genres.how", v)} options={[["grouped", "Grouped"], ["all", "All together"]]} />
        <IconButton icon="more" label="More" onClick={(e) => menuAt(e, [{ label: "Look for changes in Roon", run: () => refresh("genres").then(() => say("Up to date")) }])} />
      </header>
      {!q.trim() && (
        <section className="group"><header><h2>Your categories</h2></header>
          <Strip n={own.length + 1} min={tiles - 20} most={24}>{(i, w) => (i < own.length ? <Mine key={own[i].id} own={own[i]} albums={albums} genres={genres} w={w} /> : <New key="new" w={w} run={() => change()} />)}</Strip>
        </section>
      )}
      {flat ? (all.length ? <section className="group"><header><h2>{q.trim() ? "Found" : "Every genre"}</h2></header><Grid key={`${q}|${by}`} id="genres" n={all.length} fill={1}>{(i, w) => tile(all[i], w)}</Grid></section> : <div className="empty"><p>Nothing matches.</p><button className="btn" onClick={() => setQ("")}>Clear the filter</button></div>) : (
        <>
          {large.map((s) => <Part key={s.name} title={s.name} n={s.n} l={s.l} open={open.includes(s.name)} turn={() => setOpen(open.includes(s.name) ? open.filter((x) => x !== s.name) : [...open, s.name])} to={() => go({ at: "page", ref: wayTo(s.name, genres.up), title: s.name, sub: said(s.n), image: covers.get(s.name) })} tile={tile} min={tiles - 20} />)}
          {rest.length > 0 && <Part title="Smaller genres" l={rest} open={open.includes("")} turn={() => setOpen(open.includes("") ? open.filter((x) => x) : [...open, ""])} tile={tile} min={tiles - 20} />}
        </>
      )}
    </div>
  );
}

function Part({ title, n, l, open, turn, to, tile, min }: { title: string; n?: number; l: string[]; open: boolean; turn: () => void; to?: () => void; tile: (g: string, w: number) => React.ReactNode; min: number }) {
  const [cols, setCols] = useState(0);
  return (
    <section className="group">
      <header>
        {to ? <button className="link" title={`Everything in ${title}`} onClick={to}><h2>{title}</h2></button> : <h2>{title}</h2>}
        {n !== undefined && <small>{said(n)}</small>}
        {l.length > cols && cols > 0 && <button className="link more" aria-expanded={open} onClick={turn}>{open ? "Show fewer" : `All ${l.length}`}</button>}
      </header>
      {open ? <Grid id={`genre ${title}`} n={l.length} fill={1}>{(i, w) => tile(l[i], w)}</Grid> : <Strip n={l.length} min={min} most={24} fits={setCols}>{(i, w) => tile(l[i], w)}</Strip>}
    </section>
  );
}

const albumsIn = (o: string[], albums: Item[], g: G) => ((ok) => albums.filter((a) => o.length && ok(g.of.get(a.i) ?? [])))(fits({ add: o, not: [], all: false }, g.up));

/** What's in one, and four covers out of it. */
function useOwn(own: Own | undefined, albums: Item[], genres: G) {
  return useMemo(() => {
    const l = own ? mixed(albumsIn(own.of, albums, genres), today()) : none, f = faces(l, genres.of, genres.up, today());
    const some = [...new Set([...(own?.of.map((g) => f.get(g)) ?? []), ...l.map((a) => a.k)].filter((x) => x))];
    return { l, k: some.length > 3 ? some.slice(0, 4).join("+") : some[0] };
  }, [own, albums, genres]);
}
const change = (o: Own = { id: "", name: "", of: [] }) => set({ popup: "category", category: o });

/** One of your own, with four covers out of it, from different genres where it has several. */
function Mine({ own, albums, genres, w }: { own: Own; albums: Item[]; genres: G; w: number }) {
  const { l, k } = useOwn(own, albums, genres);
  const show = () => go({ at: "own", id: own.id });
  const menu = [{ label: "Shuffle", run: () => radio(l, true) }, { label: "Album radio", run: () => radio(l, false) }, null, { label: "Open", run: show }, { label: "Change", run: () => change(own) }];
  return (
    <div className="tile" onContextMenu={(e) => menuAt(e, menu)}>
      <button className="open" onClick={show} aria-label={`${own.name}, ${said(l.length)}`}><Cover k={k} size={w - 20} /><b title={own.name}>{own.name}</b><small title={own.of.join(", ")}>{said(l.length)}</small></button>
      <span className="quick" style={{ top: w - 58 }}>
        <button aria-label={`More for ${own.name}`} title="More" onClick={(e) => menuAt(e, menu)}><Icon name="more" size={18} /></button>
        <button className="go" aria-label={`Shuffle ${own.name}`} title="Shuffle" onClick={() => radio(l, true)}><Icon name="play" size={18} /></button>
      </span>
    </div>
  );
}
/** All that's in one. */
export function OwnPage({ id }: { id: string }) {
  const own = useSetting("genres.own", NONE).find((o) => o.id === id), albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums, true), scroll = useScroll(`own ${id}`);
  const { l, k } = useOwn(own, albums, genres);
  if (!own) return <div className="empty"><p>This category isn’t there any more.</p><button className="btn" onClick={() => go({ at: "list", kind: "genres" })}>Genres</button></div>;
  return (
    <div className="rows genres" ref={scroll}>
      <Lined />
      <Up to={{ at: "list", kind: "genres" }}>Genres</Up>
      <div className="hero">
        <Cover k={k} size={220} />
        <div>
          <h1 title={own.name}>{own.name}</h1><p>{said(l.length)}</p>
          <p className="acts">
            <button className="btn main" disabled={!l.length} title="The songs of ten albums picked at random, mixed" onClick={() => radio(l, true)}><Icon name="play" size={18} />Shuffle</button>
            <button className="btn" disabled={!l.length} title="Ten whole albums picked at random, one after the other" onClick={() => radio(l, false)}>Album radio</button>
            <button className="btn" onClick={() => change(own)}>Change</button>
          </p>
        </div>
      </div>
      <p className="acts wrap finer">{own.of.map((g) => <button key={g} className="btn small" onClick={() => go({ at: "page", ref: wayTo(g, genres.up), title: g, sub: said(genres.n.get(g) ?? 0) })}><span>{g}</span><small>{(genres.n.get(g) ?? 0).toLocaleString()}</small></button>)}</p>
      <section className="group"><AlbumGrid id={`own ${id}`} l={l} /></section>
    </div>
  );
}

const New = ({ w, run }: { w: number; run: () => void }) => (
  <div className="tile make"><button className="open" onClick={run}><span className="cover" style={{ height: w - 20 }}><Icon name="plus" size={34} /></span><b>New category</b><small>Put genres together</small></button></div>
);

/** Makes one, or changes it. */
export function Maker() {
  const was = use((s) => s.category)!, albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums, true), done = () => set({ popup: null });
  const own = useSetting("genres.own", NONE), [name, setName] = useState(was.name), [of, setOf] = useState(was.of), [q, setQ] = useState("");
  const n = useMemo(() => albumsIn(of, albums, genres).length, [of, albums, genres]), left = genres.names.filter((g) => !of.includes(g) && plain(g).includes(plain(q.trim()))).slice(0, 60);
  const taken = own.some((o) => o.name === name.trim() && o.id !== was.id);
  const keep = () => {
    const o = { id: was.id || Date.now().toString(36), name: name.trim(), of };
    save("genres.own", was.id ? own.map((x) => (x.id === o.id ? o : x)) : [...own, o]);
    done();
  };
  return (
    <Popup title={was.id ? "Change category" : "New category"} className="maker" onClose={done}>
      <Field value={name} onChange={setName} label="Name" icon="tag" autoFocus />
      <h3>In it</h3>
      <p className="acts wrap finer">{of.length ? of.map((g) => <button key={g} className="btn small main" title="Take it out" onClick={() => setOf(of.filter((x) => x !== g))}><span>{g}</span><Icon name="close" size={12} /></button>) : <span>Click genres below to put them in.</span>}</p>
      <h3>Your genres</h3>
      <Field value={q} onChange={setQ} label="Find a genre" />
      <p className="acts wrap finer left">{left.map((g) => <button key={g} data-g={g} className="btn small" onClick={() => setOf([...of, g])}><span>{g}</span><small>{genres.n.get(g)?.toLocaleString()}</small></button>)}</p>
      <footer className="acts"><button className="btn main" disabled={!name.trim() || !of.length || taken} onClick={keep}>Save</button>{was.id && <button className="btn" onClick={() => (save("genres.own", own.filter((o) => o.id !== was.id)), done())}>Delete</button>}<small>{taken ? "You already have one by that name." : of.length > 0 && said(n)}</small></footer>
    </Popup>
  );
}
