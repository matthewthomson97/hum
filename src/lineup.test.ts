import { expect, test } from "vitest";
import { evenly, lastWhole, lineup } from "./lineup";

test("whole rows of covers fill the page, at about the size they had", () => {
  for (const inner of [560, 1100, 1850, 2560, 2930])
    for (const room of [420, 640, 800, 1010, 1100, 1250])
      for (const want of [160, 215, 300]) {
        const l = lineup(inner, room, want, want, 54, 8)!;
        expect(l.rows * l.rh).toBeCloseTo(room);
        expect(l.cw + 54).toBeLessThanOrEqual(l.rh + 0.01);
        expect(l.cw * l.cols + 8 * (l.cols - 1)).toBeLessThanOrEqual(inner);
        expect(l.cw / want).toBeGreaterThan(0.73);
        expect(l.cw / want).toBeLessThanOrEqual(1.41);
      }
});
test("a window too low for a row is left as it is", () => expect(lineup(600, 120, 160, 150, 54, 8)).toBeNull());
test("songs share out what's left", () => {
  expect(evenly(1000, 56)).toBeCloseTo(1000 / 17);
  expect(evenly(120, 56)).toBe(56);
});
test("a page stops above what would be cut, also when that's inside something else", () => {
  expect(lastWhole([[0, 300], [320, 700], [340, 500]], 600)).toBe(320);
  expect(lastWhole([[0, 300], [320, 590]], 600)).toBe(600);
});
