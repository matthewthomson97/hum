import { expect, test } from "vitest";
import { came, called, letter, month, signs, skips } from "./groups";
import { inOrder, sort } from "./logic";
import { dock, marks, moved } from "./skip";
import type { Item } from "./types";

const items = (...t: string[]) => t.map((t, i) => ({ i, t, s: "x" }) as Item);
const at = (s: string) => new Date(s).getTime() / 1000, now = at("2026-12-24T12:00");

test("letters, with one that's out of place left where it is", () => {
  const l = ["10cc", "Abba", "Air", "Zed", "Ash", "Beck", "Blur", "Zoo", "Zoom"], m = marks(l.length, (i) => letter(l[i]), 40);
  expect(m.map((x) => [x.short, x.from, x.n])).toEqual([["#", 0, 1], ["A", 1, 4], ["B", 5, 2], ["Z", 7, 2]]);
  expect(letter("Ærlig").key).toBe("a");
});

test("months name their year once, and turn into years when there are too many", () => {
  const l = Array.from({ length: 60 }, (_, i) => at(`${2026 - Math.floor(i / 12)}-${String(12 - (i % 12)).padStart(2, "0")}-15T12:00`)), sign = (i: number) => month(l[i], "", now);
  const m = marks(60, sign, 70, now);
  expect(m).toHaveLength(60);
  expect(m.filter((x) => x.rest && x.major).map((x) => x.rest)).toEqual(["2026", "2025", "2024", "2023", "2022"]);
  expect(marks(60, sign, 20, now).map((x) => x.short)).toEqual(["Earlier this month", "2026", "2025", "2024", "2023", "2022"]);
});

test("without an order it goes by number", () => {
  expect(marks(6475, undefined, 80).map((x) => x.short).slice(0, 3)).toEqual(["1", "500", "1,000"]);
  expect(marks(6475, undefined, 80).reduce((n, x) => n + x.n, 0)).toBe(6475);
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

test("it grows without leaving its place, and what's under the mouse stays there", () => {
  for (const n of [3, 27, 110]) for (const h of [420, 1050]) {
    const d = dock(n, h, 40);
    for (const m of [d.top, h / 2, h - d.top]) {
      expect(moved(d, m, m)).toBe(m);
      expect(moved(d, d.top, m)).toBeGreaterThan(0);
      expect(moved(d, h - d.top, m)).toBeLessThan(h);
    }
  }
});
