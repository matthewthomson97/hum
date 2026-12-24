import { expect, test } from "vitest";
import { span, type Span } from "./span";

test("before scrolling, only what's in sight and two rows more", () => {
  expect(span(0, 1000, 50, 5000)).toEqual({ from: 0, to: 22 });
  expect(span(0, 1000, 50, 3)).toEqual({ from: 0, to: 3 });
  expect(span(0, 1000, 50, 0)).toEqual({ from: 0, to: 0 });
});

test("scrolled bit by bit, it gets further ahead without many rows at once, and never misses one", () => {
  let was: Span = span(0, 1000, 50, 5000), most = 0;
  for (let y = 0; y < 20000; y += 37) {
    const now = span(y, 1000, 50, 5000, was);
    most = Math.max(most, now.to - was.to);
    expect(now.from * 50).toBeLessThanOrEqual(y);
    expect(now.to * 50).toBeGreaterThanOrEqual(y + 1000);
    was = now;
  }
  expect(most).toBeLessThanOrEqual(3);
  expect(was.to * 50).toBeGreaterThanOrEqual(19980 + 1000 + 400);
});

test("standing still, it ends up the same each time", () => {
  let was = span(9000, 1000, 50, 5000);
  for (let i = 0; i < 20; i++) was = span(9000, 1000, 50, 5000, was);
  expect(span(9000, 1000, 50, 5000, was)).toEqual(was);
});

test("after a jump it starts anew, and at the end it stops", () => {
  expect(span(100000, 1000, 50, 5000, { from: 0, to: 30 })).toEqual({ from: 1998, to: 2022 });
  expect(span(249000, 1000, 50, 5000, { from: 4970, to: 5000 }).to).toBe(5000);
  // A list that got shorter meanwhile.
  expect(span(249000, 1000, 50, 10, { from: 4970, to: 5000 })).toEqual({ from: 10, to: 10 });
});
