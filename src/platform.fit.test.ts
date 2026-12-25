import { expect, test, vi } from "vitest";

test("on a Mac, notes written for Windows get its words, except about the two together", async () => {
  vi.stubGlobal("navigator", { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  vi.resetModules();
  const { fit } = await import("./platform");
  expect(fit("hum keeps this on your PC only. Ctrl + K")).toBe("hum keeps this on your Mac only. Cmd + K");
  expect(fit("The PC and the Mac can share your history")).toBe("The PC and the Mac can share your history");
  vi.unstubAllGlobals();
});
