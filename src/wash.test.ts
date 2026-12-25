import { expect, test } from "vitest";
import { COARSE, painted, REACH, speckle, TILE, washed } from "./wash";

const fine = speckle();
/** A cover that goes from one colour to another, left to right. */
const cover = (a: number[], b: number[]) => Array.from({ length: COARSE * COARSE * 4 }, (_, i) => (i % 4 === 3 ? 255 : a[i % 4] + ((b[i % 4] - a[i % 4]) * (Math.floor(i / 4) % COARSE)) / COARSE));
const plain = { dim: 1, tint: "transparent", pools: [] };

test("the pattern is even, and has no clumps", () => {
  expect(new Set(fine).size).toBe(TILE * TILE);
  let sum = 0, clump = 0;
  for (let y = 0; y < TILE; y += 8) for (let x = 0; x < TILE; x += 8) {
    let s = 0;
    for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) s += fine[(y + a) * TILE + x + b];
    (sum += s / 64), (clump = Math.max(clump, Math.abs(s / 64 - 0.5)));
  }
  expect(sum / (TILE / 8) ** 2).toBeCloseTo(0.5, 2);
  // By chance alone it would be about 0.1.
  expect(clump).toBeLessThan(0.05);
});

test("in pieces it's the same picture", () => {
  const g = washed(cover([10, 40, 30], [60, 20, 90]), plain), whole = painted(g, 90, 60, 1, fine);
  expect([...painted(g, 90, 60, 1, fine, 0, 25), ...painted(g, 90, 60, 1, fine, 25, 35)]).toEqual([...whole]);
});

test("black stays black, and no shade is further off than the next one", () => {
  const black = painted(washed(cover([0, 0, 0], [0, 0, 0]), { ...plain, dim: 1.15 }), 300, 200, 1, fine);
  for (let i = 0; i < black.length; i += 4) expect(black[i] + black[i + 1] + black[i + 2]).toBe(0);
  const grey = painted(washed(cover([20.4, 20.4, 20.4], [20.4, 20.4, 20.4]), plain), 300, 200, 1, fine);
  let sum = 0;
  for (let i = 0; i < grey.length; i += 4) expect(grey[i] === 20 || grey[i] === 21).toBe(true), (sum += grey[i]);
  expect(sum / (grey.length / 4)).toBeCloseTo(20.4, 1);
});

test("a dark slope climbs evenly, without steps", () => {
  const w = 1200, h = 64, dots = painted(washed(cover([8, 30, 26], [14, 38, 34]), plain), w, h, 1, fine);
  const means: number[] = [];
  for (let x = 0; x < w; x += 40) {
    let s = 0;
    for (let y = 0; y < h; y++) for (let k = 0; k < 40; k++) s += dots[(y * w + x + k) * 4 + 1];
    means.push(s / h / 40);
  }
  for (let i = 1; i < means.length; i++) expect(means[i] - means[i - 1]).toBeGreaterThan(0.02), expect(means[i] - means[i - 1]).toBeLessThan(0.4);
});

test("the fine pattern lives on where the screen's own colours make one shade of two", () => {
  // As on a Samsung ultrawide on a Mac: what each dark shade of grey becomes there.
  const screen = [0, 4, 6, 7, 8, 9, 10, 11, 12, 13, 13, 14, 15, 15, 16, 17, 17, 18, 19, 20, 20, 21, 22, 22, 23, 24, 25, 26, 26, 27, 28, 29, 29, 30, 31, 32, 33, 33, 34, 35, 36, 37, 37, 38];
  const w = 1200, h = 64, g = washed(cover([8, 30, 26], [14, 38, 34]), plain);
  const flat = (reach: number) => {
    const px = painted(g, w, h, 1, fine, 0, h, reach);
    let none = 0;
    for (let y = 0; y < h; y += 8) for (let x = 0; x < w; x += 8) {
      const seen = new Set<number>();
      for (let i = 0; i < 64; i++) seen.add(screen[px[((y + (i >> 3)) * w + x + (i & 7)) * 4 + 1]]);
      if (seen.size === 1) none++;
    }
    return none / ((w * h) / 64);
  };
  expect(flat(REACH.asGiven)).toBeGreaterThan(0.1);
  expect(flat(REACH.turned)).toBe(0);
  const black = painted(washed(cover([0, 0, 0], [0, 0, 0]), plain), 200, 100, 1, fine, 0, 100, REACH.turned);
  expect(black.every((v, i) => v === (i % 4 === 3 ? 255 : 0))).toBe(true);
});
