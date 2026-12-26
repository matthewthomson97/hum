import { expect, test, vi } from "vitest";
import { fresh, seedFor, swells, turning } from "./shape";
import { between, height, line, near, type Wave } from "./string";

const calm: Wave = { width: 1400, at: 700, high: 20, shape: fresh(3), tall: () => 1, stir: 0, t: 0, ripples: [], pull: { x: 0, y: 0 } };
const places = Array.from({ length: 1401 }, (_, i) => i);
const tallest = (w: Wave, from: number, to: number) => Math.max(...Array.from({ length: to - from }, (_, i) => Math.abs(height(w, from + i))));

test("a wave made from a number is smooth all the way, lively, and differs from the next", () => {
  for (let n = 0; n < 300; n++) {
    const s = fresh(n), y = places.map((x) => s(x / 1400, x)), top = Math.max(...y.map(Math.abs));
    expect(top).toBeGreaterThan(0.5), expect(top).toBeLessThanOrEqual(1.2);
    // No sharper than a plain sine wave of about 85 pixels.
    expect(Math.max(...y.slice(2).map((v, i) => Math.abs(v - 2 * y[i + 1] + y[i])))).toBeLessThan(0.0055);
    const again = fresh(n), other = fresh(n + 1);
    expect(y).toEqual(places.map((x) => again(x / 1400, x)));
    expect(y).not.toEqual(places.map((x) => other(x / 1400, x)));
  }
});

test("a song's loud and quiet parts are clearly apart, and it's still smooth", () => {
  // Loud nearly all the way as most songs are, uneven from beat to beat, with a quiet part and silence at the end.
  const beat = (i: number) => (i * 7919) % 60, loud = Array.from({ length: 500 }, (_, i) => (i > 480 ? 0 : (i > 200 && i < 260 ? 90 : 195) + beat(i)));
  const tall = swells(loud);
  expect(tall(0.7)).toBeGreaterThan(0.6), expect(tall(0.46)).toBeLessThan(0.3), expect(tall(1)).toBeLessThan(0.1);
  for (const width of [900, 1400, 3440]) {
    const s = fresh(5, loud), y = Array.from({ length: width + 1 }, (_, x) => s(x / width, x));
    for (let i = 2; i < y.length; i++) expect(Math.abs(y[i] - 2 * y[i - 1] + y[i - 2])).toBeLessThan(0.0065);
  }
  // As loud throughout stays tall throughout, and nothing but silence counts as not known.
  const even = swells(Array.from({ length: 500 }, (_, i) => 225 + beat(i) / 2));
  for (let at = 0; at <= 1; at += 0.01) expect(even(at)).toBeGreaterThan(0.5);
  expect(fresh(5, Array(500).fill(0))(0.3, 400)).toBe(fresh(5)(0.3, 400));
});

test("a room keeps its wave until its next song, whatever other rooms do", () => {
  const kept = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) });
  const a = seedFor("desk", "Fuse");
  seedFor("kitchen", "Last Tram");
  expect(seedFor("desk", "Fuse")).toBe(a);
  expect(seedFor("desk", "Last Tram")).not.toBe(a);
  expect(seedFor("desk", "Fuse")).not.toBe(a);
  kept.set("waves", "broken");
  expect(seedFor("desk", "Fuse")).toBeGreaterThanOrEqual(0);
  vi.unstubAllGlobals();
});

test("one wave turns into the next without a jump", () => {
  const a = fresh(3), b = fresh(1);
  for (const x of places.filter((x) => x % 20 === 0)) {
    const y = (part: number) => turning(a, b, part)(x / 1400, x);
    expect(y(0)).toBe(a(x / 1400, x)), expect(y(1)).toBe(b(x / 1400, x));
    // A sixtieth of a second at a time, and at most a couple of pixels at the usual height.
    for (let p = 0; p < 1; p += 1 / 66) expect(Math.abs(y(p + 1 / 66) - y(p))).toBeLessThan(0.09);
  }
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
    expect(from).toBeLessThanOrEqual(Math.max(0, at - 130)), expect(to).toBeGreaterThanOrEqual(at), expect(to - from).toBeLessThanOrEqual(380);
    expect(near(at, 1400, 44)[1]).toBeGreaterThanOrEqual(Math.min(1400, at + 44));
  }
});

test("it grows from one height to another without a jump", () => {
  expect([between(1, 2.5, 0), between(1, 2.5, 1), between(1, 2.5, 9)]).toEqual([1, 2.5, 2.5]);
  for (let p = 0; p < 1; p += 0.01) expect(between(1, 2.5, p + 0.01) - between(1, 2.5, p)).toBeLessThan(0.03);
});
