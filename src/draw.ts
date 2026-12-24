// The order for Shuffle. Every song in the list has the same chance, but one that was heard or skipped
// lately has a smaller one, which grows back over four weeks. It isn't left out, so in a short list
// it still comes round. After that, songs by the same person are kept apart.
import { heardKey } from "./logic";
import type { Item, Play } from "./types";

const DAY = 86400, WEEKS = 28 * DAY;
/** What's left of the chance of a song heard just now. */
const LEAST = 0.02;
/** So many others between two songs by one person, where there are enough. */
const APART = 8;
/** How far down the order to look for someone else: further would undo what the chances did. */
const LOOK = 200;

/** The chance of a song last heard so long ago, next to one that wasn't heard in weeks: a sixteenth
 *  after a week, a quarter after two, about half after three. */
export const chance = (ago: number) => Math.max(LEAST, Math.min(1, Math.max(0, ago) / WEEKS) ** 2);

/** When each song was last put on, by its name: heard or skipped, in whatever room and from wherever. */
export function lastOn(history: Play[], skips: Play[], now: number): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of [...history, ...skips]) if (p.at > now - WEEKS) {
    const k = heardKey({ i: 0, t: p.t, s: p.a }, "songs");
    out.set(k, Math.max(out.get(k) ?? 0, p.at));
  }
  return out;
}

/** All of them once, the likeliest first. */
export function draw(l: Item[], last: Map<string, number>, now: number, random = Math.random): Item[] {
  // Taking them out of a hat one by one, with tickets by their chance, comes down to sorting by this.
  const order = l.map((i) => {
    const at = last.get(heardKey(i, "songs"));
    return [Math.log(1 - random()) / (at === undefined ? 1 : chance(now - at)), i] as const;
  }).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
  return apart(order);
}

/** Who each is by. Roon names everyone on a song, so it's the one with the most songs in this list. */
function whose(l: Item[]): string[] {
  const names = l.map((i) => (i.s ?? "").split(/, | \/ /)), n = new Map<string, number>();
  for (const x of names) for (const a of new Set(x)) n.set(a, (n.get(a) ?? 0) + 1);
  return names.map((x) => x.reduce((a, b) => (n.get(b)! > n.get(a)! ? b : a)));
}

function apart(l: Item[]): Item[] {
  const by = whose(l), left = new Map<string, number>(), at = new Map<string, number>(), out: Item[] = [];
  for (const a of by) left.set(a, (left.get(a) ?? 0) + 1);
  const wait = l.map((_, n) => n);
  const take = (k: number) => {
    const [n] = wait.splice(k, 1), a = by[n];
    left.set(a, left.get(a)! - 1);
    at.set(a, out.length);
    out.push(l[n]);
  };
  const gap = (a: string) => (at.has(a) ? out.length - at.get(a)! : Infinity);
  // Without a name there's nobody to keep apart.
  const far = Math.min(APART, left.size - 1);
  let most: [string, number] = ["", 0], top = Math.max(0, ...left.values());
  while (wait.length) {
    // Someone with half of what's left has to come every other time, or they'd end up in a row.
    // Counting only starts once that's possible.
    if (top * 2 > wait.length) most = [...left].reduce((a, b) => (b[1] > a[1] ? b : a)), (top = most[1]);
    if (top * 2 > wait.length && gap(most[0]) > 1) {
      take(wait.findIndex((n) => by[n] === most[0]));
      continue;
    }
    let best = 0, room = 0;
    for (let k = 0; k < Math.min(LOOK, wait.length) && room <= far; k++) {
      const a = by[wait[k]], g = a ? gap(a) : Infinity;
      if (g > room) [best, room] = [k, g];
    }
    take(best);
  }
  return out;
}
