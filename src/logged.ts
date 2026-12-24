// What "Copy details" makes of the settings and the log. See details.ts.

type Missed = { what?: unknown; roon?: { song?: unknown } };

/** The settings as they are, except that lists only say how long they are: they can hold thousands
 *  of names. Longer texts only say that they're there. */
export function settled(all: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(all)) {
    // One for each playlist, by its name.
    if (k.startsWith("sort.in.")) continue;
    if (k === "queue.missed") out[k] = ((v ?? []) as Missed[]).map(({ what: _, roon, ...m }) => ({ ...m, roon: roon && { ...roon, song: undefined } }));
    else if (k === "queue.look") out[k] = v;
    else if (k === "host" || k === "tidal.id") out[k] = v ? "set" : "";
    else if (v && typeof v === "object") out[k] = `${Object.keys(v).length} in it`;
    else out[k] = typeof v === "string" && v.length > 16 ? "set" : v;
  }
  return out;
}

const two = (n: number, l = 2) => String(n).padStart(l, "0");
/** Each line of the log starts with a moment. This makes it the time on the clock here. */
export const timed = (log: string) =>
  log.replace(/^\d{13}(?= )/gm, (ms) => {
    const d = new Date(Number(ms));
    return `${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}.${two(d.getMilliseconds(), 3)}`;
  });
