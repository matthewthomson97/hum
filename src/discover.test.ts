import { expect, test } from "vitest";
import { hoursText, ideas, onlyOnes, playedAlbums, seeds, since, stats, suited, taste, today } from "./discover";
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

const secs = now.getTime() / 1000;
const artist = (...l: string[]): Item[] => l.map((t, i) => ({ i, t }));

test("taste: recent, whole and repeated plays count for more, and names stay whole", () => {
  const h = [p("x", "ABBA", ""), p("y", "ABBA", ""), p("x", "Queen", ""), p("x", "Bowie", "", 300), p("x", "Low, Earth, Wind & Fire", "", 0, 40), p("x", "Earth, Wind & Fire", "")];
  const t = taste(h, [], artist("Earth, Wind & Fire"), secs), w = (n: string) => t.get(n)?.w ?? 0;
  expect(w("abba")).toBe(1);
  expect(w("queen")).toBeGreaterThan(w("bowie"));
  expect(w("queen")).toBeGreaterThan(w("low"));
  expect(t.get("earth, wind & fire")?.name).toBe("Earth, Wind & Fire");
});

test("a playlist counts as much as the listening, or stands alone", () => {
  const list = [{ i: 0, t: "Play Playlist" }, { i: 1, t: "a", s: "Can" }, { i: 2, t: "b", s: "Can, Neu!" }];
  const t = taste([p("x", "ABBA", "")], [list], [], secs);
  expect([t.get("abba")?.w, t.get("can")?.w]).toEqual([1, 1]);
  expect([...taste([], [list], [], secs).keys()]).toEqual(["can", "neu!"]);
  expect(taste([], [], [], secs).size).toBe(0);
});

test("who to ask about: the favourites, then others, filled up from the library", () => {
  const t = taste([p("x", "ABBA", ""), p("y", "ABBA", ""), p("x", "Bowie", "")], [], [], secs);
  expect(seeds(t, artist("Bowie", "Queen", "Various Artists"), 4, 1)).toEqual(["ABBA", "Bowie", "Queen"]);
  expect(seeds(t, [], 1, 1)).toEqual(["ABBA"]);
  const many = taste(Array.from({ length: 40 }, (_, i) => p("x", `A${i}`, "", i)), [], [], secs);
  const [a, b] = [seeds(many, [], 10, 1), seeds(many, [], 10, 2)];
  expect(a.slice(0, 6)).toEqual(b.slice(0, 6));
  expect(a).not.toEqual(b);
});

test("ideas leave out who you know and who's hidden, and follow the favourites", () => {
  const near = new Map([["A", [{ name: "X", score: 1 }, { name: "Queen", score: 0.9 }, { name: "Y", score: 0.6 }]], ["B", [{ name: "Z", score: 1 }, { name: "W", score: 0.9 }, { name: "y", score: 0.6 }, { name: "a", score: 1 }]]]);
  const t = taste([p("x", "B", ""), p("y", "B", ""), p("x", "A", "", 100)], [], [], secs);
  const l = ideas(near, t, artist("Queen"), ["z"]);
  expect(l.map((x) => x.name)).toEqual(["Y", "W", "X"]);
  expect(l[0].because).toEqual(["B", "A"]);
});

test("new releases: liked artists, then ones like them, then the rest of the library", () => {
  const r = ["Own", "Like", "Fav", "Nobody", "Hidden"].map((a, i) => ({ a, t: "New", on: `2026-12-2${i}` }));
  const l = suited(r, taste([p("x", "Fav", ""), p("x", "Hidden", "")], [], [], secs), [{ name: "like", score: 3, because: ["Fav"] }], artist("Own"), ["hidden"]);
  expect(l.map((x) => [x.a, x.like])).toEqual([["Fav", undefined], ["Like", "Fav"], ["Own", undefined]]);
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
