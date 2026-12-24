// Artists Roon has several times. hum shows them as one where it's sure they're the same; here that
// can be put right by hand.
import { useMemo, useState } from "react";
import { entries, namesakes } from "./artists";
import { Cover, Dot, Field, Popup, Rows, SONGS } from "./bits";
import { Icon } from "./Icon";
import { filter } from "./logic";
import { sayArtists, set, use } from "./store";
import { menuFor, openItem, step } from "./things";
import { PC } from "./platform";
import type { Item } from "./types";

const none: Item[] = [];
const open = (a: Item) => set({ popup: "people", person: a });

/** Others in the library whose names are like this one's. */
function useOthers(a: Item | undefined): Item[] {
  const artists = use((s) => s.lists.artists?.items) ?? none;
  return useMemo(() => {
    if (!a?.al) return none;
    const l = groups(artists).find((g) => g.includes(a));
    return l?.filter((x) => x !== a) ?? none;
  }, [a, artists]);
}
/** Everybody there's more than one entry of, by name, whether shown as one or not. */
function groups(artists: Item[]): Item[][] {
  const of = new Map<number, Item>(), some = artists.filter((a) => a.same || a.al);
  for (const a of some) for (const x of entries(a)) of.set(x.i, a);
  const l = [...namesakes(some.flatMap(entries)).values()].map((g) => [...new Set(g.map((x) => of.get(x.i)!))]), had = new Set(l.flat());
  return [...l, ...some.filter((a) => a.same && !had.has(a)).map((a) => [a])];
}

/** On the artist's own page, only when there's something to say. */
export function Namesakes({ a }: { a: Item }) {
  const others = useOthers(a);
  if (!a.same && !others.length) return null;
  return (
    <button className="tag dup" title={a.same ? `Roon has ${a.t} ${a.same.length} times` : "Someone with this name is in your library too"} onClick={() => open(a)}>
      <Icon name="copies" size={15} />{a.same ? "Duplicates" : "Same name"}
    </button>
  );
}

/** One artist as a line, with what tells them from another by that name. */
function Line({ a, act, run }: { a: Item; act?: string; run?: () => void }) {
  const some = a.al?.slice(0, 3).join(", ");
  return (
    <div className="check person">
      <Cover k={a.k} size={40} />
      <span title={a.al?.join("\n")}><b>{a.t}</b><small>{[a.s, some].filter(Boolean).join(": ")}</small></span>
      {act && <button className="btn small" aria-label={`${act}: ${a.t}, ${a.s ?? ""}`} onClick={run}>{act}</button>}
    </div>
  );
}

/** Says who's the same artist and who isn't. */
export function SamePeople() {
  const person = use((s) => s.person), artists = use((s) => s.lists.artists?.items) ?? none, [q, setQ] = useState("");
  // The list has been put together anew after each change.
  const first = person && entries(person)[0], a = useMemo(() => artists.find((x) => entries(x).some((e) => e.i === first?.i && e.t === first.t)), [artists, first]), others = useOthers(a);
  const found = useMemo(() => (q.trim() ? filter(artists.filter((x) => x !== a && !others.includes(x)).map(({ s, ...x }) => ({ ...x, line: s })), q).slice(0, 8).map(({ line, ...x }): Item => ({ ...x, s: line })) : none), [q, artists, a, others]);
  if (!a) return null;
  // Every entry can be taken out, and the rest stays together.
  const out = (x: Item) => sayArtists(x, { ...a, same: a.same!.filter((y) => y.i !== x.i) }, false);
  const join = (x: Item) => (sayArtists(a, artists.find((y) => y.i === x.i)!, true), setQ(""));
  return (
    <Popup title={a.t} className="sources people" onClose={() => set({ popup: null })}>
      {a.same && <><h3>Shown as one artist</h3><div>{a.same.map((x, n) => <Line key={x.i} a={x} act={n ? "Separate" : undefined} run={() => out(x)} />)}</div></>}
      {others.length > 0 && <><h3>{a.same ? "Shown separately" : "Others with this name"}</h3><div>{others.map((x) => <Line key={x.i} a={x} act="Same artist" run={() => join(x)} />)}</div></>}
      <Field value={q} onChange={setQ} label="Find this artist under another name" />
      {found.length > 0 && <div className="pick">{found.map((x) => <Line key={x.i} a={x} act="Same artist" run={() => join(x)} />)}</div>}
      {q.trim() && !found.length && <p className="note">Nobody in your library by that name.</p>}
      <p className="note">This only changes how hum shows them, on this {PC}.</p>
    </Popup>
  );
}

/** All names that are there more than once, those shown separately first. */
export function NamesakeList() {
  const artists = use((s) => s.lists.artists?.items) ?? none, l = useMemo(() => groups(artists).sort((a, b) => b.length - a.length).flat(), [artists]);
  return (
    <Rows id="namesakes" n={l.length} {...SONGS} height={() => 56}
      top={<header className="tools"><h1>Same name<Dot /></h1><small className="count">{l.length === 1 ? "1 artist" : `${l.length} artists`}</small></header>}
      empty={<div className="empty"><p>No two artists in your library have the same name.</p></div>}>
      {(i) => {
        const a = l[i], show = () => openItem({ h: "artists", path: [step(a)] }, a);
        return (
          <div className="row" onDoubleClick={show} onContextMenu={(e) => menuFor(e, { h: "artists", path: [step(a)] }, a)}>
            <button className="lead" aria-label={`Open ${a.t}`} onClick={show}><Cover k={a.k} size={40} /></button>
            <span className="name" onClick={show}><b>{a.t}</b><small title={a.al?.join("\n")}>{[a.s, a.al?.slice(0, 3).join(", ")].filter(Boolean).join(": ")}</small></span>
            <button className="btn small" onClick={() => open(a)}>{a.same ? `${a.same.length} shown as one` : "Shown separately"}</button>
          </div>
        );
      }}
    </Rows>
  );
}
