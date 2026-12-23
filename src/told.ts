// The history with all that's known about each play, and the colours of the genres, for Stats and its recap.
import { useEffect, useMemo } from "react";
import { useKnown } from "./diary";
import { useGenres } from "./Genres";
import { plain } from "./logic";
import { save, use, useSetting } from "./store";
import { fitting, from, kindsOf, tell, tonesFor, type Cut, type Library, type Span, type Told } from "./tally";
import type { Item } from "./types";

const none: Item[] = [], NO_TONES: Record<string, number> = {}, NO_CUTS: Cut[] = [];
export const toneOf = (tones: Record<string, number>, name: string) => (name in tones ? `var(--c${tones[name] + 1})` : "var(--c0)");

export function useTold() {
  const history = use((s) => s.history), albums = use((s) => s.lists.albums?.items) ?? none, known = useKnown(), genres = useGenres(albums), was = useSetting("genre.tones", NO_TONES);
  const lib = useMemo<Library>(() => ({ albums, known, genres, kinds: kindsOf(genres) }), [albums, known, genres]);
  const all = useMemo(() => tell(history, lib), [history, lib]);
  const tones = useMemo(() => {
    const plays = new Map<string, number>(), n = new Map<string, number>();
    for (const e of all) for (const x of e.kinds) plays.set(x, (plays.get(x) ?? 0) + 1);
    for (const l of genres.of.values()) for (const x of lib.kinds.of(l)) n.set(x, (n.get(x) ?? 0) + 1);
    return tonesFor(was, lib.kinds.names, plays, n);
  }, [all, lib, was]);
  useEffect(() => {
    if (genres.names.length && JSON.stringify(tones) !== JSON.stringify(was)) save("genre.tones", tones);
  }, [tones, was, genres]);
  /** What a genre with a colour is called. One that made way for those inside it is only what's left of it. */
  const called = (name: string) => (!name ? "Other genres" : lib.kinds.split.has(name) ? `Other ${name}` : name);
  return { all, lib, tones, called };
}

/** The plays that fit, those that would have but came earlier, and the time looked at. */
export function useNarrowed(all: Told[], tones: Record<string, number>, span: Span, cuts: Cut[] = NO_CUTS) {
  return useMemo(() => {
    const now = new Date(), time = cuts.filter((c) => c.by === "time"), since = all[0]?.p.at ?? now.getTime() / 1000;
    // Tomorrow's midnight, so that today is whole.
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() / 1000;
    const a = time.length ? Math.max(...time.map((c) => c.from)) : from(span, now), b = time.length ? Math.min(...time.map((c) => c.to)) : end;
    const fits = all.filter(fitting(cuts.filter((c) => c.by !== "time"), tones, all));
    return { l: fits.filter((e) => e.p.at >= a && e.p.at < b), before: fits.filter((e) => e.p.at < a), a: a || since, b, since, now };
  }, [all, tones, span, cuts]);
}

/** The pictures of artists, where the library has them. */
export function useFaces() {
  const artists = use((s) => s.lists.artists?.items) ?? none;
  return useMemo(() => new Map(artists.map((a) => [plain(a.t), a.k])), [artists]);
}
