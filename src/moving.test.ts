import { expect, test } from "vitest";
import { after, moveTo } from "./moving";
import type { QueueItem } from "./types";

const q = [1, 2, 3, 4, 5].map((id) => ({ queue_item_id: id })) as QueueItem[];
const put = (ids: number[], at: number) => {
  const c = moveTo(q, ids, at);
  return c && after(q, c).map((i) => i.queue_item_id).join("");
};

test("songs go where they're dropped", () => {
  expect(put([4], 1)).toBe("14235");
  expect(put([2], 5)).toBe("13452");
  expect(put([2], 3)).toBe("13245");
  // Several stay in the order of the queue, whichever was picked first, and can be apart.
  expect(put([5, 2], 3)).toBe("13254");
  expect(put([4, 2], 5)).toBe("13524");
});

test("what's playing stays first", () => {
  expect(put([3], 0)).toBe("13245");
  expect(put([1], 4)).toBeUndefined();
  expect(put([1, 5], 1)).toBe("15234");
});

test("nothing to do is nothing sent", () => {
  expect(put([3], 2)).toBeUndefined();
  expect(put([3], 3)).toBeUndefined();
  expect(put([2, 3], 1)).toBeUndefined();
  expect(put([9], 1)).toBeUndefined();
});

test("taking out and clearing", () => {
  expect(after(q, { remove: { ids: [2, 5] } }).map((i) => i.queue_item_id)).toEqual([1, 3, 4]);
  expect(after(q, "clear")).toEqual([q[0]]);
  expect(after(q, "empty")).toEqual([]);
});
