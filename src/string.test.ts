import { expect, test } from "vitest";
import { DESIGNS, fresh, madeUp, turning } from "./designs";
import { between, height, line, near, type Wave } from "./string";

const calm: Wave = { width: 1400, at: 700, high: 20, shape: madeUp("a song", 0), stir: 0, t: 0, ripples: [], pull: { x: 0, y: 0 } };
const places = Array.from({ length: 1401 }, (_, i) => i);
const tallest = (w: Wave, from: number, to: number) => Math.max(...Array.from({ length: to - from }, (_, i) => Math.abs(height(w, from + i))));

test("a song always has the same shape, and another song has another", () => {
  const of = (s: string) => places.map((x) => madeUp(s)(x / 1400, x));
  expect(of("Last Tram")).toEqual(of("Last Tram"));
  expect(of("Last Tram")).not.toEqual(of("Fuse"));
});

test("every design is lively somewhere, fits the bar and has no steps", () => {
  DESIGNS.forEach((d, n) => {
    for (const song of ["Fuse", "Last Tram", "Paper Lanterns", "Undertow", "9"]) {
      const s = madeUp(song, n), y = places.map((x) => s(x / 1400, x));
      expect(Math.max(...y.map(Math.abs)), d.name).toBeGreaterThan(0.6);
      expect(Math.max(...y.map(Math.abs)), d.name).toBeLessThanOrEqual(1.05);
      for (let i = 1; i < y.length; i++) expect(Math.abs(y[i] - y[i - 1]), d.name).toBeLessThan(0.13);
    }
  });
});

test("songs are spread over all the designs, and two with the same one still differ", () => {
  const songs = Array.from({ length: 2000 }, (_, i) => `Song ${i}\u0001Artist ${i % 90}\u0001Album ${i % 170}`);
  const of = (s: string, n?: number) => places.filter((x) => x % 35 === 0).map((x) => madeUp(s, n)(x / 1400, x)).join();
  const used = DESIGNS.map((_, n) => songs.slice(0, 600).filter((s) => of(s) === of(s, n)).length);
  for (const n of used) expect(n).toBeGreaterThan(8), expect(n).toBeLessThan(60);
  expect(of("Fuse", 0)).not.toBe(of("Last Tram", 0));
});

test("a wave made from a number is smooth all the way, lively, and differs from the next", () => {
  for (let n = 0; n < 300; n++) {
    const s = fresh(n), y = places.map((x) => s(x / 1400, x)), top = Math.max(...y.map(Math.abs));
    expect(top).toBeGreaterThan(0.5), expect(top).toBeLessThanOrEqual(1.2);
    // No sharper than a plain sine wave of about 85 pixels.
    for (let i = 2; i < y.length; i++) expect(Math.abs(y[i] - 2 * y[i - 1] + y[i - 2])).toBeLessThan(0.0055);
    expect(y).toEqual(places.map((x) => fresh(n)(x / 1400, x)));
    expect(y).not.toEqual(places.map((x) => fresh(n + 1)(x / 1400, x)));
  }
});

test("one wave turns into the next without a jump", () => {
  const a = madeUp("Fuse", 3), b = madeUp("Last Tram", 1);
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
  }
});

test("it grows from one height to another without a jump", () => {
  expect([between(1, 2.5, 0), between(1, 2.5, 1), between(1, 2.5, 9)]).toEqual([1, 2.5, 2.5]);
  for (let p = 0; p < 1; p += 0.01) expect(between(1, 2.5, p + 0.01) - between(1, 2.5, p)).toBeLessThan(0.03);
});
