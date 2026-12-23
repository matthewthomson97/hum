import { expect, test } from "vitest";
import { all, clicked, inOrder, NONE, type Entry, type Picked } from "./picked";

const l: Entry[] = [..."abcdef"].map((k) => ({ k, at: { h: "x", path: [{ t: k }] } }));
const on = (p: Picked) => [...p.on.keys()].join("");
const ctrl = { ctrl: true, shift: false }, shift = { ctrl: false, shift: true }, both = { ctrl: true, shift: true }, plain = { ctrl: false, shift: false };

test("Ctrl adds one or takes it out", () => {
  let p = clicked(NONE, "1", l, "b", ctrl);
  p = clicked(p, "1", l, "e", ctrl);
  expect(on(p)).toBe("be");
  expect(on(clicked(p, "1", l, "b", ctrl))).toBe("e");
});

test("Shift takes a range from the last one clicked, either way, and moves its end", () => {
  let p = clicked(NONE, "1", l, "c", plain);
  expect(on(p)).toBe("");
  p = clicked(p, "1", l, "e", shift);
  expect(on(p)).toBe("cde");
  p = clicked(p, "1", l, "a", shift);
  expect(on(p)).toBe("abc");
  p = clicked(clicked(p, "1", l, "e", ctrl), "1", l, "f", both);
  expect(on(p)).toBe("abcef");
  // Nothing to count from.
  expect(on(clicked(NONE, "1", l, "d", shift))).toBe("d");
});

test("another list starts afresh, and a plain click there leaves the selection alone", () => {
  const p = clicked(NONE, "1", l, "b", ctrl);
  expect(on(clicked(p, "2", l, "c", ctrl))).toBe("c");
  expect(clicked(p, "2", l, "c", plain)).toBe(p);
});

test("all of what the filter shows joins what was selected, in the order shown", () => {
  const p = clicked(NONE, "1", l, "f", ctrl), few = [l[3], { ...l[2], extra: true }, l[1]];
  const q = all(p, "1", few);
  expect(on(q)).toBe("fdb");
  const { refs, hidden } = inOrder(q, few);
  expect([refs.map((r) => r.path[0].t).join(""), hidden]).toEqual(["fdb", 1]);
  expect(inOrder(q, l).refs.map((r) => r.path[0].t).join("")).toBe("bdf");
});
