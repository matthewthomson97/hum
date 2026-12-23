import { beforeEach, expect, test, vi } from "vitest";
const state = { ready: true, status: { status: "connected" }, indexing: {}, job: null as unknown }, hand = { now: 0, at: -Infinity };
let game = false;
const said: boolean[] = [];
vi.stubGlobal("document", { hasFocus: () => true });
vi.mock("./store", () => ({ get: () => state }));
vi.mock("./api", () => ({ byHand: hand, call: async (cmd: string, a: { on: boolean }) => (cmd === "doing" ? said.push(a.on) : game ? "game" : null) }));
const { hurry, slowly } = await import("./background");

beforeEach(() => void vi.useFakeTimers());
test("one at a time once it's quiet, and at once for the page that's open", async () => {
  const log: string[] = [], ask = (id: string, n: string) => slowly(id, async () => (log.push(n), await new Promise((ok) => setTimeout(ok, 1000)), log.push(`${n} done`)));
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
  void ask("a", "1"), void ask("b", "2"), void ask("a", "3");
  await pass(15000);
  expect(log).toEqual([]);
  while (!log.length) await pass(100);
  expect(log).toEqual(["1"]);
  // A page that's opened doesn't wait for the pauses.
  hurry("a", true);
  await pass(1);
  expect(log).toEqual(["1", "3"]);
  await pass(30000);
  expect(log).toEqual(["1", "3", "1 done", "3 done"]);
  game = true;
  hurry("a", false);
  await pass(60000);
  expect(log).toHaveLength(4);
  game = false;
  await pass(16000);
  expect(log.slice(4)).toEqual(["2", "2 done"]);
  // Something you do comes first.
  hand.at = performance.now();
  void ask("b", "4");
  await pass(2000);
  expect(log).toHaveLength(6);
  await pass(2000);
  expect(log.slice(6)).toEqual(["4", "4 done"]);
  // The graphs in Usage show two stretches: what followed soon after is in the same one.
  await pass(6000);
  expect(said).toEqual([true, false, true, false]);
});
