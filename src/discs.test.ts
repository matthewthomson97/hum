import { expect, test } from "vitest";
import { discs, lasting, released } from "./discs";

test("songs disc by disc", () => {
  expect(discs(["1", "12"])).toEqual([{ from: 0, n: 2 }]);
  expect(discs(["1-1", "1-2", "2-1"])).toEqual([{ disc: "1", from: 0, n: 2 }, { disc: "2", from: 2, n: 1 }]);
  expect(discs(["1-1", "1-2"])).toEqual([{ from: 0, n: 2 }]);
  expect(discs([undefined, undefined])).toEqual([{ from: 0, n: 2 }]);
  expect(discs([])).toEqual([]);
});
test("the day it came out, as far as it's known", () => {
  expect([20250124, 20250100, 19730000, 0, undefined].map((d) => released(d, "en-GB"))).toEqual(["24 January 2025", "January 2025", "1973", undefined, undefined]);
});
test("how long it takes", () => {
  expect([2580, 4463, 3600, 60, 20, 7260, 0].map(lasting)).toEqual(["43 minutes", "1 hour 14 minutes", "1 hour", "1 minute", "1 minute", "2 hours 1 minute", undefined]);
});
