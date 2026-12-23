// Reads what there is in Roon's Browse, and gives the first few of any list in it.
import { useEffect, useState } from "react";
import { call } from "./api";
import { folder, NO_NAMES, serviceRef, sorted } from "./offer";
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
  } catch { /* offline again: the next connection reads it */ }
}

// ---- A look at the first few of a list ----

const FEW = 60, FRESH = 15 * 60 * 1000;
const seen = new Map<string, { page: Page; at: number }>();
const keyOf = (r: Ref) => r.path.map((s) => `${s.i ?? ""} ${s.t}`).join("\u0001");
async function glance(ref: Ref, most = FEW): Promise<Page> {
  const page = await call<Page>("peek", { ref, most });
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
    glance(ref).then((page) => !stop && setGot({ key, page }), (e) => !stop && setGot({ key, page: had?.page, error: String(e) }));
    return () => void (stop = true);
  }, [key, on, turn]);
  return got?.key === key ? got : { page: ref && seen.get(key)?.page };
}
