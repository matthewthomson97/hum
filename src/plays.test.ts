import { expect, test } from "vitest";
import { sort } from "./logic";
import { heardAlbums, heardSongs } from "./plays";
import type { Item, Play } from "./types";

const names = (l: string[], h = "list") => l.map((t, i): Item => ({ i, t, h }));
const album = (i: number, t: string, s: string, k: string): Item => ({ i, t, s, k, h: "list" });
const song = (i: number, t: string, s: string, k?: string): Item => ({ i, t, s, k, h: "action_list" });
const play = (t: string, a: string, al: string, at: number, k?: string): Play => ({ t, a, al, k, z: "Study", at });
const lib = {
  albums: [album(0, "Harbour", "Night Ferry", "k0"), album(1, "Ropes", "Ida Lund", "k1"), album(2, "Best of", "Night Ferry", "k2"), album(3, "Songbook", "Tom Vance", "k3")],
  artists: names(["Night Ferry", "Ida Lund", "Tom Vance", "Glass Harbour"]),
};
const n = (h: Play[], i: Item) => heardSongs(h, lib).of(i)?.n ?? 0;

test("a song with its writers in the list is the one that played without them", () => {
  const h = [play("Undertow", "Night Ferry", "Harbour", 5, "k0")];
  expect(n(h, song(0, "Undertow", "Night Ferry, Jo Writer, Al Producer", "k0"))).toBe(1);
  expect(n(h, song(0, "Undertow", "Jo Writer, Night Ferry", "k0"))).toBe(1);
  // Roon puts either between names, and says the guest in the title or not.
  expect(n([play("Undertow (feat. Glass Harbour)", "Night Ferry / Glass Harbour", "Harbour", 5)], song(0, "Undertow", "Jo Writer, Glass Harbour, Night Ferry", "k0"))).toBe(1);
  // The cover alone will do, and so will the album when Roon has given it another cover since.
  expect(n([play("Undertow", "", "", 5, "k0")], song(0, "Undertow", "Night Ferry", "k0"))).toBe(1);
  expect(n([play("Undertow", "Night Ferry", "Harbour", 5, "old")], song(0, "Undertow", "Jo Writer, Night Ferry", "k0"))).toBe(1);
});

test("the same song on another album counts, whoever else is named", () => {
  expect(n([play("Undertow", "Night Ferry", "Harbour", 5, "k0")], song(0, "Undertow", "Jo Writer, Night Ferry", "k2"))).toBe(1);
  // The copy that played comes first, though.
  const l = [song(0, "Undertow", "Night Ferry", "k2"), song(1, "Undertow", "Night Ferry, Jo Writer", "k0")];
  expect(sort(l, "last", false, { kind: "tracks", heard: heardSongs([play("Undertow", "Night Ferry", "Harbour", 5, "k0")], lib) }).map((i) => i.i)).toEqual([1, 0]);
});

test("different songs with one name stay apart", () => {
  const h = [play("Undertow", "Tom Vance", "Songbook", 5, "k3")];
  // Tom wrote it, and Night Ferry sang it too.
  expect(n(h, song(0, "Undertow", "Tom Vance, Night Ferry", "k0"))).toBe(0);
  expect(n(h, song(0, "Undertow", "Tom Vance", "k3"))).toBe(1);
  expect(n(h, song(0, "Undertow", "Ida Lund", "k1"))).toBe(0);
  expect(n(h, song(0, "Undertow (Live)", "Tom Vance", "k3"))).toBe(0);
  // Without "(Live)" behind its name it's still another recording.
  const both = { ...lib, albums: [...lib.albums, album(4, "Harbour (Live)", "Night Ferry", "k4")] };
  expect(heardSongs([play("Undertow", "Night Ferry", "Harbour", 5, "k0")], both).of(song(0, "Undertow", "Night Ferry", "k4"))).toBeUndefined();
  const intro = [play("Intro", "Night Ferry", "Harbour", 5, "k0")];
  expect(n(intro, song(0, "Intro", "Night Ferry", "k2"))).toBe(0);
  expect(n(intro, song(0, "Intro", "Night Ferry", "k0"))).toBe(1);
});

test("where the album is known songs needn't say who they're by", () => {
  const h = [play("Undertow", "Night Ferry", "Harbour", 5)];
  expect(n(h, { ...song(0, "3. Undertow", ""), on: "Harbour" })).toBe(1);
  expect(n(h, { ...song(0, "3. Undertow", ""), on: "Ropes" })).toBe(0);
});

test("Tracks by recently played goes the way the history does, whichever computer noted it", () => {
  const h = [play("Tide", "Ida Lund", "Ropes", 1, "k1"), play("Undertow", "Night Ferry", "Harbour", 2, "k0"), play("Rain", "Ida Lund, Glass Harbour", "Ropes", 3, "k1"), play("Undertow", "Night Ferry", "Harbour", 4, "k0")];
  const l = [song(0, "Rain", "Jo Writer, Ida Lund, Glass Harbour", "k1"), song(1, "Tide", "Ida Lund", "k1"), song(2, "Undertow", "Night Ferry, Jo Writer", "k0"), song(3, "Zero", "Ida Lund", "k1")], how = { kind: "tracks" as const, heard: heardSongs(h, lib) };
  expect(sort(l, "last", false, how).map((i) => i.t)).toEqual(["Undertow", "Rain", "Tide", "Zero"]);
  expect(sort(l, "most", false, how).map((i) => i.t)[0]).toBe("Undertow");
});

test("albums that share a name are told apart", () => {
  const l = [album(0, "Greatest Hits", "Night Ferry", "k0"), album(1, "Greatest Hits", "Ida Lund", "k1"), album(2, "Greatest Hits", "Ida Lund", "k2")], h = heardAlbums([play("Rain", "Ida Lund, Jo Writer", "Greatest Hits", 7), play("Tide", "Various", "Greatest Hits", 9, "k1")], l);
  expect(l.map((a) => h.of(a)?.n)).toEqual([undefined, 2, 2]);
});

test("a large library with years of plays doesn't take long", () => {
  const some = 6500, l = Array.from({ length: some }, (_, i) => song(i, `Song ${i % 5000}`, `Writer ${i % 300}, Artist ${i % 900}`, `c${i % 4000}`));
  const big = { albums: Array.from({ length: 4000 }, (_, i) => album(i, `Album ${i}`, `Artist ${i % 900}`, `c${i}`)), artists: names(Array.from({ length: 900 }, (_, i) => `Artist ${i}`)) };
  const h = Array.from({ length: 50000 }, (_, i) => play(`Song ${(i * 7) % 5000}`, `Artist ${(i * 7) % 900}`, `Album ${(i * 7) % 4000}`, i, `c${(i * 7) % 4000}`));
  const t = performance.now();
  sort(l, "last", false, { kind: "tracks", heard: heardSongs(h, big) });
  const took = performance.now() - t;
  expect(took).toBeLessThan(1500);
});
