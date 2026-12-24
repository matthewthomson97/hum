// Backgrounds that stay the same whatever is playing, for those who'd rather not have the cover's
// colours behind everything. All of them are dark, for OLED screens, and far enough from grey or from
// full colour to have any cover on them.
import { COARSE, nothing, type Grid } from "./wash";

/** A soft light: how far from the middle it is and how far it reaches, in widths of a wide window. */
type Light = [x: number, y: number, reach: number, colour: [number, number, number]];
type Ground = { name: string; base: [number, number, number]; lights: Light[]; /** For the few small things that otherwise take the cover's colour. */ glow: string; /** The three colours of Drift. */ drift: number[][] };

export const GROUNDS: Record<string, Ground> = {
  violet: {
    name: "Violet", base: [9, 5, 14], glow: "#cc88de", drift: [[150, 80, 200], [170, 60, 130], [80, 70, 190]],
    lights: [[0.01, 0.14, 0.36, [88, 42, 114]], [-0.02, -0.1, 0.34, [56, 16, 60]], [-0.3, 0.06, 0.3, [26, 16, 52]], [-0.16, 0.18, 0.24, [46, 4, 24]], [0.29, 0.17, 0.32, [66, 38, 58]], [0.18, -0.17, 0.27, [42, 24, 34]]],
  },
  // The one it has always had, also for when there's no cover.
  plain: { name: "Midnight", base: [0, 0, 0], lights: [], glow: "#dfe6f2", drift: [[70, 110, 190], [70, 80, 150], [110, 90, 170]] },
  sea: {
    name: "Deep sea", base: [5, 11, 16], glow: "#b9e4e4", drift: [[40, 150, 165], [40, 110, 170], [50, 160, 130]],
    lights: [[-0.24, -0.12, 0.46, [8, 52, 66]], [0.1, 0.18, 0.44, [6, 42, 46]], [0.36, -0.04, 0.4, [12, 32, 62]], [-0.42, 0.18, 0.32, [6, 24, 44]]],
  },
  forest: {
    name: "Forest", base: [8, 12, 10], glow: "#cfe3c6", drift: [[60, 140, 90], [40, 120, 110], [130, 140, 70]],
    lights: [[0.24, -0.14, 0.48, [20, 50, 34]], [-0.12, 0.16, 0.46, [12, 42, 36]], [-0.42, -0.08, 0.38, [30, 38, 18]], [0.44, 0.16, 0.32, [8, 30, 32]]],
  },
  ember: {
    name: "Ember", base: [14, 7, 8], glow: "#f4cdb4", drift: [[200, 80, 50], [180, 50, 70], [190, 120, 50]],
    lights: [[0.26, 0.16, 0.48, [80, 30, 14]], [-0.08, -0.1, 0.44, [60, 14, 20]], [-0.38, 0.12, 0.38, [40, 8, 28]], [0.42, -0.14, 0.3, [40, 24, 8]]],
  },
  charcoal: {
    name: "Charcoal", base: [18, 18, 19], glow: "#e6e4e0", drift: [[120, 116, 112], [100, 102, 108], [128, 118, 106]],
    lights: [[-0.24, -0.14, 0.55, [24, 23, 22]], [0.28, 0.14, 0.55, [18, 19, 22]]],
  },
  black: { name: "Black", base: [0, 0, 0], lights: [], glow: "#e6e6e6", drift: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] },
};
/** The one chosen, or none when it's to follow the cover. */
export const groundOf = (glass: string): Ground | undefined => GROUNDS[glass];

/** It in the form the picture is painted from. */
export function laid(id: string): Grid {
  if (id === "plain") return nothing();
  const n = COARSE, v = new Float32Array(n * n * 3), { base, lights } = GROUNDS[id];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const out = [...base];
    for (const [a, b, reach, c] of lights) {
      const far = Math.hypot((x + 0.5 - n / 2) / WIDE - a, (y + 0.5 - n / 2) / WIDE - b) / reach;
      if (far < 1) for (let k = 0; k < 3; k++) out[k] += (c[k] * (1 + Math.cos(Math.PI * far)) * (1 - out[k] / 255)) / 2;
    }
    v.set(out, (y * n + x) * 3);
  }
  return { n, v };
}
/** How many places of the grid a wide window takes up. */
const WIDE = 36;
