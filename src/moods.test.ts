import { expect, test } from "vitest";
import { adopt, keep, known, previous, refreshed, shown } from "./moods";
import type { MoodList, MoodSong } from "./types";

const songs = (...t: string[]) => t.map((x) => ({ t: x, al: "", of: x, ref: { h: "albums", path: [] } }) as MoodSong);
const list = (id: string, more: Partial<MoodList> = {}): MoodList => ({ id, q: id, n: 2, songs: songs("a", "b", "c"), ...more });
const names = (l: MoodSong[]) => l.map((s) => s.t).join("");

test("the same request finds its list", () => {
  const l = [list("Loud and angry"), list("Rainy Sunday, slow")];
  expect(known(l, " loud and  angry! ")?.id).toBe("Loud and angry");
  expect(known(l, "Loud")).toBeUndefined();
});
test("lists from before count as saved", () => {
  const old = [{ q: "x", songs: songs("a", "b") }] as unknown as MoodList[];
  expect(adopt(old, () => "new")[0]).toMatchObject({ id: "new", saved: true, n: 2 });
  expect(adopt([list("y", { saved: false })], () => "new")[0]).toMatchObject({ id: "y", saved: false });
});
test("the oldest go, but never a saved one", () => {
  let l: MoodList[] = [list("saved", { saved: true })];
  for (let i = 0; i < 40; i++) l = keep(l, list(`${i}`));
  expect(l).toHaveLength(31);
  expect(l[0].id).toBe("39");
  expect(l.at(-1)!.id).toBe("saved");
  expect(keep(l, { ...l[3], n: 1 })[3]).toMatchObject({ id: l[3].id, n: 1 });
});
test("shorter, longer, refreshed and back", () => {
  const l = list("x");
  expect(names(shown(l))).toBe("ab");
  expect(names(shown({ ...l, n: 3 }))).toBe("abc");
  const two = refreshed(l, songs("d", "e"), true, 5);
  expect([names(two.songs), two.before!.map(names)]).toEqual(["de", ["abc"]]);
  const three = refreshed(two, songs("f"), false, 6);
  expect(names(previous(three).songs)).toBe("de");
  expect(names(previous(previous(three)).songs)).toBe("abc");
  expect(names(previous(previous(previous(three))).songs)).toBe("f");
  expect(previous(l)).toBe(l);
});
