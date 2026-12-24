import { expect, test } from "vitest";
// @ts-expect-error type error without @types/node package
import { readFileSync } from "node:fs";

const css: string = readFileSync(new URL("./glass.css", import.meta.url), "utf8");

// Every row that comes into a list would make the browser work out the whole page again (see onroot.ts).
test("no style looks through the whole page for something", () => {
  expect(css.length).toBeGreaterThan(50000);
  expect(css.replace(/\/\*[\s\S]*?\*\//g, "").match(/(?:^|[\s,}>+~])(?::root|#root|html|body|\.app|main|\.lib|\.rows|\.run)?(?:\[[^\]]*\])*:has\([^{]*/gm) ?? []).toEqual([]);
});
