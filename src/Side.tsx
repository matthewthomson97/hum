// The menu down the side, whose lists unfold to what was played last, and what's playing under it.
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { Cover, Field, Fold, menuAt, useGlide } from "./bits";
import { Icon, type IconName } from "./Icon";
import { rootOf, TITLES } from "./Library";
import { same } from "./logic";
import { EASE, still } from "./motion";
import { FOLDS, lately, type Recent } from "./recent";
import { go, play, save, setting, showNow, use, useRoute, useSetting, type MenuItem } from "./store";
import { Credits, itemMenu, lineMenu, openItem, under } from "./things";
import type { Kind, Route } from "./types";

export const NAV: [Kind, IconName][] = [["albums", "disc"], ["artists", "person"], ["playlists", "list"], ["tracks", "note"], ["genres", "tag"], ["radio", "radio"]];
/** As tall as in glass.css: one line of an unfolded list, what's around the lines, and an entry of the menu. */
const LINE = 36, AROUND = 32, BARE = 14, ENTRY = 40;
const NONE: string[] = [], NOTHING: Recent = {};
/** Room for a large cover, with nothing unfolded, starts at this height of the window. */
const ROOMY = 911;

function Nav({ on, icon, children, to }: { on: boolean; icon: IconName; children: ReactNode; to: () => void }) {
  return <button className={`navb ${on ? "on" : ""}`} aria-current={on ? "page" : undefined} onClick={to}><Icon name={icon} size={18} />{children}</button>;
}

/** A line of what an entry unfolds to: something from the library, or a page of hum.'s own. */
type Line = { key: string; name: string; hint?: string; pic: ReactNode; here: boolean; open: () => void; play?: () => void; menu?: () => MenuItem[] };
type Part = { what?: string; lines: Line[] };
/** A page an entry can lead to. */
export type Place = { id: string; title: string; icon: IconName; route: Route };

const tall = (p?: Part) => (p?.lines.length ? p.lines.length * LINE + (p.what ? AROUND : BARE) : 0);

/** One that unfolds. With no lines it's like the others. */
function Folding({ id, name, icon, on, open, part, to }: { id: string; name: string; icon: IconName; on: boolean; open: boolean; part: Part; to: () => void }) {
  const box = useRef<HTMLDivElement>(null), { what, lines } = part, label = what ? `${what}: ${name}` : `What's in ${name}`;
  const toggle = () => {
    const was = setting<string[]>("side.open", NONE);
    save("side.open", open ? was.filter((k) => k !== id) : [...was, id]);
    // In a short window it may unfold below the edge.
    if (!open) setTimeout(() => box.current?.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }), 300);
  };
  return (
    <>
      <div className={`navb folds-out ${on ? "on" : ""}`}>
        <button className="to" aria-current={on ? "page" : undefined} onClick={to}><Icon name={icon} size={18} />{name}</button>
        {lines.length > 0 && <button className={`chev ${open ? "open" : ""}`} aria-expanded={open} aria-label={label} title={what ?? label} onClick={toggle}><Icon name="collapse" size={14} /></button>}
      </div>
      <div ref={box} className="lately">
        <Fold open={open && lines.length > 0}>
          {what && <small>{what}</small>}
          <ul>
            {lines.map((l) => (
              <li key={l.key} onContextMenu={l.menu && ((e) => menuAt(e, l.menu!()))}>
                <button className="it" aria-current={l.here ? "page" : undefined} title={l.hint ? `${l.name}, ${l.hint}` : l.name} onClick={l.open}>{l.pic}<span>{l.name}</span></button>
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
    return { key: `${i.i}${i.t}`, name: i.t, hint: i.s, pic: i.k ? <Cover k={i.k} size={26} /> : noPic(icon), here: here?.t === i.t && (here.s ?? "") === (i.s ?? ""), open: () => openItem(at, i), play: () => void play([at]), menu: () => itemMenu(at, i) };
  });
  return { what: l.what, lines };
}
/** Pages to go to. */
const places = (l: Place[], route: Route): Part => ({ lines: l.map((p) => ({ key: p.id, name: p.title, pic: noPic(p.icon), here: same(route, p.route), open: () => go(p.route) })) });

/** What Discover unfolds to, once it has pages of its own. */
const DISCOVER: Place[] = [];

const height = (f: () => void) => (addEventListener("resize", f), () => removeEventListener("resize", f));

export function Side() {
  const route = useRoute(), n = use((s) => s.zone?.now_playing), lists = use((s) => s.lists), history = use((s) => s.history);
  const [q, setQ] = useState("");
  const open = useSetting<string[]>("side.open", NONE), recent = useSetting<Recent>("recent", NOTHING);
  const mood = useSetting("mood", false);
  const inPage = route.at === "page" ? route.ref.h : "";
  const nav = useGlide<HTMLElement>(`${route.at} ${route.at === "list" ? route.kind : inPage}`);
  const parts = useMemo(() => {
    const m = new Map<string, Part>([["discover", places(DISCOVER, route)]]);
    for (const [k, icon] of NAV) if (FOLDS.includes(k) && lists[k]) m.set(k, played(k, icon, lately(k, lists[k], history, recent), route));
    return m;
  }, [lists, history, recent, route]);
  const folds = (id: string) => ({ id, open: open.includes(id), part: parts.get(id) ?? { lines: [] } });
  // What's unfolded takes its room from the cover below, which goes beside its title when it gets small.
  const more = open.reduce((sum, k) => sum + tall(parts.get(k)), mood ? ENTRY : 0);
  const tight = useSyncExternalStore(height, () => innerHeight - more < ROOMY);
  const box = usePlace<HTMLDivElement>(tight);
  return (
    <aside className="panel side">
      <Field value={route.at === "search" ? "" : q} onChange={setQ} label="Search Roon" onEnter={() => q.trim() && (go({ at: "search", q: q.trim() }), setQ(""))} id="find" />
      <nav aria-label="Library" ref={nav}>
        <i className="glide" />
        <Folding {...folds("discover")} name="Discover" icon="compass" on={["discover", "dig", "mix", "new"].includes(route.at)} to={() => go({ at: "discover" })} />
        {mood && <Nav icon="mood" on={route.at === "mood"} to={() => go({ at: "mood" })}>Mood</Nav>}
        {NAV.map(([k, icon]) => {
          const on = (route.at === "list" && route.kind === k) || inPage === (k === "radio" ? "internet_radio" : k);
          if (!FOLDS.includes(k)) return <Nav key={k} icon={icon} on={on} to={() => go({ at: "list", kind: k })}>{TITLES[k]}</Nav>;
          return <Folding key={k} {...folds(k)} name={TITLES[k]} icon={icon} on={on} to={() => go({ at: "list", kind: k })} />;
        })}
        <Nav icon="folder" on={inPage === "browse"} to={() => go({ at: "page", ref: { h: "browse", path: [] }, title: "Everything in Roon" })}>Browse</Nav>
        <Nav icon="clock" on={route.at === "history"} to={() => go({ at: "history" })}>History</Nav>
        <Nav icon="bars" on={route.at === "stats"} to={() => go({ at: "stats" })}>Stats</Nav>
        <Nav icon="settings" on={route.at === "settings"} to={() => go({ at: "settings" })}>Settings</Nav>
      </nav>
      {n && (
        <div className={`playingnow ${tight ? "tight" : ""}`} ref={box} style={{ "--more": `${more}px` } as CSSProperties} onContextMenu={(e) => lineMenu(e, n.three_line)}>
          <button className="big" aria-label="Open now playing" title="Open now playing" onClick={() => showNow(true)}><Cover k={n.image_key} size={300} /></button>
          <div key={n.three_line.line1}>
            <h2 title={n.three_line.line1}>{n.three_line.line1}</h2>
            <Credits artist={n.three_line.line2} album={n.three_line.line3} />
          </div>
        </div>
      )}
    </aside>
  );
}

/** Moves the cover and the words from one layout to the other. */
function usePlace<T extends HTMLElement>(layout: boolean) {
  const box = useRef<T>(null), was = useRef(layout);
  // Read while drawing, when the page still shows the old layout.
  const before = was.current !== layout ? [...(box.current?.children ?? [])].map((el) => el.getBoundingClientRect()) : [];
  useLayoutEffect(() => {
    if (was.current === layout) return;
    was.current = layout;
    if (still()) return;
    [...(box.current?.children ?? [])].forEach((el, n) => {
      const from = before[n], to = el.getBoundingClientRect();
      if (!from || !to.width) return;
      const by = n === 0 ? ` scale(${from.width / to.width})` : "";
      (el as HTMLElement).style.transformOrigin = "0 0";
      el.animate([{ transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)${by}` }, { transform: "none" }], { duration: 340, easing: EASE });
    });
  }, [layout]);
  return box;
}
