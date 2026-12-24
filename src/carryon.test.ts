import { expect, test } from "vitest";
import { carryOn, dayOf, onRepeat } from "./carryon";
import type { Item, Play } from "./types";

const DAY = 86400, albums: Item[] = ["Low", "Blue", "Hits", "Rain"].map((t, i) => ({ i, t, s: "X" })), lists: Item[] = [{ i: 0, t: "Late", s: "9 songs" }, { i: 1, t: "Early" }];
const play = (t: string, al: string, at: number, more: Partial<Play> = {}): Play => ({ t, a: "X", al, z: "z", at, ...more });
const names = (l: { item: Item }[]) => l.map((g) => g.item.t);

test("an album counts once two of its songs were heard in a row", () => {
  const h = [play("a", "Low", 1), play("b", "Low", 2), play("c", "Blue", 3), play("d", "Hits", 4), play("d", "Hits", 5), play("e", "Rain", 6)];
  // The other two were only passing by, and fill what's left.
  expect(names(carryOn(albums, h, [], [], 9))).toEqual(["Low", "Rain", "Hits", "Blue"]);
  expect(names(carryOn(albums, h, [], [], 1))).toEqual(["Low"]);
});

test("songs from two rooms aren't in a row", () => {
  const h = [play("a", "Low", 1), play("c", "Blue", 2, { z: "y" }), play("b", "Low", 3), play("d", "Blue", 4)];
  expect(names(carryOn(albums, h, [], [], 9))).toEqual(["Low", "Blue"]);
  expect(carryOn(albums, h, [], [], 9)[0].heard).toEqual(new Set(["a", "b"]));
});

test("starting an album over starts the count over, and a favourite from it doesn't", () => {
  const h = [play("a", "Low", 1), play("b", "Low", 2), play("c", "Low", 3)], heard = (...more: Play[]) => [...carryOn(albums, [...h, ...more], [], [], 9)[0].heard];
  expect(heard(play("b", "Low", DAY))).toEqual(["a", "b", "c"]);
  expect(heard(play("d", "Low", DAY))).toEqual(["a", "b", "c", "d"]);
  expect(heard(play("a", "Low", DAY), play("a", "Low", DAY + 1), play("b", "Low", DAY + 2))).toEqual(["a", "b"]);
  expect(heard(play("d", "Low", 40 * DAY), play("e", "Low", 40 * DAY + 1))).toEqual(["d", "e"]);
  // Playing it round and round.
  expect(heard(play("a", "Low", 4), play("b", "Low", 5))).toEqual(["a", "b"]);
});

test("playlists go by when they were played, and in between where that isn't known", () => {
  const h = [play("a", "Low", 1), play("b", "Low", 2), play("a", "Blue", 8), play("b", "Blue", 9)];
  expect(names(carryOn(albums, h, lists, [{ t: "Late", s: "8 songs", at: 5 }, { t: "Gone", at: 7 }], 9))).toEqual(["Blue", "Late", "Low"]);
  expect(names(carryOn(albums, h, lists, [{ t: "Early" }], 9))).toEqual(["Blue", "Early", "Low"]);
  expect(names(carryOn(albums, [], lists, [{ t: "Early" }, { t: "Late" }], 9))).toEqual(["Early", "Late"]);
});

test("on repeat is what was played more than once lately, without what was skipped", () => {
  const now = 100 * DAY, h = [play("old", "Low", 1), play("old", "Low", 2), play("x", "Low", 99 * DAY), play("x", "Low", 99 * DAY + 1), play("s", "Low", 99 * DAY, { s: 5, d: 200 }), play("s", "Low", 99 * DAY, { s: 5, d: 200 }), play("y", "Low", 99 * DAY), play("x", "Low", 99 * DAY + 2)];
  expect(onRepeat(h, now, 1).map((o) => [o.p.t, o.n])).toEqual([["x", 3]]);
  // With too little in a month it looks back further.
  expect(onRepeat(h, now, 5).map((o) => o.p.t)).toEqual(["x", "old"]);
  expect(onRepeat([], now)).toEqual([]);
});

test("says when in a word or two", () => {
  const now = new Date(2026, 11, 24, 9), at = (...d: [number, number, number, number]) => new Date(...d).getTime() / 1000;
  expect([at(2026, 11, 24, 1), at(2026, 11, 23, 23), at(2026, 11, 21, 12)].map((x) => dayOf(x, now))).toEqual(["Today", "Yesterday", new Date(2026, 11, 21).toLocaleDateString(undefined, { weekday: "long" })]);
  expect(dayOf(at(2025, 2, 3, 1), now)).toContain("2025");
  expect(dayOf(at(2026, 11, 17, 12), now)).toContain("17");
});
