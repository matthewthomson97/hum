// The genres in the library: the smaller ones under the large ones they're part of, or all of them
// together, and categories of your own made out of them.
import { useMemo, useState } from "react";
import { Cover, Dot, Field, Popup, Segments, menuAt } from "./bits";
import { faces, fits, mixed, sections, today } from "./finding";
import { dig, useGenreCovers, useGenres } from "./Genres";
import { Icon } from "./Icon";
import { Lined } from "./Lined";
import { plain } from "./logic";
import { go, save, use, useSetting, useTiles } from "./store";
import { Tile } from "./things";
import type { Item, Ref } from "./types";
import { Grid, none, radio, Strip, useScroll } from "./ways";

type G = ReturnType<typeof useGenres>;
/** A category made of genres. */
type Own = { name: string; of: string[] };
const NONE: Own[] = [];
const said = (n: number) => `${n.toLocaleString()} album${n === 1 ? "" : "s"}`;

/** The way to a genre in Roon: through the larger ones it's part of. */
function wayTo(g: string, up: G["up"]): Ref {
  const path = [{ t: g }];
  for (let x = up.get(g); x && path.length < 9; x = up.get(x)) path.unshift({ t: x });
  return { h: "genres", path };
}

export function GenrePage() {
  const albums = use((s) => s.lists.albums?.items) ?? none, genres = useGenres(albums), covers = useGenreCovers(albums, genres), tiles = useTiles(), scroll = useScroll("genres");
  const how = useSetting<"grouped" | "all">("genres.how", "grouped"), own = useSetting("genres.own", NONE);
  const [q, setQ] = useState(""), [open, setOpen] = useState<string[]>([]), [edit, setEdit] = useState<Own>();
  const { large, rest } = useMemo(() => sections(genres), [genres]);
  const ok = (g: string) => plain(g).includes(plain(q.trim())), all = useMemo(() => genres.names.filter(ok), [genres, q]);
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
        <Segments label="Show" value={how} onChange={(v) => save("genres.how", v)} options={[["grouped", "Grouped"], ["all", "All together"]]} />
      </header>
      {!q.trim() && (
        <section className="group"><header><h2>Your categories</h2></header>
          <Strip n={own.length + 1} min={tiles - 20} most={24}>{(i, w) => (i < own.length ? <Mine key={own[i].name} own={own[i]} albums={albums} genres={genres} w={w} edit={() => setEdit(own[i])} /> : <New key="new" w={w} run={() => setEdit({ name: "", of: [] })} />)}</Strip>
        </section>
      )}
      {flat ? <Grid key={q} id={`genres ${q}`} n={all.length}>{(i, w) => tile(all[i], w)}</Grid> : (
        <>
          {large.map((s) => <Part key={s.name} title={s.name} n={s.n} l={s.l} open={open.includes(s.name)} turn={() => setOpen(open.includes(s.name) ? open.filter((x) => x !== s.name) : [...open, s.name])} to={() => go({ at: "page", ref: wayTo(s.name, genres.up), title: s.name, sub: said(s.n), image: covers.get(s.name) })} tile={tile} min={tiles - 20} />)}
          {rest.length > 0 && <Part title="Smaller genres" l={rest} open={open.includes("")} turn={() => setOpen(open.includes("") ? open.filter((x) => x) : [...open, ""])} tile={tile} min={tiles - 20} />}
        </>
      )}
      {edit && <Maker was={edit} genres={genres} albums={albums} done={() => setEdit(undefined)} />}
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

/** One of your own, with four covers out of it, from different genres where it has several. */
function Mine({ own, albums, genres, w, edit }: { own: Own; albums: Item[]; genres: G; w: number; edit: () => void }) {
  const l = useMemo(() => albumsIn(own.of, albums, genres), [own, albums, genres]), k = useMemo(() => {
    const f = faces(l, genres.of, genres.up, today()), some = [...new Set([...own.of.map((g) => f.get(g)), ...mixed(l, today()).map((a) => a.k)].filter((x) => x))];
    return some.length > 3 ? some.slice(0, 4).join("+") : some[0];
  }, [l]);
  const show = () => (dig({ add: own.of, not: [], all: false }), go({ at: "mix" }));
  return (
    <div className="tile" onContextMenu={(e) => menuAt(e, [{ label: "Album radio", run: () => radio(l, false) }, { label: "Shuffle", run: () => radio(l, true) }, null, { label: "Open", run: show }, { label: "Change", run: edit }])}>
      <button className="open" onClick={show} aria-label={`${own.name}, ${said(l.length)}`}><Cover k={k} size={w - 20} /><b title={own.name}>{own.name}</b><small title={own.of.join(", ")}>{said(l.length)}</small></button>
    </div>
  );
}
const New = ({ w, run }: { w: number; run: () => void }) => (
  <div className="tile make"><button className="open" onClick={run}><span className="cover" style={{ height: w - 20 }}><Icon name="plus" size={34} /></span><b>New category</b><small>Put genres together</small></button></div>
);

function Maker({ was, genres, albums, done }: { was: Own; genres: G; albums: Item[]; done: () => void }) {
  const own = useSetting("genres.own", NONE), [name, setName] = useState(was.name), [of, setOf] = useState(was.of), [q, setQ] = useState("");
  const n = useMemo(() => albumsIn(of, albums, genres).length, [of, albums, genres]), left = genres.names.filter((g) => !of.includes(g) && plain(g).includes(plain(q.trim()))).slice(0, 60);
  const keep = () => (save("genres.own", was.name ? own.map((o) => (o.name === was.name ? { name: name.trim(), of } : o)) : [...own, { name: name.trim(), of }]), done());
  return (
    <Popup title={was.name ? "Change category" : "New category"} className="maker" onClose={done}>
      <Field value={name} onChange={setName} label="Name" autoFocus />
      <h3>In it</h3>
      <p className="acts wrap finer">{of.length ? of.map((g) => <button key={g} className="btn small main" title="Take it out" onClick={() => setOf(of.filter((x) => x !== g))}><span>{g}</span><Icon name="close" size={12} /></button>) : <span>Click genres below to put them in.</span>}</p>
      <h3>Your genres</h3>
      <Field value={q} onChange={setQ} label="Find a genre" />
      <p className="acts wrap finer left">{left.map((g) => <button key={g} data-g={g} className="btn small" onClick={() => setOf([...of, g])}><span>{g}</span><small>{genres.n.get(g)?.toLocaleString()}</small></button>)}</p>
      <footer className="acts"><button className="btn main" disabled={!name.trim() || !of.length || own.some((o) => o.name === name.trim() && o.name !== was.name)} onClick={keep}>Save</button>{was.name && <button className="btn" onClick={() => (save("genres.own", own.filter((o) => o.name !== was.name)), done())}>Delete</button>}<small>{of.length > 0 && said(n)}</small></footer>
    </Popup>
  );
}
