// Before anything is scrolled, only whole rows show. Covers get a size at which some number of rows
// fills the page exactly; lists of songs get a little more air. What comes after the last whole row
// stays hidden until somebody scrolls, and then the page fades out at its end as usual.

/** Kept free under the last row, for the arrow that says there's more. */
export const FOOT = 26;

export type Lined = { cols: number; cw: number; /** From one column to the next. */ step: number; /** From one row to the next. */ rh: number; /** Rows that show at once. */ rows: number };

/** The size nearest to `want` at which whole rows of covers fill `room`. `under` is what a row takes
 *  besides the cover's own height, `least` the narrowest somebody wants them. What's left over goes
 *  between the columns or the rows. Nothing when not even one row fits. */
export function lineup(inner: number, room: number, want: number, least: number, under: number, gap: number): Lined | null {
  const low = Math.max(120, least * 0.74), high = Math.max(want, least) * 1.4;
  let best: Lined | null = null, off = Infinity;
  for (let rows = 1; room / rows - under >= low; rows++) {
    const tall = room / rows - under;
    for (let cols = 1; ; cols++) {
      const wide = (inner - gap * (cols - 1)) / cols, cw = Math.floor(Math.min(tall, wide));
      if (cw < low) break;
      if (cw > high) continue;
      const spare = Math.max(0, tall - cw) + Math.max(0, wide - cw), far = Math.abs(Math.log(cw / want)) + (1.4 * spare) / cw;
      if (far < off) (off = far), (best = { cols, cw, step: cols > 1 ? (inner - cw) / (cols - 1) : 0, rh: room / rows, rows });
    }
  }
  return best;
}

/** The widest covers can be for whole strips of them to fill `room`: `n` strips under each other, each
 *  with a line or two under its covers (`under`) and `between` them a title. */
export function stacked(room: number, n: number, want: number, under: number, between: number) {
  let best = 0;
  for (let k = 1; k <= n; k++) {
    const cw = (room + between) / k - between - under;
    if (cw > want * 0.62 && cw < want * 1.25 && (!best || Math.abs(Math.log(cw / want)) < Math.abs(Math.log(best / want)))) best = cw;
  }
  return best || undefined;
}

/** How high each row of a list gets for whole ones to fill `room`. */
export function evenly(room: number, rh: number) {
  const rows = Math.floor(room / rh);
  return rows < 3 ? rh : room / rows;
}

/** Where to stop showing a page of all sorts, so that nothing in it is cut: above the first thing
 *  that wouldn't be there whole. `parts` are their tops and bottoms. */
export function lastWhole(parts: [number, number][], h: number) {
  let at = h, was;
  do {
    was = at;
    for (const [top, bottom] of parts) if (top < at - 1 && bottom > at + 1) at = top;
  } while (at < was);
  return at;
}

/** What the bar for selected songs takes from a page. Its rows keep their places when that comes up. */
export const selbar = (el?: Element) => (el?.closest(".queuebox")?.querySelector<HTMLElement>(".selbar") ?? document.querySelector<HTMLElement>("main .selbar"))?.offsetHeight ?? 0;
