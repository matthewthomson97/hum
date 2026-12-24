import { expect, test } from "vitest";
import { lineAt, timed } from "./words";

test("reads timed words", () => {
  expect(timed("[ar:Somebody]\n[00:01.50] One\n[00:03]Two  words\r\n[01:02:50]<01:02.50>Three <01:03.00>more")).toEqual([{ at: 1.5, text: "One" }, { at: 3, text: "Two words" }, { at: 62.5, text: "Three more" }]);
});
test("a chorus is written once with all its moments, and a translation goes with its line", () => {
  expect(timed("[00:10.00][00:02.00]Again\n[00:04.00]Hallo\n[00:04.00]Hello")).toEqual([{ at: 2, text: "Again" }, { at: 4, text: "Hallo\nHello" }, { at: 10, text: "Again" }]);
});
test("only long pauses show", () => {
  expect(timed("[00:01.00]A\n[00:03.00]\n[00:05.00]B\n[00:08.00]\n[00:30.00]C\n[00:33.00]").map((l) => l.text)).toEqual(["A", "B", "", "C", ""]);
  expect(timed("[00:12.00]Late")[0]).toEqual({ at: 0, text: "" });
});
test("the offset moves them all", () => {
  expect(timed("[offset:+500]\n[00:02.00]A")[0].at).toBe(1.5);
});
test("nothing to read", () => {
  expect(timed()).toEqual([]);
  expect(timed("Just words\nwithout times")).toEqual([]);
  expect(timed("[00:01.00]\n[00:09.00]")).toEqual([]);
});
test("finds the line", () => {
  const l = timed("[00:01.00]A\n[00:03.00]B\n[00:05.00]C");
  expect([0, 1, 2.9, 3, 99].map((t) => lineAt(l, t))).toEqual([-1, 0, 0, 1, 2]);
});
