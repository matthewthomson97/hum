import { expect, test } from "vitest";
import { above, bars, done, goingOn, lasting, nearest, times, topped, whileDoing, type Look } from "./past";

const did = [{ what: "playing", from: 0, to: 100 }, { what: "making", from: 40, to: 60 }, { what: "someday", from: 0, to: null }, { what: "hidden", from: 90, to: null }];
test("what was going on, in words", () => {
  expect(goingOn(did, 45, 50)).toEqual(["making", "playing"]);
  expect(whileDoing(goingOn(did, 45, 50))).toBe(" while making a mood playlist and playing");
  expect(whileDoing([])).toBe("");
});
test("a round top", () => {
  expect([above(0.4, 2), above(3.1, 2), above(6, 2), above(100, 2), above(130, 2)]).toEqual([2, 5, 10, 100, 200]);
});
const looks: Look[] = [[5, [1, null, null, null, 0]], [50, [2, null, null, null, 6]], [58, [3]], [130, [1]], [400, [null]]];
test("a bar has the most there was, app and model together, and what hum did just then", () => {
  const l = bars(looks, did, 0, 0, 60, 7);
  expect(l.map((b) => b.all)).toEqual([8, 3, 1, null, null, null, null]);
  expect(l[0]).toEqual({ from: 0, to: 60, all: 8, app: 2, model: 6, what: "making" });
  expect(l[2].what).toBe("playing");
  expect(topped(l, did, [50, 9]).map((b) => b.all)).toEqual([9, 3, 1, null, null, null, null]);
  expect(topped(l, did, [50, 7])[0]).toBe(l[0]);
  // Short bars between two looks half a minute apart have what's nearest, those further away nothing.
  expect(bars([[10, [1]], [40, [2]]], [], 0, 0, 15, 7).map((b) => b.all)).toEqual([1, 1, 2, 2, 2, 2, null]);
});
test("what hum did, for how long, and the most it took", () => {
  const l = done([...did, { what: "playing", from: 110, to: 130 }], looks, 0, bars(looks, did, 0, 0, 60, 7), 10, 120);
  expect(l.map((d) => [d.what, d.long, d.times, d.to, d.most])).toEqual([["making", 20, 1, 60, 8], ["playing", 100, 2, 130, 1], ["hidden", 30, 1, null, 1]]);
  expect([lasting(20), lasting(60), lasting(540), lasting(7200), lasting(7860)]).toEqual(["Under a minute", "1 minute", "9 minutes", "2 hours", "2 hours 11 minutes"]);
});
test("the look nearest to a moment", () => {
  const l: Look[] = [[0, [1]], [5, [2]], [200, [3]]];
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
