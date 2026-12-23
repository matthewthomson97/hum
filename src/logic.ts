// The sums and sorting behind the screens, kept apart from them so they can be tested.
import type { Item, Kind, Play, QueueItem, Route, SignalPath, Zone } from "./types";

export function time(s: number | undefined | null) {
  if (s == null || !isFinite(s) || s < 0) return "";
  const t = Math.floor(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60;
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(t % 60).padStart(2, "0")}`;
}

export function roughly(s: number) {
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60} min`;
}

export function ago(at: number, now = Date.now() / 1000) {
  const s = now - at;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} hr ago`;
  const d = Math.round(s / 86400);
  return d === 1 ? "yesterday" : d < 14 ? `${d} days ago` : new Date(at * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

// ---- Filtering and sorting ----

/** Without accents or capitals, so "bjork" finds "Björk". */
export const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Every word typed has to be somewhere in the title or the line under it. */
export function filter<T extends { t: string; s?: string }>(items: T[], q: string): T[] {
  const words = plain(q).split(/\s+/).filter(Boolean);
  if (!words.length) return items;
  return items.filter((i) => {
    const hay = plain(`${i.t} ${i.s ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Album pages number their songs: "3. Undertow", or "2-3. Undertow" on a second disc. */
export function song(t: string): { n?: string; t: string } {
  const m = /^((?:\d+-)?\d+)\.? (.+)$/s.exec(t);
  return m && /^(?:\d+-)?\d+\. /.test(t) ? { n: m[1], t: m[2] } : { t };
}

const collator = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const sortable = (s: string) => song(s).t.replace(/^(the|an?) (?=\S)/i, "").replace(/^[^\p{L}\p{N}]+/u, "");
const byText = (a: string, b: string) => collator.compare(sortable(a), sortable(b));
export const count = (i: { s?: string }) => Number(/(\d[\d,.]*) (?:track|album)/i.exec(i.s ?? "")?.[1].replace(/\D/g, "") ?? 0);

export type Sort = "roon" | "title" | "artist" | "added" | "most" | "last" | "random" | "count";
export type Heard = Map<string, { n: number; last: number }>;

export const SORTS: Record<Kind | "songs", [Sort, string][]> = {
  albums: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["added", "Recently added"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  artists: [["roon", "Roon's order"], ["title", "Name"], ["count", "Most albums"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  playlists: [["roon", "Roon's order"], ["title", "Name"], ["count", "Most tracks"], ["random", "Random"]],
  tracks: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  genres: [["roon", "Roon's order"], ["title", "Name"], ["count", "Most albums"]],
  composers: [["roon", "Roon's order"], ["title", "Name"]],
  radio: [["roon", "Roon's order"], ["title", "Name"]],
  songs: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
};

/** How often, and when last, each title was played, for lists of one kind of thing. */
export function heard(history: Play[], kind: Kind | "songs"): Heard {
  const out: Heard = new Map();
  for (const p of history) {
    const keys = kind === "albums" ? [plain(p.al)] : kind === "artists" ? p.a.split(/, | \/ /).map(plain) : [`${plain(p.t)}\u0001${plain(p.a)}`];
    for (const k of keys) {
      if (!k) continue;
      const o = out.get(k);
      if (o) (o.n++, (o.last = Math.max(o.last, p.at)));
      else out.set(k, { n: 1, last: p.at });
    }
  }
  return out;
}
export const heardKey = (i: Item, kind: Kind | "songs") => (kind === "albums" || kind === "artists" ? plain(i.t) : `${plain(song(i.t).t)}\u0001${plain(i.s ?? "")}`);

/** The same shuffle for the same seed, so the list holds still while it's on screen. */
function scatter(i: number, seed: number) {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return (x ^ (x >>> 15)) >>> 0;
}

export function sort(items: Item[], by: Sort, back: boolean, more: { kind: Kind | "songs"; seen?: number[]; heard?: Heard; seed?: number }): Item[] {
  const { kind, seen, seed = 0 } = more;
  const h = (i: Item) => more.heard?.get(heardKey(i, kind));
  const cmp: Record<Sort, (a: Item, b: Item) => number> = {
    roon: (a, b) => a.i - b.i,
    title: (a, b) => byText(a.t, b.t) || byText(a.s ?? "", b.s ?? ""),
    artist: (a, b) => byText(a.s ?? "", b.s ?? "") || byText(a.t, b.t),
    added: (a, b) => (seen?.[b.i] ?? 0) - (seen?.[a.i] ?? 0),
    most: (a, b) => (h(b)?.n ?? 0) - (h(a)?.n ?? 0),
    last: (a, b) => (h(b)?.last ?? 0) - (h(a)?.last ?? 0),
    random: (a, b) => scatter(a.i, seed) - scatter(b.i, seed),
    count: (a, b) => count(b) - count(a),
  };
  const out = [...items].sort((a, b) => cmp[by](a, b) || a.i - b.i);
  return back ? out.reverse() : out;
}

/** The songs of a page, without "Play Album" and the like. */
export const isPlayAll = (i: Item) => i.h === "action_list" && /^play (album|artist|playlist|genre|composer|all|composition|tag|work)\b/i.test(i.t);

// ---- Rooms ----

export function pickZone(zones: Zone[], output: unknown): Zone | undefined {
  return zones.find((z) => z.outputs.some((o) => o.output_id === output)) ?? zones.find((z) => z.state === "playing") ?? zones[0];
}

/** How far the queue on screen reaches, and how much is left before a song starts. */
export function untilNext(z?: Zone) {
  const n = z?.now_playing;
  return n?.length ? Math.max(0, n.length - (n.seek_position ?? 0)) : undefined;
}
export const queueLength = (q: QueueItem[]) => q.reduce((a, i) => a + (i.length || 0), 0);

export function volumeText(v?: { type: string; value?: number }) {
  if (v?.value == null) return "";
  return v.type === "db" ? `${v.value} dB` : String(Math.round(v.value));
}

// ---- Stream quality ----

const NAMES: Record<string, string> = { unknown: "Unknown quality", lossless: "Lossless", enhanced: "Enhanced", high: "High quality", lossy: "Compressed", low: "Low quality" };
export const qualityName = (q: unknown) => (typeof q === "string" ? (NAMES[q] ?? q[0].toUpperCase() + q.slice(1)) : "");

/** "FLAC 96 kHz 24 bit", put together from whatever the server sent about the source. */
export function sourceText(p: SignalPath): string {
  const src = p.steps.find((s) => /source/i.test(s.kind)) ?? p.steps[0];
  if (!src) return "";
  const flat: [string, unknown][] = [];
  const walk = (o: Record<string, unknown>) => {
    for (const [k, v] of Object.entries(o)) v && typeof v === "object" ? walk(v as Record<string, unknown>) : flat.push([k, v]);
  };
  walk(src.details);
  const known = flat.find(([, v]) => typeof v === "string" && /k?hz/i.test(v) && /\d/.test(v));
  if (known) return nice(String(known[1]));
  const num = (re: RegExp) => flat.map(([k, v]) => (re.test(k) ? Number(v) : NaN)).find((n) => n > 0);
  const codec = flat.map(([, v]) => (typeof v === "string" ? /\b(FLAC|ALAC|MP3|AAC|MQA|DSD\d*|WAV|AIFF|OGG|Vorbis|Opus|PCM)\b/i.exec(v)?.[1] : null)).find(Boolean);
  const rate = num(/sample_?rate/i), bits = num(/bits|bitdepth/i);
  return [codec, rate && `${rate / 1000} kHz`, bits && bits <= 64 && `${bits} bit`].filter(Boolean).join(" ");
}
const nice = (s: string) => s.replace(/(\d)\s*k?hz/gi, (m, d) => `${d} ${/k/i.test(m) ? "kHz" : "Hz"}`).replace(/(\d+)\s*-?\s*bits?\b/gi, "$1 bit").replace(/\s*\b2\s*ch\b/i, "").replace(/\s+/g, " ").trim();

/** "SampleRateConversion" → "Sample rate conversion". */
export function words(s: string) {
  const w = s.replace(/SignalPathElement$/, "").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim();
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "Other";
}

// ---- The glass behind everything ----

export type Backdrop = { dim: number; tint: string; glow: string };
export const PLAIN: Backdrop = { dim: 0.6, tint: "rgba(26,46,84,.6)", glow: "#dfe6f2" };

/** How much to darken a cover's blur so white text stays readable on it, and what to add when it
 *  has no colour of its own. `px` is the cover shrunk to a few pixels, as RGBA. */
export function backdrop(px: ArrayLike<number>): Backdrop {
  const lights: number[] = [];
  let r = 0, g = 0, b = 0, colour = 0, w = 0, best = -1, glow = [223, 230, 242];
  const n = px.length / 4;
  for (let i = 0; i < px.length; i += 4) {
    const [R, G, B] = [px[i], px[i + 1], px[i + 2]];
    const max = Math.max(R, G, B), min = Math.min(R, G, B), chroma = (max - min) / 255;
    lights.push((0.2126 * R + 0.7152 * G + 0.0722 * B) / 255);
    r += R; g += G; b += B; colour += chroma; w++;
    const score = chroma * (0.35 + max / 255);
    if (score > best) (best = score), (glow = [R, G, B]);
  }
  if (!w) return PLAIN;
  lights.sort((a, c) => a - c);
  const bright = lights[Math.floor(n * 0.9)] ?? 0;
  const dim = Math.min(1.15, Math.max(0.25, 0.25 / Math.max(bright, 0.05)));
  // Yellows and yellow-greens turn olive when darkened, so they get some of the slate too.
  const hue = hueOf(r, g, b), murky = hue > 38 && hue < 100;
  const tint = colour / n < 0.09 ? "rgba(26,46,84,.6)" : murky ? "rgba(26,46,84,.42)" : "transparent";
  return { dim: Math.round(dim * 100) / 100, tint, glow: best < 0.12 ? "#dfe6f2" : lift(glow) };
}
function hueOf(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
/** Bright enough to show on dark glass. */
function lift([r, g, b]: number[]) {
  const t = Math.max(0, 0.75 - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  return `rgb(${[r, g, b].map((c) => Math.round(c + (255 - c) * t)).join(" ")})`;
}

/** The giant title's size in pixels: as big as fits `w` by `h` without splitting a word. */
export function giant(title: string, w: number, h: number) {
  const longest = Math.max(1, ...title.split(/\s+/).map((x) => x.length));
  return Math.floor(Math.min(234, w / (0.6 * longest), Math.sqrt((w * h) / (0.62 * Math.max(3, title.length)))));
}

// ---- Getting around ----

export const same = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b);
