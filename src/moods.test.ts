import { expect, test } from "vitest";
import { adopt, changes, keep, known, previous, refreshed, shown, signOf, swapped } from "./moods";
import type { MoodList, MoodSong, MoodState } from "./types";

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
test("a list that builds goes up, with the best songs in it", () => {
  const s = (t: string, who: string, e: number) => ({ ...songs(t)[0], of: `${t}\u0001${who}`, e });
  const l = list("x", { way: "up", n: 4, songs: [s("a", "one", 9), s("b", "one", 9), s("c", "two", 2), s("d", "one", 5), s("e", "three", 1)] });
  expect(names(shown(l))).toBe("cdab");
  expect(names(shown({ ...l, n: 5 }))).toBe("ecdab");
  expect(names(shown({ ...l, n: 5, way: "down" }))[0]).toBe("a");
  expect(names(shown({ ...l, way: "even" }))).toBe("abcd");
});
test("a new song makes way for another", () => {
  const l = list("x", { spare: songs("s") }), one = swapped(l, l.songs[1]);
  expect(names(one.songs)).toBe("asc");
  expect(names(swapped(one, one.songs[1]).songs)).toBe("ac");
});

test("the sign in the title bar", () => {
  const m = (more: Partial<MoodState> = {}): MoodState => ({ stage: "ready", done: 0, size: 200, old: false, rated: 10, albums: 20, rating: true, on: true, paused: null, game: null, anyway: false, loaded: true, making: false, enough: true, ...more });
  const says = (...a: Parameters<typeof signOf>) => signOf(...a)?.text;
  expect(says(m(), false)).toBe("Rating albums");
  expect(says(m(), true)).toBe("Making a playlist");
  expect(says(m(), false, "Calm")).toBe("Playlist ready");
  expect(says(m({ stage: "getting", done: 87 }), false)).toBe("Model 43%");
  // A game has the graphics card, until it's told otherwise.
  expect(signOf(m({ paused: "game", game: "Tide Runner" }), true)).toMatchObject({ text: "Playlist waits", title: "Waiting for Tide Runner", waits: true });
  expect(says(m({ paused: "game", game: "Tide Runner" }), false)).toBe("Paused for a game");
  expect(says(m({ game: "Tide Runner", anyway: true }), true)).toBe("Making a playlist");
  // Nothing to do, or paused by hand.
  expect(says(m({ rated: 20, game: "Tide Runner" }), false)).toBeUndefined();
  expect(says(m({ paused: "you" }), false)).toBeUndefined();
  expect(says(null, true)).toBeUndefined();
});
test("only what changed is passed on", () => {
  const [a, b, c] = [list("a"), list("b"), list("c")], more = { ...b, saved: true };
  expect(changes([a, b, c], [a, more])).toEqual({ put: [more], gone: ["c"] });
  expect(changes([a, b], [a, b])).toEqual({ put: [], gone: [] });
});
