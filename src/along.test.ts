import { expect, test } from "vitest";
import { drawn, isStyle, STYLES } from "./along";
import { fresh, pieces } from "./shape";
import { near, type Wave } from "./string";

const w: Wave = { width: 1400, at: 700, high: 20, shape: fresh(3), tall: pieces(3), len: 200, stir: 0, t: 0, ripples: [], pull: { x: 0, y: 0 } };
const starts = (d: string) => d.match(/M[-\d.]+/g)?.map((m) => +m.slice(1)) ?? [];

test("a look made of pieces has each of them once, wherever the dot is", () => {
  for (const style of ["bars", "beads", "dial"] as const) {
    const all = starts(drawn(style, w, 0, 1400, 46, false)).length;
    for (let at = 0; at <= 1400; at += 13.7) {
      const [from, to] = near(at, 1400), x = { ...w, at };
      const parts = [[0, from, true], [from, at, true], [at, to, false], [to, 1400, false]] as const;
      expect(parts.reduce((n, [a, b, done]) => n + (b > a ? starts(drawn(style, x, a, b, 46, done)).length : 0), 0), `${style} at ${at}`).toBe(all);
    }
  }
});

test("what lies outside the piece around the dot stays as it was drawn", () => {
  for (const [style] of STYLES) {
    const [from, to] = near(610, 1400);
    for (const at of [610, 650, 710]) {
      expect(near(at, 1400)[1]).toBe(to);
      expect(drawn(style, { ...w, at }, to, 1400, 46, false), style).toBe(drawn(style, { ...w, at: 610 }, to, 1400, 46, false));
      if (near(at, 1400)[0] === from) expect(drawn(style, { ...w, at }, 0, from, 46, true), style).toBe(drawn(style, { ...w, at: 610 }, 0, from, 46, true));
    }
  }
});

test("a look this hum doesn't know is told apart", () => {
  expect(isStyle("coil")).toBe(true), expect(isStyle("lasso")).toBe(false);
});
