// The menu down the side, whose lists unfold to what was played last, and what's playing under it.
import { useOnRoot } from "./onroot";
import { useMemo, useRef, useState, type ReactNode, type CSSProperties } from "react";
import { Cover, Field, Fold, IconButton, menuAt } from "./bits";
import { entries } from "./artists";
import { Icon, type IconName } from "./Icon";
import { rootOf, TITLES } from "./Library";
import { same } from "./logic";
import { Gliding, Melting } from "./melt";
import { arranged, STAYS, type Entry } from "./menu";
import { still } from "./motion";
import { usePlaces } from "./places";
import { putCover, useCoverAt } from "./Player";
import { FOLDS, lately, type Recent } from "./recent";
import { go, openSettings, play, save, say, setting, showNow, use, useRoute, useSetting, type MenuItem } from "./store";
import { idOf, useShown } from "./scene";
import { inService, linesOf, NO_NAMES, serviceOf } from "./offer";
import { itemMenu, lineMenu, openItem, under } from "./things";
import type { Kind, Route } from "./types";

export const NAV: [Kind, IconName][] = [["albums", "disc"], ["artists", "person"], ["playlists", "list"], ["tracks", "note"], ["genres", "tag"], ["radio", "radio"]];
const NONE: string[] = [], NOTHING: Recent = {};

// ---- What's in it ----

const ends = (id: "home" | "discover" | "mood" | "history" | "stats" | "settings", icon: IconName): Entry => ({ id, name: id[0].toUpperCase() + id.slice(1), icon, route: { at: id } });
/** Everything that can be in the menu now, in your order, and what of it is hidden. */
export function useMenu() {
  const makes = useSetting("mood", false), lists = use((s) => s.moods.length > 0), mood = makes || lists, roon = use((s) => s.roon), known = useSetting("services", NO_NAMES);
  const yours = useSetting("menu.order", NONE), hidden = useSetting("menu.hidden", NONE);
  return useMemo(() => {
    const own: Entry[] = [
      ends("home", "home"),
      ends("discover", "compass"),
      ...(mood ? [ends("mood", "mood")] : []),
      ...NAV.map(([kind, icon]): Entry => ({ id: kind, name: TITLES[kind], icon, route: { at: "list", kind }, kind })),
      ...(roon?.more.map((r): Entry => ({ id: `more ${r.title}`, name: r.title, icon: "folder", route: r })) ?? []),
      // Until Roon has said, those it had the last time.
      ...(roon?.services.map((x) => x.t) ?? known).map((t): Entry => ({ id: `service ${t}`, name: t, icon: "cloud", route: { at: "service", t }, service: t })),
      ends("history", "clock"),
      ends("stats", "bars"),
      ends("settings", "settings"),
    ];
    const order = arranged(own.map((e) => e.id), yours);
    return { entries: order.flatMap((id) => own.find((e) => e.id === id) ?? []), order, hidden, changed: yours.length > 0 || hidden.length > 0 };
  }, [mood, roon, known, yours, hidden]);
}
export function hide(id: string, away: boolean) {
  const rest = setting("menu.hidden", NONE).filter((x) => x !== id);
  save("menu.hidden", away ? [...rest, id] : rest);
}
export const resetMenu = () => (save("menu.order", NONE), void save("menu.hidden", NONE));
const entryMenu = (id: string, name: string): MenuItem[] => [
  ...(id === STAYS ? [] : [{ label: `Hide ${name}`, run: () => (hide(id, true), say(`${name} is hidden. Bring it back in Settings, under Left menu`)) }]),
  { label: "Arrange this menu", run: () => openSettings("menu") },
];

// ---- How it looks ----

/** A word with hum's wave under it once it's the chosen one. */
const Under = ({ children }: { children: ReactNode }) => <span className="under"><span>{children}</span><svg viewBox="0 0 80 10" preserveAspectRatio="none" aria-hidden="true"><path d={SQUIGGLE} /></svg></span>;
const SQUIGGLE = Array.from({ length: 61 }, (_, i) => `${i ? "L" : "M"}${(1 + (i / 60) * 78).toFixed(1)} ${(5 - 3 * Math.sin((i / 60) * 8 * Math.PI)).toFixed(1)}`).join("");

function Nav({ id, on, icon, children, to }: { id: string; on: boolean; icon: IconName; children: ReactNode; to: () => void }) {
  return <button data-id={id} className={`navb ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={to} onContextMenu={(e) => menuAt(e, entryMenu(id, String(children)))}><Icon name={icon} size={18} /><Under>{children}</Under></button>;
}

/** A line of what an entry unfolds to: something from the library, or a page of hum's own. */
type Line = { key: string; name: string; hint?: string; pic: ReactNode; here: boolean; open: () => void; play?: () => void; menu?: () => MenuItem[] };
type Part = { what?: string; lines: Line[] };
/** A page an entry can lead to. */
export type Place = { id: string; title: string; icon: IconName; route: Route };

/** One that unfolds. With no lines it's like the others. */
function Folding({ id, name, icon, on, open, part, to }: { id: string; name: string; icon: IconName; on: boolean; open: boolean; part: Part; to: () => void }) {
  const box = useRef<HTMLDivElement>(null), { what, lines } = part, label = what ? `${what}: ${name}` : `What's in ${name}`;
  // The wave is under the page that's open: in the list when that shows it, otherwise up here.
  const inside = open && lines.some((l) => l.here);
  const toggle = () => {
    const was = setting<string[]>("side.open", NONE);
    save("side.open", open ? was.filter((k) => k !== id) : [...was, id]);
    // In a short window it may unfold below the edge.
    if (!open) setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }), 300);
  };
  return (
    <>
      <div data-id={id} className={`navb folds-out ${on ? "on" : ""} ${inside ? "inside" : ""}`} onContextMenu={(e) => menuAt(e, entryMenu(id, name))}>
        <button className="to" aria-current={on && !inside ? "page" : undefined} onClick={to}><Icon name={icon} size={18} /><Under>{name}</Under></button>
        {lines.length > 0 && <button className={`chev ${open ? "open" : ""}`} aria-expanded={open} aria-label={label} title={what ?? label} onClick={toggle}><Icon name="collapse" size={14} /></button>}
      </div>
      <div ref={box} data-id={`in ${id}`} className="lately">
        <Fold open={open && lines.length > 0}>
          {what && <small>{what}</small>}
          <ul>
            {lines.map((l) => (
              <li key={l.key} onContextMenu={l.menu && ((e) => menuAt(e, l.menu!()))}>
                <button className="it" aria-current={l.here ? "page" : undefined} title={l.hint ? `${l.name}, ${l.hint}` : l.name} onClick={l.open}>{l.pic}<Under>{l.name}</Under></button>
                {l.play && <button className="go" aria-label={`Play ${l.name}`} title="Play" onClick={l.play}><Icon name="play" size={14} /></button>}
              </li>
            ))}
          </ul>
        </Fold>
      </div>
    </>
  );
}

const noPic = (icon: IconName) => <span className="nopic"><Icon name={icon} size={14} /></span>;
/** The last things played of a kind. */
function played(kind: Kind, icon: IconName, l: ReturnType<typeof lately>, route: Route): Part {
  const here = route.at === "page" && route.ref.h === rootOf(kind).h ? route.ref.path[0] : undefined;
  const lines = l.items.map((i): Line => {
    const at = under(rootOf(kind), i);
    return { key: `${i.i}${i.t}`, name: i.t, hint: i.s, pic: i.k ? <Cover k={i.k} size={26} /> : noPic(icon), here: entries(i).some((x) => here?.t === x.t && (here.s ?? "") === (x.s ?? "")), open: () => openItem(at, i), play: () => void play([at]), menu: () => itemMenu(at, i) };
  });
  return { what: l.what, lines };
}
/** Pages to go to. */
const places = (l: Place[], route: Route): Part => ({ lines: l.map((p) => ({ key: p.id, name: p.title, pic: noPic(p.icon), here: same(route, p.route) || inService(route, p.route), open: () => go(p.route) })) });

export function Side() {
  const cover = useRef<HTMLDivElement>(null), route = useRoute(), n = useShown(), lists = use((s) => s.lists), history = use((s) => s.history), discover = usePlaces(), at = useCoverAt();
  const [q, setQ] = useState("");
  const open = useSetting<string[]>("side.open", NONE), recent = useSetting<Recent>("recent", NOTHING);
  const roon = use((s) => s.roon), mixes = use((s) => !!s.tidal?.on), menu = useMenu(), nav = useRef<HTMLElement>(null);
  const shown = useMemo(() => menu.entries.filter((e) => e.id === STAYS || !menu.hidden.includes(e.id)), [menu]);
  const inPage = route.at === "page" ? route.ref.h : "";
  const parts = useMemo(() => {
    const m = new Map<string, Part>([["discover", places(discover, route)]]);
    for (const [k, icon] of NAV) if (FOLDS.includes(k) && lists[k]) m.set(k, played(k, icon, lately(k, lists[k], history, recent), route));
    for (const s of roon?.services ?? []) m.set(`service ${s.t}`, places(linesOf(s, mixes), route));
    return m;
  }, [lists, history, recent, route, discover, roon, mixes]);
  const isOn = ({ id, kind, service, route: to }: Entry) =>
    kind ? (route.at === "list" && route.kind === kind) || (route.at === "own" && kind === "genres") || inPage === (kind === "radio" ? "internet_radio" : kind)
    : service ? serviceOf(route) === service
    : to.at === "page" ? route.at === "page" && route.ref.h === "browse" && route.ref.path[1]?.t === to.title
    : route.at === id || (id === "discover" && ["dig", "mix"].includes(route.at));
  useOnRoot("side-cover", !!n && at === "side");
  const folds = (id: string) => ({ id, open: open.includes(id), part: parts.get(id) ?? { lines: [] } });
  return (
    <aside className="side" style={{ "--n": shown.length } as CSSProperties}>
      <Field value={route.at === "search" ? "" : q} onChange={setQ} label="Search Roon" onEnter={() => q.trim() && (go({ at: "search", q: q.trim() }), setQ(""))} id="find" />
      <nav aria-label="Library" ref={nav}>
        <Gliding k={shown.map((e) => e.id).join("\n")} box={() => nav.current} />
        {shown.map((e) => {
          const { id, name, icon, kind, service } = e, to = () => (id === STAYS ? openSettings("general") : go(e.route));
          return id === "discover" || service || (kind && FOLDS.includes(kind)) ? <Folding key={id} {...folds(id)} name={name} icon={icon} on={isOn(e)} to={to} /> : <Nav key={id} id={id} icon={icon} on={isOn(e)} to={to}>{name}</Nav>;
        })}
      </nav>
      {n && at === "side" && (
        <div className="playingnow" ref={cover} onContextMenu={(e) => lineMenu(e, n.three_line, n.image_key)}>
          <button className="big" aria-label="Open now playing" title="Full view" onClick={() => showNow(true)}><Cover k={n.image_key} size={430} now /></button>
          <span className="sizes"><IconButton icon="tobar" label="Move the cover to the bar" onClick={() => putCover("bar")} /><IconButton icon="full" label="Full view" onClick={() => showNow(true)} /></span>
          <Melting k={idOf(n)} box={() => cover.current} />
        </div>
      )}
    </aside>
  );
}
