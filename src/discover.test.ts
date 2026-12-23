import { expect, test } from "vitest";
import { hoursText, ideas, onlyOnes, playedAlbums, seeds, since, stats, today } from "./discover";
import type { Item, Play } from "./types";

const albums: Item[] = [["Greatest Hits", "Queen"], ["Greatest Hits", "ABBA"], ["Low", "Bowie"], ["Heroes", "Bowie"]].map(([t, s], i) => ({ i, t, s }));
const now = new Date(2026, 11, 23, 15);
const p = (t: string, a: string, al: string, days = 0, s?: number, hour = 9): Play => ({ t, a, al, z: "Study", at: new Date(2026, 11, 23 - days, hour).getTime() / 1000, s });

test("an album counts as played only when it's that one", () => {
  expect([...playedAlbums(albums, [p("x", "ABBA", "Greatest hits"), p("y", "Someone", "Low"), p("z", "Nobody", "Greatest Hits")])]).toEqual([1, 2]);
});

test("artists with one album", () => {
  expect(onlyOnes(albums).map((a) => a.s)).toEqual(["Queen", "ABBA"]);
});

test("who to ask about: most played first, filled up from the library", () => {
  const artists = ["Bowie", "Queen", "ABBA", "Various Artists"].map((t, i) => ({ i, t }));
  const s = seeds([p("x", "ABBA", ""), p("x", "ABBA, Unknown", ""), p("x", "bowie", "")], artists, 4, 1);
  expect(s).toEqual(["ABBA", "Bowie", "Queen"]);
});

test("ideas leave out your own artists and the hidden ones, and add up", () => {
  const near = new Map([["A", [{ name: "X", score: 1 }, { name: "Queen", score: 0.9 }, { name: "Y", score: 0.6 }]], ["B", [{ name: "Z", score: 1 }, { name: "y", score: 0.6 }]]]);
  const l = ideas(near, [{ i: 0, t: "Queen" }], ["z"]);
  expect(l.map((x) => x.name)).toEqual(["Y", "X"]);
  expect(l[0].because).toEqual(["A", "B"]);
});

test("dates in words", () => {
  expect(["2026-12-23", "2026-12-22", "2026-12-19", "2026-12-02"].map((d) => since(d, now))).toEqual(["Out today", "Out yesterday", "Out 4 days ago", "Out 3 weeks ago"]);
  expect(today(new Date(2026, 0, 1, 23))).toBe(today(new Date(2026, 0, 1, 1)));
  expect(today(new Date(2026, 0, 2))).not.toBe(today(new Date(2026, 0, 1)));
});

test("stats", () => {
  const h = [p("old", "Bowie", "Low", 200, 100), p("a", "Bowie", "Low", 8, 200), p("b", "Bowie", "Heroes", 2, 300), p("b", "Bowie", "Heroes", 0, 60, 14), p("c", "Queen", "Greatest Hits", 0)];
  const s = stats(h, albums, "month", now);
  expect([s.songs, s.seconds, s.untimed, s.albums, s.first]).toEqual([4, 560, 1, 3, 2]);
  expect(s.artists.map((a) => [a.t, a.n])).toEqual([["Bowie", 3], ["Queen", 1]]);
  expect(s.tunes[0]).toMatchObject({ t: "b", n: 2 });
  expect(s.hours[9].v).toBe(3);
  expect(s.over.bars.length).toBe(30);
  expect(s.over.bars.reduce((a, b) => a + b.v, 0)).toBe(4);
  const w = stats(h, albums, "week", now);
  expect([w.songs, w.over.bars.at(-1)!.v]).toEqual([3, 2]);
  const y = stats(h, albums, "year", now);
  expect([y.over.bars.length, y.over.bars.reduce((a, b) => a + b.v, 0)]).toEqual([12, 5]);
  expect(stats(h, albums, "all", now).songs).toBe(5);
  expect(stats([], albums, "all", now).songs).toBe(0);
  expect([hoursText(1500), hoursText(5400), hoursText(40000)]).toEqual(["25 min", "1 hr 30 min", "11 hr"]);
});
