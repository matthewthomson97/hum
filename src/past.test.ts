import { expect, test } from "vitest";
import { above, evened, goingOn, nearest, path, tints, whileDoing, type Look } from "./past";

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
