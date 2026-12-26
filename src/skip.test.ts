import { expect, test } from "vitest";
import { came, called, letter, month, played, signs, skips } from "./groups";
import { inOrder, sort } from "./logic";
import { dock, ease, heights, hit, moved, parts, topFor } from "./skip";
import type { Item } from "./types";

const items = (...t: string[]) => t.map((t, i) => ({ i, t, s: "x" }) as Item);
const at = (s: string) => new Date(s).getTime() / 1000, now = at("2026-12-24T12:00");

test("letters, with one that's out of place left where it is", () => {
  const l = ["10cc", "Abba", "Air", "Zed", "Ash", "Beck", "Blur", "Zoo", "Zoom"], m = parts(l.length, (i) => letter(l[i]), 40);
  expect(m.map((x) => [x.short, x.from, x.n])).toEqual([["#", 0, 1], ["A", 1, 4], ["B", 5, 2], ["Z", 7, 2]]);
  expect(letter("Ærlig").key).toBe("a");
});

test("the days of the last week stay by themselves", () => {
  const days = ["2026-12-24T09:00", "2026-12-23T09:00", "2026-12-22T09:00", ""], m = parts(4, (i) => played(days[i] ? at(days[i]) : undefined, now), 40, now);
  expect(m.map((x) => x.short)).toEqual(["Today", "Yesterday", "Tuesday", "Not played"]);
});

test("months go under their year, and years under their decade, once there are many", () => {
  const l = Array.from({ length: 60 }, (_, i) => at(`${2026 - Math.floor(i / 12)}-${String(12 - (i % 12)).padStart(2, "0")}-15T12:00`)), m = parts(60, (i) => month(l[i], "", now), 70, now);
  expect(m.map((x) => [x.short, x.inside?.length ?? 0])).toEqual([["Earlier this month", 0], ["2026", 11], ["2025", 12], ["2024", 12], ["2023", 12], ["2022", 12]]);
  expect(m[2].inside![0]).toMatchObject({ from: 12, more: "2025" });
  const y = parts(50, (i) => came(i < 48 ? (1965 + i) * 10000 + 101 : 0), 70);
  expect(y.map((x) => x.short)).toEqual(["1960s", "1970s", "1980s", "1990s", "2000s", "2010s", "No date"]);
  expect(y[1]).toMatchObject({ from: 5, n: 10 });
  expect(parts(8, (i) => came((2010 + i) * 10000), 70).map((x) => x.short)).toHaveLength(8);
});

test("without an order it goes by number", () => {
  expect(parts(6475, undefined, 80).map((x) => x.short).slice(0, 3)).toEqual(["1", "500", "1,000"]);
  expect(parts(6475, undefined, 80).reduce((n, x) => n + x.n, 0)).toBe(6475);
});

test("Roon's order counts as by title or artist when it is", () => {
  expect(inOrder(items("The Air", "Beck", "Cocteau"))).toBe("title");
  expect(inOrder([{ i: 0, t: "Z", s: "Abba" }, { i: 1, t: "B", s: "Beck" }] as Item[])).toBe("artist");
  expect(skips(items("c", "a", "b").map((i, n) => ({ ...i, s: "zay"[n] })), "roon", { kind: "tracks" })).toBeUndefined();
});

test("by release date: oldest first, unknown last either way", () => {
  const l = items("a", "b", "c"), released = [20010101, 0, 19940523];
  expect(sort(l, "released", false, { kind: "albums", released }).map((i) => i.t)).toEqual(["c", "a", "b"]);
  expect(sort(l, "released", true, { kind: "albums", released }).map((i) => i.t)).toEqual(["a", "c", "b"]);
  expect(called(came(19940523), came(20010101))).toBe("1994 to 2001");
  expect(signs(l, "released", { kind: "albums", released })!(1).text).toBe("Release date not known");
});

test("it fits, also grown and with a part open, and what's under the mouse stays there", () => {
  for (const inside of [[1, 1, 1], Array(27).fill(1), [5, 10, 10, 10, 10, 7, 1]]) for (const h of [230, 420, 1050]) {
    const d = dock(inside, h, 40), shut = heights(d, inside, inside.map(() => 0)), top = topFor(d, shut);
    for (const m of [top + 3, h / 2, h - top - 3]) {
      expect(moved(d, m, m)).toBe(m);
      const at = hit(shut, top, m), wide = heights(d, inside, inside.map((n, g) => +(g === at.g && n > 1))), then = topFor(d, wide, { ...at, y: m });
      expect(hit(wide, then, m).g).toBe(at.g);
      expect(moved(d, then, m)).toBeGreaterThan(0);
      expect(moved(d, then + wide.reduce((a, b) => a + b), m)).toBeLessThan(h);
    }
  }
  expect(ease(ease(0, 1, 8, 50), 1, 8, 50)).toBeCloseTo(ease(0, 1, 16, 50));
});
