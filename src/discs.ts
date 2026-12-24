// How an album's own facts are said: its discs, the day it came out and how long it takes.

/** The songs disc by disc, from their numbers in Roon: "2-7" is the seventh of the second. With only
 *  one there's no need to say so. */
export function discs(numbers: (string | undefined)[]): { disc?: string; from: number; n: number }[] {
  const out: { disc?: string; from: number; n: number }[] = [];
  numbers.forEach((x, i) => {
    const disc = /^(\d+)-/.exec(x ?? "")?.[1], last = out[out.length - 1];
    if (last && (last.disc === disc || !disc)) last.n++;
    else out.push({ disc, from: i, n: 1 });
  });
  return out.length > 1 ? out : numbers.length ? [{ from: 0, n: numbers.length }] : [];
}

/** 20250124 as "24 January 2025". Some only have a year, or a year and a month. */
export function released(day: number | undefined, lang?: string): string | undefined {
  if (!day) return;
  const [y, m, d] = [Math.floor(day / 10000), Math.floor(day / 100) % 100, day % 100];
  return m ? new Date(y, m - 1, d || 1).toLocaleDateString(lang, { ...(d && { day: "numeric" }), month: "long", year: "numeric" }) : String(y);
}

/** "43 minutes", "1 hour 14 minutes". */
export function lasting(seconds: number | undefined): string | undefined {
  if (!seconds) return;
  const all = Math.max(1, Math.round(seconds / 60)), h = Math.floor(all / 60), m = all % 60, of = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return [h && of(h, "hour"), m && of(m, "minute")].filter(Boolean).join(" ");
}
