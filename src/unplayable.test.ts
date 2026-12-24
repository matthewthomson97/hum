import { expect, test } from "vitest";
import { able, markOf } from "./unplayable";
import type { Item } from "./types";

const marks = [{ t: "1. Crush", a: "Glades", at: 5 }, { t: "Fuse", a: "Oskar Vetter / Void Choir", at: 0 }];
test("a song is known by its title and any of its artists", () => {
  expect(markOf(marks, "Crush", "Somebody, Glades")?.at).toBe(5);
  expect(markOf(marks, "3. Fuse", "Void Choir")?.at).toBe(0);
  expect(markOf(marks, "Crush", "Jennifer Paige")).toBeUndefined();
  expect(markOf(marks, "Crush", "")).toBeUndefined();
  expect(markOf([], "Crush", "Glades")).toBeUndefined();
});
test("marked songs are passed over, unless there's nothing else", () => {
  const l = [{ i: 0, t: "Crush", s: "Glades" }, { i: 1, t: "Cavity", s: "Glades" }] as Item[];
  expect(able(l, marks).map((i) => i.t)).toEqual(["Cavity"]);
  expect(able(l.slice(0, 1), marks)).toHaveLength(1);
});
