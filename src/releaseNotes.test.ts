import { expect, test } from "vitest";
import { releasesOn } from "./releaseNotes";

test("each system shows what changed there", () => {
  const all = [
    { version: "3", date: "", headline: { windows: "W", mac: "M" }, notes: ["both", { mac: "only there" }, { windows: "this way", mac: "that way" }] },
    { version: "2", date: "", headline: "Mac things", notes: [{ mac: "a fix" }] },
    { version: "1", date: "", headline: "Big", groups: [{ title: "A", gist: "", notes: [{ windows: "x" }] }, { title: "B", gist: "", notes: ["y"] }] },
  ];
  const on = (s: "windows" | "mac") => releasesOn(s, all).map((r) => [r.version, r.headline, r.notes ?? r.groups!.map((g) => [g.title, ...g.notes])]);
  expect(on("windows")).toEqual([["3", "W", ["both", "this way"]], ["1", "Big", [["A", "x"], ["B", "y"]]]]);
  expect(on("mac")).toEqual([["3", "M", ["both", "only there", "that way"]], ["2", "Mac things", ["a fix"]], ["1", "Big", [["B", "y"]]]]);
});

test("every version has a headline on the systems it's shown on", () => {
  for (const s of ["windows", "mac"] as const) expect(releasesOn(s).filter((r) => !r.headline)).toEqual([]);
});
