import { expect, test } from "vitest";
import { columns, flipLyrics, flipQueue, isRoomy } from "./raised";

const shut = { popup: null, lyricsOpen: false, queueOpen: false, now: false };

test("only takes the queue's place when it's set to", () => {
  const s = { ...shut, popup: "rooms", queueOpen: true };
  expect(columns(s, "tint", false)).toEqual({ panel: null, queue: true });
  expect(columns(s, "side", false)).toEqual({ panel: "rooms", queue: false });
  expect(columns(s, "side", true)).toEqual({ panel: "rooms", queue: true });
});

test("the other popups never go to the side", () => {
  expect(columns({ ...shut, popup: "records", lyricsOpen: true }, "side", false).panel).toBe("lyrics");
  expect(columns({ ...shut, lyricsOpen: true, now: true }, "side", false).panel).toBe(null);
});

test("the queue comes forward, and is back after what hid it", () => {
  const words = { ...shut, lyricsOpen: true, queueOpen: true };
  const queue = { ...words, ...flipQueue(words, "side", false) };
  expect(columns(queue, "side", false)).toEqual({ panel: null, queue: true });
  const again = { ...queue, ...flipLyrics(queue, "side", false) };
  expect(columns(again, "side", false)).toEqual({ panel: "lyrics", queue: false });
  expect(columns({ ...again, ...flipLyrics(again, "side", false) }, "side", false)).toEqual({ panel: null, queue: true });
});

test("with room for both, each button is only about its own", () => {
  const both = { ...shut, lyricsOpen: true, queueOpen: true };
  expect(flipQueue(both, "side", true)).toEqual({ queueOpen: false });
  expect(flipLyrics({ ...both, popup: "sleep" }, "side", true)).toEqual({ lyricsOpen: true, popup: null });
  expect(flipQueue({ ...both, queueOpen: false }, "tint", false)).toEqual({ queueOpen: true });
});

test("an ultrawide window is roomy, a maximised normal one isn't", () => {
  expect(isRoomy(3440, 1392)).toBe(true);
  expect(isRoomy(2293, 928)).toBe(true);
  expect(isRoomy(2560, 1392)).toBe(false);
  expect(isRoomy(1200, 500)).toBe(false);
});
