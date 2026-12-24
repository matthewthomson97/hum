// The words of a song, as Roon has them: each line with the moment it's sung, or simply the text.

export interface Line {
  /** Seconds into the song. */
  at: number;
  /** Empty where nothing is sung for a while. */
  text: string;
}
export interface Words {
  lrc?: string;
  text?: string;
  author?: string;
  publisher?: string;
}

const STAMP = /^\s*\[(\d+):(\d{1,2}(?:[.:]\d+)?)\]/;
/** A pause shorter than this isn't worth showing. */
const PAUSE = 6;

/** Reads timed words (LRC). A line can have several moments, and two lines the same one, such as a translation. */
export function timed(lrc = ""): Line[] {
  const all: Line[] = [];
  let shift = 0;
  for (let row of lrc.split(/\r?\n/)) {
    const by = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(row);
    if (by) shift = Number(by[1]) / 1000;
    const at: number[] = [];
    for (let m; (m = STAMP.exec(row)); row = row.slice(m[0].length)) at.push(Number(m[1]) * 60 + Number(m[2].replace(":", ".")));
    // Some have a moment for each word as well.
    const text = row.replace(/<\d+:\d+(?:\.\d+)?>/g, "").replace(/\s+/g, " ").trim();
    for (const a of at) all.push({ at: a, text });
  }
  const out: Line[] = [];
  for (const l of all.map((l) => ({ ...l, at: Math.max(0, l.at - shift) })).sort((a, b) => a.at - b.at)) {
    const last = out.at(-1);
    if (last && last.at === l.at && last.text && l.text) last.text += `\n${l.text}`;
    else if (last?.at === l.at && !l.text) continue;
    else if (last && !last.text) last.at === l.at || (l.text && l.at - last.at < PAUSE) ? out.splice(-1, 1, l) : l.text && out.push(l);
    else out.push(l);
  }
  if (!out.some((l) => l.text)) return [];
  if (out[0].text && out[0].at >= PAUSE) out.unshift({ at: 0, text: "" });
  return out;
}

/** Which line is being sung, or -1 before the first. */
export function lineAt(lines: Line[], at: number) {
  let lo = 0, hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].at <= at) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
