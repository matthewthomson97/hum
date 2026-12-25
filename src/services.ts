// Reads what there is in Roon's Browse, and gives the first few of any list in it.
import { useEffect, useState } from "react";
import { call } from "./api";
import { slowly } from "./background";
import { four } from "./logic";
import { folder, inside, into, isTidal, NO_NAMES, serviceRef, songsIn, sorted } from "./offer";
import { sleeveKey } from "./sleeve";
import { get, save, set, setting, use } from "./store";
import type { Item, Page, Ref } from "./types";

/** Reads what there is, each time hum connects. */
export async function readRoon() {
  try {
    const root = (await glance({ h: "browse", path: [] })).items, lib = root.find((i) => /^library$/i.test(i.t));
    const { services, ...rest } = sorted(root, lib ? (await glance(serviceRef(lib.t))).items : []);
    const now = (parts: (t: string) => Item[]) => set({ roon: { ...rest, services: services.map((t) => ({ t, parts: parts(t) })) } });
    const was = get().roon;
    now((t) => was?.services.find((x) => x.t === t)?.parts ?? []);
    if (services.join("\n") !== setting("services", NO_NAMES).join("\n")) save("services", services);
    const parts = new Map<string, Item[]>();
    // One that doesn't answer still has its page, which says so.
    for (const t of services) parts.set(t, await glance(serviceRef(t)).then((p) => p.items.filter(folder), () => []));
    now((t) => parts.get(t) ?? []);
    void coversAhead();
  } catch { /* offline again: the next connection reads it */ }
}

// ---- A look at the first few of a list ----

const FEW = 60, FRESH = 15 * 60 * 1000;
const seen = new Map<string, { page: Page; at: number }>();
const keyOf = (r: Ref) => r.path.map((s) => `${s.i ?? ""} ${s.t}`).join("\u0001");
/** Roon asks the service for each list it opens, which can take seconds: several at once, in the
 *  order they came up, and not for what's gone from the screen by the time it's their turn. */
const LANES = [0, 1, 2];
let free = [...LANES], line: { ask: (lane: number) => Promise<void>; still: () => boolean; drop: () => void }[] = [];
function move() {
  while (free.length && line.length) {
    const next = line.shift()!;
    if (!next.still()) {
      next.drop();
      continue;
    }
    const lane = free.shift()!;
    void next.ask(lane).finally(() => (free.push(lane), move()));
  }
}
const GONE = "Not wanted any more.";
const peek = (ref: Ref, most: number, still = () => true) =>
  new Promise<Page>((ok, no) => {
    line.push({ ask: (lane) => call<Page>("peek", { ref, most, lane }).then(ok, no), still, drop: () => no(GONE) });
    move();
  });
async function glance(ref: Ref, most = FEW, still?: () => boolean): Promise<Page> {
  const page = await peek(ref, most, still);
  // Roon may have the songs in a moment.
  if (page.missing) return page;
  if (seen.size > 400) seen.clear();
  seen.set(keyOf(ref), { page, at: Date.now() });
  return page;
}
/** What's in a list. Shows what it had at once, and looks again after a while: services change. */
export function useGlance(ref: Ref | undefined, turn = 0): { page?: Page; error?: string } {
  const key = ref ? keyOf(ref) : "", on = use((s) => s.status.status === "connected"), [got, setGot] = useState<{ key: string; page?: Page; error?: string }>();
  useEffect(() => {
    const had = seen.get(key);
    if (!ref || !on || (had && !turn && Date.now() - had.at < FRESH)) return;
    let stop = false;
    glance(ref, FEW, () => !stop).then((page) => !stop && setGot({ key, page }), (e) => !stop && setGot({ key, page: had?.page, error: String(e) }));
    return () => void (stop = true);
  }, [key, on, turn]);
  return got?.key === key ? got : { page: ref && seen.get(key)?.page };
}

// ---- Covers for what has none ----
//
// Roon gives no pictures for the playlists of a service, nor for the lists they're in. TIDAL has one
// for each of its own, if hum may search there; otherwise four covers from inside do.

const KEPT = "insides", MOST = 600, DAY = 24 * 3600e3;
/** The covers found inside, for the next time hum opens. TIDAL's own pictures aren't in it: those are
 *  kept on the other side for as long as TIDAL allows. */
let known: Record<string, { k: string; at: number }> | undefined;
function covers() {
  if (!known) {
    try { known = JSON.parse(localStorage.getItem(KEPT) ?? "{}"); } catch { /* found again */ }
    known ??= {};
  }
  return known;
}
function keep(key: string, k: string) {
  const all = covers();
  all[key] = { k, at: Date.now() };
  const l = Object.entries(all);
  if (l.length > MOST) known = Object.fromEntries(l.sort((a, b) => b[1].at - a[1].at).slice(0, MOST / 2));
  if (!k.includes("tidal_")) localStorage.setItem(KEPT, JSON.stringify(Object.fromEntries(Object.entries(known!).filter((x) => !x[1].k.includes("tidal_")))));
}
/** By name alone: where it is in the list changes from day to day. */
const nameOf = (r: Ref) => r.path.map((s) => s.t).join("\u0001");

/** The playlist of TIDAL's own that Roon calls this. */
export async function offered(i: Item, known = false): Promise<{ id: string; k?: string } | undefined> {
  const n = songsIn(i), t = get().tidal;
  if (!n || !t?.on || !t.finds) return;
  const o = await call<[string, string | null] | null>("tidal_offer", { t: i.t, n, known }).catch(() => null);
  return o ? { id: o[0], k: o[1] ?? undefined } : undefined;
}

/** The same for a cover, a few at once, as TIDAL takes a moment to answer. When it's busy, Roon does. */
const asking = new Set<Promise<unknown>>(), ASK = 4;
const resting = () => (get().tidal?.hold ?? 0) * 1000 > Date.now();
async function fromTidal(i: Item, still: () => boolean): ReturnType<typeof offered> {
  // What's known already doesn't wait for what isn't.
  const known = await offered(i, true);
  if (known) return known;
  while (asking.size >= ASK) await Promise.race(asking);
  if (!still() || resting()) return;
  const mine = Promise.race([offered(i), new Promise<undefined>((r) => setTimeout(r, 8000))]);
  asking.add(mine);
  return mine.finally(() => asking.delete(mine));
}

/** How many lists down it looks, and how many of each: the first may be empty. */
const DEEP = 3, WIDE = 3;
async function coverOf(i: Item, at: Ref, still: () => boolean, deep = 0): Promise<string | undefined> {
  const tidal = isTidal(at.path[0]?.t ?? "") ? await fromTidal(i, still) : undefined;
  if (tidal?.k || !still()) return tidal?.k;
  const had = seen.get(keyOf(at)), l = inside(had && Date.now() - had.at < FRESH ? had.page : await peek(at, 24, still)), k = four(l);
  if (k) return k;
  const lists = l.filter((x) => x.h === "list");
  if (isTidal(at.path[0]?.t ?? "") && lists.some(songsIn)) {
    const some = new Set((await Promise.all(lists.slice(0, 5).map((x) => fromTidal(x, still)))).flatMap((o) => o?.k ?? []));
    if (some.size) return some.size < 4 ? [...some][0] : [...some].slice(0, 4).join("+");
  }
  if (deep >= DEEP) return;
  for (const x of lists.slice(0, WIDE)) {
    if (!still()) return;
    const k = await coverOf(x, into(at, x), still, deep + 1).catch(() => undefined);
    if (k) return k;
  }
}

/** Finds TIDAL's covers before their page is opened: a list or a few covers at a time, while there's nothing
 *  else going on. What's known already takes no asking, so after the first time it's only what's new. */
const LISTS = 40, COVERS = 300, EVERY = 6 * 3600e3, LATER = 10 * 60e3;
let ahead = 0, again: ReturnType<typeof setTimeout> | undefined;
export async function coversAhead() {
  clearTimeout(again);
  const mine = ++ahead, on = () => mine === ahead && !!get().tidal?.finds && get().status.status === "connected";
  const later = (ms: number) => void (again = setTimeout(() => void coversAhead(), ms));
  const top = get().roon?.services.find((s) => isTidal(s.t));
  if (!top || !on()) return;
  const at = serviceRef(top.t), lists = top.parts.map((i) => into(at, i)), had = new Set<string>();
  try {
    // The first part whole before the next one: what's new is what's looked at most.
    for (let n = 0; lists.length && n < LISTS && had.size < COVERS; n++) {
      const here = lists.shift()!, l = inside(await slowly("covers", () => glance(here)));
      if (!on()) return;
      // Albums and artists have pictures, or a line under their name.
      if (here.path.length < 4) lists.unshift(...l.filter((i) => folder(i) && !i.k && !i.s && !/^(albums|tracks|artists)$/i.test(i.t)).map((i) => into(here, i)));
      const bare: Item[] = [];
      for (const i of l) if (songsIn(i) && !had.has(i.t) && had.add(i.t) && !(await offered(i, true))) bare.push(i);
      for (let k = 0; k < bare.length; k += ASK) {
        await slowly("covers", () => Promise.all(bare.slice(k, k + ASK).map((i) => fromTidal(i, on))));
        if (!on()) return;
        if (resting()) return later(LATER);
      }
    }
    later(EVERY);
  } catch { /* offline: the next connection begins again */ }
}

/** When to look again for one that had nothing. */
const AGAIN = [5000, 15000, 45000];
/** The cover to show for something a service has. Until one is found it's a drawn one. */
export function useCoverOf(item: Item, at: Ref): string | undefined {
  const bare = !item.k && item.h === "list", key = bare ? nameOf(at) : "", on = use((s) => s.status.status === "connected"), finds = use((s) => !!s.tidal?.finds);
  const [, found] = useState(0), had = bare ? covers()[key] : undefined;
  useEffect(() => {
    const had = covers()[key];
    if (!bare || !on || (had && Date.now() - had.at < DAY)) return;
    let stop = false, timer: ReturnType<typeof setTimeout> | undefined;
    const look = async (turn: number) => {
      const k = await coverOf(item, at, () => !stop).catch(() => undefined);
      if (k) keep(key, k);
      if (stop) return;
      if (k) found((n) => n + 1);
      else if (turn < AGAIN.length) timer = setTimeout(() => void look(turn + 1), AGAIN[turn]);
    };
    void look(0);
    return () => ((stop = true), clearTimeout(timer));
  }, [key, bare, on, finds]);
  return item.k ?? had?.k ?? (bare ? sleeveKey(item.t, []) : undefined);
}
