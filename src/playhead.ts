// Where the song is, at any moment. Roon says so about once a second; in between, and through the
// small unevenness of when that arrives, this keeps an even pace, so nothing on screen jumps.
import { useEffect, useRef } from "react";

export class Playhead {
  private song = "";
  private on = false;
  private base = 0;
  private t0 = 0;
  private rate = 1;
  private heard = 0;
  private jumped = -1e9;

  /** Seconds into the song at `t`, in milliseconds. */
  at(t: number) {
    if (!this.on) return this.base;
    // If Roon goes quiet, stop a little after the last it said rather than run on alone.
    return this.base + (Math.max(0, Math.min(t, this.heard + 4000) - this.t0) / 1000) * this.rate;
  }
  report(song: string, pos: number, on: boolean, t: number) {
    const shown = this.at(t), off = pos - shown, same = song === this.song;
    // Right after a jump Roon may still tell the old place once.
    if (same && Math.abs(off) > 2 && t - this.jumped < 1500) return;
    const far = !same || Math.abs(off) > 2;
    this.base = far ? pos : shown;
    // A little fast or slow until it agrees again, never backwards.
    this.rate = far ? 1 : 1 + Math.max(-0.25, Math.min(0.25, off / 4));
    [this.song, this.on, this.t0, this.heard] = [song, on, t, t];
  }
  /** Moved by hand: there at once, without waiting for Roon to agree. */
  jump(pos: number, t: number) {
    [this.base, this.t0, this.heard, this.jumped, this.rate] = [pos, t, t, t, 1];
  }
}

export const playhead = new Playhead();

/** Calls `draw` with the place in the song on every frame it has moved. It should write straight
 *  to the page: going through React sixty times a second would be wasteful. */
export function usePlayhead(draw: (seconds: number) => void) {
  const latest = useRef(draw);
  latest.current = draw;
  const last = useRef(NaN);
  // Drawn anew whenever the component is, in case what it's drawn on has changed.
  useEffect(() => latest.current((last.current = playhead.at(performance.now()))));
  useEffect(() => {
    let id = requestAnimationFrame(function frame(t) {
      const at = playhead.at(t);
      if (at !== last.current) latest.current((last.current = at));
      id = requestAnimationFrame(frame);
    });
    return () => cancelAnimationFrame(id);
  }, []);
}
