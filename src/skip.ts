// What the scroller at the side of a long list offers to jump to, and where it puts it.
import { called, type Sign } from "./groups";

/** A part of the list: where it starts and how much is in it. */
export type Mark = { from: number; n: number; short: string; /** What `short` leaves out, such as the year of a month. */ more?: string };
/** One that opens into smaller ones, like a decade into years. */
export type Part = Mark & { inside?: Mark[] };

type Run = { from: number; n: number; a: Sign; b: Sign };
const month3 = (at: number) => new Date(at * 1000).toLocaleDateString(undefined, { month: "short" });
const year = (at: number) => new Date(at * 1000).getFullYear();

function runsOf(n: number, sign: (i: number) => Sign): Run[] {
  const all: Run[] = [];
  for (let i = 0; i < n; i++) {
    const s = sign(i), o = all[all.length - 1];
    if (o && o.a.key === s.key) o.n++;
    else all.push({ from: i, n: 1, a: s, b: s });
  }
  // In Roon's own order a few can be out of place. Each part is offered once, where most of it is.
  const most = new Map<string, Run>();
  for (const r of all) if (r.n > (most.get(r.a.key)?.n ?? 0)) most.set(r.a.key, r);
  const kept = all.filter((r) => most.get(r.a.key) === r);
  if (kept[0]) kept[0].from = 0;
  return kept.map((r, k) => ({ ...r, n: (kept[k + 1]?.from ?? n) - r.from }));
}

/** What a part goes under while the scroller shows the large lines only. */
function above(s: Sign, now: number): { key: string; short: string } | undefined {
  if (s.kind === "year") return { key: `d${Math.floor(s.n! / 10)}`, short: `${Math.floor(s.n! / 10)}0s` };
  if (s.kind === "month") return { key: `y${year(s.n!)}`, short: String(year(s.n!)) };
  if (s.kind === "day") return { key: `m${year(s.n!)}-${new Date(s.n! * 1000).getMonth()}`, short: called({ ...s, kind: "month" }, { ...s, kind: "month" }, now) };
}
/** How many still read well without going under something larger. */
const FEW = 12;

/** The parts of a list of `n`, at most about `most`. What isn't in an order that has any goes by number. */
export function parts(n: number, sign: ((i: number) => Sign) | undefined, most: number, now = Date.now() / 1000): Part[] {
  let runs = sign ? runsOf(n, sign) : [];
  if (runs.length < 2) return numbered(n, Math.min(most, 16));
  const small = ({ from, n, a, b }: Run): Mark => {
    if (a.key === "none") return { from, n, short: "No date" };
    if (a.key === "0" && a.kind === "alone") return { from, n, short: "Not played" };
    if (a.key !== b.key) return { from, n, short: called(a, b, now) };
    if (a.kind === "letter") return { from, n, short: a.text! };
    if (a.key === "#") return { from, n, short: "#" };
    if (a.kind === "month") return { from, n, short: month3(a.n!), more: String(year(a.n!)) };
    if (a.kind === "day") return { from, n, short: new Date(a.n! * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" }), more: String(year(a.n!)) };
    return { from, n, short: a.kind === "year" ? String(a.n) : called(a, b, now) };
  };
  if (runs.length > FEW && runs.some((r) => above(r.a, now))) {
    const out: (Part & { key: string })[] = [];
    for (const r of runs) {
      const up = above(r.a, now), o = out[out.length - 1], m = small(r);
      if (up && o?.key === up.key) (o.n += r.n), o.inside!.push(m);
      else out.push(up ? { from: r.from, n: r.n, short: up.short, key: up.key, inside: [m] } : { ...m, key: "" });
    }
    return out.map(({ key: _, inside, ...p }) => (inside && inside.length > 1 ? { ...p, inside } : p));
  }
  if (runs.length > most) {
    const by = Math.ceil(runs.length / most), few: Run[] = [];
    runs.forEach((r, k) => {
      const o = few[few.length - 1];
      if (k % by && o.a.kind === r.a.kind && r.a.kind !== "alone") (o.n += r.n), (o.b = r.b);
      else few.push({ ...r });
    });
    runs = few;
  }
  // The few months of several years, each with its own.
  const years = new Set(runs.filter((r) => r.a.kind === "month").map((r) => year(r.a.n!))).size > 1;
  return runs.map(small).map(({ more, ...m }) => (more && years ? { ...m, short: `${m.short} ${more}` } : { ...m, more }));
}

function numbered(n: number, most: number): Mark[] {
  let step = 10;
  for (let k = 0; n / step > most; k++) step *= k % 3 === 1 ? 2.5 : 2;
  const out: Mark[] = [];
  for (let at = 0; at < n; at += step) {
    const from = Math.max(0, at - 1);
    out.push({ from, n: Math.min(n, at + step - 1) - from, short: (from + 1).toLocaleString() });
  }
  return out;
}

export type Dock = { h: number; /** The room each part has, */ slot: number; /** each of the others while one is open, */ aside: number; /** and each of those inside the open one. */ inner: number; /** How far the mouse reaches, and by how much what's beyond makes way. */ reach: number; give: number };
const EDGE = 10;
/** Fits parts with `inside` smaller ones each into `h`, leaving room at both ends for how much it grows. */
export function dock(inside: number[], h: number, big: number): Dock {
  const reach = Math.min(110, h / 5), n = Math.max(1, inside.length), most = Math.max(1, ...inside), top = n > 16 ? 31 : 40;
  let d = { h, slot: top, aside: top, inner: 28, reach, give: 0 };
  for (let k = 0; k < 12; k++) {
    const give = Math.min((Math.max(0.35, big / Math.min(d.slot, d.inner) - 1) * reach * 2) / Math.PI, h / 6), room = h - 2 * (give + EDGE), slot = Math.min(top, room / n);
    const aside = most > 1 && n > 1 ? Math.min(slot, Math.max(Math.min(slot, 7), (room - most * 28) / (n - 1))) : slot;
    d = { h, slot, aside, inner: Math.min(28, (room - aside * (n - 1)) / most), reach, give };
  }
  return d;
}
/** How high each part is, with each open by 0 to 1. */
export function heights(d: Dock, inside: number[], open: number[]) {
  const some = Math.min(1, Math.max(0, ...open));
  const low = d.slot + (d.aside - d.slot) * some;
  return inside.map((n, g) => low + open[g] * (Math.max(low, n * d.inner) - low));
}
/** Which part is at `y`, and how far into it, with the first one starting at `top`. */
export function hit(hs: number[], top: number, y: number) {
  let at = top;
  for (let g = 0; g < hs.length; g++) {
    if (y < at + hs[g] || g === hs.length - 1) return { g, part: Math.max(0, Math.min(0.9999, (y - at) / hs[g])) };
    at += hs[g];
  }
  return { g: 0, part: 0 };
}
/** Where the first part starts so that a place in one of them is at `y`, as far as it all stays in sight. */
export function topFor(d: Dock, hs: number[], hold?: { g: number; part: number; y: number }) {
  const all = hs.reduce((a, b) => a + b, 0), least = d.give + EDGE, most = d.h - d.give - EDGE - all;
  if (!hold || most < least) return (d.h - all) / 2;
  const before = hs.slice(0, hold.g).reduce((a, b) => a + b, 0) + hold.part * hs[hold.g];
  return Math.max(least, Math.min(most, hold.y - before));
}
/** Where what's at `y` goes with the mouse at `m`. What's under the mouse stays there. */
export const moved = (d: Dock, y: number, m: number, on = 1) => y + on * d.give * Math.sin((Math.PI / 2) * Math.max(-1, Math.min(1, (y - m) / d.reach)));
/** How near the mouse is, from 0 to 1. */
export const near = (d: Dock, y: number, m: number) => (Math.abs(y - m) >= d.reach ? 0 : Math.cos(((Math.PI / 2) * (y - m)) / d.reach) ** 2);
/** Takes `at` closer to `to`, the same distance however many pictures a second there are. */
export const ease = (at: number, to: number, dt: number, slow: number) => { const x = to + (at - to) * Math.exp(-dt / slow); return Math.abs(x - to) < 0.002 ? to : x; };
