// What the screens show, in one place. Components read it with `use(…)`; everything that changes
// it is in here too.
import { useSyncExternalStore } from "react";
import { call, on } from "./api";
import { pickZone, same } from "./logic";
import type { Act, Kind, List, Page, Play, QueueItem, Ref, Route, SignalPath, Status, Zone } from "./types";

export type Popup = "rooms" | "quality" | "sleep" | null;
export type MenuItem = { label: string; run: () => void } | null;
type State = {
  ready: boolean;
  status: Status;
  zones: Zone[];
  zone?: Zone;
  queue: QueueItem[];
  quality: { paths: Record<string, SignalPath>; note?: string | null };
  settings: Record<string, unknown>;
  lists: Partial<Record<Kind, List>>;
  indexing: Partial<Record<Kind, { done: number; total: number }>>;
  listError: Partial<Record<Kind, string>>;
  history: Play[];
  job: { done: number; total: number } | null;
  sleep: { zone: string; until: number } | null;
  toast: { text: string; bad: boolean; n: number } | null;
  routes: Route[];
  forward: Route[];
  /** Full-screen now playing. */
  now: boolean;
  queueOpen: boolean;
  popup: Popup;
  menu: { x: number; y: number; items: MenuItem[] } | null;
};

let state: State = {
  ready: false, status: { status: "searching" }, zones: [], queue: [], quality: { paths: {} }, settings: {}, lists: {}, indexing: {}, listError: {},
  history: [], job: null, sleep: null, toast: null, routes: [{ at: "list", kind: "albums" }], forward: [], now: false, queueOpen: false, popup: null, menu: null,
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
export const useSetting = <T,>(k: string, or: T): T => use((s) => (s.settings[k] as T) ?? or);
export function save(key: string, value: unknown) {
  set({ settings: { ...state.settings, [key]: value } });
  return ask("set", { key, value });
}

// ---- Asking the Rust side ----

let toasts = 0;
export function say(text: string, bad = false) {
  const n = ++toasts;
  set({ toast: { text, bad, n } });
  setTimeout(() => state.toast?.n === n && set({ toast: null }), bad ? 7000 : 2600);
}
/** Like `call`, but a failure is shown at the bottom of the screen instead of thrown. */
export async function ask<T>(cmd: string, args: object = {}): Promise<T | undefined> {
  try {
    return await call<T>(cmd, args);
  } catch (e) {
    say(String(e), true);
  }
}

export const transport = (method: string, body: object) => ask("transport", { method, body });
export function control(what: "playpause" | "next" | "previous" | "stop") {
  const z = state.zone;
  if (z) transport("control", { zone_or_output_id: z.zone_id, control: what });
}
export function seek(seconds: number, how: "absolute" | "relative" = "absolute") {
  const z = state.zone;
  if (z?.now_playing?.length) transport("seek", { zone_or_output_id: z.zone_id, how, seconds: Math.round(seconds) });
}
/** One step louder or quieter, in every output of the room. */
export function nudge(by: 1 | -1) {
  for (const o of state.zone?.outputs ?? [])
    if (o.volume) transport("change_volume", { output_id: o.output_id, how: o.volume.type === "incremental" ? "relative" : "relative_step", value: by });
}

const DONE: Record<Act, string> = { now: "", next: "Playing next", queue: "Added to the queue", shuffle: "", radio: "Radio started" };
export async function play(refs: Ref[], act: Act = "now") {
  const z = state.zone;
  if (!z) return say("Pick a room to play in first.", true);
  if (!refs.length) return;
  const r = await ask<{ missed?: number; stopped?: boolean }>("play", { refs, act, zone: z.zone_id });
  if (!r || r.stopped) return;
  if (r.missed) say(`${r.missed} couldn't be added.`, true);
  else if (DONE[act]) say(DONE[act]);
}

export function pick(z: Zone) {
  set({ zone: z });
  call("follow", { zone: z.zone_id }).catch(() => {});
  save("output", z.outputs[0]?.output_id);
}

// ---- Getting around ----

export const useRoute = () => use((s) => s.routes[s.routes.length - 1]);
export function go(to: Route) {
  const here = state.routes[state.routes.length - 1];
  if (!same(here, to)) set({ routes: [...state.routes.slice(-60), to], forward: [] });
  set({ now: false, menu: null, popup: null });
}
/** Swaps what's on screen without adding a step to go back to: typing in the search box. */
export function swap(to: Route) {
  set({ routes: [...state.routes.slice(0, -1), to], now: false });
}
export function back() {
  if (state.now) return set({ now: false });
  if (state.routes.length > 1) set({ routes: state.routes.slice(0, -1), forward: [state.routes[state.routes.length - 1], ...state.forward] });
}
export function ahead() {
  if (state.forward.length) set({ routes: [...state.routes, state.forward[0]], forward: state.forward.slice(1), now: false });
}

/** Opens someone by name, from the line under a song. */
export function openArtist(name: string) {
  const list = state.lists.artists?.items ?? [];
  // "A, B" is one name for some artists and two people for others: try the whole line first.
  for (const n of [name, ...name.split(/, | \/ | & /)]) {
    const i = list.find((x) => x.t.toLowerCase() === n.trim().toLowerCase());
    if (i) return go({ at: "page", ref: { h: "artists", path: [{ i: i.i, t: i.t, s: i.s }] }, title: i.t, sub: i.s, image: i.k });
  }
  go({ at: "search", q: name });
}
export function openAlbum(title: string, artist?: string) {
  const t = title.toLowerCase(), all = (state.lists.albums?.items ?? []).filter((x) => x.t.toLowerCase() === t);
  const i = all.find((x) => artist && (x.s ?? "").toLowerCase().includes(artist.toLowerCase().split(/, | \/ /)[0])) ?? all[0];
  if (i) go({ at: "page", ref: { h: "albums", path: [{ i: i.i, t: i.t, s: i.s }] }, title: i.t, sub: i.s, image: i.k });
  else go({ at: "search", q: title });
}

// ---- Pages already opened, so going back is instant ----

const pages = new Map<string, Page>();
const keyOf = (r: Ref) => JSON.stringify([r.h, r.input, r.path.map((s) => [s.t, s.s])]);
export const cached = (r: Ref) => pages.get(keyOf(r));
export async function open(ref: Ref, quiet = false): Promise<Page> {
  const p = await call<Page>(quiet ? "peek" : "open", { ref });
  if (pages.size > 200) pages.clear();
  pages.set(keyOf(ref), p);
  return p;
}

// ---- Keeping up with the Rust side ----

export async function loadList(kind: Kind) {
  const l = await ask<List>("list", { kind });
  if (l) set({ lists: { ...state.lists, [kind]: l } });
}
export const refresh = (kind: Kind) => ask("refresh", { kind });

function zones(list: Zone[]) {
  const zone = pickZone(list, state.settings.output ?? state.zone?.outputs[0]?.output_id);
  const moved = zone?.zone_id !== state.zone?.zone_id;
  set({ zones: list, zone });
  if (moved) call("follow", { zone: zone?.zone_id ?? null }).catch(() => {});
}

let started = false;
export async function start() {
  if (started) return;
  started = true;
  on<Status>("status", (status) => set({ status }));
  on<Zone[]>("zones", zones);
  on<{ zone_id: string; seek_position: number }[]>("seek", (seeks) => {
    const list = state.zones.map((z) => {
      const s = seeks.find((x) => x.zone_id === z.zone_id);
      return s && z.now_playing ? { ...z, now_playing: { ...z.now_playing, seek_position: s.seek_position } } : z;
    });
    set({ zones: list, zone: list.find((z) => z.zone_id === state.zone?.zone_id) });
  });
  on<{ zone: string | null; items: QueueItem[] }>("queue", (q) => (q.zone === null || q.zone === state.zone?.zone_id) && set({ queue: q.items }));
  on<State["quality"]>("quality", (quality) => set({ quality }));
  on<{ kind: Kind; done: number; total: number }>("indexing", (p) => set({ indexing: { ...state.indexing, [p.kind]: p } }));
  on<{ kind: Kind; error: string | null }>("library", ({ kind, error }) => {
    set({ indexing: { ...state.indexing, [kind]: undefined }, listError: { ...state.listError, [kind]: error ?? undefined } });
    if (!error) loadList(kind);
  });
  on<State["job"]>("job", (job) => set({ job }));
  on<State["sleep"]>("sleep", (sleep) => set({ sleep }));
  on("history", async () => set({ history: (await ask<Play[]>("history")) ?? [] }));
  const s = await ask<{ status: Status; sleep: State["sleep"]; settings: State["settings"]; zones: Zone[]; queue: { items: QueueItem[] }; quality: State["quality"] }>("state");
  if (!s) return;
  set({ status: s.status, sleep: s.sleep, settings: s.settings, queue: s.queue.items, quality: s.quality });
  zones(s.zones);
  // Follow the room even if it's the one followed already: another window may have been in charge.
  if (state.zone) call("follow", { zone: state.zone.zone_id }).catch(() => {});
  set({ history: (await ask<Play[]>("history")) ?? [] });
  await Promise.all((["albums", "artists", "playlists", "genres", "radio"] as Kind[]).map(loadList));
  set({ ready: true });
}
