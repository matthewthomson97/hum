import { expect, test } from "vitest";
import { coversBy } from "./artists";
import { artistsIn, tell } from "./tally";
import type { Item, Play } from "./types";

const play = (a: string, al: string, at: number, k?: string): Play => ({ t: `Song ${at}`, a, al, k, z: "Room", at });

test("an artist whose picture can't be had shows their own albums, then shared ones, then what was played", () => {
  const artists: Item[] = [{ i: 0, t: "Ann", k: "face" }, { i: 1, t: "Bo", k: "bo" }, { i: 2, t: "Cy" }];
  const albums: Item[] = [{ i: 0, t: "Both", s: "Ann, Bo", k: "both" }, { i: 1, t: "Hers", s: "Ann", k: "hers" }, { i: 2, t: "Bare", s: "Ann" }, { i: 3, t: "His", s: "Cy", k: "his" }];
  const m = coversBy(artists, albums, [play("Ann", "Elsewhere", 1, "played"), play("Ann", "Hers", 2, "hers")]);
  expect(m.get("face")).toEqual(["hers", "both", "played"]);
  expect(m.get("bo")).toEqual(["both"]);
  expect(m.size).toBe(2);
});

test("somebody played has the latest cover there is, and a few more to fall back on", () => {
  const none = { of: new Map(), n: new Map(), up: new Map(), names: [] };
  const l = tell([play("Ann", "A", 1, "a"), play("Ann", "B", 2, "b"), play("Ann", "A", 3, "a"), play("Ann", "C", 4)], { albums: [], known: new Set(), genres: none, kinds: { names: [], split: new Set(), of: () => [] } });
  expect(artistsIn(l)[0]).toMatchObject({ t: "Ann", n: 4, k: "a", or: ["b"] });
});
