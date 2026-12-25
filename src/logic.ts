// The sums and sorting behind the screens, kept apart from them so they can be tested.
import type { Item, Kind, PathStep, Play, QueueItem, Route, SignalPath, Start, Volume, Zone } from "./types";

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

/** Who a song is by, out of all the people Roon names on it, writers and producers included: the
 *  album's own artists first, then guests in the title and people `known` from the library. */
export const performers = (line: string, title: string, lead: string | undefined, known: Known): string => performersIn(line, title, lead, known).join(", ");
type Known = { has(name: string): boolean };
/** The names in a line such as "A, B". "Tyler, The Creator" is one name, if `known` has it. For somebody it
 *  doesn't have, whose album it is (`lead`) helps: that's one name if it reads like one and has nobody known in it. */
export function namesIn(line: string, known: Known, lead = ""): string[] {
  const cut = (s: string) => s.split(/, | \/ /).map((x) => x.trim()).filter(Boolean), l = cut(line), out: string[] = [];
  const whole = /, the | & | and /i.test(lead) && !cut(lead).some((x) => known.has(plain(x))) ? plain(lead) : "";
  for (let i = 0; i < l.length; ) {
    let n = Math.min(4, l.length - i);
    while (n > 1 && !(known.has(plain(l.slice(i, i + n).join(", "))) || whole === plain(l.slice(i, i + n).join(", ")))) n--;
    const one = l.slice(i, (i += n)).join(", "), two = one.split(" & ");
    // "A & B" can be a duo with that name, so only two people the library has are taken apart.
    if (two.length > 1 && !known.has(plain(one)) && whole !== plain(one) && two.every((x) => known.has(plain(x)))) out.push(...two);
    else out.push(one);
  }
  return out;
}
/** The same people as `performers`, one by one. */
export function performersIn(line: string, title: string, lead: string | undefined, known: Known): string[] {
  const owned = plain(lead ?? ""), parts = (s: string) => namesIn(s, known, lead);
  const all = parts(line);
  if (all.length < 2) return line ? [line] : [];
  const own = parts(lead ?? "").map(plain), rest = plain(title), guests = /[([ ](?:feat|ft|featuring|with)\b(.*)/.exec(rest)?.[1] ?? "";
  const first = all.filter((x) => own.includes(plain(x)) || owned === plain(x)), others = all.filter((x) => !first.includes(x));
  const some = [...first, ...others.filter((x) => guests.includes(plain(x))), ...others.filter((x) => !guests.includes(plain(x)) && known.has(plain(x)))];
  // Without a clue it's as Roon has it.
  return (some.length ? some : all).slice(0, 3);
}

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
export const sortable = (s: string) => song(s).t.replace(/^(the|an?) (?=\S)/i, "").replace(/^[^\p{L}\p{N}]+/u, "");
export const byText = (a: string, b: string) => collator.compare(sortable(a), sortable(b));
export const count = (i: { s?: string }) => Number(/(\d[\d,.]*) (?:track|album)/i.exec(i.s ?? "")?.[1].replace(/\D/g, "") ?? 0);

export type Sort = "roon" | "title" | "artist" | "added" | "released" | "most" | "last" | "random" | "count";
export type Heard = Map<string, { n: number; last: number }>;

export const SORTS: Record<Kind | "songs", [Sort, string][]> = {
  albums: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["added", "Recently added"], ["released", "Release date"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  artists: [["roon", "Roon's order"], ["title", "Name"], ["count", "Most albums"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  playlists: [["roon", "Roon's order"], ["title", "Name"], ["added", "Recently added"], ["count", "Most tracks"], ["random", "Random"]],
  tracks: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["added", "Recently added"], ["released", "Release date"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
  genres: [["roon", "Roon's order"], ["title", "Name"], ["count", "Most albums"]],
  composers: [["roon", "Roon's order"], ["title", "Name"]],
  radio: [["roon", "Roon's order"], ["title", "Name"]],
  songs: [["roon", "Roon's order"], ["title", "Title"], ["artist", "Artist"], ["added", "Recently added"], ["released", "Release date"], ["last", "Recently played"], ["most", "Most played"], ["random", "Random"]],
};

/** How often, and when last, each title was played, for lists of one kind of thing. For artists there's `heardBy`. */
export function heard(history: Play[], kind: Kind | "songs"): Heard {
  const out: Heard = new Map();
  for (const p of history) {
    const keys = kind === "albums" ? [plain(p.al)] : [`${plain(p.t)}\u0001${plain(p.a)}`];
    for (const k of keys) {
      if (!k) continue;
      const o = out.get(k);
      if (o) (o.n++, (o.last = Math.max(o.last, p.at)));
      else out.set(k, { n: 1, last: p.at });
    }
  }
  return out;
}
export const heardKey = (i: Item, kind: Kind | "songs") => (kind === "artists" ? String(i.i) : kind === "albums" ? plain(i.t) : `${plain(song(i.t).t)}\u0001${plain(i.s ?? "")}`);

/** The same shuffle for the same seed, so the list holds still while it's on screen. */
export function scatter(i: number, seed: number) {
  let x = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(seed + 1, 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 15), 0x2c1b3c6d);
  x = Math.imul(x ^ (x >>> 12), 0x297a2d39);
  return (x ^ (x >>> 15)) >>> 0;
}

export function sort(items: Item[], by: Sort, back: boolean, more: { kind: Kind | "songs"; seen?: number[]; /** Without a date means unknown, so those go last either way. */ dated?: boolean; /** The day each came out, like 20240531. Oldest first, and unknown ones last either way. */ released?: number[]; /** About when, for those without a date: they go after the ones with one. */ about?: number[]; heard?: Heard; seed?: number }): Item[] {
  const { kind, seen, seed = 0 } = more;
  const h = (i: Item) => more.heard?.get(heardKey(i, kind));
  const cmp: Record<Sort, (a: Item, b: Item) => number> = {
    roon: (a, b) => (a.way ?? a.i) - (b.way ?? b.i),
    title: (a, b) => byText(a.t, b.t) || byText(a.s ?? "", b.s ?? ""),
    artist: (a, b) => byText(a.s ?? "", b.s ?? "") || byText(a.t, b.t),
    added: (a, b) => (seen?.[b.i] ?? 0) - (seen?.[a.i] ?? 0),
    released: (a, b) => (more.released?.[a.i] ?? 0) - (more.released?.[b.i] ?? 0),
    most: (a, b) => (h(b)?.n ?? 0) - (h(a)?.n ?? 0),
    last: (a, b) => (h(b)?.last ?? 0) - (h(a)?.last ?? 0),
    random: (a, b) => scatter(a.i, seed) - scatter(b.i, seed),
    count: (a, b) => count(b) - count(a),
  };
  const out = [...items].sort((a, b) => cmp[by](a, b) || a.i - b.i);
  if (back) out.reverse();
  if (by === "released") return [...out.filter((i) => more.released?.[i.i]), ...out.filter((i) => !more.released?.[i.i])];
  if (by !== "added" || !more.dated) return out;
  const { about } = more, rest = out.filter((i) => !seen?.[i.i]), side = back ? -1 : 1;
  if (about) rest.sort((a, b) => (about[a.i] && about[b.i] ? side * (about[b.i] - about[a.i]) : +!!about[b.i] - +!!about[a.i]));
  return [...out.filter((i) => seen?.[i.i]), ...rest];
}

/** Whether a list already goes by title or by artist, give or take a few. */
export function inOrder(l: Item[]): "title" | "artist" | undefined {
  const goes = (of: (i: Item) => string) => {
    let bad = 0;
    for (let i = 1; i < l.length; i++) if (byText(of(l[i - 1]), of(l[i])) > 0) bad++;
    return bad <= l.length * 0.03;
  };
  return l.length < 2 ? undefined : goes((i) => i.t) ? "title" : l.some((i) => i.s) && goes((i) => i.s ?? "") ? "artist" : undefined;
}

/** The songs of a page, without "Play Album" and the like. */
export const isPlayAll = (i: Item) => i.h === "action_list" && /^play (album|artist|playlist|genre|composer|all|composition|tag|work)\b/i.test(i.t);

/** Four covers out of a list in place of one of its own, or one when there aren't four. */
export function four(items: Item[]): string | undefined {
  const k = new Set<string>();
  for (const i of items) if (i.k && k.size < 4) k.add(i.k);
  return k.size === 4 ? [...k].join("+") : [...k][0];
}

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

/** Where one arrow, or one notch of the wheel, takes the volume from `at`; nothing for a room that
 *  only knows louder and quieter. Decibels go in smaller notches: 5 dB at once is a lot. */
export function volumeAfter(v: Volume, at: number, by: 1 | -1, notch: boolean): number | undefined {
  if (v.type === "incremental" || v.value == null) return;
  const step = v.step || 1, size = Math.max(step, notch ? (v.type === "db" ? 2 : 5) : 1);
  const min = v.min ?? 0, max = v.max ?? 100, soft = v.soft_limit ?? max;
  // The wheel stops at Roon's comfort limit. Going past it takes the arrows or the slider.
  const top = notch && at <= soft ? Math.min(max, soft) : max;
  return Math.round((by > 0 ? Math.min(top, at + size) : Math.max(min, at - size)) * 100) / 100;
}

/** Counts the notches of a wheel. A touchpad sends many small moves instead, which add up to one. */
export function notches() {
  let sum = 0, last = 0;
  return (e: { deltaY: number; deltaMode: number }, now: number): 0 | 1 | -1 => {
    const d = e.deltaMode ? e.deltaY * 34 : e.deltaY;
    if (!d) return 0;
    if (now - last > 250 || Math.sign(d) !== Math.sign(sum)) sum = 0;
    last = now;
    sum += d;
    if (Math.abs(d) < 50 && Math.abs(sum) < 100) return 0;
    sum = 0;
    return d > 0 ? -1 : 1;
  };
}

// ---- Stream quality ----

const NAMES: Record<string, string> = { unknown: "Unknown quality", lossless: "Lossless", enhanced: "Enhanced", high: "High quality", lossy: "Compressed", low: "Low quality" };
export const qualityName = (q: unknown) => (typeof q === "string" ? (NAMES[q] ?? q[0].toUpperCase() + q.slice(1)) : "");

const CODEC = /\b(FLAC|ALAC|MP3|AAC|MQA|DSD\d*|WAV|AIFF|OGG|Vorbis|Opus|PCM)\b/i;
const codecName = (s: string) => (/^(vorbis|opus)$/i.test(s) ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s.toUpperCase());

/** What the verdict means, in a sentence. */
export const MEANS: Record<string, string> = {
  lossless: "Nothing is lost between the file and the speaker.",
  enhanced: "The sound is changed on purpose along the way. The blue steps show where.",
  high: "Slightly reduced along the way.",
  low: "Compressed, so some of the original is missing.",
};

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
  if (known) return nice(String(known[1]).replace(CODEC, codecName));
  const num = (re: RegExp) => flat.map(([k, v]) => (re.test(k) ? Number(v) : NaN)).find((n) => n > 0);
  const codec = flat.map(([, v]) => (typeof v === "string" ? CODEC.exec(v)?.[0] : null)).find(Boolean);
  const rate = num(/sample_?rate/i), bits = num(/bits|bitdepth/i);
  return [codec && codecName(codec), rate && `${rate / 1000} kHz`, bits && bits <= 64 && `${bits} bit`].filter(Boolean).join(" ");
}
const nice = (s: string) => s.replace(/(\d)\s*k?hz/gi, (m, d) => `${d} ${/k/i.test(m) ? "kHz" : "Hz"}`).replace(/(\d+)\s*-?\s*bits?\b/gi, "$1 bit").replace(/\s*\b2\s*ch\b/i, "").replace(/\s+/g, " ").trim();

/** `q` picks its colour: the same for a quality as the dots of the stream and the page Stats have. */
export type Badge = { t: string; about: string; q: "high" | "lossless" | "low" | "enhanced" | "around" };

/** The best a song can be had in, in a word or two for its row: from what TIDAL says it has, and from
 *  what Roon was playing the last time, which has the exact numbers. `mqa` is how it's known to be that. */
export function bestOf(tidal?: string | null, played?: string, mqa?: string): Badge[] {
  const has = (re: RegExp) => !!tidal && re.test(tidal), text = played ? sourceText({ steps: [{ kind: "Source", details: { Format: played } }] }) : "";
  const [, rate, bits] = /([\d.]+) kHz(?: (\d+) bit)?/.exec(text) ?? [], dsd = /DSD\s?\d*/i.exec(text)?.[0].toUpperCase(), lossy = /\b(MP3|AAC|Vorbis|Opus|WMA)\b/i.exec(text)?.[0];
  const high = Number(bits) > 16 || Number(rate) > 48, out: Badge[] = [];
  if (dsd) out.push({ q: "high", t: dsd, about: `Played from ${text}` });
  else if (high && !lossy) out.push({ q: "high", t: bits ? `${bits}/${rate}` : `${rate} kHz`, about: `Hi-res: ${text}` });
  else if (has(/HI_?RES/)) out.push({ q: "high", t: "Hi-Res", about: `TIDAL has this in better than CD quality${text ? `. Roon last played it from ${text}` : ""}` });
  else if (lossy && !has(/LOSSLESS/)) out.push({ q: "low", t: codecName(lossy), about: `Compressed: ${text}` });
  else if (has(/LOSSLESS/) || rate) out.push({ q: "lossless", t: "CD", about: `CD quality: ${text || "16 bit, 44.1 kHz"}` });
  if (mqa || has(/MQA/) || /MQA/i.test(played ?? "")) out.push({ q: "enhanced", t: "MQA", about: mqa ?? "Packed with MQA" });
  if (has(/ATMOS/)) out.push({ q: "around", t: "Atmos", about: "TIDAL also has a Dolby Atmos version. Roon plays the stereo one" });
  if (has(/360/)) out.push({ q: "around", t: "360", about: "TIDAL also has a 360 Reality Audio version" });
  return out;
}

/** "SampleRateConversion" → "Sample rate conversion". */
export function words(s: string) {
  const w = s.replace(/SignalPathElement$/, "").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/_/g, " ").trim();
  return w ? w[0].toUpperCase() + w.slice(1).toLowerCase() : "Other";
}

const SHORT = /\b(kef|mqa|dsp|eq|dsd|pcm|raat|usb|asio|wasapi|alsa|hdmi|src|dac)\b/gi;
/** "kef_phase_correction" → "KEF phase correction". */
export const plainly = (s: string) => words(s).replace(SHORT, (x) => x.toUpperCase());

/** Roon's own code words are put plainly; names people gave are left alone. */
const value = (v: unknown) => (/^[a-z\d]+(_[a-z\d]+)*$/.test(String(v)) ? plainly(String(v)) : String(v));

const NAMED: Record<string, string> = {
  Raat: "Roon's network streaming", WiredTransmission: "Wired link", WirelessTransmission: "Wireless link", SampleRateConversion: "Sample rate changed", DsdSampleRateConversion: "Sample rate changed",
  UpgradeBitDepth: "Bit depth raised", Truncate: "Bit depth lowered", PcmToDsd: "Turned into DSD", DsdToPcm: "Turned into PCM", DigitalVolume: "Volume, in software", AnalogVolume: "Volume, in the amplifier",
  VolumeNormalization: "Volume levelling", HeadroomGain: "Headroom", CrossFade: "Crossfade", ParametricEQ: "Parametric EQ", MultiBandEQ: "Equaliser", ProceduralEQ: "Equaliser", MonoToStereo: "Mono to stereo", DownmixToMono: "Mixed to mono", DevialetAir: "Devialet AIR",
};
/** One step of the way from file to speaker, as a heading and what there is to say about it. */
export function stepText(s: PathStep): { title: string; text: string[] } {
  const d = { ...s.details };
  const take = (k: string) => { const v = d[k]; delete d[k]; return v == null || v === "" ? undefined : v; };
  const said = (k: string) => { const v = take(k); return v === undefined ? undefined : value(v); };
  const hz = (v: unknown) => (typeof v === "number" ? `${v / 1000} kHz` : v && String(v));
  let title = NAMED[s.kind] ?? plainly(s.kind);
  const text: unknown[] = [];
  if (s.kind === "Source") {
    text.push(sourceText({ steps: [s] }));
    ["Format", "SampleRate", "BitsPerSample"].forEach(take);
    const ch = take("Channels"), from = take("ContentSource");
    if (ch && ch !== 2) text.push(ch === 1 ? "Mono" : `${ch} channels`);
    if (from) text.push(from === "Library" ? "From your library" : `From ${from}`);
  } else if (/^dsp$/i.test(s.kind)) {
    title = said("SubType") ?? "Sound processing";
  } else if (s.kind === "Amplifier") {
    const m = said("Method");
    title = m ? `${m} amplifier` : title;
    text.push(said("StringValue"));
  } else if (s.kind === "Output") {
    title = String(take("OutputType") ?? "Output");
  } else if (s.kind === "Raat") {
    const to = take("Device") ?? take("RaatServerDevice");
    text.push(to && `To ${to}, bit for bit`);
    delete d.RaatServerDevice;
  }
  const [a, b] = [hz(take("FromSampleRate") ?? take("From")), hz(take("ToSampleRate") ?? take("To"))];
  if (a && b) text.push(`${a} to ${b}`);
  const [c, e] = [take("FromBitsPerSample"), take("ToBitsPerSample")];
  if (c && e) text.push(`${c} to ${e} bit`);
  const rate = hz(take("SampleRate")), bits = take("BitsPerSample");
  if (rate || bits) text.push([rate, bits && `${bits} bit`].filter(Boolean).join(" "));
  const db = take("GainDb") ?? take("Gain");
  if (typeof db === "number") text.push(`${Math.round(db * 10) / 10} dB`);
  for (const [k, v] of Object.entries(d)) if (v != null && v !== "" && typeof v !== "object" && v !== false) text.push(`${plainly(k)}: ${v === true ? "yes" : value(v)}`);
  return { title, text: text.filter((t): t is string => !!t) };
}

// ---- Waiting for a room to start ----

export const startOf = (z: Zone): Start => ({ zone: z.zone_id, title: z.now_playing?.two_line.line1, at: z.now_playing?.seek_position ?? 0, moved: z.state !== "playing", live: false });

/** What's left to wait for now that `z` looks like this. Null once the music is running, or has
 *  been stopped again. `ticked` says the song's clock has just moved on. */
export function waitOn(s: Start, z: Zone | undefined, ticked = false): Start | null {
  if (!z) return null;
  const n = z.now_playing;
  // Until something changes, it's still the song from before that's playing.
  const moved = s.moved || z.state !== "playing" || n?.two_line.line1 !== s.title || (n?.seek_position ?? 0) < s.at;
  if (z.state === "playing" && moved && (ticked || !n?.length)) return null;
  if (s.live && (z.state === "paused" || z.state === "stopped")) return null;
  return { ...s, moved, live: s.live || (moved && (z.state === "playing" || z.state === "loading")) };
}

// ---- The glass behind everything ----

export type Backdrop = { dim: number; tint: string; glow: string; /** Colours to let glow in the dark. */ pools: string[] };
export const PLAIN: Backdrop = { dim: 0.6, tint: "rgba(26,46,84,.6)", glow: "#dfe6f2", pools: [] };
const WARM = "#efe8de";

/** How much to darken a cover's blur so white text stays readable on it, and what to add when there's
 *  little colour in it: black, white and grey covers get a charcoal that's a touch warm, with what
 *  colour they do have glowing in it. Nothing turns blue that isn't blue on the cover. `px` is the cover shrunk to a few pixels, as RGBA. */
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
  // Yellows and yellow-greens turn olive when darkened, so they get some brown.
  const hue = hueOf(r, g, b), murky = hue > 38 && hue < 100;
  const grey = colour / n < 0.09, tint = grey ? "rgba(24,22,22,.68)" : murky ? "rgba(44,42,38,.5)" : "transparent";
  // Faint casts, as black has in a photo, aren't colours: only what stands out on the cover glows.
  const pools = !grey ? [] : best < 0.12 ? ["rgba(150,132,114,.2)", "rgba(120,110,104,.14)"] : colours(px).slice(0, 2).map(([R, G, B]) => `rgba(${R | 0},${G | 0},${B | 0},.42)`);
  return { dim: Math.round(dim * 100) / 100, tint, glow: best < 0.12 ? WARM : lift(glow), pools };
}
function hueOf(r: number, g: number, b: number) {
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  if (!d) return -1;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
/** Three colours of a cover for Drift: its strongest ones that differ, all about as bright. */
export function colours(px: ArrayLike<number>): number[][] {
  const bins = Array.from({ length: 12 }, () => [0, 0, 0, 0]);
  for (let i = 0; i < px.length; i += 4) {
    const c = [px[i], px[i + 1], px[i + 2]], chroma = Math.max(...c) - Math.min(...c);
    if (chroma < 28) continue;
    const bin = bins[Math.floor(hueOf(c[0], c[1], c[2]) / 30) % 12];
    c.forEach((v, j) => (bin[j] += v * chroma));
    bin[3] += chroma;
  }
  const found = bins.filter((b) => b[3]).sort((a, b) => b[3] - a[3]).slice(0, 3).map(([r, g, b, n]) => {
    const most = Math.max(r, g, b) / n;
    return [r, g, b].map((v) => ((v / n) * 210) / most);
  });
  // A grey cover gets warm greys.
  const spare = [[176, 156, 136], [128, 120, 114], [156, 134, 122]];
  return [0, 1, 2].map((i) => found[i] ?? (found.length ? found[i % found.length] : spare[i]));
}
/** Whether a cover has colour worth speaking of, and not just a tinge or a spot. */
export function colourful(px: ArrayLike<number>) {
  let n = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]) > 34) n++;
  return n / (px.length / 4) > 0.08;
}
/** Bright enough to show on dark glass. */
function lift([r, g, b]: number[]) {
  const t = Math.max(0, 0.75 - (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255);
  return `rgb(${[r, g, b].map((c) => Math.round(c + (255 - c) * t)).join(" ")})`;
}

/** The giant title's size in pixels: the biggest at which its words, broken into however many
 *  lines, fit in `w` by `h`. `words` are their widths, and `space` the gap's, for each pixel of size. */
export function giant(words: number[], space: number, w: number, h: number, most = 520) {
  const fits = (px: number) => {
    let lines = 1, at = 0;
    for (const x of words) {
      if (x * px > w) return false;
      if (at && (at + space + x) * px > w) (lines++, (at = 0));
      at += (at ? space : 0) + x;
    }
    // Room for the tails of the last line too.
    return (lines * 0.98 + 0.16) * px <= h;
  };
  // One short word would fill the window; that's a wall, not a title.
  let size = Math.floor(Math.max(18, Math.min(most, h * 0.62)));
  while (size > 18 && !fits(size)) size -= size > 60 ? 2 : 1;
  return size;
}

// ---- Getting around ----

export const same = (a: Route, b: Route) => JSON.stringify(a) === JSON.stringify(b);

/** How large the song's name is in the bar along the bottom, `wide` being its width at one pixel of size. */
export function barTitle(wide: number, room: number, most: number): { lines: 1 | 2; size: number } {
  const one = room / Math.max(wide, 0.01);
  // Two lines of just over half the size are no taller than one.
  if (one >= most * 0.56) return { lines: 1, size: Math.min(most, one) };
  return { lines: 2, size: Math.max(13, Math.min(most * 0.56, one * 1.7)) };
}
