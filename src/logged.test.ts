import { expect, test } from "vitest";
import { settled, timed } from "./logged";

test("names and sign-ins stay out of the settings", () => {
  const versions = Object.fromEntries(Array.from({ length: 900 }, (_, i) => [`Album ${i}\u0001Glades`, { k: "x" }]));
  const got = settled({
    versions, met: { glades: 20810 }, "sort.in.Everything": "added", "sort.albums": "added", host: "192.168.1.20", "tidal.id": "abc",
    output: "170110a08b1ca4d74d45be752bfc8b60d580", quality: true, tiles: 180, folded: [], "queue.look": { known: 51 },
    "queue.missed": [{ at: 1, what: { path: [{ t: "Crush" }] }, roon: { action: "none", song: "Crush" } }],
  });
  expect(got).toEqual({
    versions: "900 in it", met: "1 in it", "sort.albums": "added", host: "set", "tidal.id": "set", output: "set", quality: true, tiles: 180,
    folded: "0 in it", "queue.look": { known: 51 }, "queue.missed": [{ at: 1, roon: { action: "none", song: undefined } }],
  });
  expect(JSON.stringify(got)).not.toMatch(/Glades|glades|Everything|Crush/);
});

test("the log shows the time on the clock", () => {
  const at = new Date(2026, 11, 24, 20, 8, 3, 7).getTime();
  expect(timed(`${at} play now: done\n${at} 1234567890123 stays`)).toBe("12-24 20:08:03.007 play now: done\n12-24 20:08:03.007 1234567890123 stays");
});
