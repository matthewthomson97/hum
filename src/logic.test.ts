import { expect, test } from "vitest";
import { ago, backdrop, count, filter, giant, heard, isPlayAll, pickZone, song, sort, sourceText, time, words } from "./logic";
import type { Item, Zone } from "./types";

const items: Item[] = [
  { i: 0, t: "The Weather", s: "Björk", h: "list" },
  { i: 1, t: "10 Songs", s: "Travis", h: "list" },
  { i: 2, t: "2 Songs", s: "ABBA", h: "list" },
  { i: 3, t: "Aftermath", s: "ABBA", h: "list" },
];
const names = (l: Item[]) => l.map((i) => i.t);

test("filter looks through both lines, any order, no accents", () => {
  expect(names(filter(items, "bjork weath"))).toEqual(["The Weather"]);
  expect(filter(items, "  ")).toBe(items);
  expect(filter(items, "zzz")).toEqual([]);
});

test("sorting", () => {
  const o = { kind: "albums" as const };
  expect(names(sort(items, "title", false, o))).toEqual(["2 Songs", "10 Songs", "Aftermath", "The Weather"]);
  expect(names(sort(items, "artist", false, o))).toEqual(["2 Songs", "Aftermath", "The Weather", "10 Songs"]);
  expect(names(sort(items, "roon", true, o))[0]).toBe("Aftermath");
  expect(names(sort(items, "added", false, { ...o, seen: [0, 5, 9, 0] }))).toEqual(["2 Songs", "10 Songs", "The Weather", "Aftermath"]);
  const r = (seed: number) => names(sort(items, "random", false, { ...o, seed }));
  expect(r(4)).toEqual(r(4));
  expect(new Set([1, 2, 3, 4, 5, 6].map((s) => r(s).join())).size).toBeGreaterThan(2);
});

test("sorting by plays", () => {
  const p = (al: string, at: number) => ({ t: "x", a: "y", al, z: "", at });
  const h = heard([p("Aftermath", 1), p("aftermath", 2), p("2 Songs", 9)], "albums");
  expect(names(sort(items, "most", false, { kind: "albums", heard: h })).slice(0, 2)).toEqual(["Aftermath", "2 Songs"]);
  expect(names(sort(items, "last", false, { kind: "albums", heard: h }))[0]).toBe("2 Songs");
});

test("song numbers, but not titles that are numbers", () => {
  expect(song("3. Undertow")).toEqual({ n: "3", t: "Undertow" });
  expect(song("2-11. Undertow")).toEqual({ n: "2-11", t: "Undertow" });
  expect(song("99 Problems")).toEqual({ t: "99 Problems" });
  expect(song("1979")).toEqual({ t: "1979" });
});

test("small ones", () => {
  expect(time(3725)).toBe("1:02:05");
  expect(time(65)).toBe("1:05");
  expect(time(undefined)).toBe("");
  expect(count({ s: "1,204 Tracks" })).toBe(1204);
  expect(ago(1000, 1000 + 7200)).toBe("2 hr ago");
  expect(isPlayAll({ i: 0, t: "Play Album", h: "action_list" })).toBe(true);
  expect(isPlayAll({ i: 0, t: "Play Album", h: "list" })).toBe(false);
  expect(isPlayAll({ i: 0, t: "Play Dead", h: "action_list" })).toBe(false);
  expect(words("SampleRateConversion")).toBe("Sample rate conversion");
  expect(giant("Hi", 1300, 430)).toBe(234);
  expect(giant("Incomprehensibilities", 1300, 430)).toBeLessThan(110);
});

test("the room stays the same through grouping", () => {
  const z = (zone_id: string, outs: string[], state = "stopped") => ({ zone_id, state, outputs: outs.map((output_id) => ({ output_id })) }) as unknown as Zone;
  expect(pickZone([z("a", ["1"]), z("b", ["2", "3"])], "3")?.zone_id).toBe("b");
  expect(pickZone([z("a", ["1"]), z("b", ["2"], "playing")], "gone")?.zone_id).toBe("b");
  expect(pickZone([], "1")).toBeUndefined();
});

test("quality in words, however the server puts it", () => {
  const src = (details: Record<string, unknown>) => sourceText({ quality: "lossless", steps: [{ kind: "Source", details }] });
  expect(src({ Format: "FLAC 96kHz 24bit 2ch" })).toBe("FLAC 96 kHz 24 bit");
  expect(src({ Format: "FLAC", SampleRate: 44100, BitsPerSample: 16 })).toBe("FLAC 44.1 kHz 16 bit");
  expect(src({ Format: { Codec: "DSD64" } })).toBe("DSD64");
  expect(src({})).toBe("");
});

test("bright covers are dimmed, colourless ones tinted", () => {
  const px = (...c: number[]) => Array.from({ length: 144 }, () => [...c, 255]).flat();
  expect(backdrop(px(255, 255, 255))).toMatchObject({ dim: 0.25, tint: "rgba(26,46,84,.6)" });
  expect(backdrop(px(0, 0, 0)).dim).toBe(1.15);
  expect(backdrop(px(200, 30, 40)).tint).toBe("transparent");
  expect(backdrop(px(180, 200, 20)).tint).not.toBe("transparent");
});
