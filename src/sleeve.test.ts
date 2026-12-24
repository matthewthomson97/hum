import { expect, test } from "vitest";
import { sleeve, sleeveKey, sleeveOf } from "./sleeve";
import { dress } from "./dress";

test("a playlist's cover is always the same one, and unlike others", () => {
  const red = [[210, 40, 30]];
  expect(sleeve("Rain", red)).toBe(sleeve("Rain", red));
  const all = Array.from({ length: 200 }, (_, i) => sleeve(`List ${i}`, red));
  expect(new Set(all).size).toBe(200);
  expect(all.some((s) => /NaN|undefined/.test(s))).toBe(false);
});

test("any name fits in a key", () => {
  const url = sleeveOf(sleeveKey('90s: "Rock" & <b> 100% 🎸', [[1, 2, 3], [255, 128, 0]]));
  expect(decodeURIComponent(url.slice(url.indexOf(",") + 1))).toBe(sleeve('90s: "Rock" & <b> 100% 🎸', [[1, 2, 3], [255, 128, 0]]));
});

test("only default covers are replaced, unless someone chose otherwise", () => {
  const items = [{ i: 0, t: "Mine", k: "tidal_a_b" }, { i: 1, t: "TIDAL's", k: "tidal_c_d" }, { i: 2, t: "Empty" }];
  const ks = (want: Record<string, boolean>) => dress(items, ["", null, ""], want).map((i) => i.k?.split(":")[0]);
  expect(ks({})).toEqual(["own", "tidal_c_d", "own"]);
  expect(ks({ Mine: false, "TIDAL's": true })).toEqual(["tidal_a_b", "own", "own"]);
  expect(dress(items, ["a+b", null, null], {})[0].k).toBe("tidal_a_b");
});
