// Which monitor hum is on, and whether the screen protection is on there: an OLED needs it, an LCD
// doesn't. Each monitor remembers its own answer, and a new one goes by the last general choice.
import { invoke } from "@tauri-apps/api/core";
import { inApp, on } from "./api";
import { save, set, use, useSetting } from "./store";
import type { Screen } from "./types";

if (inApp) {
  const took = (screens: Screen[]) => set({ screens });
  on<Screen[]>("screens", took);
  invoke<Screen[]>("screens").then(took, () => {});
}

const NONE: Record<string, boolean> = {};
export function useGuard() {
  const screens = use((s) => s.screens), all = useSetting("guard", true), each = useSetting("guard.screens", NONE);
  const here = screens.find((s) => s.here), at = (s?: Screen) => (s && each[s.id]) ?? all;
  return {
    screens, here, at, on: at(here),
    /** Without a monitor to go by, it's for all of them. */
    turn: (to: boolean, s?: Screen) => void (s ? save("guard.screens", { ...each, [s.id]: to }) : save("guard", to)),
  };
}
