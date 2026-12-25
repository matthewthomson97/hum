// What to say after looking for new music.
import type { Kind } from "./types";

const ONE: Partial<Record<Kind, string>> = { tracks: "song", albums: "album", artists: "artist", composers: "composer", radio: "station", genres: "genre" };
/** `n` are new in Roon, and `coming` are still on their way there from TIDAL. */
export function foundNew(n: number, coming: number, kind: Kind): string {
  const one = ONE[kind] ?? "one", count = (x: number, w: string) => `${x.toLocaleString()} ${w}${one}${x === 1 ? "" : "s"}`;
  const way = coming ? `${n ? coming.toLocaleString() : count(coming, "")} on the way from TIDAL` : "";
  return n ? `${count(n, "new ")}${way && `, ${way}`}` : way || "Up to date";
}
