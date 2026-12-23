// What Roon's Browse has that isn't one of the library's own lists: the streaming services Roon is
// signed in to, each with a page and a place in the menu, and lists hum doesn't know.
import type { IconName } from "./Icon";
import { isPlayAll } from "./logic";
import type { Place } from "./Side";
import type { Item, Page, Ref, Route } from "./types";

type PageRoute = Extract<Route, { at: "page" }>;
export type Roon = { /** With what's in each. */ services: { t: string; parts: Item[] }[]; /** Lists of the library that hum has no page for. */ more: PageRoute[]; composers: boolean };
export const NO_NAMES: string[] = [];
/** The one that also makes mixes, by the name Roon gives it. */
export const isTidal = (t: string) => /^tidal$/i.test(t);

const OWN = /^(library|playlists|genres|my live radio|live radio|internet radio|settings|search)$/i, LISTS = /^(artists|albums|tracks|search)$/i, COMPOSERS = /^composers$/i;
export const folder = (i: Item) => i.h === "list" && !i.prompt;
export const serviceRef = (t: string): Ref => ({ h: "browse", path: [{ t }] });
export const into = (r: Ref, i: Item): Ref => ({ ...r, path: [...r.path, { i: i.i, t: i.t, s: i.s }] });
export const pageOf = (at: Ref, i: Item): PageRoute => ({ at: "page", ref: into(at, i), title: i.t, sub: i.s, image: i.k });

/** Sorts what's at the top of Browse, and in its Library. */
export function sorted(root: Item[], library: Item[]): { services: string[]; more: PageRoute[]; composers: boolean } {
  return {
    services: root.filter((i) => folder(i) && !OWN.test(i.t)).map((i) => i.t),
    more: library.filter((i) => folder(i) && !LISTS.test(i.t) && !COMPOSERS.test(i.t)).map((i) => pageOf(serviceRef("Library"), i)),
    composers: library.some((i) => COMPOSERS.test(i.t)),
  };
}

const ICONS: [RegExp, IconName][] = [[/new|recent/i, "append"], [/playlist|mix/i, "list"], [/genre|mood/i, "tag"], [/artist/i, "person"], [/track|song/i, "note"], [/album|master/i, "disc"], [/favou?rite|library|collection/i, "shelf"]];
/** What a service unfolds to in the menu. */
export function linesOf(s: Roon["services"][number], mixes: boolean): Place[] {
  const parts = s.parts.map((i): Place => ({ id: `${i.i} ${i.t}`, title: i.t, icon: ICONS.find(([r]) => r.test(i.t))?.[1] ?? "cloud", route: pageOf(serviceRef(s.t), i) }));
  return mixes && isTidal(s.t) ? [{ id: "mixes", title: "Your mixes", icon: "grid", route: { at: "service", t: s.t, mixes: true } }, ...parts] : parts;
}

/** The service a page belongs to. */
export function serviceOf(r: Route): string | undefined {
  if (r.at === "service") return r.t;
  const top = r.at === "page" && r.ref.h === "browse" ? r.ref.path[0]?.t : undefined;
  return top && !OWN.test(top) ? top : undefined;
}
/** Where a page of a service is one step up from. */
export function above(r: PageRoute): Route {
  const path = r.ref.path.slice(0, -1), last = path[path.length - 1];
  return path.length < 2 ? { at: "service", t: last.t } : { at: "page", ref: { ...r.ref, path }, title: last.t, sub: last.s };
}
/** Whether a page is somewhere inside of another one. */
export function inService(r: Route, of: Route): boolean {
  if (r.at !== "page" || of.at !== "page" || r.ref.h !== "browse" || of.ref.h !== "browse") return false;
  return of.ref.path.length > 1 && of.ref.path.every((s, n) => s.t === r.ref.path[n]?.t);
}

/** What there is to show of a list. */
export const inside = (p: Page): Item[] => p.items.filter((i) => i.h && i.h !== "header" && !i.prompt && !isPlayAll(i));
