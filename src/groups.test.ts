import { expect, test } from "vitest";
import { blocks, called, day, letter, month, played, plays, rowOf, rowsIn, songAt } from "./groups";

const at = (s: string) => new Date(s).getTime() / 1000, now = at("2026-12-24T12:00");

test("a long list without groups is numbered, and no part is higher than the window", () => {
  const l = blocks(500, 4, 15, 20);
  expect(l[0]).toEqual({ from: 0, n: 56, rows: 14, row: 0, title: "1 to 56" });
  expect(l[1]).toMatchObject({ from: 56, rows: 19, row: 15, title: "57 to 132" });
  expect(l.every((b) => b.rows < 20)).toBe(true);
  expect(l.reduce((n, b) => n + b.n, 0)).toBe(500);
  expect(rowsIn(l)).toBe(l.reduce((n, b) => n + b.rows + 1, 0));
});

test("a short one needs no headings, and one column neither", () => {
  expect(blocks(14, 4, 15, 20)).toEqual([{ from: 0, n: 14, rows: 5, row: 0 }]);
  expect(blocks(900, 1, 15, 20)).toEqual([{ from: 0, n: 900, rows: 900, row: 0 }]);
  expect(rowsIn(blocks(0, 4, 15, 20))).toBe(0);
});

test("by date: this week, this month, then months, the thin ones together", () => {
  const days = [...Array(5).fill("2026-12-22"), ...Array(20).fill("2026-12-09"), ...Array(90).fill("2026-11-12"), "2026-10-02", "2026-09-02", "2026-08-05", ...Array(30).fill("2025-06-01"), ""];
  const l = blocks(days.length, 3, 40, 21, (i) => month(days[i] ? at(days[i] + "T12:00") : undefined, "Date not known", now), now);
  expect(l.map((b) => b.title)).toEqual(["Last 7 days", "Earlier this month", "November 2026", "November 2026, from the 12th", "August 2026 to October 2026".replace(" 2026 to", " to"), "June 2025", "Date not known"]);
});

test("by when it was played: the last week day by day, then as with other dates", () => {
  const days = ["2026-12-24T00:10", "2026-12-23T23:50", "2026-12-22T08:00", "2026-12-18T08:00", "2026-12-17T20:00", "2026-11-12T12:00", ""];
  expect(days.map((d) => played(d ? at(d) : undefined, now).text)).toEqual(["Today", "Yesterday", "Tuesday", "Friday", "Earlier this month", undefined, "Not played in hum yet"]);
  const l = blocks(100, 3, 40, 21, (i) => played(at(i < 4 ? days[0] : i < 60 ? days[2] : days[3]), now), now);
  expect(l.map((b) => b.title)).toEqual(["Today", "Tuesday", "Friday"]);
});

test("letters, days and plays", () => {
  expect(letter("Élan")).toMatchObject({ key: "e", text: "E" });
  expect(letter("(What’s) up").text).toBe("W");
  expect(letter("99 Problems").text).toBe("Numbers");
  expect(called(letter("Apple"), letter("Dog"))).toBe("A to D");
  expect(called(plays(8), plays(3))).toBe("3 to 8 plays");
  expect(day(at("2026-12-23T23:59"), now).text).toBe("Yesterday");
  expect(called(day(at("2026-01-02T08:00"), now), day(at("2025-12-30T08:00"), now), now)).toMatch(/2025.*2026/);
});

test("rows and songs find each other", () => {
  const l = blocks(500, 4, 15, 20);
  for (const i of [0, 13, 56, 74, 480]) expect(rowOf(l, songAt(l, rowOf(l, i)))).toBe(rowOf(l, i));
  expect(songAt(l, 15)).toBe(56);
});
