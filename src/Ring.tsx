// The ring around the play button while a room wakes up: it ripples like a sound wave, and once
// the music is there it settles into a circle and lets go.
import { useEffect, useRef, useState } from "react";
import { still } from "./motion";

const R = 28, POINTS = 90;
/** Even a room that's ready at once gets to finish the movement. */
const LEAST = 650;

/** The wave at `t` seconds, `high` being how strong it is. A swell travels round, so the ripple isn't the
 *  same all the way along. */
export function wave(t: number, high: number, r: number, turn: number): string {
  let d = "";
  for (let i = 0; i < POINTS; i++) {
    const a = (i / POINTS) * 2 * Math.PI, swell = 0.3 + 0.7 * (0.5 + 0.5 * Math.cos(a - t * 2.4)) ** 2;
    const at = r + high * swell * (1.9 * Math.sin(9 * a - t * 5 + turn) + 0.7 * Math.sin(5 * a + t * 3.1 + turn));
    d += `${i ? "L" : "M"}${(30 + at * Math.sin(a)).toFixed(2)} ${(30 - at * Math.cos(a)).toFixed(2)}`;
  }
  return `${d}Z`;
}

export function Ring({ on, playing }: { on: boolean; playing: boolean }) {
  const [shown, setShown] = useState(on), svg = useRef<SVGSVGElement>(null);
  const now = useRef({ on, playing });
  now.current = { on, playing };
  if (on && !shown) setShown(true);
  useEffect(() => {
    if (!shown) return;
    const el = svg.current!, [one, two] = el.children, calm = still(), t0 = performance.now();
    let last = t0, high = 0, seen = 0, grow = -2.5, id = requestAnimationFrame(frame);
    function frame(t: number) {
      const by = Math.min(50, t - last), wait = now.current.on || t - t0 < LEAST;
      last = t;
      // Every part eases to where it should be from wherever it is, so nothing jumps if the wait
      // ends early or starts again.
      const to = (v: number, goal: number, ms: number) => v + (goal - v) * (1 - Math.exp(-by / ms));
      high = to(high, wait && !calm ? 1 : 0, wait ? 180 : 130);
      const flat = !wait && high < 0.08;
      seen = to(seen, flat ? 0 : 1, flat ? 150 : 90);
      // Music: it opens outwards. Stopped again: it goes back in.
      grow = calm ? 0 : to(grow, flat ? (now.current.playing ? 5 : -3) : 0, flat ? 260 : 120);
      if (flat && seen < 0.02) return setShown(false);
      const s = (t - t0) / 1000;
      // With movement off, it only breathes.
      el.style.opacity = String(seen * (calm && wait ? 0.7 + 0.3 * Math.cos(s * 2.5) : 1));
      if (!calm || !one.getAttribute("d")) {
        one.setAttribute("d", wave(s, high, R + grow, 0));
        two.setAttribute("d", wave(s * 0.8, high * 1.25, R + grow, 2.4));
      }
      id = requestAnimationFrame(frame);
    }
    return () => cancelAnimationFrame(id);
  }, [shown]);
  return shown ? <svg ref={svg} className="ring" viewBox="0 0 60 60" aria-hidden="true"><path /><path /></svg> : null;
}
