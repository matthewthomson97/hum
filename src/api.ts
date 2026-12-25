// How the screens talk to the Rust side. In a browser (development and tests) the same calls go
// to `cargo run --example bridge` instead.
import { convertFileSrc, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { sleeveOf } from "./sleeve";

export const inApp = isTauri();

type Handler = (data: never) => void;
const handlers = new Map<string, Set<Handler>>();
const hear = (event: string, data: unknown) => handlers.get(event)?.forEach((h) => h(data as never));

let socket: Promise<WebSocket> | null = null;
let nextId = 1;
const waiting = new Map<number, (m: { ok?: unknown; err?: string }) => void>();
function bridge() {
  return (socket ??= new Promise((ok, no) => {
    const ws = new WebSocket("ws://127.0.0.1:1422");
    ws.onopen = () => ok(ws);
    ws.onerror = () => no(new Error("The development bridge isn't running."));
    ws.onclose = () => (socket = null);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.event) return hear(m.event, m.data);
      waiting.get(m.id)?.(m);
      waiting.delete(m.id);
    };
  }));
}

/** What only happens because somebody asked for it: how many of those are under way, and when the
 *  last one was done. Work in the background keeps out of their way. */
export const byHand = { now: 0, at: -Infinity };
const HAND = new Set(["open", "search", "play", "transport", "refresh", "look", "mood_make", "tidal_connect", "tidal_lists", "tidal_add"]);

export async function call<T = unknown>(cmd: string, args: object = {}): Promise<T> {
  if (!HAND.has(cmd)) return send<T>(cmd, args);
  byHand.now++;
  try {
    return await send<T>(cmd, args);
  } finally {
    byHand.now--;
    byHand.at = performance.now();
  }
}
async function send<T>(cmd: string, args: object): Promise<T> {
  if (inApp) return invoke<T>("call", { cmd, args });
  const ws = await bridge();
  return new Promise<T>((ok, no) => {
    const id = nextId++;
    waiting.set(id, (m) => ("err" in m ? no(m.err) : ok(m.ok as T)));
    ws.send(JSON.stringify({ id, cmd, args }));
  });
}

export function on<T>(event: string, handler: (data: T) => void) {
  let set = handlers.get(event);
  if (!set) {
    handlers.set(event, (set = new Set()));
    if (inApp) listen(event, (e) => hear(event, e.payload));
  }
  set.add(handler as Handler);
}

/** Where a cover can be loaded from. Roon draws them at the size asked for. */
export function art(key: string, size: number) {
  if (key.startsWith("own:")) return sleeveOf(key);
  return inApp ? convertFileSrc("", "art").replace(/\/$/, "") + `/${key}/${size}` : `http://127.0.0.1:1423/${key}/${size}`;
}
