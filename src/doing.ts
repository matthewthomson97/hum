// What hum is up to, for the graphs in Settings, Usage. Whatever works in the background says so:
//   const done = doing("discover");  …  done();
// or around a promise: during("discover", () => read()). Jobs of one kind may overlap. The Rust side
// has the same in `past.rs`. A new kind only needs a line here.
import { call } from "./api";

/** The one that says most about what hum takes comes first: its colour is behind the lines. */
export const DOING = {
  making: { name: "Making a mood playlist", as: "making a mood playlist", colour: "var(--c2)" },
  rating: { name: "Rating albums", as: "rating albums", colour: "var(--c4)" },
  model: { name: "Downloading the model", as: "downloading the model", colour: "var(--c3)" },
  library: { name: "Reading your library", as: "reading your library from Roon", colour: "var(--c8)" },
  tidal: { name: "Reading TIDAL", as: "reading from TIDAL", colour: "var(--c5)" },
  discover: { name: "Preparing Discover", as: "preparing Discover", colour: "var(--c6)" },
  full: { name: "Full view or Drift", as: "showing the full view or Drift", colour: "var(--c7)" },
  playing: { name: "Playing", as: "playing", colour: "var(--c1)" },
  hidden: { name: "Out of sight", as: "minimised or put away", colour: "#9aa0ab" },
} as const;
export type Doing = keyof typeof DOING;
export const KINDS = Object.keys(DOING) as Doing[];

const jobs = new Map<Doing, number>();
const tell = (args: object) => void call("doing", args).catch(() => {});
/** What the page said before it was loaded anew has ended. */
export const nothingYet = () => tell({});

export function doing(what: Doing): () => void {
  const n = jobs.get(what) ?? 0;
  jobs.set(what, n + 1);
  if (!n) tell({ what, on: true });
  let over = false;
  return () => {
    if (over) return;
    over = true;
    const left = jobs.get(what)! - 1;
    jobs.set(what, left);
    if (!left) tell({ what, on: false });
  };
}
export async function during<T>(what: Doing, job: () => Promise<T>): Promise<T> {
  const done = doing(what);
  try {
    return await job();
  } finally {
    done();
  }
}
