import { useSyncExternalStore } from "react";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { mac } from "./platform";

/** Where updating is up to, shared by the button in the toolbar and the one in Settings. */
export type UpdateState =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "current" }
  | { kind: "unreachable" }
  | { kind: "ready"; update: Update }
  | { kind: "downloading"; pct: number | null }
  | { kind: "failed"; message: string; update: Update };

let state: UpdateState = { kind: "idle" };
let lastCheck = 0;
let running: Promise<void> | null = null;
let found: Update | null = null;
const listeners = new Set<() => void>();
const set = (s: UpdateState) => {
  state = s;
  listeners.forEach((l) => l());
};

export function useUpdates(): UpdateState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Looks for a new version. `asked` is for the button: it says what it found, even when that's
 *  nothing. */
export async function checkForUpdates(asked = false): Promise<void> {
  if (!isTauri() || state.kind === "downloading") return;
  const before = state;
  if (asked) set({ kind: "checking" });
  running ??= look().finally(() => (running = null));
  try {
    await running;
    if (found) set({ kind: "ready", update: found });
    else if (asked) set({ kind: "current" });
  } catch {
    // Offline, or GitHub can't be reached. Checks on a timer try again later without a word.
    if (asked) set(before.kind === "ready" ? before : { kind: "unreachable" });
  }
}

async function look() {
  lastCheck = Date.now();
  found = await check({ timeout: 20000 });
}

/** When Hum comes to the front: at most every 30 minutes. */
export function checkIfDue() {
  if (Date.now() - lastCheck > 30 * 60 * 1000) checkForUpdates();
}

/** Forgets "up to date" once Settings closes, so it isn't still showing days later. */
export function clearAnswer() {
  if (state.kind === "current" || state.kind === "unreachable") set({ kind: "idle" });
}

export async function installUpdate(u: Update) {
  let total = 0;
  let got = 0;
  set({ kind: "downloading", pct: null });
  try {
    await u.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength ?? 0;
      if (ev.event === "Progress") {
        got += ev.data.chunkLength;
        set({ kind: "downloading", pct: total ? Math.round((got / total) * 100) : null });
      }
    });
    // On a Mac the new one waits for this one to be gone, see `reopen` in desktop.rs.
    await (mac ? invoke("reopen") : relaunch());
  } catch (e) {
    set({ kind: "failed", message: String(e), update: u });
  }
}
