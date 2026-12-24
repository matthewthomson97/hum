import { expect, test } from "vitest";
import { BARS, heights, loudness, nearer } from "./beat";

const LONG = 240, song = Array.from({ length: 1000 }, (_, i) => (i > 960 ? 0 : i < 300 ? 90 + (i % 5) * 4 : 210 + (i % 5) * 9));
const mean = (from: number, to: number, l?: (at: number) => number) => {
  let sum = 0, n = 0;
  for (let s = from; s < to; s += 1 / 30) for (const v of heights(s, LONG, l)) (sum += v), n++;
  return sum / n;
};

test("the bars are higher where the song is louder, and lie down in silence", () => {
  const l = loudness(song), quiet = mean(5, 65, l), loud = mean(80, 220, l);
  expect(loud).toBeGreaterThan(quiet * 1.6);
  expect(quiet).toBeGreaterThan(0.08);
  expect(mean(234, 239, l)).toBe(0);
  expect(mean(0, 30, loudness([0, 0, 0]))).toBe(0);
});

test("they don't move as one, with or without Roon's levels, and stay between their ends", () => {
  for (const l of [loudness(song), undefined]) {
    let apart = 0, n = 0;
    for (let s = 80; s < 200; s += 0.1) {
      const h = heights(s, LONG, l);
      expect(h.length).toBe(BARS);
      expect(h.every((v) => v >= 0 && v <= 1)).toBe(true);
      (apart += Math.max(...h) - Math.min(...h)), n++;
    }
    expect(apart / n).toBeGreaterThan(0.25);
  }
});

test("they get there in small steps", () => {
  expect(nearer(0, 1, 33)).toBeLessThan(0.6);
  expect(1 - nearer(1, 0, 33)).toBeLessThan(0.3);
});
