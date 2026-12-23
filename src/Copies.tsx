// Albums the library has more than once. They're shown as one; which copies to remove is sorted out
// in Roon, as it doesn't let other apps take anything out of the library.
import { useMemo } from "react";
import { Cover, Dot, Rows } from "./bits";
import { Icon } from "./Icon";
import { go, use } from "./store";
import { openItem, step } from "./things";
import type { Item } from "./types";

const none: Item[] = [];
const songs = (n: number) => `${n} ${n === 1 ? "song" : "songs"}`;
/** What each copy holds, for whoever wants to know. */
const each = (a: Item) => a.v!.map((c) => `${songs(c.n)}${c.spare ? ", all of them in another copy" : ""}`).join("\n");

/** On the album's own page. */
export const Copies = ({ a }: { a: Item }) => (
  <button className="tag dup" title={`${a.v!.length} copies in your library:\n${each(a)}`} onClick={() => go({ at: "copies" })}><Icon name="copies" size={15} />Duplicates</button>
);

/** All of them in one list, those with a copy to spare first. */
export function Duplicates() {
  const albums = use((s) => s.lists.albums?.items) ?? none;
  const l = useMemo(() => {
    const spare = (a: Item) => Number(a.v!.some((c) => c.spare));
    return albums.filter((a) => a.v).sort((a, b) => spare(b) - spare(a));
  }, [albums]);
  return (
    <Rows id="copies" n={l.length} height={() => 56}
      top={<header className="tools"><h1>Duplicates<Dot /></h1><small className="count">{l.length === 1 ? "1 album" : `${l.length} albums`}</small></header>}
      empty={<div className="empty"><p>No album is in your library more than once.</p></div>}>
      {(i) => {
        const a = l[i], show = () => openItem({ h: "albums", path: [step(a)] }, a);
        return (
          <div className="row" onDoubleClick={show}>
            <button className="lead" aria-label={`Open ${a.t}`} onClick={show}><Cover k={a.k} size={40} /></button>
            <span className="name" onClick={show}><b>{a.t}</b><small>{a.s}</small></span>
            <span className="tag dup" title={each(a)}><Icon name="copies" size={15} />{a.v!.length} copies</span>
          </div>
        );
      }}
    </Rows>
  );
}
