// What the screens show, in one place. Components read it with `use(…)`; everything that changes
// it is in here too.
import { isOurs, type Raised } from "./raised";
import { useSyncExternalStore } from "react";
import { call, on } from "./api";
import { draw, lastOn } from "./draw";
import { dress, learn, type Sleeves } from "./dress";
import * as people from "./artists";
import { isMqaList } from "./mqa";
import { able, type Tune } from "./unplayable";
import { isPlayAll, pickZone, same, startOf, waitOn } from "./logic";
import { after, type Change } from "./moving";
import { byName, foundNew } from "./coming";
import { nothingYet } from "./doing";
import { turn } from "./motion";
import { playhead } from "./playhead";
import { remember, type Recent } from "./recent";
import { combine, complete, doubles, fold, holds, judge, nameOf, type Verdicts } from "./versions";
import { adopt } from "./moods";
import type { Adding } from "./Adding";
import type { Roon } from "./offer";
import type { Act, Coming, Far, Item, Kind, List, MoodList, MoodState, Own, Page, Play, QueueItem, Ref, Route, Screen, SignalPath, Start, Status, Tidal, Together, Zone } from "./types";

export type Popup = "rooms" | "quality" | "sleep" | "sources" | "eras" | "records" | "people" | "category" | "working" | "about" | "adding" | null;
export type MenuItem = { label: string; /** Said quietly after it. */ more?: string; run: () => void } | null;
type State = {
  ready: boolean;
  status: Status;
  zones: Zone[];
  zone?: Zone;
  queue: QueueItem[];
  /** The song and queue on screen: these, once the pictures for them are in. See scene.ts. */
  shown?: Zone["now_playing"];
  line: QueueItem[];
  /** Whether it came on by going back. */
  back: boolean;
  quality: { paths: Record<string, SignalPath>; note?: string | null };
  /** How loud the song on each output is along its length, where Roon has said. */
  waves: Record<string, number[]>;
  settings: Record<string, unknown>;
  /** The page Settings is on, or opens with. */
  settingsTab: string;
  lists: Partial<Record<Kind, List>>;
  indexing: Partial<Record<Kind, { done: number; total: number }>>;
  listError: Partial<Record<Kind, string>>;
  history: Play[];
  tidal: Tidal | null;
  /** What Roon has yet to pick up from TIDAL. */
  coming: { tracks: Coming[]; albums: Coming[] };
  /** What Roon has besides the library's own lists. Nothing until it's been read. */
  roon: Roon | null;
  /** The playlist TIDAL is being asked about, and how far that is. */
  reading: { t: string; s?: string | null; far: Far } | null;
  mood: MoodState | null;
  /** hum on the other computer. */
  together: Together | null;
  /** What the model is busy with for a mood, or nothing. */
  moodStep: string;
  /** Every playlist made for a mood, and which one is open. */
  moods: MoodList[];
  moodOpen: string;
  /** One that got ready while another page was open, until it's looked at. */
  moodReady: string;
  /** Goes up each time the genres of the albums have been read. */
  genresRead: number;
  job: { done: number; total: number } | null;
  /** What follows by itself in a room once its queue gets shorter: how many songs, and of which list. */
  onward: { output: string; from: string; left: number }[];
  /** The songs that most likely can't be played. See unplayable.ts. */
  marks: Tune[];
  /** The songs in a playlist named "MQA". See mqa.ts. */
  mqa: Tune[];
  sleep: { zone: string; /** Seconds since 1970, or nothing when it waits for the song to end. */ until: number | null } | null;
  toast: { text: string; bad: boolean; n: number } | null;
  routes: Route[];
  forward: Route[];
  /** Play was pressed and nothing is heard yet: speakers can take a while to wake up. */
  starting: Start | null;
  /** Counts up when a record was looked up once more. */
  looked: number;
  /** The brightest colour of the cover that's playing. */
  glow: string;
  /** The view to leave running, and whether it was asked for or opened by itself. */
  drift: "" | "asked" | "itself";
  /** The cover on the whole screen, over now playing. */
  whole: boolean;
  /** The monitors, or none while Windows hasn't said. */
  screens: Screen[];
  /** Full-screen now playing. */
  now: boolean;
  queueOpen: boolean;
  lyricsOpen: boolean;
  popup: Popup;
  /** The artist the popups "people" and "about" are about. */
  person?: Item;
  /** The one the popup "category" is about. */
  category?: Own;
  /** What the popup "adding" is to add. */
  adding?: Adding;
  menu: { x: number; y: number; items: MenuItem[] } | null;
};

let state: State = {
  ready: false, status: { status: "searching" }, zones: [], queue: [], quality: { paths: {} }, line: [], back: false, waves: {}, settings: {}, settingsTab: "general", lists: {}, indexing: {}, listError: {},
  history: [], tidal: null, coming: { tracks: [], albums: [] }, roon: null, reading: null, mood: null, together: null, moodStep: "", moods: [], moodOpen: "", moodReady: "", genresRead: 0, job: null, onward: [], marks: [], mqa: [], sleep: null, toast: null, routes: [{ at: "list", kind: "albums" }], forward: [], starting: null, looked: 0, glow: "#dfe6f2", drift: "", screens: [], now: false, whole: false, queueOpen: false, lyricsOpen: false, popup: null, menu: null,
};
const listeners = new Set<() => void>();
export const get = () => state;
export function set(part: Partial<State>) {
  state = { ...state, ...part };
  listeners.forEach((l) => l());
}
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
/** `pick` must return something already in the state, not a new object. */
export const use = <T,>(pick: (s: State) => T): T => useSyncExternalStore(listen, () => pick(state));

// ---- Settings ----

export function setting<T>(k: string, or: T): T {
  return (state.settings[k] as T) ?? or;
}
/** How wide covers are at least in the library. Until it's been set, a larger window has larger ones. */
export const useTiles = () => useSetting("tiles", useSyncExternalStore(resized, usualTiles));
const usualTiles = () => Math.max(150, Math.min(300, Math.round(innerWidth * 0.0112) * 10));
const resized = (f: () => void) => (addEventListener("resize", f), () => removeEventListener("resize", f));
export const useSetting = <T,>(k: string, or: T): T => use((s) => (s.settings[k] as T) ?? or);
export function save(key: string, value: unknown) {
  set({ settings: { ...state.settings, [key]: value } });
  return ask("set", { key, value });
}

// ---- Asking the Rust side ----

let toasts = 0;
export function say(text: string, bad = false, ms = bad ? 7000 : 2600) {
  const n = ++toasts;
  if (bad) note(text);
  set({ toast: { text, bad, n } });
  setTimeout(() => state.toast?.n === n && set({ toast: null }), ms);
}
/** Puts something in the log that "Copy details" takes along. */
export const note = (text: string) => void call("note", { text }).catch(() => {});
/** Like `call`, but a failure is shown at the bottom of the screen instead of thrown. */
export async function ask<T>(cmd: string, args: object = {}): Promise<T | undefined> {
  try {
    return await call<T>(cmd, args);
  } catch (e) {
    say(String(e), true);
  }
}

export const transport = (method: string, body: object) => ask("transport", { method, body });
let went = -1e9;
/** When Previous was pressed last. */
export const wentBack = () => went;
export function control(what: "playpause" | "next" | "previous" | "stop") {
  const z = state.zone;
  if (!z) return;
  // While it's starting, pressing again means never mind, whatever the room says it's doing.
  const never = what === "playpause" && state.starting?.zone === z.zone_id;
  if (never) set({ starting: null });
  else if (what === "playpause" && z.state !== "playing" && z.state !== "loading") begin(z);
  if (what !== "playpause") went = what === "previous" ? performance.now() : -1e9;
  // A paused song goes to its start and waits there; from the start, it's on to the one before.
  if (what === "previous" && z.state === "paused" && z.now_playing?.length && (z.now_playing.seek_position ?? 0) >= 3) playhead.jump(0, performance.now());
  transport("control", { zone_or_output_id: z.zone_id, control: never ? "pause" : what }).then((r) => r === undefined && set({ starting: null }));
}
let skipped = -1e9;
/** Plays the queue from one of its songs. */
export function playFrom(queue_item_id: number) {
  const z = state.zone, now = performance.now();
  // The second half of a double click: Roon seems to leave that one unanswered, and by then the queue
  // can have moved up, with another song under the pointer.
  if (!z || now - skipped < 500) return;
  skipped = now;
  begin(z);
  transport("play_from_here", { zone_or_output_id: z.zone_id, queue_item_id }).then((r) => r === undefined && set({ starting: null }));
}
const moving = { n: 0, zone: "", was: [] as QueueItem[], held: null as QueueItem[] | null, timer: 0 };
/** Moves songs in the queue or takes them out. It shows at once, and goes back if Roon wouldn't. */
export async function change(c: Change): Promise<boolean> {
  const z = state.zone;
  if (!z) return false;
  // Another room's changes are its own business: what's on screen is this one's.
  if (!moving.n || moving.zone !== z.zone_id) Object.assign(moving, { n: 0, zone: z.zone_id, was: state.queue, held: null });
  clearTimeout(moving.timer);
  moving.n++;
  const queue = after(state.queue, c), here = () => moving.zone === z.zone_id && state.zone?.zone_id === z.zone_id;
  set({ queue, line: queue });
  const ok = (await ask("queue_edit", { zone: z.zone_id, change: c })) !== undefined;
  if (!here()) return ok;
  if (!ok) set({ queue: moving.held ?? moving.was, line: moving.held ?? moving.was });
  // Roon tells of a change on another connection, which can be a little later.
  if (moving.n === 1) moving.timer = window.setTimeout(() => {
    moving.n = 0;
    if (moving.held && here()) set({ queue: moving.held });
  }, ok ? 500 : 0);
  else moving.n--;
  return ok;
}
let begun = 0, last: { z: Zone; at: number } | undefined;
/** Has it noted that nothing is heard of what was put on. It's marked once another song does play. */
function silent(was: Zone) {
  const n = state.zones.find((x) => x.zone_id === was.zone_id)?.now_playing?.three_line, old = was.now_playing?.three_line;
  const now = n && (n.line1 !== old?.line1 || n.line2 !== old?.line2) ? { t: n.line1, a: n.line2 ?? "" } : undefined;
  call("not_started", { zone: was.zone_id, now }).catch(() => {});
}
/** Shows the play button as busy until the room is heard, or for 45 seconds at most. Some songs never
 *  start, and Roon doesn't say so: after 25 seconds this does. */
function begin(z: Zone, what?: string) {
  // Given up on for something else. A room that was playing already had no waking up to do.
  if (last && state.starting?.zone === last.z.zone_id && last.z.state === "playing" && performance.now() - last.at > 8000) silent(last.z);
  last = { z, at: performance.now() };
  const n = ++begun, waits = () => n === begun && state.starting?.zone === z.zone_id;
  set({ starting: startOf(z) });
  setTimeout(() => {
    const stuck = waits() || (n === begun && state.zones.find((x) => x.zone_id === z.zone_id)?.state === "loading");
    if (!stuck) return;
    silent(z);
    say(`${what ? `“${what}”` : "The music"} hasn’t started yet. Roon may not be able to play it right now.`, true);
  }, 25000);
  setTimeout(() => waits() && set({ starting: null }), 45000);
}
/** What a way leads to, by name: "Play Album" stands for the album it's on. */
const titleOf = (r: Ref) => [...r.path].reverse().find((p) => !/^play /i.test(p.t))?.t;
export const useStarting = () => use((s) => s.zone?.state === "loading" || (!!s.starting && s.starting.zone === s.zone?.zone_id));
export function seek(seconds: number, how: "absolute" | "relative" = "absolute") {
  const z = state.zone;
  const n = z?.now_playing;
  if (n?.length) {
    const now = performance.now();
    playhead.jump(Math.max(0, Math.min(n.length, how === "relative" ? playhead.at(now) + seconds : seconds)), now);
  }
  if (z?.now_playing?.length) transport("seek", { zone_or_output_id: z.zone_id, how, seconds: Math.round(seconds) });
}
/** One step louder or quieter, in every output of the room. */
export function nudge(by: 1 | -1) {
  for (const o of state.zone?.outputs ?? [])
    if (o.volume) transport("change_volume", { output_id: o.output_id, how: o.volume.type === "incremental" ? "relative" : "relative_step", value: by });
}

/** Whether it was called off by hand, and not by playing something else. */
let called = false;
export const stopJob = () => ((called = true), ask("stop_job"));
/** The most Roon is given in one go, as it takes everything one at a time. */
export const MOST = 500;
const DONE: Record<Act, string> = { now: "", next: "Playing next", queue: "Added to end of queue", shuffle: "", radio: "Radio started" };
/** Goes up whenever something else is put on, so that nothing is added behind the wrong thing. */
export const putOn = { n: 0 };
/** With `from`, the name of a list, the first song plays and the others follow for as long as nothing
 *  else is put on, however many there are. */
export async function play(refs: Ref[], act: Act = "now", quiet = false, from?: string): Promise<boolean> {
  const z = state.zone;
  if (!z) return say("Pick a room to play in first.", true), false;
  if (!refs.length) return false;
  if (act !== "next" && act !== "queue") (begin(z, refs.length === 1 || from !== undefined ? titleOf(refs[0]) : undefined), putOn.n++);
  // Roon's own shuffle doesn't look at what was heard lately. A playlist that can't be read is left to it.
  if (act === "shuffle" && refs.length === 1 && refs[0].h === "playlists" && refs[0].path.length === 1) {
    const n = putOn.n, had = cached(refs[0]), p = had && had.items.length >= had.total ? had : await open(refs[0], true).catch(() => undefined);
    // Something else was put on while it was read.
    if (n !== putOn.n) return false;
    const l = p?.items.filter((i) => i.h === "action_list" && !isPlayAll(i)) ?? [];
    if (l.length) return shuffle(l, (i) => ({ ...p!.ref, path: [...p!.ref.path, { i: i.i, t: i.t, s: i.s }] }), refs[0].path[0].t);
  }
  // If the copies can't be read, the one that was asked for still plays.
  const all = from === undefined ? await spread(refs, act).catch(() => refs) : refs;
  called = false;
  const r = await ask<{ missed?: number; stopped?: boolean; played?: number }>("play", { refs: all, act, zone: z.zone_id, onward: from });
  if (!r) set({ starting: null });
  if (r?.stopped && called && r.played) say(`Stopped. ${r.played} of ${Math.min(MOST, all.length)} were added`);
  if (!r || r.stopped) return false;
  const was = setting<Recent>("recent", {}), now = remember(was, from === undefined ? refs : refs.slice(0, 1), Math.floor(Date.now() / 1000));
  if (now !== was) save("recent", now);
  if (r.missed) say(`${r.missed} couldn't be added.`, true);
  else if (quiet) return !r.missed;
  // With shuffle on, Roon puts new songs anywhere in the queue, not at its end.
  else if (act === "queue" && state.zones.find((x) => x.zone_id === z.zone_id)?.settings?.shuffle) say("Added to the queue. Shuffle is on, so Roon picks the place");
  else if (DONE[act]) say(DONE[act]);
  return !r.missed;
}

/** Plays all of these in a random order, those heard or skipped lately less likely to come soon. */
export async function shuffle(l: Item[], at: (i: Item) => Ref, from: string): Promise<boolean> {
  const n = putOn.n, skips = await call<Play[]>("skips").catch(() => []), now = Date.now() / 1000;
  return n === putOn.n && play(draw(able(l, state.marks), lastOn(state.history, skips, now, { albums: state.lists.albums?.items ?? [], artists: state.lists.artists?.items ?? [] }), now).map(at), "now", false, from);
}

/** Forgets what was played, and what that was started from. */
export const clearHistory = () => ask("clear_history").then(() => save("recent", {}));

export function pick(z: Zone) {
  set({ zone: z });
  heard();
  call("follow", { zone: z.zone_id }).catch(() => {});
  save("output", z.outputs[0]?.output_id);
}

// ---- Getting around ----

export const useRoute = () => use((s) => s.routes[s.routes.length - 1]);
export function go(to: Route) {
  const here = state.routes[state.routes.length - 1];
  // Down the side a panel stays, like the queue.
  const stays = isOurs(state.popup) && setting<Raised>("raised", "tint") === "side";
  const rest = { now: false, menu: null, popup: stays ? state.popup : null };
  if (same(here, to) && !state.now) return set(rest);
  // Deeper into something comes from the side; the places in the menu are all just there.
  // Each visit has its own object, as what it remembers hangs on that (visit.ts).
  turn((to.at === "page" && to.ref.path.length) || (to.at === "stats" && (to.cuts?.length || to.list)) ? "on" : "to", () => set(same(here, to) ? rest : { ...rest, routes: [...state.routes.slice(-60), { ...to }], forward: [] }));
}
export function openSettings(tab: string) {
  set({ settingsTab: tab });
  go({ at: "settings" });
}
/** Opens or closes the full-screen now playing. */
export function showNow(now: boolean) {
  if (now !== state.now) turn(now ? "open" : "close", () => set({ now }));
}
/** Swaps what's on screen without adding a step to go back to: typing in the search box. */
export function swap(to: Route) {
  set({ routes: [...state.routes.slice(0, -1), to], now: false });
}
export function back() {
  if (state.now) return showNow(false);
  if (state.routes.length > 1) turn("back", () => set({ routes: state.routes.slice(0, -1), forward: [state.routes[state.routes.length - 1], ...state.forward] }));
}
export function ahead() {
  if (state.forward.length) turn("on", () => set({ routes: [...state.routes, state.forward[0]], forward: state.forward.slice(1), now: false }));
}

/** Opens someone by name, from the line under a song. The album tells two people with one name apart. */
export function openArtist(name: string, album?: string) {
  // "A, B" is one name for some artists and two people for others: the whole line goes first.
  const [i] = people.inLine(people.peopleIn(state.lists.artists?.items ?? []), name, album);
  if (i) go({ at: "page", ref: artistRef(people.entries(i)[0]), title: i.t, sub: i.s, image: i.k });
  else go({ at: "search", q: name });
}

// ---- Pages already opened, so going back is instant ----

const pages = new Map<string, Page>();
// With the place in the list, because two versions of an album are called the same.
const keyOf = (r: Ref) => JSON.stringify([r.h, r.input, r.path.map((s) => [s.t, s.s, s.i])]);
export const cached = (r: Ref) => pages.get(keyOf(r));
const refOf = (a: Item): Ref => ({ h: "albums", path: [{ i: a.i, t: a.t, s: a.s }] });
const artistRef = (a: Item): Ref => ({ ...refOf(a), h: "artists" });

/** The album this points at, if the library has it several times. */
export function severalOf(ref: Ref, albums = state.lists.albums?.items ?? []): Item | undefined {
  const [p] = ref.path;
  return ref.h === "albums" && ref.path.length === 1 ? albums.find((a) => a.v?.some((x) => x.i === p.i && x.t === p.t)) : undefined;
}
/** The artist this points at, whichever of their entries it is. */
export function artistOf(ref: Ref, artists = state.lists.artists?.items ?? []): Item | undefined {
  const [p] = ref.path;
  return ref.h === "artists" && ref.path.length === 1 ? artists.find((a) => people.entries(a).some((x) => x.i === p.i && x.t === p.t)) : undefined;
}
const whole = (a: Item, l: Page[]): Page => ({ ...l[0], title: a.t, subtitle: a.s, image: a.k ?? l[0].image, items: people.together(l.map((p) => ({ items: p.items.map((i) => ({ ...i, at: { ...p.ref, path: [...p.ref.path, { i: i.i, t: i.t, s: i.s }] } })) }))) });
/** The page of an artist with several entries, with what all of those have. */
export function cachedArtist(a: Item): Page | undefined {
  const l = people.entries(a).map((x) => cached(artistRef(x)));
  return l.every((p) => !!p) ? whole(a, l) : undefined;
}
export async function openArtistPage(a: Item): Promise<Page> {
  const l: Page[] = [];
  for (const x of people.entries(a)) l.push(await open(artistRef(x)));
  return whole(a, l);
}

/** What it has of an album's copies already, or all of them read. */
export function cachedAlbum(a: Item): Page | undefined {
  const l = pagesOf(a).map((r) => cached(r));
  return l.every((p) => !!p) ? joined(l) : undefined;
}
export const openAlbumPage = async (a: Item, quiet = false) => {
  const l: Page[] = [];
  for (const r of pagesOf(a)) l.push(await open(r, quiet));
  return joined(l);
};
/** The copy in front, and those with songs it doesn't have. */
const pagesOf = (a: Item) => (complete(a) ? [refOf(a)] : [refOf(a), ...a.v!.filter((x) => x.i !== a.i && !x.spare).map(refOf)]);
const joined = (l: Page[]) => (l.length > 1 ? combine(l) : l[0]);

/** Albums in several copies as their songs, when no copy has them all. */
async function spread(refs: Ref[], act: Act): Promise<Ref[]> {
  const out: Ref[] = [];
  for (const r of refs) {
    const one = artistOf(r);
    if (one?.same && act !== "radio") {
      out.push(...(act === "shuffle" ? await shuffled(one) : one.same.map(artistRef)));
      continue;
    }
    const a = severalOf(r);
    // Roon starts its radio from a single album.
    if (!a || complete(a) || act === "radio") {
      out.push(a ? refOf(a) : r);
      continue;
    }
    const songs = ((cachedAlbum(a) ?? (await openAlbumPage(a))).items).map((i) => i.at!);
    out.push(...(act === "shuffle" ? songs.sort(() => Math.random() - 0.5) : songs));
  }
  return out;
}

/** Roon can only shuffle one entry of an artist, so for several it's done here: songs from up to
 *  twenty of their albums. */
async function shuffled(a: Item): Promise<Ref[]> {
  const albums = (await openArtistPage(a)).items.filter((i) => i.h === "list" && i.at), songs: Ref[] = [];
  for (const i of mix(albums).slice(0, 20)) {
    const p = await open(i.at!, true).catch(() => undefined);
    for (const s of p?.items ?? []) if (s.h === "action_list" && !isPlayAll(s)) songs.push({ ...p!.ref, path: [...p!.ref.path, { i: s.i, t: s.t, s: s.s }] });
  }
  return songs.length ? mix(songs).slice(0, 100) : a.same!.map(artistRef);
}
const mix = <T,>(l: T[]) => l.map((x) => [Math.random(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]);

/** Reads all of a page. A long one goes to `first` as soon as its beginning is there. */
export async function open(ref: Ref, quiet = false, first?: (p: Page) => void): Promise<Page> {
  let p = await call<Page>(quiet ? "peek" : "open", { ref });
  if (p.items.length < p.total && !quiet) {
    first?.(p);
    const rest = await call<Page>("rest", { ref: p.ref, from: p.items.length });
    // When it changed in between, the two needn't fit together.
    p = rest.total === p.total ? { ...p, items: [...p.items, ...rest.items] } : await call<Page>("peek", { ref });
  }
  if (pages.size > 200) pages.clear();
  pages.set(keyOf(ref), p);
  return p;
}

// ---- Keeping up with the Rust side ----

export async function loadList(kind: Kind) {
  const l = await ask<List>("list", { kind });
  if (!l) return;
  if (kind === "albums") {
    every = l.items;
    l.items = fold(every, setting<Verdicts>("versions", {}));
    compare();
  }
  if (kind === "artists") {
    everyone = l.items;
    own = people.pictures(everyone, l.lent);
    l.items = foldArtists();
    compareArtists();
  }
  if (kind === "playlists") {
    undressed = { ...l };
    void study();
    void readMqa(l.items.filter(isMqaList));
    l.items = dress(l.items, l.own, setting<Sleeves>("sleeves", {}));
  }
  set({ lists: { ...state.lists, [kind]: l } });
}
let mqaRead = "";
/** Reads the playlists of MQA songs, when their number of songs is another one. */
async function readMqa(l: Item[]) {
  const key = JSON.stringify(l.map((i) => [i.i, i.t, i.s]));
  if (small || key === mqaRead) return;
  mqaRead = key;
  const all: Tune[] = [];
  for (const { i, t, s } of l) {
    const p = await call<Page>("peek", { ref: { h: "playlists", path: [{ i, t, s }] } }).catch(() => null);
    // It's tried again when the playlists are read the next time.
    if (!p) return void (mqaRead = "");
    for (const x of p.items) if (x.s && x.h === "action_list") all.push({ t: x.t, a: x.s, at: 0 });
  }
  if (key === mqaRead) set({ mqa: all });
}
/** The playlists as they came. */
let undressed: List | null = null;
/** Gives the playlists their covers again, after a choice or once their colours are known. */
function dressAgain() {
  const l = state.lists.playlists;
  if (l && undressed) set({ lists: { ...state.lists, playlists: { ...l, items: dress(undressed.items, undressed.own, setting<Sleeves>("sleeves", {})) } } });
}
let studying = false;
/** Finds out the colours for new ones, and goes on when the list was read again meanwhile. */
async function study() {
  if (studying) return;
  studying = true;
  for (let l: List | null = null; l !== undressed; ) if (await learn((l = undressed!))) dressAgain();
  studying = false;
}
/** Shows a playlist with hum's cover, or with the one it came with. */
export function chooseSleeve(name: string, mine: boolean) {
  save("sleeves", { ...setting<Sleeves>("sleeves", {}), [name]: mine });
  dressAgain();
}

/** The albums as Roon lists them, each version by itself. */
let every: Item[] = [], comparing = false;
function refold(versions: Verdicts) {
  save("versions", versions);
  const l = state.lists.albums;
  if (l) set({ lists: { ...state.lists, albums: { ...l, items: fold(every, versions) } } });
}
/** Reads the songs of the albums that share a name, once, to tell versions from different albums. */
const checked = new Set<string>();
async function compare() {
  if (comparing || state.status.status !== "connected") return;
  comparing = true;
  const known = setting<Verdicts>("versions", {}), found: Verdicts = {}, of = every;
  for (const [name, l] of doubles(of)) {
    // Songs come and go with the covers staying the same, so each is read again once every time hum runs.
    if (holds(known[name], l) && checked.has(name)) continue;
    if (of !== every || state.status.status !== "connected") break;
    try {
      const songs: Item[][] = [];
      for (const a of l) songs.push((await open(refOf(a), true)).items);
      const v = judge(l, songs);
      checked.add(name);
      if (JSON.stringify(v) !== JSON.stringify(known[name])) found[name] = v;
    } catch { /* one that can't be read stays as it is until the next time */ }
  }
  comparing = false;
  if (Object.keys(found).length) refold({ ...setting<Verdicts>("versions", {}), ...found });
  // The library was read again in the meantime.
  if (of !== every) compare();
}

/** The artists as Roon lists them, and which have a picture of Roon's. */
let everyone: Item[] = [], own = new Map<number, string>(), comparingArtists = false;
const foldArtists = () => people.fold(everyone, own, setting<people.Verdicts>("artists.known", {}), setting<people.Said[]>("artists.said", []));
function refoldArtists() {
  const l = state.lists.artists;
  if (!l) return;
  const items = foldArtists(), names: Record<string, string> = {};
  for (const a of items) for (const x of a.same ?? []) if (x.t !== a.t) names[x.t] = a.t;
  // Mood playlists are put together on the other side, by name.
  if (JSON.stringify(names) !== JSON.stringify(setting("artists.names", {}))) save("artists.names", names);
  set({ lists: { ...state.lists, artists: { ...l, items } } });
}
/** What was read of them since hum started, and with which genres. */
const met = new Map<string, number>();
/** Reads the albums of artists whose names are alike, to tell one with several entries from two people. */
async function compareArtists() {
  if (comparingArtists || state.status.status !== "connected") return;
  comparingArtists = true;
  const of = everyone, pics = own, read = state.genresRead, known = setting<people.Verdicts>("artists.known", {}), found: people.Verdicts = {}, groups = people.namesakes(of);
  // The numbers in it go by the albums as Roon lists them.
  const g = groups.size ? await call<{ names: string[]; up?: (number | null)[]; of: number[][] }>("genremap").catch(() => undefined) : undefined, albums = every, at = new Map(albums.map((a, n) => [nameOf(a), n])), n = new Map<string, number>();
  for (const l of g?.of ?? []) for (const x of l) n.set(g!.names[x], (n.get(g!.names[x]) ?? 0) + 1);
  const genres: people.Genres = g ? { of: (a) => (g.of[at.get(nameOf(a)) ?? -1] ?? []).map((x) => g.names[x]), up: new Map(g.names.flatMap((x, i) => (g.up?.[i] == null ? [] : [[x, g.names[g.up[i]!]] as [string, string]]))), n, all: albums.length } : people.NOGENRES;
  for (const [name, l] of groups) {
    const had = people.holds(known[name], l, pics);
    if (had && met.get(name) === read) continue;
    if (of !== everyone || state.status.status !== "connected") break;
    try {
      const pages: Item[][] = [];
      for (const a of l) pages.push((await open(artistRef(a), true)).items);
      const v = people.judge(l, pics, pages, genres);
      met.set(name, read);
      // Without the genres there's less to go by than there was.
      if (had && !g?.names.length) v.of = known[name].of;
      if (JSON.stringify(v) !== JSON.stringify(known[name])) found[name] = v;
    } catch { /* one that can't be read stays as it is until the next time */ }
  }
  comparingArtists = false;
  if (Object.keys(found).length) save("artists.known", Object.fromEntries(Object.entries({ ...known, ...found }).filter(([k]) => groups.has(k))));
  if (of === everyone) refoldArtists();
  if (of !== everyone || read !== state.genresRead) compareArtists();
}
/** Says by hand whether two artists are the same, for this PC. */
export function sayArtists(a: Item, b: Item, same: boolean) {
  const groups = people.namesakes(everyone), known = setting<people.Verdicts>("artists.known", {}), who = (i: Item) => people.whoIs(i, own, known, groups);
  const is = (x: people.Who, i: Item) => JSON.stringify([x.t, x.k, x.k ? 0 : x.al]) === JSON.stringify([i.t, own.get(i.i), own.get(i.i) ? 0 : who(i).al]);
  const [l, m] = [people.entries(a), people.entries(b)], pairs = l.flatMap((x) => m.map((y) => [x, y] as const));
  // What was said before about any of these makes way.
  const rest = setting<people.Said[]>("artists.said", []).filter((s) => !pairs.some(([x, y]) => (is(s.a, x) && is(s.b, y)) || (is(s.a, y) && is(s.b, x))));
  save("artists.said", [...rest, ...(same ? pairs.slice(0, 1) : pairs).map(([x, y]) => ({ a: who(x), b: who(y), same }))]);
  refoldArtists();
}
export const refresh = (kind: Kind) => ask("refresh", { kind });
/** The lists being read, for what must not go before they're there. */
let loading: Promise<unknown> = Promise.resolve();
let wayN = 0;
/** Puts what's on its way from TIDAL in the lists. A song is looked up in Roon's search once it's played.
 *  An album has a page to open, so that's looked up first, and again later if it isn't found. */
async function onTheWay(c: State["coming"], late = 0) {
  const n = ++wayN, key = (x: Coming) => `${x.t}\u0001${x.s}\u0001${x.at}`, had = new Map(state.coming.albums.map((x) => [key(x), x.found]));
  // What Roon has by now leaves this list as it joins the other one.
  await loading;
  if (n !== wayN) return;
  set({ coming: { tracks: c.tracks.map((x) => ({ ...x, found: byName(x) })), albums: c.albums.map((x) => ({ ...x, found: had.get(key(x)) })) } });
  let left = false;
  for (const x of state.coming.albums) {
    if (x.found) continue;
    const found = await call<Coming["found"]>("find_album", { t: x.t, s: x.s }).catch(() => null);
    if (n !== wayN) return;
    if (found) set({ coming: { ...state.coming, albums: state.coming.albums.map((y) => (key(y) === key(x) ? { ...y, found } : y)) } });
    else left = true;
  }
  if (left && late < 10) setTimeout(() => n === wayN && void onTheWay(c, late + 1), 60e3 * (late + 1));
}
/** Looks for new music on TIDAL and in Roon, and says what came of it. */
export async function lookFor(kind: Kind) {
  const r = await ask<{ new: number; error: string | null }>("look", { kind });
  if (!r) return;
  if (r.error) return say(r.error, true);
  await loading;
  say(foundNew(r.new, kind === "tracks" || kind === "albums" ? state.coming[kind].length : 0, kind));
}
/** Lists too long to keep on disk are read when they're first needed. */
export const need = (kind: Kind) => void (state.lists[kind]?.items.length || loadList(kind).then(() => call<{ at: number }>("list", { kind }).then((l) => !l.at && refresh(kind))));

/** Tells the playhead what Roon last said about the room on screen. */
function heard() {
  const z = state.zone, n = z?.now_playing;
  playhead.report(`${z?.zone_id}|${n?.three_line.line1}|${n?.three_line.line3}|${n?.length}`, n?.seek_position ?? 0, z?.state === "playing", performance.now());
}
function zones(list: Zone[]) {
  const zone = pickZone(list, state.settings.output ?? state.zone?.outputs[0]?.output_id);
  const moved = zone?.zone_id !== state.zone?.zone_id;
  const starting = state.starting && waitOn(state.starting, list.find((z) => z.zone_id === state.starting!.zone));
  set({ zones: list, zone, starting });
  heard();
  if (moved) call("follow", { zone: zone?.zone_id ?? null }).catch(() => {});
}

/** The mini player and the popout: no library to load there. */
const small = !!location.search;
let started = false;
export async function start() {
  if (started) return;
  started = true;
  on<Status>("status", (status) => (set({ status }), !small && (compare(), compareArtists())));
  on<Zone[]>("zones", zones);
  on<{ zone_id: string; seek_position: number }[]>("seek", (seeks) => {
    const list = state.zones.map((z) => {
      const s = seeks.find((x) => x.zone_id === z.zone_id);
      return s && z.now_playing ? { ...z, now_playing: { ...z.now_playing, seek_position: s.seek_position } } : z;
    });
    let { starting } = state;
    const s = starting && seeks.find((x) => x.zone_id === starting!.zone), was = state.zones.find((z) => z.zone_id === s?.zone_id);
    if (starting && s) starting = waitOn(starting, list.find((z) => z.zone_id === s.zone_id), s.seek_position > (was?.now_playing?.seek_position ?? 0));
    set({ zones: list, zone: list.find((z) => z.zone_id === state.zone?.zone_id), starting });
    if (seeks.some((x) => x.zone_id === state.zone?.zone_id)) heard();
  });
  on<{ zone: string | null; items: QueueItem[] }>("queue", (q) => {
    if (q.zone !== null && q.zone !== state.zone?.zone_id) return;
    // While songs are being moved, what comes in between isn't where they end up.
    if (moving.n && q.zone === moving.zone) moving.held = q.items;
    else set({ queue: q.items });
  });
  on<State["quality"]>("quality", (quality) => set({ quality }));
  if (!small) nothingYet();
  if (!small) on<State["waves"]>("waves", (waves) => set({ waves }));
  on<{ kind: Kind; done: number; total: number }>("indexing", (p) => set({ indexing: { ...state.indexing, [p.kind]: p } }));
  on<{ kind: Kind; error: string | null }>("library", ({ kind, error }) => {
    set({ indexing: { ...state.indexing, [kind]: undefined }, listError: { ...state.listError, [kind]: error ?? undefined } });
    if (!error) loading = Promise.all([loading, loadList(kind)]);
  });
  // Another window or the menu by the clock changed a setting. The rest the big one sets itself.
  on<{ key: string; value: unknown; /** Changed on the other computer. */ from?: string }>("setting", ({ key, value, from }) => {
    if (state.settings[key] === value || (!from && !["output", "mood.pause", "queueedit"].includes(key) && !small)) return;
    set({ settings: { ...state.settings, [key]: value } });
    if (key === "output") zones(state.zones);
    if (small) return;
    if (key === "artists.said") refoldArtists();
    if (key === "sleeves") dressAgain();
  });
  if (!small) on<State["onward"]>("onward", (onward) => set({ onward }));
  if (!small) on<Tune[]>("unplayable", (marks) => set({ marks }));
  on<State["job"]>("job", (job) => set({ job }));
  on<State["sleep"]>("sleep", (sleep) => set({ sleep }));
  if (!small) on<MoodList[]>("moods", (l) => set({ moods: adopt(l, () => crypto.randomUUID()) }));
  if (!small) on<Together>("together", (together) => set({ together }));
  if (!small) on<Tidal>("tidal", (tidal) => set({ tidal }));
  if (!small) on<State["coming"]>("coming", (c) => void onTheWay(c));
  if (!small) on<{ done: number; total: number }>("adding", ({ done, total }) => total > 5 && say(done < total ? `Looking up ${done + 1} of ${total} on TIDAL…` : "Adding them on TIDAL…"));
  if (!small) on<State["reading"]>("tidallist", (reading) => set({ reading }));
  if (!small) on<MoodState>("mood", (mood) => set({ mood }));
  // Only while it's waited for: after "Stop" the rest still trickles in.
  if (!small) on<string>("moodstep", (moodStep) => state.moodStep && set({ moodStep }));
  on("genremap", () => (set({ genresRead: state.genresRead + 1 }), !small && compareArtists()));
  if (!small) on("history", async () => set({ history: (await ask<Play[]>("history")) ?? [] }));
  const s = await ask<{ status: Status; sleep: State["sleep"]; settings: State["settings"]; zones: Zone[]; queue: { items: QueueItem[] }; quality: State["quality"]; waves: State["waves"]; onward: State["onward"] }>("state");
  if (!s) return;
  set({ status: s.status, sleep: s.sleep, settings: s.settings, queue: s.queue.items, quality: s.quality, waves: s.waves, onward: s.onward });
  // Settings can name a room and a page to open with; otherwise it's the room used last, and Home.
  const room = setting("room.first", "");
  if (s.zones.some((z) => z.outputs.some((o) => o.output_id === room))) set({ settings: { ...s.settings, output: room } });
  const page = setting<Kind | "home" | "history" | "discover" | "stats">("page.first", "home");
  set({ routes: [page === "home" || page === "history" || page === "discover" || page === "stats" ? { at: page } : { at: "list", kind: page }] });
  zones(s.zones);
  // Follow the room even if it's the one followed already: another window may have been in charge.
  if (state.zone) call("follow", { zone: state.zone.zone_id }).catch(() => {});
  if (small) return;
  set({ marks: (await ask<Tune[]>("unplayable")) ?? [], history: (await ask<Play[]>("history")) ?? [], tidal: (await ask<Tidal>("tidal")) ?? null, mood: (await ask<MoodState>("mood_state")) ?? null, together: (await ask<Together>("together")) ?? null, moods: adopt((await ask<MoodList[]>("mood_kept")) ?? [], () => crypto.randomUUID()) });
  await Promise.all((["albums", "artists", "playlists", "genres", "radio"] as Kind[]).map(loadList));
  set({ ready: true });
  void call<State["coming"]>("coming").then(onTheWay, () => {});
  // Something was saved in TIDAL's app, most likely, if anything: so on coming back from there, and now and then.
  const look = () => void (document.visibilityState === "visible" && call("look").catch(() => {}));
  addEventListener("focus", look);
  setInterval(look, 5 * 60e3);
}
