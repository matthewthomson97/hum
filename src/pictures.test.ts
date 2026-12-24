import { expect, test } from "vitest";
import { behind, bubbles, fan, scattered, sleeves, tiled, type Placed } from "./pictures";

const l = Array.from({ length: 30 }, (_, i) => `k${i}`);
const all: [string, (wide: number) => Placed[]][] = [["behind", (w) => behind(l, w)], ["fan", (w) => fan(l, w)], ["tiled", (w) => tiled(l, w)], ["bubbles", (w) => bubbles(l, w)], ["other bubbles", (w) => bubbles(l, w, 1)], ["sleeves", (w) => sleeves(l, w)], ["scattered", (w) => scattered(l, w)]];

test.each(all)("%s fills a tile of any shape, and stays on it", (_, draw) => {
  for (const wide of [110, 130, 160, 190, 240, 320, 420, 560]) {
    const p = draw(wide), left = Math.min(...p.map((x) => x.x - x.w / 2)), right = Math.max(...p.map((x) => x.x + x.w / 2));
    expect(left).toBeGreaterThan(-6);
    expect(right).toBeLessThan(wide + 6);
    expect((right - left) / wide).toBeGreaterThan(0.68);
    const tall = Math.max(...p.map((x) => x.y + x.w / 2)) - Math.min(...p.map((x) => x.y - x.w / 2));
    expect(tall).toBeGreaterThan(wide < 130 ? 58 : 70);
    expect(tall).toBeLessThan(106);
  }
});
test("nothing found yet is no reason to fail", () => {
  for (const draw of [behind, fan, tiled, bubbles, sleeves, scattered]) expect(draw([], 180).length).toBeGreaterThan(0);
});
