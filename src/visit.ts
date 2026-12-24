// What a page remembers belongs to one visit: how far down it was, what was typed in its filter, which
// tab it showed. Back and forward return to that visit. Opening the page again starts afresh, at the top.
import { useState } from "react";
import { get } from "./store";
import type { Route } from "./types";

const visits = new WeakMap<Route, Map<string, unknown>>();
export function visit() {
  const { routes } = get(), at = routes[routes.length - 1];
  return visits.get(at) ?? visits.set(at, new Map()).get(at)!;
}
/** Like useState, for coming back to it. */
export function useVisit<T>(key: string, first: T): [T, (v: T) => void] {
  const [mine] = useState(visit), [v, set] = useState(() => (mine.has(key) ? (mine.get(key) as T) : first));
  return [v, (to) => (mine.set(key, to), set(to))];
}
/** How far down it was. */
export const depth = {
  get: (id: string) => (visit().get(`down ${id}`) as number | undefined) ?? 0,
  set: (id: string, y: number) => void visit().set(`down ${id}`, y),
};
