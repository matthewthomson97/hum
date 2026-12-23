import { useEffect, useRef } from "react";
import { asleep, onWake } from "./awake";
import { playhead, wait } from "./playhead";

/** Calls `draw` with the place in the song whenever there's something new to see. A bar crosses the
 *  window in minutes, so that's a few times a second, not on every frame of a fast screen. `speed` is
 *  how many pixels it moves a second. It should write straight to the page, not through React. */
export function usePlayhead(draw: (seconds: number) => void, speed: () => number = () => 0) {
  const latest = useRef({ draw, speed });
  latest.current = { draw, speed };
  const go = useRef(() => {});
  useEffect(() => {
    let t = 0;
    const step = (go.current = () => {
      clearTimeout(t);
      const now = performance.now(), at = playhead.at(now);
      latest.current.draw(at);
      if (playhead.moving(now) && !asleep()) t = window.setTimeout(step, wait(at, latest.current.speed()));
    });
    const stops = [playhead.listen(step), onWake(step)];
    return () => (clearTimeout(t), stops.forEach((s) => s()));
  }, []);
  // Drawn anew whenever the component is, in case what it's drawn on has changed.
  useEffect(() => go.current());
}
