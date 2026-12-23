// Where the song is, at any moment. Roon says so about once a second; in between, and through the
// small unevenness of when that arrives, this keeps an even pace, so nothing on screen jumps.

export class Playhead {
  private song = "";
  private on = false;
  private base = 0;
  private t0 = 0;
  private rate = 1;
  private heard = 0;
  private jumped = -1e9;
  private heardBy = new Set<() => void>();

  listen(h: () => void) {
    this.heardBy.add(h);
    return () => void this.heardBy.delete(h);
  }
  moving(t: number) {
    return this.on && t < this.heard + 4000;
  }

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
    this.heardBy.forEach((h) => h());
  }
  /** Moved by hand: there at once, without waiting for Roon to agree. */
  jump(pos: number, t: number) {
    [this.base, this.t0, this.heard, this.jumped, this.rate] = [pos, t, t, t, 1];
    this.heardBy.forEach((h) => h());
  }
}

export const playhead = new Playhead();

/** How long until the place is worth drawing again, in milliseconds: when what shows it has moved by
 *  a pixel's half, or the clock beside it says another second. `speed` is in pixels a second. */
export function wait(at: number, speed: number) {
  const second = (1 - (at % 1)) * 1000 + 5;
  return Math.max(33, Math.min(second, speed > 0 ? 500 / speed : second));
}
