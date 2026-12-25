import { expect, test } from "vitest";
import type { Item } from "./types";
import { combine, complete, doubles, fold, isSame, judge, once, oncePerAlbum, songsOf, kindOf, gappy, loosely } from "./versions";

const album = (i: number, t: string, s: string, k = `k${i}`): Item => ({ i, t, s, k, h: "list" });
const l = [album(0, "Honest", "Future"), album(1, "Honestly, Nevermind", "Drake"), album(2, "Honestly, Nevermind", "Drake"), album(3, "Honestly,  nevermind", "Drake"), album(4, "Honey", "Robyn"), album(5, "Honey (Remix EP)", "Robyn")];
const track = (n: string, t: string, i = 0): Item => ({ i, t: n ? `${n}. ${t}` : t, h: "action_list" });
const songs = (...l: string[]) => l.map((t, i) => track(`${i + 1}`, t, i + 1));
const name = [...doubles(l).keys()][0], three = doubles(l).get(name)!;

test("versions of an album become one, the longest in front", () => {
  expect(three.map((x) => x.i)).toEqual([1, 2, 3]);
  const v = judge(three, [songs("falling back", "texts"), songs("falling back", "texts", "currents"), songs("falling back", "texts")]);
  const out = fold(l, { [name]: v });
  expect(out.map((x) => x.i)).toEqual([0, 2, 4, 5]);
  expect(out[1].v?.map((x) => x.n)).toEqual([2, 3, 2]);
  expect(out[1].v?.map((x) => x.spare)).toEqual([true, false, true]);
  expect(complete(out[1])).toBe(true);
});

test("different albums of one name stay apart, and so do ones not looked at yet", () => {
  const v = judge(three, [songs("my name is jonas", "no one else"), songs("dont let go", "photograph"), songs("photograph", "dont let go", "hash pipe")]);
  expect(v.of).toEqual([0, 1, 1]);
  expect(fold(l, { [name]: v }).map((x) => x.i)).toEqual([0, 1, 3, 4, 5]);
  expect(fold(l, {})).toBe(l);
  expect(fold(l, { [name]: { ...v, k: "others" } })).toBe(l);
});

test("an artist's page has each once too", () => {
  const all = fold(l, { [name]: judge(three, [songs("a"), songs("a"), songs("a")]) });
  const page = [album(0, "Honestly, Nevermind", "Drake", "k3"), album(1, "Views", "Drake", "k9"), album(2, "Honestly, Nevermind", "Drake", "k1")];
  const out = once(page, all);
  expect(out.map((x) => x.t)).toEqual(["Honestly, Nevermind", "Views"]);
  expect(out[0].at?.path[0].i).toBe(1);
});

test("a song is in the library once, however many copies of its album are", () => {
  const all = fold(l, { [name]: judge(three, [songs("a"), songs("a"), songs("a")]) }), song = (i: number, t: string, k: string): Item => ({ i, t, s: "Drake", k, h: "action_list" });
  const tracks = [song(0, "Sticky", "k1"), song(1, "Sticky", "k2"), song(2, "Sticky", "elsewhere"), song(3, "Texts", "k3"), song(4, "Sticky", "elsewhere")];
  expect(oncePerAlbum(tracks, all).map((i) => i.i)).toEqual([0, 2, 3, 4]);
  expect(oncePerAlbum(tracks, l)).toBe(tracks);
});

test("songs are compared without their guests", () => {
  expect(songsOf([{ i: 0, t: "Play Album", h: "action_list" }, { i: 1, t: "13. Jimmy Cooks (feat. 21 Savage)", h: "action_list" }])).toEqual([{ n: "13", t: "jimmy cooks" }]);
});

test("an album in parts is one album", () => {
  expect(judge(three, [[track("1", "intro")], [track("4", "currents")], [track("7", "sticky")]]).of).toEqual([0, 0, 0]);
  expect(judge(three, [[track("1", "intro")], [track("1", "currents")], [track("", "sticky")]]).of).toEqual([0, 1, 2]);
});

test("volumes stay apart", () => {
  expect(doubles([album(0, "The Juice: Vol. I", "Emotional Oranges"), album(1, "The Juice: Vol. II", "Emotional Oranges"), album(2, "The Juice: Vol. III", "Emotional Oranges")]).size).toBe(0);
});

const page = (i: number, items: Item[]) => ({ title: "x", total: items.length, items, ref: { h: "albums", path: [{ i, t: "x" }] } });
test("one list has every song once, in order, and each knows its copy", () => {
  const a = songs("Intro", "Currents (feat. A)", "Sticky"), b = [track("2", "Currents", 1), track("3", "Sticky (Live)", 2), track("4", "Massive", 3)];
  const p = combine([page(1, a), page(2, b)]);
  expect(p.items.map((x) => x.t)).toEqual(["1. Intro", "2. Currents (feat. A)", "3. Sticky", "4. Sticky (Live)", "5. Massive"]);
  expect(p.items.map((x) => x.at?.path[0].i)).toEqual([1, 1, 1, 2, 2]);
  expect(p.items[4].at?.path[1]).toEqual({ i: 3, t: "4. Massive", s: undefined });
});

test("only a copy with nothing of its own can go, and one always stays", () => {
  expect(judge(three, [songs("a", "b", "c"), songs("a", "b", "c"), songs("a", "b", "c")]).spare.sort()).toEqual([1, 2]);
  expect(judge(three, [songs("a", "b", "c"), songs("a", "b", "c (remix)"), songs("a")]).spare).toEqual([2]);
  expect(judge(three, [songs("a", "skit", "skit"), songs("a", "skit"), []]).spare).toEqual([1]);
});

test("one added song doesn't make an album a single", () => {
  expect(kindOf(["2. Rock Wit U (Awww Baby)"], { t: "Rock Wit U (Awww Baby)", al: "Chapter II" })).toBe("songs");
  expect(kindOf(["1. Rock Wit U (Awww Baby)"], { t: "Rock Wit U (Awww Baby)", al: "Chapter II" })).toBe("songs");
  expect(kindOf(["7. Thriller"], { t: "Thriller", al: "Thriller" })).toBe("songs");
  expect(kindOf(["1. Gone"], { t: "Gone", al: "Gone" })).toBe("single");
  expect(kindOf(["1. Slide (feat. Frank Ocean & Migos)"], { t: "Slide (feat. Frank Ocean & Migos)", al: "Slide - Single" })).toBe("single");
  expect(kindOf(["1. A", "2. B", "3. C", "4. D"], { t: "A", al: "A" })).toBe("album");
});

test("only the song that's playing is marked, not others by its name", () => {
  const l = { line1: "Lovely Day", line2: "Bill Withers, Skip Scarborough", line3: "Menagerie" };
  const on = (t: string, a?: string, al?: string, cover = false) => isSame(l, { t, a, al }, cover);
  expect([on("Lovely Day", "Bill Withers"), on("7. Lovely Day", "Bill Withers", "Menagerie"), on("Lovely Day"), on("Lovely Day [Explicit]", "Skip Scarborough, Bill Withers")]).toEqual([true, true, true, true]);
  // The same cover is the same album, whatever that copy is called, and so is another edition.
  expect([on("Lovely Day", "Bill Withers", "Another name", true), on("Lovely Day", "Bill Withers", "Menagerie (Deluxe Edition)")]).toEqual([true, true]);
  expect([on("Lovely Day", "Alt-J"), on("Lovely Day", "Bill Withers", "Live at Carnegie Hall"), on("Lovely Day (Live)", "Bill Withers"), on("Lovely Days", "Bill Withers")]).toEqual([false, false, false, false]);
});

test("songs missing from an album, by their numbers", () => {
  expect(gappy(["1. A", "3. C"])).toBe(true);
  expect(gappy(["1. A", "2. B"])).toBe(false);
  expect(gappy(["1-1. A", "1-2. B", "2-1. C"])).toBe(false);
  expect(gappy(["2-1. C"])).toBe(true);
  expect(gappy(["A", "B"])).toBe(false);
});
test("the same song under a longer name", () => {
  expect(loosely("3. Boats (Album Version)")).toBe(loosely("Boats"));
  expect(loosely("Boats - Remastered 2011")).toBe(loosely("Boats"));
  expect(loosely("Boats (Live)")).not.toBe(loosely("Boats"));
  expect(loosely("Boats - Night Remix")).not.toBe(loosely("Boats"));
});
