import { expect, test } from "vitest";
import { chance, draw, lastOn } from "./draw";
import type { Item, Play } from "./types";

const DAY = 86400, NOW = 1000 * DAY, lib = { albums: [], artists: [] };
/** The same numbers every time. */
function dice(seed = 1) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const list = (n: number, artists: number): Item[] => Array.from({ length: n }, (_, i) => ({ i, t: `Song ${i}`, s: `Artist ${i % artists}`, h: "action_list" }));
const play = (i: Item, at: number): Play => ({ t: i.t, a: i.s!, al: "", z: "", at });

test("each song comes once, and without a history all have the same chance", () => {
  const l = list(200, 40), r = dice(), first = new Array(200).fill(0);
  for (let n = 0; n < 2000; n++) {
    const got = draw(l, lastOn([], [], NOW, lib), NOW, r);
    if (!n) expect(new Set(got).size).toBe(200);
    for (const i of got.slice(0, 50)) first[i.i]++;
  }
  // A quarter of 2,000, give or take what luck does.
  expect(Math.min(...first)).toBeGreaterThan(400);
  expect(Math.max(...first)).toBeLessThan(600);
});

test("the chance grows back over four weeks", () => {
  expect([0, 7, 14, 28, 90].map((d) => chance(d * DAY))).toEqual([0.02, 1 / 16, 0.25, 1, 1]);
  const l = list(4, 4), last = lastOn([play(l[0], NOW - 40 * DAY), play(l[1], NOW - 9 * DAY), play(l[1], NOW - 2 * DAY)], [play({ ...l[2], t: "3. Song 2" }, NOW - DAY)], NOW, lib);
  // Skipped counts too, and the last time is what matters.
  expect(l.map((i) => last.of(i)?.last)).toEqual([undefined, NOW - 2 * DAY, NOW - DAY, undefined]);
});

test("fifty songs a day from a long list: hardly any come back within weeks", () => {
  const l = list(6500, 900), r = dice(3), history: Play[] = [];
  let soon = 0;
  for (let d = 0; d < 60; d++) {
    const now = NOW + d * DAY, last = lastOn(history, [], now, lib);
    for (const i of draw(l, last, now, r).slice(0, 50)) {
      if (d >= 28 && last.of(i)) soon++;
      history.push(play(i, now));
    }
  }
  // By chance alone it would be about one in five.
  expect(soon / (32 * 50)).toBeLessThan(0.12);
  // Two months of long lists take a slow machine a while.
}, 30_000);

test("in a short list songs come back, those heard longest ago first", () => {
  const l = list(40, 20), r = dice(5), last = lastOn(l.slice(0, 20).map((i) => play(i, NOW - DAY)), [], NOW, lib);
  let fresh = 0;
  for (let n = 0; n < 200; n++) {
    const got = draw(l, last, NOW, r);
    expect(got.length).toBe(40);
    fresh += got.slice(0, 20).filter((i) => i.i >= 20).length;
  }
  expect(fresh / 200).toBeGreaterThan(17);
});

test("songs by one person are kept apart, as far as that goes", () => {
  const far = (l: Item[]) => Math.min(...l.map((x, n) => l.slice(n + 1).findIndex((y) => y.s!.split(", ").includes(x.s!.split(", ").at(-1)!)) + 1).filter(Boolean));
  for (let s = 0; s < 50; s++) {
    expect(far(draw(list(300, 30), lastOn([], [], NOW, lib), NOW, dice(s)))).toBeGreaterThan(1);
    // Half of them by one, with a producer in front.
    const l = list(21, 21).map((i) => (i.i < 11 ? { ...i, s: `Producer ${i.i}, Drake` } : i));
    expect(far(draw(l, lastOn([], [], NOW, lib), NOW, dice(s)))).toBe(2);
  }
  // Nobody else to put between.
  expect(draw(list(5, 1), lastOn([], [], NOW, lib), NOW).length).toBe(5);
});
