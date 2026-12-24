import { expect, test } from "vitest";
import { GROUNDS, laid } from "./grounds";
import { painted, speckle } from "./wash";

test("every fixed background is dark enough for white text, and black is fully black", () => {
  const fine = speckle();
  for (const id of Object.keys(GROUNDS)) for (const [w, h] of [[688, 288], [320, 180], [120, 200]]) {
    const px = painted(laid(id), w, h, 0.2, fine);
    let most = 0;
    for (let i = 0; i < px.length; i += 4) most = Math.max(most, 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]);
    expect(most, id).toBeLessThan(80);
    if (id === "black") expect(most).toBe(0);
  }
});
