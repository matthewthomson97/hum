// Small sound waves: the mark for stream quality, and the line that ripples while something is
// being worked out. They move like the ring around the play button, and only when something happens.
import { useEffect, useRef, useState } from "react";
import type { IconName } from "./Icon";
import { still } from "./motion";

const W = 24, H = 16, POINTS = 48;
const line = (y: (x: number) => number, from = 0, to = 1) =>
  Array.from({ length: POINTS + 1 }, (_, i) => from + ((to - from) * i) / POINTS).map((x, i) => `${i ? "L" : "M"}${(1 + x * (W - 2)).toFixed(2)} ${(H / 2 - y(x)).toFixed(2)}`).join("");
const sine = (x: number, high: number, turn = 0) => high * Math.sin(x * 4 * Math.PI + turn);

/** The wave of one quality, so it can be told without its colour: whole for lossless, joined by a
 *  second one when it's changed on purpose, lower when reduced, in steps when compressed. `stir` is
 *  how strongly it still ripples, `t` seconds in. */
export function shape(q: string, stir = 0, t = 0): string[] {
  const ripple = (x: number) => stir * 2.4 * Math.sin(x * 21 - t * 16) * Math.sin(x * Math.PI);
  if (q === "lossless") return [line((x) => sine(x, 6) + ripple(x))];
  if (q === "enhanced") return [line((x) => sine(x, 6) + ripple(x)), line((x) => sine(x, 6, Math.PI) - ripple(x))];
  if (q === "high") return [line((x) => sine(x, 3.2) + ripple(x))];
  if (q === "low" || q === "lossy") {
    const steps = 6;
    let d = "";
    for (let i = 0; i < steps; i++) {
      const y = H / 2 - (i % 3 === 1 ? 5 : i % 3 === 0 ? 1 : -4) * (i < 3 ? 1 : 0.8) - ripple((i + 0.5) / steps);
      d += `${i ? "L" : "M"}${1 + (i * (W - 2)) / steps} ${y.toFixed(2)}H${(1 + ((i + 1) * (W - 2)) / steps).toFixed(2)}`;
    }
    return [d];
  }
  return [line((x) => ripple(x))];
}

/** Ripples for a moment when the quality changes, and settles into its shape. */
export function QualityMark({ q, moves }: { q: unknown; moves?: boolean }) {
  const name = typeof q === "string" ? q : "", svg = useRef<SVGSVGElement>(null), was = useRef(name);
  useEffect(() => {
    if (was.current === name) return;
    was.current = name;
    if (!moves || still()) return;
    const t0 = performance.now(), draw = (stir: number, t: number) => shape(name, stir, t).forEach((d, i) => svg.current?.children[i]?.setAttribute("d", d));
    let id = requestAnimationFrame(function frame(now) {
      const t = (now - t0) / 1000, stir = Math.exp(-t / 0.28);
      draw(stir < 0.02 ? 0 : stir, t);
      if (stir >= 0.02) id = requestAnimationFrame(frame);
    });
    return () => (cancelAnimationFrame(id), draw(0, 0));
  }, [name, moves]);
  return <svg ref={svg} className={`mark ${name ? "" : "none"}`} viewBox={`0 0 ${W} ${H}`} aria-hidden="true">{shape(name).map((d, i) => <path key={i} d={d} />)}</svg>;
}

/** The picture for one step of the way from file to speaker. */
export const stepIcon = (kind: string): IconName =>
  /^source$/i.test(kind) ? "note" : /raat|airplay|chromecast|network|sonos|devialet/i.test(kind) ? "network" : /wireless/i.test(kind) ? "wifi" : /wired|usb|cable/i.test(kind) ? "plug"
    : /amplifier/i.test(kind) ? "amp" : /volume/i.test(kind) ? "volume" : /output|speaker|headphone/i.test(kind) ? "room" : /rate|depth|truncate|dsd|pcm|mono|stereo/i.test(kind) ? "convert" : "tune";

/** Ripples for as long as it's waited for, then lies down and goes. */
export function Wave({ on }: { on: boolean }) {
  const [shown, setShown] = useState(on), svg = useRef<SVGSVGElement>(null), now = useRef(on);
  now.current = on;
  if (on && !shown) setShown(true);
  useEffect(() => {
    if (!shown) return;
    const el = svg.current!, calm = still(), t0 = performance.now();
    let last = t0, high = 0, seen = 0, id = requestAnimationFrame(function frame(t) {
      const by = Math.min(50, t - last), s = (t - t0) / 1000, to = (v: number, goal: number, ms: number) => v + (goal - v) * (1 - Math.exp(-by / ms));
      last = t;
      high = to(high, now.current && !calm ? 1 : 0, 180);
      const flat = !now.current && high < 0.08;
      seen = to(seen, flat ? 0 : 1, flat ? 150 : 90);
      if (flat && seen < 0.02) return setShown(false);
      el.style.opacity = String(seen * (calm ? 0.7 + 0.3 * Math.cos(s * 2.5) : 1));
      [...el.children].forEach((p, n) => {
        let d = "";
        for (let i = 0; i <= 80; i++) {
          const x = i / 80, swell = Math.sin(x * Math.PI) * (0.35 + 0.65 * (0.5 + 0.5 * Math.cos(x * 7 - s * 2.4)) ** 2);
          d += `${i ? "L" : "M"}${x * 200} ${(12 + high * swell * (n ? 6 : 8) * Math.sin(x * 34 - s * (n ? 4 : 5) + n * 2.4)).toFixed(2)}`;
        }
        p.setAttribute("d", d);
      });
      id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, [shown]);
  return shown ? <svg ref={svg} className="waves" viewBox="0 0 200 24" aria-hidden="true"><path /><path /></svg> : null;
}
