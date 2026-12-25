import { expect, test, vi } from "vitest";
import type { Item, Page, Ref } from "./types";

// A Roon with one album, of which two songs were added. `finds` says what it answers to a search.
const TITLES = ["Lanterns", "Slow Tide", "Paper Boats", "Harbour", "Low Water", "Driftwood"], AL = "Lanterns (Deluxe)", BY = "Orla";
const songs = (l: number[], name = (t: string) => t): Item[] => l.map((n, i) => ({ i: i + 1, t: `${n}. ${name(TITLES[n - 1])}`, s: BY, h: "action_list" }));
type Album = { t: string; items: Item[] };
const mine: Album = { t: AL, items: songs([1, 3]) }, all: Album = { t: AL, items: songs([1, 2, 3, 4, 5, 6]) };
let finds: (q: string) => Album[] = () => [], down = false, asked: string[] = [], noted: string[] = [];
const state = { lists: { albums: { items: [{ i: 0, t: AL, s: BY, k: "c1", h: "list" }] } }, history: [], looked: 0 };
const page = (ref: Ref, a: Album): Page => ({ ref, title: a.t, subtitle: BY, items: a.items, total: a.items.length }) as Page;
vi.mock("./api", () => ({
  call: async (cmd: string, a: { q: string; ref: Ref }) => {
    if (down) throw new Error("Roon took too long to answer.");
    if (cmd === "search") return asked.push(a.q), { q: a.q, best: null, groups: [{ title: "Albums", step: { t: "Albums" }, items: finds(a.q).map((x, i) => ({ i, t: x.t, s: BY, k: "c1", h: "list" })) }] };
    return page(a.ref, finds(a.ref.input!)[a.ref.path[1].i!]);
  },
}));
vi.mock("./store", () => ({ get: () => state, set: (x: object) => Object.assign(state, x), note: (t: string) => noted.push(t), openAlbumPage: async () => page({ h: "albums", path: [{ i: 0, t: AL }] }, mine) }));
vi.mock("./things", () => ({ playable: () => true, playSong: async () => true, under: (r: Ref, i: Item): Ref => ({ ...r, path: [...r.path, { i: i.i, t: i.t, s: i.s }] }) }));
const { whole } = await import("./record");
const line = { t: "Paper Boats", a: `${BY}, A Guest`, al: AL };
const names = (r: Awaited<ReturnType<typeof whole>>) => r?.tracks.map((i) => i.t.replace(/^\d+\. /, ""));

test("the whole album, when it looks just like the library's part of it", async () => {
  finds = () => [mine, all];
  const r = await whole(line);
  expect(names(r)).toEqual(TITLES);
  expect(r).toMatchObject({ kind: "album", short: false, have: [true, false, true, false, false, false], less: { of: "mine" } });
});
test("Roon finding it only without the guest and the edition", async () => {
  asked = [];
  finds = (q) => (q === "Lanterns orla" ? [all] : []);
  expect(names(await whole(line))).toEqual(TITLES);
  expect(asked).toContain("Lanterns orla");
});
test("a search with only the library's part doesn't end it, nor does a short edition", async () => {
  finds = (q) => (q === AL ? [all] : [mine, { t: "Lanterns", items: songs([1, 2, 3]) }]);
  expect(names(await whole(line))).toEqual(TITLES);
});
test("another edition when that's all there is", async () => {
  finds = () => [{ t: "Lanterns", items: songs([1, 2, 3, 4, 5]) }];
  expect(names(await whole(line))).toEqual(TITLES.slice(0, 5));
});
test("songs with a longer name on the whole album aren't there twice", async () => {
  finds = () => [{ t: AL, items: songs([1, 2, 3, 4, 5, 6], (t) => `${t} (Album Version)`) }];
  const r = await whole(line);
  expect(r!.tracks).toHaveLength(6);
  expect(r!.have).toEqual([true, false, true, false, false, false]);
});
test("says so when the rest can't be found, also when Roon doesn't answer", async () => {
  noted = [];
  finds = () => [mine];
  expect(await whole(line)).toMatchObject({ kind: "songs", short: true, tracks: { length: 2 } });
  down = true;
  expect(await whole(line)).toMatchObject({ kind: "songs", short: true });
  down = false;
  expect(noted[0]).toContain("2 songs in the library, 2 at most in Roon");
  expect(noted.join()).not.toMatch(/Lanterns|Orla/i);
});
