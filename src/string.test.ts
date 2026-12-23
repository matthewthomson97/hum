import { expect, test } from "vitest";
import { between, height, line, madeUp, near, type Wave } from "./string";

const calm: Wave = { width: 1400, at: 700, high: 20, shape: madeUp("a song"), stir: 0, t: 0, ripples: [], pull: { x: 0, y: 0 } };
const tallest = (w: Wave, from: number, to: number) => Math.max(...Array.from({ length: to - from }, (_, i) => Math.abs(height(w, from + i))));

test("a song always has the same shape, and another song has another", () => {
  const at = Array.from({ length: 50 }, (_, i) => i / 49), of = (s: string) => at.map(madeUp(s));
  expect(of("Last Tram")).toEqual(of("Last Tram"));
  expect(of("Last Tram")).not.toEqual(of("Fuse"));
  for (const v of of("Last Tram")) expect(v).toBeGreaterThan(0), expect(v).toBeLessThanOrEqual(1);
});

test("what's still to come is gentle, wherever the dot is", () => {
  for (const at of [100, 700, 1300]) expect(tallest({ ...calm, at }, at, 1400)).toBeLessThanOrEqual(20 * 0.24);
  expect(tallest(calm, 0, 600)).toBeGreaterThan(20 * 0.3);
});

test("the pieces meet, so the line has no steps in it", () => {
  const [from, to] = near(700, 1400), ends = (d: string) => d.match(/[ML]([^ML]+)/g)!.map((p) => p.slice(1).split(" ").map(Number));
  const a = ends(line(calm, 0, from, 46)).at(-1)!, b = ends(line(calm, from, 700, 46)), c = ends(line(calm, 700, to, 46)), d = ends(line(calm, to, 1400, 46))[0];
  expect(b[0]).toEqual(a);
  expect(c[0][1]).toBeCloseTo(b.at(-1)![1], 1);
  expect(d).toEqual(c.at(-1));
});

test("only a short piece is drawn again as the dot moves", () => {
  for (let at = 0; at <= 1400; at += 7) {
    const [from, to] = near(at, 1400);
    expect(from).toBeLessThanOrEqual(Math.max(0, at - 90)), expect(to).toBeGreaterThanOrEqual(at), expect(to - from).toBeLessThanOrEqual(360);
  }
});

test("it grows from one height to another without a jump", () => {
  expect([between(1, 2.5, 0), between(1, 2.5, 1), between(1, 2.5, 9)]).toEqual([1, 2.5, 2.5]);
  for (let p = 0; p < 1; p += 0.01) expect(between(1, 2.5, p + 0.01) - between(1, 2.5, p)).toBeLessThan(0.03);
});
