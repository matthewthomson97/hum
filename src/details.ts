// "Copy details": how hum is set up and what it did lately, to go with a question or a problem.
// The log itself is written on the Rust side, in log.rs. No names of songs, artists, playlists or
// rooms, no addresses and no sign-ins go along.
import { getVersion } from "@tauri-apps/api/app";
import { call, inApp } from "./api";
import { settled, timed } from "./logged";
import { get, note, say } from "./store";

export async function copyDetails() {
  const { status, zones, quality, settings, lists, tidal, marks } = get();
  try {
    const [version, log] = await Promise.all([inApp ? getVersion() : "in a browser", call<string>("log").catch((e) => `The log couldn't be read: ${e}`)]);
    const details = {
      hum: version, roon: status.core?.version, status: status.status, albums: lists.albums?.total,
      window: `${innerWidth}x${innerHeight} at ${devicePixelRatio}`,
      rooms: zones.map((z) => ({ room: z.zone_id.slice(-4), state: z.state, outputs: z.outputs.length })),
      quality: { note: quality.note, paths: Object.values(quality.paths) },
      unplayable: { failed: marks.filter((m) => m.at).length, tidal: marks.filter((m) => !m.at).length },
      tidal: tidal?.on ? { reading: tidal.reading, error: tidal.error, hold: tidal.hold, tracks: tidal.tracks, streams: tidal.streams, days: tidal.days } : null,
      settings: settled(settings),
    };
    // One line for each, so that it stays short.
    const top = Object.entries(details).map(([k, v]) => `${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
    await navigator.clipboard.writeText(`${top.join("\n")}\n\nlog:\n${timed(log)}\n`);
    say("Copied");
  } catch {
    say("Couldn't copy that.", true);
  }
}

/** What goes wrong in the page itself ends up in the log, with where in the code it was. */
export function watchErrors() {
  const where = (e: unknown) => (e instanceof Error ? (e.stack ?? "").match(/[\w.-]+:\d+:\d+/g)?.slice(0, 4).join(" < ") : "");
  addEventListener("error", (e) => note(`${e.message} at ${where(e.error) || `${e.filename.split("/").pop()}:${e.lineno}:${e.colno}`}`));
  addEventListener("unhandledrejection", (e) => note(`${e.reason} at ${where(e.reason) || "an unknown place"}`));
}
