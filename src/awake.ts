// Whether this window can be seen at all. Minimised or put away by the clock, Windows would have it
// go on drawing for nobody, so what moves on its own stops until it's back.
import { useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp, on } from "./api";
import { win } from "./look";

let away = false;
const heard = new Set<() => void>();
const tell = (now: boolean) => {
  if (now === away) return;
  away = now;
  heard.forEach((h) => h());
};
export const asleep = () => away || document.hidden;
export function onWake(h: () => void) {
  heard.add(h);
  return () => void heard.delete(h);
}
document.addEventListener("visibilitychange", () => heard.forEach((h) => h()));
if (inApp)
  win().then(({ label }) => {
    const look = (gone: string[]) => tell(gone.includes(label));
    on<string[]>("asleep", look);
    invoke<string[]>("asleep").then(look, () => {});
  });
export const useAsleep = () => useSyncExternalStore(onWake, asleep);
