import { expect, test } from "vitest";

// Windows takes "./disc" and "./Disc" for the same file, whatever their endings, so the build fails there and nowhere else.
test("no two files differ only by capitals", () => {
  const names = [...new Set(Object.keys(import.meta.glob("./**/*")).map((f) => f.replace(/\.[^/]*$/, "").replace(/^\.\//, "")))];
  expect(names.length).toBeGreaterThan(20);
  const seen = new Map<string, string>();
  for (const n of names) expect(seen.get(n.toLowerCase()) ?? n).toBe(n), seen.set(n.toLowerCase(), n);
});
