// How high the small bars beside the song that's playing stand. hum doesn't hear the music itself, but
// where Roon has told how loud the song is, a few times for each second of it, they go by that. It has
// no lows and highs apart, so what tells the bars from each other is made up.

export const BARS = 5;
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** From 0 to 1, how loud it is at a place in the song (0 to 1): against the whole song, so a quiet part
 *  looks quiet, and against what's right around it, so that a beat shows in a song that's loud throughout. */
export function loudness(levels: number[]): (at: number) => number {
  const n = levels.length, heard = levels.filter((l) => l > 0).sort((a, b) => a - b);
  if (!heard.length) return () => 0;
  const part = (p: number) => heard[Math.floor((heard.length - 1) * p)], least = Math.min(part(0.05), part(0.98) * 0.8), most = part(0.98);
  const REACH = 8, sums = [0];
  for (const l of levels) sums.push(sums[sums.length - 1] + l);
  const loud = levels.map((l, i) => {
    if (l <= 0) return 0;
    const a = Math.max(0, i - REACH), b = Math.min(n, i + REACH + 1), mean = (sums[b] - sums[a]) / (b - a);
    return clamp(0.08 + 0.7 * clamp((l - least) / (most - least)) + 0.12 + (l - mean) / 90);
  });
  return (at) => {
    const x = clamp(at) * (n - 1), i = Math.min(n - 2, Math.floor(x));
    return loud[i] + (loud[i + 1] - loud[i]) * (x - i);
  };
}
/** For when Roon hasn't told: a gentle swell that's nothing to do with the song. */
const gentle = (s: number) => 0.5 + 0.14 * Math.sin(s * 1.9) + 0.1 * Math.sin(s * 3.1 + 1);

/** The middle ones stand higher and move first, and each has a pace of its own, so they never move as one. */
const TALL = [0.74, 0.94, 1, 0.9, 0.68], LATE = [0.16, 0.07, 0, 0.09, 0.19], PACE = [8.3, 11.9, 9.7, 13.1, 7.2];
/** Where each bar is heading, from 0 to 1, `s` seconds into a song of `long` seconds. */
export function heights(s: number, long: number, loud?: (at: number) => number): number[] {
  return TALL.map((t, i) => {
    const l = loud && long > 0 ? loud(Math.max(0, s - LATE[i]) / long) : gentle(s - LATE[i]), own = 0.6 * Math.sin(s * PACE[i] + i * 2.1) + 0.4 * Math.sin(s * PACE[i] * 0.61 + i * 4);
    // Even at its quietest there's something to see, unless it's silent.
    return clamp(Math.min(1, l * 12) * (0.16 + 0.84 * l) * t * (0.68 + 0.42 * own));
  });
}
/** Up fast and down slower, as a meter does, however long since the last time (`ms`). */
export const nearer = (now: number, to: number, ms: number) => now + (to - now) * (1 - Math.exp(-ms / (to > now ? 45 : 110)));
