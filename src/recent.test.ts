import { expect, test } from "vitest";
import { lately, remember } from "./recent";
import type { Item, List, Play } from "./types";

const list = (names: [string, string?][], more = {}): List => ({ items: names.map(([t, s], i): Item => ({ i, t, s })), at: 0, total: names.length, ...more });
const play = (a: string, al: string): Play => ({ t: "x", a, al, z: "", at: 0 });

test("remembers what songs were started from, latest first and once each", () => {
  let r = remember({}, [{ h: "playlists", path: [{ i: 3, t: "Rain" }, { t: "A song" }] }, { h: "playlists", path: [{ i: 3, t: "Rain" }, { t: "Another" }] }]);
  r = remember(r, [{ h: "search", input: "sun", path: [{ t: "Playlists" }, { t: "Sun" }] }]);
  r = remember(r, [{ h: "internet_radio", path: [{ t: "FIP" }] }]);
  expect(r).toEqual({ playlists: [{ t: "Sun" }, { t: "Rain" }], radio: [{ t: "FIP" }] });
  expect(remember(r, [{ h: "playlists", path: [{ t: "Rain" }] }]).playlists).toEqual([{ t: "Rain" }, { t: "Sun" }]);
  expect(remember(r, [{ h: "albums", path: [{ t: "Low" }] }])).toBe(r);
});

test("the last played of each kind, and something else until there are any", () => {
  const history = [play("Bowie", "Low"), play("ABBA, Queen", "Hits"), play("Bowie", "Low")];
  const albums = list([["Hits", "ABBA"], ["Low", "Bowie"], ["Blue", "Joni"]]);
  expect(lately("albums", albums, history, {}).items.map((i) => i.t)).toEqual(["Low", "Hits"]);
  expect(lately("artists", list([["ABBA"], ["Bowie"]]), history, {}).items.map((i) => i.t)).toEqual(["Bowie", "ABBA"]);
  expect(lately("playlists", list([["Rain", "9 songs"], ["Sun"]]), [], { playlists: [{ t: "Gone" }, { t: "Rain", s: "8 songs" }] })).toEqual({ what: "Recently played", items: [{ i: 0, t: "Rain", s: "9 songs" }] });
  expect(lately("playlists", list([["Rain"], ["Sun"]], { added: [1, 2] }), [], {})).toMatchObject({ what: "Recently added", items: [{ t: "Sun" }, { t: "Rain" }] });
  expect(lately("genres", list([["Jazz"]]), [], {}).what).toBe("From your library");
});
