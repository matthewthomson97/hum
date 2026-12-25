// The button above a list that looks for new music, on TIDAL and in Roon at once.
import { useState } from "react";
import { IconButton } from "./bits";
import { lookFor, use } from "./store";
import type { Kind } from "./types";

export function LookButton({ kind }: { kind: Kind }) {
  const [on, setOn] = useState(false), reading = use((s) => !!s.indexing[kind]), tidal = use((s) => !!s.tidal?.on), busy = on || reading;
  return <IconButton icon="refresh" className={busy ? "looking" : ""} disabled={busy} label={busy ? "Looking for new music…" : tidal ? "Look for new music on TIDAL and in Roon" : "Look for changes in Roon"} onClick={() => (setOn(true), void lookFor(kind).finally(() => setOn(false)))} />;
}
