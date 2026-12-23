// Albums the library has more than once: what each copy holds, and which ones could go.
import { useMemo, useState } from "react";
import { Cover, Dot, Rows } from "./bits";
import { go, use } from "./store";
import { openItem, step } from "./things";
import type { Copy, Item } from "./types";

const none: Item[] = [];
const songs = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;
const spares = (a: Item) => a.v?.filter((c) => c.spare) ?? [];
/** What's worth doing about an album, in a few words. */
function advice(a: Item) {
  const n = spares(a).length, all = a.v!.length;
  return n ? `${n} of ${all} could go` : `${all} copies, each with songs of its own`;
}
const say = (c: Copy) => (c.spare ? <span className="spare">Could go</span> : <span>Keep</span>);

/** How to remove them. Roon doesn't let other apps take anything out of the library. */
const How = ({ t }: { t?: string }) => (
  <>
    <p>To remove one, find {t ? `“${t}”` : "the album"} under My Albums in Roon, open the copy with that number of songs, and pick “Remove from library” in its ⋮ menu. If copies have the same number of songs, keep any one of them.</p>
    <p>hum compares the names of the songs. It can't see which copy sounds better or is the clean version, so have a look at that in Roon first.</p>
  </>
);

/** On the album's own page. */
export function Copies({ a }: { a: Item }) {
  const [open, setOpen] = useState(false), n = spares(a).length, all = a.v!.length;
  return (
    <div className="copies">
      <span>
        You have this album {all === 2 ? "twice" : `${all} times`}{n < all - 1 ? ", and this list has the songs of all of them. " : ". "}
        {n > 0 && `${n === 1 ? "One copy adds" : `${n} copies add`} nothing and could go. `}
        <button className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide the copies" : "Show the copies"}</button>
      </span>
      {open && (
        <>
          <ul>{a.v!.map((c) => <li key={c.i}><Cover k={c.k} size={34} /><b>{songs(c.n)}</b>{say(c)}</li>)}</ul>
          {n > 0 && <How t={a.t} />}
          <span><button className="link" onClick={() => go({ at: "copies" })}>All albums you have more than once</button></span>
        </>
      )}
    </div>
  );
}

/** All of them in one list, those with a copy to spare first. */
export function Duplicates() {
  const albums = use((s) => s.lists.albums?.items) ?? none;
  const l = useMemo(() => albums.filter((a) => a.v).sort((a, b) => Number(spares(b).length > 0) - Number(spares(a).length > 0)), [albums]);
  const n = l.reduce((sum, a) => sum + spares(a).length, 0);
  return (
    <Rows id="copies" n={l.length} height={() => 56}
      top={
        <>
          <header className="tools"><h1>Duplicates<Dot /></h1><small className="count">{l.length === 1 ? "1 album" : `${l.length} albums`}</small></header>
          {l.length > 0 && <div className="copies about"><p>{n ? `${n === 1 ? "1 copy has" : `${n} copies have`} no songs that you don't also have in another copy.` : "Every copy has songs the others don't, so there's nothing to tidy up."}</p>{n > 0 && <How />}</div>}
        </>
      }
      empty={<div className="empty"><p>No album is in your library more than once.</p></div>}>
      {(i) => {
        const a = l[i], show = () => openItem({ h: "albums", path: [step(a)] }, a);
        return (
          <div className="row" onDoubleClick={show}>
            <button className="lead" aria-label={`Open ${a.t}`} onClick={show}><Cover k={a.k} size={40} /></button>
            <span className="name" onClick={show}><b>{a.t}</b><small>{a.s}</small></span>
            <small className="meta" title={a.v!.map((c) => `${songs(c.n)}: ${c.spare ? "could go" : "keep"}`).join("\n")}>{a.v!.map((c) => c.n).join(" + ")} songs · {advice(a)}</small>
          </div>
        );
      }}
    </Rows>
  );
}
