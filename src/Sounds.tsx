// The mark on the song that's playing, wherever it turns up in a list: a small piece of hum's wave that
// moves along while the music does, and lies flat while it's paused. It never stands for more than that
// one song, and only the graphics card has work from it, a few times a second.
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
const SHAPE = { "--up": line(1), "--flat": line(0), "--long": `${-LONG}px` } as CSSProperties;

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
  return (
    <i className={`sounds ${calm ? "calm" : plays ? "" : "flat"} ${hidden || away ? "held" : ""} ${on ? "" : "gone"}`} style={SHAPE} aria-hidden="true">
      <i><svg width={LONG + SEEN} height={MID * 2}><path /></svg></i>
    </i>
  );
}
