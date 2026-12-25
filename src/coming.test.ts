import { expect, test } from "vitest";
import { foundNew, withComing } from "./coming";
import { sort, type Sort } from "./logic";

test("what came of looking for new music", () => {
  expect(foundNew(0, 0, "tracks")).toBe("Up to date");
  expect(foundNew(1, 0, "albums")).toBe("1 new album");
  expect(foundNew(0, 2, "tracks")).toBe("2 songs on the way from TIDAL");
  expect(foundNew(3, 1, "tracks")).toBe("3 new songs, 1 on the way from TIDAL");
});

test("what's on its way is in the list where it belongs", () => {
  const items = ["Apple", "Birch", "Dune", "Elm"].map((t, i) => ({ i, t, s: "Ann" }));
  const at = { h: "search", input: "Cedar", path: [{ t: "Tracks" }, { i: 0, t: "Cedar" }] };
  const l = withComing({ items, added: [5, 9, 7, 6], at: 0, total: 4 }, [
    { t: "Cedar", s: "Bo", al: "Woods", at: 8, best: "LOSSLESS", found: { item: { i: 0, t: "Cedar", s: "Bo", h: "action_list" }, at } },
    { t: "Not found", s: "Bo", at: 9, found: null },
  ]);
  const by = (how: Sort) => sort(l.items, how, false, { kind: "tracks", seen: l.added, dated: true }).map((i) => i.t);
  expect(by("roon")).toEqual(["Apple", "Birch", "Cedar", "Dune", "Elm"]);
  expect(by("added")).toEqual(["Birch", "Cedar", "Dune", "Elm", "Apple"]);
  const c = l.items.find((i) => i.t === "Cedar")!;
  expect([c.at, c.on, l.best![c.i]]).toEqual([at, "Woods", "LOSSLESS"]);
  expect(new Set(l.items.map((i) => i.i)).size).toBe(5);
});
