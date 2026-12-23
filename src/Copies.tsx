// Albums the library has more than once. They're shown as one; which copies to remove is sorted out
// in Roon, as it doesn't let other apps take anything out of the library.
import { useMemo } from "react";
import { Dot, Rows } from "./bits";
import { Icon } from "./Icon";
import { go, use, useTiles } from "./store";
import { step, Tile } from "./things";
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
  const albums = use((s) => s.lists.albums?.items) ?? none, tiles = useTiles();
  const l = useMemo(() => {
    const spare = (a: Item) => Number(a.v!.some((c) => c.spare));
    return albums.filter((a) => a.v).sort((a, b) => spare(b) - spare(a));
  }, [albums]);
  return (
    <Rows id="copies" n={l.length} min={tiles} gap={8} height={(w) => w + 72}
      top={<header className="tools"><h1>Duplicates<Dot /></h1><small className="count">{l.length === 1 ? "1 album" : `${l.length} albums`}</small></header>}
      empty={<div className="empty"><p>No album is in your library more than once.</p></div>}>
      {(i, w) => (
        <div className="twice">
          <Tile item={l[i]} at={{ h: "albums", path: [step(l[i])] }} w={w} />
          <span className="tag dup" title={each(l[i])}><Icon name="copies" size={15} />{l[i].v!.length} copies</span>
        </div>
      )}
    </Rows>
  );
}
