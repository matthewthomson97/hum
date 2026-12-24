import { expect, test } from "vitest";
import { arranged, placed } from "./menu";

test("without an order of your own it's hum's", () => {
  expect(arranged(["a", "b", "c"], [])).toEqual(["a", "b", "c"]);
});

test("a new entry comes after the one it follows in hum's order", () => {
  expect(arranged(["a", "new", "b", "c"], ["c", "a", "b"])).toEqual(["c", "a", "new", "b"]);
  expect(arranged(["new", "a", "b"], ["b", "a"])).toEqual(["new", "b", "a"]);
  expect(arranged(["a", "x", "y", "b"], ["b", "a"])).toEqual(["b", "a", "x", "y"]);
});

test("one that isn't there now keeps its place", () => {
  expect(arranged(["a", "b"], ["b", "tidal", "a"])).toEqual(["b", "tidal", "a"]);
  expect(placed(["b", "tidal", "a", "c"], ["b", "a", "c"], "c", 0)).toEqual(["c", "b", "tidal", "a"]);
  expect(placed(["b", "a", "tidal"], ["b", "a"], "b", 2)).toEqual(["a", "b", "tidal"]);
});

test("entries go where they're dropped", () => {
  const all = ["a", "b", "c", "d"], put = (id: string, at: number) => placed(all, all, id, at)?.join("");
  expect(put("d", 0)).toBe("dabc");
  expect(put("a", 4)).toBe("bcda");
  expect(put("b", 3)).toBe("acbd");
  // In front of itself, or of the next one, is where it is.
  expect(put("b", 1)).toBeUndefined();
  expect(put("b", 2)).toBeUndefined();
  expect(put("gone", 1)).toBeUndefined();
});
