import { expect, test } from "vitest";
import { isMqaList, mqaOf } from "./mqa";
import type { Play } from "./types";

const play = (t: string, al: string, m?: boolean, at = 1): Play => ({ t, a: "Glades / A Producer", al, z: "PC", at, m });
test("a song is MQA when Roon found it in there, or else by its album or the playlist", () => {
  const l = [play("Crush", "Planetarium", true), play("Fuse", "Planetarium", false), play("Old", "Before")];
  const is = (t: string, al?: string, listed: string[] = []) => mqaOf(l, listed.map((t) => ({ t, a: "Glades", at: 0 })), { t, a: "Glades", al });
  expect(is("Crush")).toMatch(/last played/);
  expect(is("Old", "Before")).toBeUndefined();
  expect(is("Old", "Before", ["Old"])).toMatch(/playlist/);
  // Having heard the song itself says more than the playlist or the album.
  expect(is("Fuse", "Planetarium", ["Fuse"])).toBeUndefined();
  expect(mqaOf([play("Fuse", "Planetarium", false), play("Crush", "Planetarium", true)], [], { t: "Third", a: "Glades", al: "Planetarium" })).toMatch(/Probably/);
  expect(mqaOf([...l, play("Crush", "Planetarium", false, 2)], [], { t: "Crush", a: "Glades", al: "Planetarium" })).toBeUndefined();
  expect(mqaOf(l, [], { t: "Crush", a: "Jennifer Paige" })).toBeUndefined();
});
test("only a playlist named just that counts", () => {
  expect(["MQA", "mqa ", "No MQA", "MQA 2"].map((t) => isMqaList({ i: 0, t }))).toEqual([true, true, false, false]);
});
