// The mark on the song that's playing, wherever it turns up in a list: a small piece of hum's wave. It
// moves along for a few seconds when it comes up or the music starts, then rests, and lies flat while
// that's paused. It doesn't go on for ever: a list that fades at its edges is put together anew, all of
// it, for whatever moves inside, however small.
import { useEffect, useState, type CSSProperties } from "react";
import { useAsleep } from "./awake";
import { use } from "./store";

/** One wave is this wide, in pixels. After three, of different heights, it's back where it began. */
const WIDE = 14, HIGH = [5.6, 3.4, 4.8], LONG = WIDE * HIGH.length, SEEN = 28, MID = 8;
const line = (up: number) => `path("${Array.from({ length: LONG + SEEN + 1 }, (_, x) => {
  // The heights run into each other, so no wave has a corner.
  const at = (x / WIDE) % HIGH.length, i = Math.floor(at), t = (1 - Math.cos((at - i) * Math.PI)) / 2;
  const high = HIGH[i] + (HIGH[(i + 1) % HIGH.length] - HIGH[i]) * t;
  return `${x ? "L" : "M"}${x} ${(MID - up * high * Math.sin((x / WIDE) * 2 * Math.PI)).toFixed(2)}`;
}).join("")}")`;
/** Ten small steps a second, at an even pace and then slower until it stands still. */
const STEPS = 60, far = (t: number) => (t < 0.7 ? t : t - (t - 0.7) ** 2 / 0.6) / 0.85;
const PACE = `linear(${Array.from({ length: STEPS }, (_, i) => { const v = far(i / STEPS).toFixed(4); return `${v} ${((i / STEPS) * 100).toFixed(2)}%, ${v} ${(((i + 1) / STEPS) * 100).toFixed(2)}%`; }).join(", ")}, 1 100%)`;
const SHAPE = { "--pace": PACE, "--up": line(1), "--flat": line(0), "--long": `${-LONG}px` } as CSSProperties;

/** Goes inside a cover, or in the place of a song's number. `calm` is for what the song is on: it doesn't move. */
export function Sounds({ on, calm }: { on: boolean; calm?: boolean }) {
  const [kept, setKept] = useState(on);
  if (on && !kept) setKept(true);
  useEffect(() => {
    if (on || !kept) return;
    const t = setTimeout(() => setKept(false), 450);
    return () => clearTimeout(t);
  }, [on, kept]);
  return kept ? <Mark on={on} calm={calm} /> : null;
}
function Mark({ on, calm }: { on: boolean; calm?: boolean }) {
  // Under Drift nobody sees it, nor in a window that's put away.
  const plays = use((s) => s.zone?.state === "playing"), hidden = use((s) => !!s.drift), away = useAsleep();
  // Each start of the music sets it off again.
  const [was, setWas] = useState({ plays, turn: 0 });
  if (was.plays !== plays) setWas({ plays, turn: was.turn + (plays ? 1 : 0) });
  return (
    <i className={`sounds ${calm ? "calm" : plays ? "" : "flat"} ${hidden || away ? "held" : ""} ${on ? "" : "gone"}`} style={SHAPE} aria-hidden="true">
      <i><svg key={was.turn} width={LONG + SEEN} height={MID * 2}><path /></svg></i>
    </i>
  );
}
