import { expect, test } from "vitest";
import { heardAlbums } from "./plays";
import { ago, backdrop, bestOf, colours, count, filter, four, giant, isPlayAll, namesIn, notches, performers, performersIn, pickZone, plain, song, sort, sourceText, startOf, stepText, waitOn, time, volumeAfter, words } from "./logic";
import { Playhead, wait } from "./playhead";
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
  // Dates from TIDAL: those without one stay at the end, whichever way round.
  expect(names(sort(items, "added", true, { ...o, dated: true, seen: [0, 5, 9, 0] })).slice(0, 2)).toEqual(["10 Songs", "2 Songs"]);
  // With only one date in, the others go by about when.
  expect(sort(items, "added", false, { ...o, dated: true, seen: [0, 0, 9, 0], about: [3, 0, 1, 7] }).map((i) => i.i)).toEqual([2, 3, 0, 1]);
  const r = (seed: number) => names(sort(items, "random", false, { ...o, seed }));
  expect(r(4)).toEqual(r(4));
  expect(new Set([1, 2, 3, 4, 5, 6].map((s) => r(s).join())).size).toBeGreaterThan(2);
});

test("sorting by plays", () => {
  const p = (al: string, at: number) => ({ t: "x", a: "y", al, z: "", at });
  const h = heardAlbums([p("Aftermath", 1), p("aftermath", 2), p("2 Songs", 9)], items);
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
  const on = (s: string) => new Date(s).getTime() / 1000;
  expect(ago(on("2026-12-24T09:00"), on("2026-12-25T21:00"))).toBe("yesterday");
  expect(ago(on("2026-12-24T23:00"), on("2026-12-26T01:00"))).toBe("2 days ago");
  expect(isPlayAll({ i: 0, t: "Play Album", h: "action_list" })).toBe(true);
  expect(isPlayAll({ i: 0, t: "Play Album", h: "list" })).toBe(false);
  expect(isPlayAll({ i: 0, t: "Play Dead", h: "action_list" })).toBe(false);
  expect(words("SampleRateConversion")).toBe("Sample rate conversion");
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

test("each step of the path in plain words", () => {
  const say = (kind: string, details: Record<string, unknown>) => stepText({ kind, details });
  expect(say("Source", { BitsPerSample: 16, Channels: 2, ContentSource: "TIDAL", Format: "Flac", SampleRate: 44100 })).toEqual({ title: "Source", text: ["FLAC 44.1 kHz 16 bit", "From TIDAL"] });
  expect(say("Raat", { Device: "KEF LSX II" })).toEqual({ title: "Roon's network streaming", text: ["To KEF LSX II, bit for bit"] });
  expect(say("DSP", { SubType: "kef_phase_correction" })).toEqual({ title: "KEF phase correction", text: [] });
  expect(say("WiredTransmission", { BitsPerSample: 24, SampleRate: 96000 })).toEqual({ title: "Wired link", text: ["96 kHz 24 bit"] });
  expect(say("Amplifier", { Method: "kef", StringValue: "standard" })).toEqual({ title: "KEF amplifier", text: ["Standard"] });
  expect(say("Output", { OutputType: "Speakers" })).toEqual({ title: "Speakers", text: [] });
  expect(say("SampleRateConversion", { FromSampleRate: 44100, ToSampleRate: 96000 }).text).toEqual(["44.1 kHz to 96 kHz"]);
  expect(say("SomethingNew", { OddValue: 3 })).toEqual({ title: "Something new", text: ["Odd value: 3"] });
});

test("the wait for a room ends when the song moves, not before", () => {
  const z = (state: Zone["state"], line1: string, seek_position = 0, length = 200) => ({ zone_id: "z", state, outputs: [], now_playing: { seek_position, length, two_line: { line1 } } }) as unknown as Zone;
  // Another song was playing: its own clock ticking doesn't count.
  let s = waitOn(startOf(z("playing", "old", 50)), z("playing", "old", 51), true);
  expect(s).not.toBeNull();
  s = waitOn(s!, z("loading", "new"));
  s = waitOn(s!, z("playing", "new"));
  expect(s).not.toBeNull();
  expect(waitOn(s!, z("playing", "new", 1), true)).toBeNull();
  // Stopped while waiting; but still being stopped from before isn't that.
  s = waitOn(startOf(z("stopped", "old")), z("stopped", "old"));
  expect(s).not.toBeNull();
  expect(waitOn(waitOn(s!, z("loading", "new"))!, z("paused", "new"))).toBeNull();
  // Radio has no clock.
  expect(waitOn(startOf(z("stopped", "old")), z("playing", "radio", 0, 0))).toBeNull();
  expect(waitOn(startOf(z("stopped", "old")), undefined)).toBeNull();
});

test("bright covers are dimmed, colourless ones tinted", () => {
  const px = (...c: number[]) => Array.from({ length: 144 }, () => [...c, 255]).flat();
  expect(backdrop(px(255, 255, 255))).toMatchObject({ dim: 0.25, tint: "rgba(24,22,22,.68)" });
  expect(backdrop(px(0, 0, 0)).dim).toBe(1.15);
  expect(backdrop(px(200, 30, 40)).tint).toBe("transparent");
  expect(backdrop(px(180, 200, 20)).tint).not.toBe("transparent");
});

test("the best a song comes in, from TIDAL and from what was played", () => {
  const t = (...a: Parameters<typeof bestOf>) => bestOf(...a).map((x) => x.t).join(" ");
  expect(t()).toBe("");
  expect(t("HIRES_LOSSLESS DOLBY_ATMOS")).toBe("Hi-Res Atmos");
  expect(t("HIRES_LOSSLESS", "FLAC 96kHz 24bit 2ch")).toBe("24/96");
  expect(t("HIRES_LOSSLESS", "FLAC 44.1kHz 16bit 2ch")).toBe("Hi-Res");
  expect(t("LOSSLESS")).toBe("CD");
  expect(t(null, "FLAC 44.1kHz 16bit 2ch")).toBe("CD");
  expect(t(null, "MP3 44.1kHz 16bit 2ch")).toBe("MP3");
  expect(t(null, "MQA 48kHz 24bit 2ch")).toBe("24/48 MQA");
  expect(t("LOSSLESS", "FLAC 44.1kHz 16bit 2ch", "In your playlist MQA")).toBe("CD MQA");
  expect(t(null, undefined, "In your playlist MQA")).toBe("MQA");
  expect(t(null, "DSD64 2.8MHz 1bit 2ch")).toBe("DSD64");
});
test("the giant title takes the lines that let it be biggest", () => {
  // Four words, each two letters-widths long: one line on a wide window, two on a squarer one.
  const words = [2, 2, 2, 2];
  expect(giant(words, 0.25, 2000, 1200)).toBeGreaterThan(giant(words, 0.25, 2000, 400));
  const px = giant(words, 0.25, 1300, 700);
  expect((2 + 0.25 + 2) * px).toBeLessThanOrEqual(1300);
  expect((8 + 0.75) * px).toBeGreaterThan(1300);
  // Never wider than the window for one long word, nor taller than most of it for a short one.
  expect(giant([12], 0.25, 1200, 900) * 12).toBeLessThanOrEqual(1200);
  expect(giant([0.5], 0.25, 3000, 600)).toBeLessThanOrEqual(372);
});

test("the place in the song is drawn no more often than it shows", () => {
  // 1200 pixels in five minutes: a pixel every quarter of a second.
  expect(wait(10.2, 4)).toBe(125);
  expect(wait(10.95, 4)).toBeCloseTo(55);
  expect(wait(10.2, 0)).toBeCloseTo(805);
  expect(wait(10.2, 500)).toBe(33);
});
test("the playhead moves evenly, whenever Roon's word arrives", () => {
  const p = new Playhead();
  p.report("a", 10, true, 0);
  let last = p.at(0), most = 0;
  for (let t = 0; t <= 20000; t += 16) {
    // Once a second in whole seconds, up to 300 ms late, now and then.
    if (t > 0 && t % 1008 === 0) p.report("a", 10 + Math.floor((t - ((t / 1008) % 3) * 100) / 1000), true, t);
    const at = p.at(t);
    expect(at).toBeGreaterThanOrEqual(last);
    most = Math.max(most, at - last);
    last = at;
  }
  expect(most).toBeLessThan(0.0201);
  expect(Math.abs(last - 30)).toBeLessThan(1);
  // Pausing holds it still; another song starts at once.
  p.report("a", 30, false, 20000);
  expect(p.at(25000)).toBe(p.at(20000));
  p.report("b", 0, true, 25000);
  expect(p.at(25500)).toBeCloseTo(0.5);
  // Moved by hand, it doesn't spring back at the old place being told once more.
  p.jump(90, 26000);
  p.report("b", 1, true, 26300);
  expect(p.at(26500)).toBeCloseTo(90.5);
  p.report("b", 91, true, 27000);
  expect(Math.abs(p.at(27000) - 91)).toBeLessThan(0.1);
});

test("Drift's colours", () => {
  const px = (...c: number[][]) => c.flatMap(([r, g, b]) => [r, g, b, 255]);
  const [a, b, c] = colours(px([200, 20, 20], [200, 20, 20], [20, 40, 120], [128, 128, 128]));
  expect(a[0]).toBeGreaterThan(a[2]);
  expect(b[2]).toBe(210);
  expect(c).toEqual(a);
  // A grey one, or none.
  expect(colours(px([90, 90, 90]))).toEqual(colours([]));
});

test("volume, by arrow and by wheel", () => {
  const v = { type: "number", min: 0, max: 100, value: 40, step: 1 };
  expect([volumeAfter(v, 40, 1, false), volumeAfter(v, 40, -1, true)]).toEqual([41, 35]);
  expect([volumeAfter(v, 98, 1, true), volumeAfter(v, 3, -1, true)]).toEqual([100, 0]);
  // The wheel stops at the comfort limit, an arrow may pass it, and neither jumps down to it.
  const soft = { ...v, soft_limit: 60 };
  expect([volumeAfter(soft, 58, 1, true), volumeAfter(soft, 60, 1, true), volumeAfter(soft, 60, 1, false), volumeAfter(soft, 70, 1, true)]).toEqual([60, 60, 61, 75]);
  const db = { type: "db", min: -80, max: 0, value: -32, step: 0.5 };
  expect([volumeAfter(db, -32, 1, false), volumeAfter(db, -32.5, 1, true), volumeAfter(db, -1, 1, true)]).toEqual([-31, -30.5, 0]);
  expect(volumeAfter({ type: "incremental" }, 0, 1, true)).toBeUndefined();
});

test("a wheel's notches, and a touchpad's small moves", () => {
  const wheel = notches(), at = (deltaY: number, t: number, deltaMode = 0) => wheel({ deltaY, deltaMode }, t);
  expect([at(-100, 0), at(-100, 10), at(400, 20), at(3, 30, 1)]).toEqual([1, 1, -1, -1]);
  expect(Array.from({ length: 10 }, (_, i) => at(-20, 1000 + i * 10)).filter(Boolean)).toEqual([1, 1]);
});

test("each name in a line of artists is its own", () => {
  const known = new Set(["Tyler, The Creator", "Evan Honer", "flipturn", "Simon"].map(plain));
  expect(namesIn("Evan Honer, flipturn", known)).toEqual(["Evan Honer", "flipturn"]);
  expect(namesIn("Evan Honer / Tyler, The Creator", known)).toEqual(["Evan Honer", "Tyler, The Creator"]);
  expect(namesIn("Evan Honer & flipturn", known)).toEqual(["Evan Honer", "flipturn"]);
  // A duo stays whole, also when one of the two has a page.
  expect(namesIn("Simon & Garfunkel", known)).toEqual(["Simon & Garfunkel"]);
  expect(namesIn("", known)).toEqual([]);
  expect(performersIn("Tyler, The Creator, flipturn", "Song", "Tyler, The Creator", known)).toEqual(["Tyler, The Creator", "flipturn"]);
  // An album by both of them doesn't make them one, whether the library has them or not.
  for (const k of [known, new Set<string>()]) expect(performersIn("Evan Honer, flipturn", "Song", "Evan Honer, flipturn", k)).toEqual(["Evan Honer", "flipturn"]);
  expect(performersIn("Earth, Wind & Fire", "Song", "Earth, Wind & Fire", new Set())).toEqual(["Earth, Wind & Fire"]);
  expect(performersIn("Tyler, The Creator, Writer", "Song", "Tyler, The Creator", new Set())).toEqual(["Tyler, The Creator"]);
});

test("performers come before writers, whatever order Roon has them in", () => {
  const known = new Set(["bill withers", "justin timberlake", "tyler, the creator"].map(plain));
  expect(performers("Skip Scarborough, Bill Withers, Clarence McDonald", "Lovely Day", "Bill Withers", new Set())).toBe("Bill Withers");
  expect(performers("Skip Scarborough, Bill Withers, Clarence McDonald", "Lovely Day", undefined, known)).toBe("Bill Withers");
  expect(performers("Calvin Harris, Frank Ocean, Migos, Quavo, Takeoff", "Slide (feat. Frank Ocean & Migos)", "Calvin Harris", known)).toBe("Calvin Harris, Frank Ocean, Migos");
  expect(performers("Paul Anka, Michael Jackson, Justin Timberlake", "Love Never Felt So Good", "Michael Jackson", known)).toBe("Michael Jackson, Justin Timberlake");
  expect(performers("Tyler, The Creator, Some Writer", "Song", "Tyler, The Creator", known)).toBe("Tyler, The Creator");
  expect(performers("Earth, Wind & Fire", "September", undefined, new Set([plain("Earth, Wind & Fire")]))).toBe("Earth, Wind & Fire");
  expect(performers("One, Two, Three, Four", "Song", "Various Artists", known)).toBe("One, Two, Three");
  expect(performers("Alone", "Song", undefined, known)).toBe("Alone");
});

test("four covers from inside stand in for a playlist's own", () => {
  const of = (...k: string[]) => k.map((x, i) => ({ i, t: "", k: x || undefined }) as Item);
  expect(four(of("a", "a", "", "b", "c", "d", "e"))).toBe("a+b+c+d");
  expect(four(of("", "a", "b", "a"))).toBe("a");
  expect(four(of("", ""))).toBeUndefined();
});
