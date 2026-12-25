import { expect, test } from "vitest";
import { above, evened, goingOn, nearest, path, times, tints, whileDoing, type Look } from "./past";

const did = [{ what: "playing", from: 0, to: 100 }, { what: "making", from: 40, to: 60 }, { what: "someday", from: 0, to: null }, { what: "hidden", from: 90, to: null }];
test("the most telling thing gives the colour", () => {
  expect(tints(did, 10, 120)).toEqual([{ what: "playing", from: 10, to: 40 }, { what: "making", from: 40, to: 60 }, { what: "playing", from: 60, to: 100 }, { what: "hidden", from: 100, to: 120 }]);
});
test("what was going on, in words", () => {
  expect(goingOn(did, 45, 50)).toEqual(["making", "playing"]);
  expect(whileDoing(goingOn(did, 45, 50))).toBe(" while making a mood playlist and playing");
  expect(whileDoing([])).toBe("");
});
test("a round top", () => {
  expect([above(0.4, 2), above(3.1, 2), above(6, 2), above(100, 2), above(130, 2)]).toEqual([2, 5, 10, 100, 200]);
});
test("a line breaks where nothing was measured", () => {
  const l: Look[] = [[0, [1]], [5, [2]], [200, [3]], [205, [null]], [210, [4]]];
  expect(path(l, 0, (t) => t, (v) => v, 75)).toBe("M0.0 1.0h.01L5.0 2.0M200.0 3.0h.01M210.0 4.0h.01");
  expect(evened(l, 100)).toEqual([[5, [1.5]], [205, [3.5]]]);
  expect(nearest(l, 7, 20)?.[0]).toBe(5);
  expect(nearest(l, 100, 20)).toBe(null);
});

test("the times below a graph are round, and lie where they are", () => {
  const at = (h: number, m: number) => Date.UTC(2026, 11, 25, h, m) / 1000, said = (l: number[]) => l.map((t) => new Date(t * 1000).toISOString().slice(11, 16));
  expect(said(times(at(10, 53), at(11, 53), 594, 0))).toEqual(["11:00", "11:15", "11:30", "11:45"]);
  expect(said(times(at(10, 50), at(11, 50), 594, 0))).toEqual(["11:00", "11:15", "11:30"]);
  expect(said(times(at(10, 53), at(11, 3), 594, 0))).toEqual(["10:54", "10:56", "10:58", "11:00"]);
  expect(said(times(at(10, 53), at(11, 53), 300, 0))).toEqual(["11:00", "11:30"]);
  // A day, half an hour off the hour like Adelaide.
  expect(said(times(at(0, 0) - 86400, at(0, 0), 700, 9.5 * 3600))).toEqual(["02:30", "08:30", "14:30", "20:30"]);
});
