import { expect, test } from "vitest";
import { isAlbum, isMine, outcome, wishOf } from "./wishes";

test("what to look for on TIDAL", () => {
  expect(wishOf({ h: "albums", path: [{ i: 1, t: "Blue", s: "J" }, { i: 2, t: "3. Song" }] })).toEqual({ t: "Song", s: "J", al: "Blue" });
  expect(wishOf({ h: "browse", path: [{ i: 2, t: "Song", s: "K" }] }, "J", "Blue")).toEqual({ t: "Song", s: "K", al: "Blue" });
  // A song on a mood playlist that isn't in the library, found by its artist.
  const found = { h: "search" as const, input: "K", path: [{ t: "Albums" }, { t: "Late", s: "K" }, { t: "Late", s: "K" }, { t: "4. Song", s: "K" }] };
  expect(wishOf(found, "K", undefined)).toEqual({ t: "Song", s: "K", al: "Late" });
  // Without knowing who it's by, it could be anything.
  expect(wishOf({ h: "playlists", path: [{ i: 1, t: "Mine", s: "3 Tracks" }, { i: 2, t: "Song" }] })).toBeUndefined();
});

test("albums, and what's in the library", () => {
  const a = { i: 1, t: "Blue", s: "J", h: "list" };
  expect(isAlbum({ h: "search", path: [{ t: "Albums" }, { t: "Blue", s: "J" }] }, a)).toBe(true);
  expect(isAlbum({ h: "search", path: [{ t: "Artists" }, { t: "J" }] }, { ...a, s: "4 Albums" })).toBe(false);
  expect(isAlbum({ h: "playlists", path: [{ t: "Blue", s: "J" }] }, a)).toBe(false);
  expect(isAlbum({ h: "albums", path: [{ t: "Blue", s: "J" }] }, { ...a, h: "action_list" })).toBe(false);
  expect([isMine({ h: "browse", path: [{ t: "Library" }, { t: "Tracks" }, { t: "Song" }] }), isMine({ h: "browse", path: [{ t: "TIDAL" }] }), isMine({ h: "search", path: [] })]).toEqual([true, false, false]);
});

test("what came of it", () => {
  const l = [{ t: "One", s: "J" }, { t: "Two", s: "J" }, { t: "Three", s: "J" }], r = (added: number, already = 0, missing: string[] = []) => ({ added, already, missing });
  expect(outcome(r(1), [l[0]], "song").text).toBe("Added “One” to your library. Roon shows it once it has synced with TIDAL.");
  expect(outcome(r(12), [l[0]], "album", "Late").text).toBe("Added “One” to “Late”. Roon shows it once it has synced with TIDAL.");
  expect(outcome(r(1, 1, ["Three"]), l, "song", "Late")).toEqual({ text: "Added 1 song to “Late”. Roon shows it once it has synced with TIDAL. 1 was there already. TIDAL doesn’t have “Three”.", bad: true });
  expect(outcome(r(0, 1), [l[0]], "song").text).toBe("“One” is in your library already.");
  expect(outcome(r(0, 3), l, "song", "Late").text).toBe("All 3 are on “Late” already.");
  expect(outcome(r(0, 0, ["One"]), [l[0]], "song").text).toBe("TIDAL doesn’t have “One”, so hum can’t add it.");
  expect(outcome(r(0, 0, ["One", "Two", "Three"]), l, "song").text).toBe("TIDAL doesn’t have any of them, so hum can’t add them.");
});
