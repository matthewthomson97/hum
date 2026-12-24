// What's in the left menu, in which order, and what's hidden. The order and the hidden ones are kept
// by id, also of those that aren't there now, such as TIDAL while Roon isn't signed in to it.
import type { IconName } from "./Icon";
import type { Kind, Route } from "./types";

/** `kind`: one of the library's lists. `service`: a streaming service, by name. */
export type Entry = { id: string; name: string; icon: IconName; route: Route; kind?: Kind; service?: string };
/** Hiding this one would hide the way back. */
export const STAYS = "settings";

/** All of them in your order. Any it doesn't know, from a newer hum or a new service, comes after the
 *  one it follows in hum's own order. */
export function arranged(own: string[], yours: string[]): string[] {
  const all = [...new Set(yours)];
  own.forEach((id, n) => {
    if (!all.includes(id)) all.splice(n ? all.indexOf(own[n - 1]) + 1 : 0, 0, id);
  });
  return all;
}

/** Puts one in front of what's at `at` in the list as it's shown, or behind them all. Gives the whole
 *  order, or nothing if that leaves everything where it was. */
export function placed(all: string[], shown: string[], id: string, at: number): string[] | undefined {
  const rest = shown.filter((x) => x !== id), n = shown.slice(0, at).filter((x) => x !== id).length;
  if (!shown.includes(id) || shown.indexOf(id) === n) return;
  const order = all.filter((x) => x !== id);
  order.splice(n < rest.length ? order.indexOf(rest[n]) : order.indexOf(rest[n - 1]) + 1, 0, id);
  return order;
}
