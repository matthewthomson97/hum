// What TIDAL knows of the songs in a playlist: when each was added, and the best it comes in. A long
// one takes minutes to read, newest songs first, so it's shown as it comes in.
import { useEffect, useState } from "react";
import { call } from "./api";
import { playable } from "./things";
import { use } from "./store";
import type { Far, Item } from "./types";

type Got = { of: string; dates: number[]; /** When it was saved in the library, until its own date is in. */ about: number[]; best: (string | null)[]; /** The day each came out. */ out: number[]; far: Far };
/** How many are read when the list is put in order again: seldom, as it moves what's on screen. The
 *  first is about a screen or two, the second enough to play from the top. */
const STAGES = [100, 600];

let scrolled = 0;
addEventListener("scroll", () => (scrolled = performance.now()), { capture: true, passive: true });
/** Once nobody has scrolled for a moment. */
async function atRest() {
  while (performance.now() - scrolled < 700) await new Promise((r) => setTimeout(r, 200));
}

/** How many seconds TIDAL still wants hum to wait, or 0. */
export function useHold() {
  const until = use((s) => (s.tidal?.on && s.tidal.hold) || 0), [, tick] = useState(0), left = Math.ceil(until - Date.now() / 1000);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => tick((n) => n + 1), 1000);
    return () => clearTimeout(t);
  });
  return Math.max(0, left);
}
/** "40 seconds", "3 minutes". */
export const span = (s: number) => (s < 90 ? `${s} second${s === 1 ? "" : "s"}` : `${Math.round(s / 60)} minutes`);
/** After something went wrong, it's tried again by itself. */
const AGAIN = 60000;

/** `title` is empty for what isn't a playlist. */
export function useListed(title: string, sub: string | undefined, items: Item[]) {
  const on = use((s) => s.tidal?.on), checked = use((s) => s.tidal?.at), name = `${title}\u0001${sub}`;
  const live = use((s) => s.reading), far = live && live.t === title && (live.s ?? "") === (sub ?? "") ? live.far : undefined;
  const [all, setGot] = useState<Got>(), [failed, setFailed] = useState(""), [ended, end] = useState(0), [again, setAgain] = useState(0);
  const got = on && title && all?.of === name ? all : undefined, has = !!got, stage = STAGES.filter((n) => (far?.done ?? 0) >= n).length;
  useEffect(() => {
    if (!on || !title || !items.length) return;
    let stop = false;
    const songs = items.filter(playable);
    (async () => {
      if (stage || ended) await atRest();
      if (stop) return;
      const r = await call<{ dates: (number | null)[]; about: (number | null)[]; best: (string | null)[]; out: number[]; far: Far } | null>("tidal_inside", { t: title, s: sub, items: songs });
      if (stop) return;
      if (!r) return setGot(undefined);
      const next: Got = { of: name, dates: [], about: [], best: [], out: [], far: r.far };
      songs.forEach((i, n) => ((next.dates[i.i] = r.dates[n] ?? 0), (next.about[i.i] = r.about[n] ?? 0), (next.best[i.i] = r.best[n]), (next.out[i.i] = r.out[n])));
      setGot(next);
    })().catch(() => {});
    return () => void (stop = true);
  }, [on, checked, name, items, stage, ended]);
  useEffect(() => {
    if (!has) return;
    let stop = false;
    setFailed("");
    call("tidal_read", { t: title, s: sub }).then(() => !stop && end((n) => n + 1), (e) => !stop && (setFailed(String(e)), end((n) => n + 1)));
    return () => void (stop = true);
  }, [has, checked, name, again]);
  const whole = !!got?.far.whole, gone = !whole && !!failed;
  useEffect(() => {
    if (!gone) return;
    const t = setTimeout(() => setAgain((n) => n + 1), AGAIN);
    return () => clearTimeout(t);
  }, [gone, again]);
  return {
    has, whole, failed: whole ? "" : failed, dates: got?.dates, about: whole ? undefined : got?.about, best: got?.best, released: got?.out.some(Boolean) ? got.out : undefined,
    far: whole ? got.far : (far ?? got?.far), dated: got?.dates.reduce((n, d) => n + (d ? 1 : 0), 0) ?? 0, retry: () => setAgain((n) => n + 1),
  };
}
