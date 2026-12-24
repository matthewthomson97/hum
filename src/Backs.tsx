// The way back, above every page: an arrow and the name of the page you came from. It doesn't scroll
// along. After going back, the way forward is next to it.
import { Icon } from "./Icon";
import { TITLES } from "./Library";
import { FEATURES } from "./places";
import { ahead, back, setting, use } from "./store";
import type { Route } from "./types";

export function nameOf(r: Route): string {
  switch (r.at) {
    case "list": return TITLES[r.kind];
    case "page": return r.title;
    case "discover": return FEATURES.find((f) => f.id === r.way)?.title ?? "Discover";
    case "service": return r.mixes ? "Your mixes" : r.t;
    case "dig": case "mix": return FEATURES.find((f) => f.id === r.at)!.title;
    case "copies": return "Duplicates";
    case "namesakes": return "Same name";
    case "own": return setting<{ id: string; name: string }[]>("genres.own", []).find((o) => o.id === r.id)?.name ?? "Genres";
    default: return r.at[0].toUpperCase() + r.at.slice(1);
  }
}

export function Backs() {
  const was = use((s) => s.routes[s.routes.length - 2]), next = use((s) => s.forward[0]);
  if (!was && !next) return null;
  return (
    <nav className="backs" aria-label="Back and forward">
      {was && <button aria-label={`Back to ${nameOf(was)}`} onClick={back}><Icon name="back" size={18} /><span>{nameOf(was)}</span></button>}
      {next && <button className="on" aria-label={`Forward to ${nameOf(next)}`} onClick={ahead}><span>{nameOf(next)}</span><Icon name="ahead" size={18} /></button>}
    </nav>
  );
}
