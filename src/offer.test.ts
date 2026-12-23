import { expect, test } from "vitest";
import { above, inService, linesOf, serviceOf, sorted } from "./offer";
import type { Item, Route } from "./types";

const list = (...names: string[]): Item[] => names.map((t, i) => ({ i, t, h: "list" }));
const page = (...names: string[]): Extract<Route, { at: "page" }> => ({ at: "page", ref: { h: "browse", path: names.map((t) => ({ t })) }, title: names[names.length - 1] });

test("only what hum has no page for is left of Browse", () => {
  const r = sorted(list("Library", "Playlists", "My Live Radio", "Genres", "TIDAL", "Settings"), [{ i: 0, t: "Search", h: "list", prompt: "Search" }, ...list("Artists", "Albums", "Tracks", "Composers", "Tags")]);
  expect(r).toMatchObject({ services: ["TIDAL"], composers: true, more: [{ at: "page", title: "Tags", ref: { h: "browse", path: [{ t: "Library" }, { t: "Tags" }] } }] });
  expect(sorted(list("Library", "Playlists"), [])).toEqual({ services: [], composers: false, more: [] });
});

test("the mixes come first, and only under TIDAL once it's connected", () => {
  const names = (t: string, on: boolean) => linesOf({ t, parts: list("What's New") }, on).map((l) => l.title);
  expect(names("TIDAL", true)).toEqual(["Your mixes", "What's New"]);
  expect(names("TIDAL", false)).toEqual(["What's New"]);
  expect(names("Qobuz", true)).toEqual(["What's New"]);
});

test("a page knows its service, and the way up", () => {
  expect(serviceOf(page("TIDAL", "Genres", "Jazz"))).toBe("TIDAL");
  expect(serviceOf(page("Library", "Tags"))).toBeUndefined();
  expect(inService(page("TIDAL", "Genres", "Jazz"), page("TIDAL", "Genres"))).toBe(true);
  expect(inService(page("TIDAL", "New"), page("TIDAL", "Genres"))).toBe(false);
  expect(above(page("TIDAL", "Genres"))).toEqual({ at: "service", t: "TIDAL" });
  expect(above(page("TIDAL", "Genres", "Jazz"))).toMatchObject({ title: "Genres", ref: { path: [{ t: "TIDAL" }, { t: "Genres" }] } });
});
