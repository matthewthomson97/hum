import { expect, test } from "vitest";
import { foundNew } from "./coming";

test("what came of looking for new music", () => {
  expect(foundNew(0, 0, "tracks")).toBe("Up to date");
  expect(foundNew(1, 0, "albums")).toBe("1 new album");
  expect(foundNew(0, 2, "tracks")).toBe("2 songs on the way from TIDAL");
  expect(foundNew(3, 1, "tracks")).toBe("3 new songs, 1 on the way from TIDAL");
});
