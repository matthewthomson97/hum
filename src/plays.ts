// Which songs in a list the plays in the history belong to. Roon names other people in its lists than on
// the song that plays: the writers and producers too, often first. So the line under a song says little by
// itself. It goes by the song's name, the album, and whose song it is.
import { peopleIn } from "./artists";
import { finder } from "./finding";
import { namesIn, performersIn, plain, type Heard } from "./logic";
import type { Item, Play } from "./types";
import { bare, nameOf } from "./versions";

export type Library = { albums: Item[]; artists: Item[] };

/** Names that many songs have, also several by one artist. */
const COMMON = /^(intro|outro|interlude|prelude|prologue|epilogue|overture|skit|reprise|finale|untitled|opening|ending|credits)( \(?[\divx]+\)?)?$/;
/** What's called the same on an album like that is another recording. */
const takeOf = (al = "") => /\b(live|unplugged|acoustic|remix(?:es|ed)?|demos?|sessions?|instrumentals?)\b/i.exec(al)?.[1].toLowerCase().slice(0, 4) ?? "";

const covered = new WeakMap<Item[], Map<string, Item>>();
/** The library's albums by their covers, which their songs have too. */
function byCover(albums: Item[]) {
  let m = covered.get(albums);
  if (m) return m;
  covered.set(albums, (m = new Map()));
  for (const a of albums) for (const { k } of [a, ...(a.v ?? [])]) if (k && !m.has(k)) m.set(k, a);
  return m;
}

/** A song as one of the two sides has it. */
type Side = { title: string; line: string; k?: string; al?: string; /** Who the album is by. */ by?: string };

/** How often, and when last, each song was played. */
export function heardSongs(history: Play[], { albums, artists }: Library): Heard {
  const { names: known } = peopleIn(artists), covers = byCover(albums), find = finder(albums);
  // The same song from the same album comes once, with how often that was.
  const songs = new Map<string, Map<string, { p: Play; n: number; last: number }>>(), titles = new Map<string, string>();
  for (const p of history) {
    let t = titles.get(p.t);
    if (t === undefined) titles.set(p.t, (t = bare(p.t)));
    if (!t) continue;
    let l = songs.get(t);
    if (!l) songs.set(t, (l = new Map()));
    const key = `${p.a}\u0001${p.al}\u0001${p.k ?? ""}`, o = l.get(key);
    if (o) (o.n++, (o.last = Math.max(o.last, p.at)));
    else l.set(key, { p, n: 1, last: p.at });
  }

  const everyone = (x: Side) => new Set(namesIn(x.line, known, x.by).flatMap((n) => [n, ...n.split(" & ")]).map(plain).filter(Boolean));
  /** Whose song it is: the album's own artists, or else the first that isn't only a writer, as far as is known. */
  const owners = (x: Side) => {
    const own = new Set([plain(x.by ?? ""), ...namesIn(x.by ?? "", known, x.by).map(plain)]), all = namesIn(x.line, known, x.by).map(plain), mine = all.filter((n) => own.has(n));
    return mine.length ? mine : performersIn(x.line, x.title, x.by, known).slice(0, 1).map(plain);
  };
  /** 2 for the very copy that played, 1 for the same song on another album. */
  const same = (i: Side, p: Side): 0 | 1 | 2 => {
    if (i.k && i.k === p.k) return 2;
    const a = everyone(i), b = everyone(p), shares = [...a].some((n) => b.has(n));
    if (i.al && p.al && bare(i.al) === bare(p.al) && (shares || !a.size || !b.size)) return 2;
    if (!shares) return 0;
    // Two songs with a name like "Intro" are only the same one on the same album.
    if (COMMON.test(bare(i.title)) && (i.k || i.al) && (p.k || p.al)) return 0;
    if (i.al && p.al && takeOf(i.al) !== takeOf(p.al)) return 0;
    if (plain(i.line) === plain(p.line)) return 1;
    // Somebody who sang one and wrote the other is on both, and they're two songs.
    const mine = owners(i);
    return owners(p).some((n) => mine.includes(n)) ? 1 : 0;
  };

  const done = new WeakMap<Item, ReturnType<typeof look>>();
  const look = (i: Item): { n: number; last: number; own: number } | null => {
    const l = songs.get(bare(i.t));
    if (!l) return null;
    const album = i.k ? covers.get(i.k) : undefined, me: Side = { title: i.t, line: i.s ?? "", k: i.k, al: i.on ?? album?.t, by: album?.s };
    let n = 0, last = 0, own = 0;
    for (const x of l.values()) {
      const { p } = x, from = (p.k ? covers.get(p.k) : undefined) ?? (p.al ? find(p) : undefined);
      const is = same(me, { title: p.t, line: p.a, k: p.k, al: p.al, by: from?.s });
      if (is) (n += x.n), (last = Math.max(last, x.last));
      if (is === 2) own = Math.max(own, x.last);
    }
    return n ? { n, last, own } : null;
  };
  return {
    of(i) {
      let h = done.get(i);
      if (h === undefined) done.set(i, (h = look(i)));
      return h ?? undefined;
    },
  };
}

/** The same for albums. Every copy of one counts, but not another one by somebody else that's called the same. */
export function heardAlbums(history: Play[], albums: Item[]): Heard {
  const covers = byCover(albums), find = finder(albums), out = new Map<string, { n: number; last: number }>();
  for (const p of history) {
    const a = (p.k ? covers.get(p.k) : undefined) ?? (p.al ? find(p) : undefined);
    if (!a) continue;
    const k = nameOf(a), o = out.get(k);
    if (o) (o.n++, (o.last = Math.max(o.last, p.at)));
    else out.set(k, { n: 1, last: p.at });
  }
  return { of: (i) => out.get(nameOf(i)) };
}
