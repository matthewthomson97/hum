import { expect, test } from "vitest";
import { before } from "./before";
import type { Play } from "./types";

const play = (t: string, at: number, z = "Kitchen"): Play => ({ t, a: "Ida Lund", al: "Red Rooms", z, at });
const on = (t: string) => ({ line1: t, line2: "Ida Lund", line3: "Red Rooms" });
const names = (l: Play[]) => l.map((p) => p.t);

test("only this room's songs, the latest last, also from when it was grouped", () => {
  const h = [play("One", 1), play("Two", 2, "Study"), play("Three", 3, "Kitchen + 1"), play("Four", 4)];
  expect(names(before(h, "Kitchen"))).toEqual(["One", "Three", "Four"]);
  expect(names(before(h, "Kitchen + 2"))).toEqual(["One", "Three", "Four"]);
  expect(names(before(h, "Kitchen", undefined, 2))).toEqual(["Three", "Four"]);
});

test("the song that's on isn't one from before, but an earlier play of it is", () => {
  const h = [play("Fuse", 1), play("Mast Year", 2), play("Fuse", 3)];
  expect(names(before(h, "Kitchen", on("Fuse")))).toEqual(["Fuse", "Mast Year"]);
  expect(names(before(h, "Kitchen", on("Snow Line")))).toEqual(["Fuse", "Mast Year", "Fuse"]);
});
