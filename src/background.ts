// Slow work that's done ahead of time: one question at a time, with a pause after each, and only
// while there's nothing else going on. A page that waits for it goes first, without the pauses.
import { useEffect } from "react";
import { byHand, call } from "./api";
import { doing } from "./doing";
import { get } from "./store";

/** How long hum is left alone after it has started, and after anything you do. */
const SETTLE = 20000, QUIET = 2500, PAUSE = 600;

const line: { id: string; go: (quiet: boolean) => void }[] = [];
const open = new Map<string, number>(), must = new Set<string>();
let turning = false, running = false, wake = () => {};
/** When something was last done by hand, when the library was last being read, when a game was last asked about. */
let touched = 0, settled = 0, asked = -Infinity, held = false;

/** Whether it goes first: its page is open and looked at, not left there behind a game, or a mix is
 *  being played that isn't complete yet. */
const urgent = (id?: string) => (id ? must.has(id) || (open.has(id) && document.hasFocus()) : must.size > 0 || (open.size > 0 && document.hasFocus()));
const nap = (ms: number) => new Promise<void>((ok) => {
  const t = setTimeout(ok, ms);
  wake = () => (clearTimeout(t), ok());
});

/** How long to wait before the next one, or 0 for now. */
async function hush(): Promise<number> {
  const s = get(), now = performance.now();
  if (!s.ready || s.status.status !== "connected" || Object.values(s.indexing).some(Boolean)) return (settled = now), 3000;
  const left = Math.max(settled + SETTLE, touched + QUIET, byHand.at + QUIET) - now;
  if (left > 0) return left;
  if (byHand.now || s.job) return 1000;
  if (now - asked > 5000) {
    held = !!(await call("held").catch(() => null));
    asked = performance.now();
  }
  return held ? 15000 : 0;
}

async function turn() {
  if (turning) return wake();
  turning = true;
  while (line.length) {
    const first = line.findIndex((x) => urgent(x.id));
    if (first >= 0) {
      line.splice(first, 1)[0].go(false);
      continue;
    }
    // The page that's open has it to itself.
    const wait = running || urgent() ? 5000 : await hush();
    if (line.some((x) => urgent(x.id))) continue;
    if (wait) await nap(wait);
    else {
      running = true;
      line.shift()!.go(true);
    }
  }
  turning = false;
}

/** For the graphs in Settings, Usage. One question soon after another is the same stretch. */
let atWork = 0, rest: ReturnType<typeof setTimeout> | undefined, stop: (() => void) | null = null;
function busy(on: boolean) {
  atWork += on ? 1 : -1;
  clearTimeout(rest);
  if (on) stop ??= doing("discover");
  else if (!atWork) rest = setTimeout(() => (stop?.(), (stop = null)), 5000);
}

/** Asks one thing once it's its turn. `id` says which page it's for. */
export async function slowly<T>(id: string, ask: () => Promise<T>): Promise<T> {
  const quiet = await new Promise<boolean>((go) => (line.push({ id, go }), void turn()));
  busy(true);
  try {
    return await ask();
  } finally {
    busy(false);
    if (quiet) setTimeout(() => ((running = false), wake()), PAUSE);
  }
}

/** Sees it through whatever you do, until it's called again with false. */
export const insist = (id: string, on: boolean) => (on ? must.add(id) : must.delete(id), wake());
/** Puts what's for this page first, until it's called again with false. */
export function hurry(id: string, on: boolean) {
  const n = (open.get(id) ?? 0) + (on ? 1 : -1);
  if (n > 0) open.set(id, n);
  else open.delete(id);
  wake();
}
export const useHurry = (id: string) => useEffect(() => (hurry(id, true), () => hurry(id, false)), [id]);

/** Notices when you're busy. Moving the mouse doesn't count. */
export function watch() {
  const f = () => (touched = performance.now()), o = { passive: true, capture: true }, l = ["pointerdown", "keydown", "wheel"];
  const back = () => wake();
  l.forEach((e) => addEventListener(e, f, o));
  addEventListener("focus", back);
  return () => (removeEventListener("focus", back), l.forEach((e) => removeEventListener(e, f, o)));
}
