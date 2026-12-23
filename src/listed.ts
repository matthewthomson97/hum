// What TIDAL knows of the songs in a playlist: when each was added, and the best it comes in. A long
// one takes minutes to read, newest songs first, so it's shown as it comes in.
import { useEffect, useState } from "react";
import { call } from "./api";
import { playable } from "./things";
import { use } from "./store";
import type { Far, Item } from "./types";

type Got = { of: string; dates: number[]; best: (string | null)[]; far: Far };
/** How many are read when the list is put in order again: seldom, as it moves what's on screen. The
 *  first is about a screen or two, the second enough to play from the top. */
const STAGES = [100, 600];

let scrolled = 0;
addEventListener("scroll", () => (scrolled = performance.now()), { capture: true, passive: true });
/** Once nobody has scrolled for a moment. */
async function atRest() {
  while (performance.now() - scrolled < 700) await new Promise((r) => setTimeout(r, 200));
}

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
      const r = await call<{ dates: (number | null)[]; best: (string | null)[]; far: Far } | null>("tidal_inside", { t: title, s: sub, items: songs });
      if (stop) return;
      if (!r) return setGot(undefined);
      const next: Got = { of: name, dates: [], best: [], far: r.far };
      songs.forEach((i, n) => ((next.dates[i.i] = r.dates[n] ?? 0), (next.best[i.i] = r.best[n])));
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
  const whole = !!got?.far.whole;
  return {
    has, whole, failed: whole ? "" : failed, dates: got?.dates, best: got?.best,
    far: whole ? got.far : (far ?? got?.far), dated: got?.dates.reduce((n, d) => n + (d ? 1 : 0), 0) ?? 0, retry: () => setAgain((n) => n + 1),
  };
}
