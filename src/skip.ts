// What the scroller at the side of a long list offers to jump to, and where it puts it.
import { called, month, type Sign } from "./groups";

/** A part of the list: where it starts and how much is in it. */
export type Mark = { from: number; n: number; /** For when it's small. */ short: string; /** Under the mouse. */ full: string; /** Named also away from the mouse, `rest` when that has another name. */ major?: boolean; rest?: string };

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

const yearly = (s: Sign): Sign => (s.kind === "month" ? { key: `y${year(s.n!)}`, kind: "year", n: year(s.n!) } : s);
const monthly = (s: Sign, now: number): Sign => (s.kind === "day" ? month(s.n, "", now) : s);

/** At most `most` parts for a list of `n`. What isn't in an order that has any goes by number. */
export function marks(n: number, sign: ((i: number) => Sign) | undefined, most: number, now = Date.now() / 1000): Mark[] {
  let runs = sign ? runsOf(n, sign) : [];
  if (runs.length < 2) return numbered(n, Math.min(most, 16));
  for (const wider of [(s: Sign) => monthly(s, now), yearly]) if (runs.length > most) runs = runsOf(n, (i) => wider(sign!(i)));
  if (runs.length > most) {
    const by = Math.ceil(runs.length / most), few: Run[] = [];
    runs.forEach((r, k) => (k % by && few[few.length - 1].a.kind === r.a.kind && r.a.kind !== "alone" ? ((few[few.length - 1].n += r.n), (few[few.length - 1].b = r.b)) : few.push({ ...r })));
    runs = few;
  }
  let last = 0;
  return runs.map(({ from, n, a, b }) => {
    const full = called(a, b, now), of = { from, n };
    // Several in one: small, there's only room for the first.
    if (a.key !== b.key) return { ...of, short: a.text ?? (a.kind === "day" ? full : a.kind === "month" ? String(year(a.n!)) : String(a.n)), full, major: true };
    if (a.kind === "letter") return { ...of, short: a.text!, full: a.text!, major: true };
    if (a.key === "#") return { ...of, short: "#", full: "#", major: true };
    if (a.kind === "plays" || a.kind === "count" || a.kind === "year") return { ...of, short: String(a.n), full, major: true };
    if (a.kind === "month") {
      const y = year(a.n!), first = y !== last;
      last = y;
      return { ...of, short: month3(a.n!), full, major: first, rest: String(y) };
    }
    return { ...of, short: full, full, major: true };
  });
}

function numbered(n: number, most: number): Mark[] {
  let step = 10;
  for (let k = 0; n / step > most; k++) step *= k % 3 === 1 ? 2.5 : 2;
  const out: Mark[] = [];
  for (let at = 0; at < n; at += step) {
    const from = Math.max(0, at - 1), t = (from + 1).toLocaleString();
    out.push({ from, n: Math.min(n, at + step - 1) - from, short: t, full: t, major: true });
  }
  return out;
}

export type Dock = { /** Where the first part starts. */ top: number; /** The room each has. */ slot: number; /** How far the mouse reaches, and by how much what's beyond makes way. */ reach: number; give: number };
/** Fits `n` parts into `h`, leaving room at both ends for how much it grows. */
export function dock(n: number, h: number, big: number): Dock {
  const reach = Math.min(110, h / 5);
  let slot = 31, give = 0;
  for (let k = 0; k < 12; k++) {
    give = (Math.max(0.35, big / slot - 1) * reach * 2) / Math.PI;
    give = Math.min(give, h / 5);
    slot = Math.min(31, (h - 20 - give * 2) / n);
  }
  return { top: (h - slot * n) / 2, slot, reach, give };
}
/** Where what's at `y` goes with the mouse at `m`. What's under the mouse stays there. */
export const moved = (d: Dock, y: number, m: number, on = 1) => y + on * d.give * Math.sin((Math.PI / 2) * Math.max(-1, Math.min(1, (y - m) / d.reach)));
/** How near the mouse is, from 0 to 1. */
export const near = (d: Dock, y: number, m: number) => (Math.abs(y - m) >= d.reach ? 0 : Math.cos(((Math.PI / 2) * (y - m)) / d.reach) ** 2);
