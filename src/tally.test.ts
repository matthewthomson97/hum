import { expect, test } from "vitest";
import { always, byMonth, calendar, fitting, from, hoursText, kindsOf, minutesOf, moments, over, shares, sittings, soundOf, streaks, sums, tell, tonesFor, within, type Cut, type Genres } from "./tally";
import type { Item, Play } from "./types";

const albums: Item[] = [["Greatest Hits", "Queen"], ["Greatest Hits", "ABBA"], ["Low", "Bowie"], ["Heroes", "Bowie"]].map(([t, s], i) => ({ i, t, s }));
const now = new Date(2026, 11, 23, 15), at = (days: number, hour = 9, min = 0) => new Date(2026, 11, 23 - days, hour, min).getTime() / 1000;
const p = (t: string, a: string, al: string, days = 0, s?: number, hour = 9, more: Partial<Play> = {}): Play => ({ t, a, al, z: "Study", at: at(days, hour), s, ...more });
// Rock holds nearly everything, so it gives way to what's inside.
const of = new Map([[0, ["Rock", "Glam"]], [1, ["Pop"]], [2, ["Rock", "Art Rock", "Pop"]], [3, ["Rock"]]]);
const genres: Genres = { of, n: new Map([["Rock", 3], ["Pop", 2], ["Glam", 1], ["Art Rock", 1]]), up: new Map([["Glam", "Rock"], ["Art Rock", "Rock"]]), names: ["Rock", "Pop", "Glam", "Art Rock"] };
const lib = { albums, known: new Set(["bowie", "queen", "abba"]), genres, kinds: kindsOf(genres) }, tones = { "Art Rock": 0, Pop: 1, Rock: 2 };
const h = [p("old", "Bowie", "Low", 200, 100), p("a", "Bowie", "Low", 8, 200), p("b", "Bowie", "Heroes", 2, 300), p("b", "Bowie", "Heroes", 0, 60, 14), p("c", "Queen", "Greatest Hits", 0)].sort((a, b) => a.at - b.at);
const all = tell(h, lib), since = (days: number) => [all.filter((e) => e.p.at >= at(days, 0)), all.filter((e) => e.p.at < at(days, 0))] as const;

test("the sums of a month", () => {
  expect(from("month", now)).toBe(at(29, 0));
  const s = sums(...since(29));
  expect([s.songs, s.seconds, s.untimed, s.albums.length, s.first.length]).toEqual([4, 560, 1, 3, 2]);
  expect(s.artists.map((a) => [a.t, a.n])).toEqual([["Bowie", 3], ["Queen", 1]]);
  expect(s.tunes[0]).toMatchObject({ t: "b", n: 2, sec: 360 });
  expect(s.hours[9]).toBe(3);
  expect(sums([], []).songs).toBe(0);
  expect([minutesOf(1500), minutesOf(40000)]).toEqual([25, 667]);
  expect([hoursText(1500), hoursText(5400), hoursText(40000)]).toEqual(["25 min", "1 hr 30 min", "11 hr"]);
});

test("narrowing down, one thing after another", () => {
  const n = (...cuts: Cut[]) => all.filter(fitting(cuts, tones, all)).length;
  expect(n({ by: "artist", name: "bowie" })).toBe(4);
  expect(n({ by: "artist", name: "Bowie" }, { by: "hours", name: "", from: 14, to: 15 })).toBe(1);
  expect(n({ by: "album", name: "Low", a: "Bowie" })).toBe(2);
  expect(n({ by: "song", name: "b", a: "Bowie" })).toBe(2);
  expect(n({ by: "time", name: "", from: at(0, 0), to: at(-1, 0) })).toBe(2);
  expect(n({ by: "genre", name: "Rock" })).toBe(5);
  expect(n({ by: "kind", name: "Rock" })).toBe(2);
  // Glam has no colour, so it's one of the others.
  expect(n({ by: "kind", name: "" })).toBe(1);
  expect(n({ by: "room", name: "Kitchen" })).toBe(0);
});

test("genres: the largest gives way, and a song in two counts half", () => {
  expect(lib.kinds.names).toEqual(["Rock", "Pop", "Glam", "Art Rock"]);
  expect([lib.kinds.of(of.get(0)!), lib.kinds.of(of.get(2)!), lib.kinds.of(of.get(3)!)]).toEqual([["Glam"], ["Art Rock", "Pop"], ["Rock"]]);
  const s = shares([...all, ...tell([p("x", "Nobody", "Elsewhere")], lib)], tones);
  expect([s.of, s.none]).toEqual([5, 1]);
  expect(Object.fromEntries(s.list.map((x) => [x.name, x.n]))).toEqual({ "Art Rock": 1, Pop: 1, Rock: 2, "": 1 });
  expect(s.list.at(-1)!.name).toBe("");
  expect(s.list.reduce((a, x) => a + x.part, 0)).toBeCloseTo(1);
  expect(within(all, genres, "Rock", tones).map((x) => [x.name, x.n])).toEqual([["Art Rock", 2], ["Glam", 1]]);
});

test("a genre keeps its colour", () => {
  const names = "abcdefghij".split(""), plays = new Map([["a", 5], ["b", 3], ["j", 1]]), n = new Map(names.map((x, i) => [x, 10 - i]));
  const one = tonesFor({}, names, plays, n);
  expect([one.a, one.b, Object.keys(one).length]).toEqual([0, 1, 8]);
  // b overtakes a, and i, which had no colour, takes that of one that's never played.
  const two = tonesFor(one, names, new Map([["b", 90], ["a", 5], ["j", 4], ["i", 20]]), n);
  expect([two.a, two.b, two.j]).toEqual([one.a, one.b, one.j]);
  expect("i" in two).toBe(true);
  expect(new Set(Object.values(two)).size).toBe(Object.keys(two).length);
});

test("days, weeks and months", () => {
  const c = calendar(all, at(29, 0), at(-1, 0), at(200));
  expect(c.length % 7).toBe(0);
  expect(new Date(c[0].from * 1000).getDay()).toBe(1);
  expect(c.reduce((a, x) => a + x.n, 0)).toBe(4);
  expect(c.filter((x) => !x.out).length).toBe(30);
  expect(calendar(all, at(29, 0), at(-1, 0), at(8)).filter((x) => !x.out).length).toBe(9);
  expect(over(all, at(6, 0), at(-1, 0)).bars.map((b) => b.v)).toEqual([0, 0, 0, 0, 1, 0, 2]);
  const y = over(all, from("year", now), at(-1, 0));
  expect([y.by, y.bars.reduce((a, b) => a + b.v, 0)]).toEqual(["month", 5]);
  expect(byMonth(all, tones).map((m) => [m.n, m.artist.t])).toEqual([[1, "Bowie"], [4, "Bowie"]]);
});

test("sittings, days in a row and songs that came back", () => {
  const run = [0, 5, 10, 50].map((m) => ({ ...p("s", "ABBA", "Greatest Hits", 1, 280), at: at(1, 20, m) }));
  expect(sittings(tell(run, lib)).map((x) => [x.n, x.sec])).toEqual([[3, 840], [1, 280]]);
  const s = streaks(tell([p("a", "", "", 5), p("a", "", "", 2), p("a", "", "", 1)], lib), now);
  expect([s.best.n, s.now?.n]).toEqual([2, 2]);
  expect(streaks(tell([p("a", "", "", 5), p("a", "", "", 4)], lib), now).now).toBeUndefined();
  const m = moments(...since(29), now).map((x) => x.id);
  expect(m).toContain("again");
  expect(m).toContain("busy");
  expect(m).not.toContain("late");
});

test("songs always heard to the end, and what they came in", () => {
  const l = [p("a", "X", "", 3, 200, 9, { d: 200 }), p("a", "X", "", 2, 199, 9, { d: 200 }), p("b", "X", "", 2, 200, 9, { d: 200 }), p("b", "X", "", 1, 80, 9, { d: 200 }), p("b", "X", "", 0, 200, 9, { d: 200 })];
  expect(always(tell(l, lib)).map((t) => t.t)).toEqual(["a"]);
  expect(["FLAC 96kHz 24bit 2ch", "FLAC 44.1kHz 16bit 2ch", "MP3 320kbps 44.1kHz", undefined].map(soundOf)).toEqual(["Hi-Res", "CD quality", "Compressed", ""]);
});
