// The queue: what's in it, and moving songs or taking them out where that's switched on.
import { useOnRoot } from "./onroot";
import { memo, startTransition, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { before } from "./before";
import { Cover, IconButton, menuAt } from "./bits";
import { carry, type Spot } from "./carry";
import { isReading, Past, restOf, Sitting, useReading, type Seat } from "./Earlier";
import { Icon } from "./Icon";
import { still } from "./motion";
import { moveTo } from "./moving";
import { Lined } from "./Lined";
import { queueLength, roughly, song, time } from "./logic";
import { addLines } from "./Adding";
import { Gliding } from "./melt";
import { clearPicked, usePick, usePicked } from "./select";
import { showSettings } from "./Settings";
import { Named } from "./Sounds";
import { ask, change, control, get, go, playFrom, save, say, set, setting, use, useSetting, type MenuItem } from "./store";
import { Best, songLines, whoOf } from "./things";
import { CTRL, TRAY } from "./platform";
import type { Play, QueueItem } from "./types";

const LIST = "queue";
/** Roon tells of no more than this many, so what's last here needn't be the end. */
const SHOWN = 500;
/** How many it opens with: what a window this tall can show, and some more. */
const opening = () => Math.max(32, Math.ceil(innerHeight / 48) + 4);
const songs = (n: number) => `${n.toLocaleString()} song${n === 1 ? "" : "s"}`;

const NONE = "Nothing's queued. Right-click anything to add it.";

/** The buttons show before it's switched on too, and then lead to the switch. */
const ready = () => {
  if (setting("queueedit", false)) return true;
  showSettings("play");
  set({ now: false });
  go({ at: "settings" });
  say("Switch on \u201cMove songs and take them out\u201d under The queue first");
  return false;
};
/** The song that's playing goes by skipping it. If nothing comes after it, the music stops. */
function remove(ids: number[]) {
  const q = get().queue;
  if (!ids.length || !ready()) return;
  clearPicked();
  if (ids[0] !== q[0]?.queue_item_id) void change({ remove: { ids } });
  else if (q.length > 1) control("next");
  else void change("empty");
}
function move(q: QueueItem[], ids: number[], at: number) {
  const c = moveTo(q, ids, at);
  if (c) void change(c);
}

/** What Clear does: everything to come, or the playing song too when that's all there is. */
const clear = (n: number) => (clearPicked(), void change(n ? "clear" : "empty"));
const sureText = (n: number) => (!n ? "Stop and clear?" : `Clear ${n < SHOWN - 1 ? songs(n) : "all of it"}?`);
/** Where the menu was opened, as it asks in the same place. */
let spot = { x: 0, y: 0 };
const clearLine = (n: number): MenuItem => ({ label: "Clear queue", run: () => {
  if (ready()) setTimeout(() => set({ menu: { x: spot.x, y: spot.y, items: [{ label: sureText(n), run: () => clear(n) }, { label: "Keep it", run: () => {} }] } }));
} });

type Drag = Spot & { ids: number[]; title: string };

/** What was played before, with where it belongs: `room` tells when it's about another one. */
type Above = { past: Play[]; room: string; seat: RefObject<Seat | null> };

/** Only drawn again for the songs in it: the room says every second how far the song is. */
export const QueueList = memo(function QueueList({ limit, above }: { limit?: number; above?: Above }) {
  const q = use((s) => s.line), playing = use((s) => !!s.shown), edit = useSetting("queueedit", false), ref = useRef<HTMLOListElement>(null), [few] = useState(opening), [all, setAll] = useState(!above), some = q.slice(0, all ? limit ?? SHOWN : few);
  // It opens with what can be seen, and the rest follows once it's in place.
  useEffect(() => {
    if (all) return;
    const t = setTimeout(() => startTransition(() => setAll(true)), 500);
    return () => clearTimeout(t);
  }, [all]);
  const [drag, setDrag] = useState<Drag | null>(null), stop = useRef<() => void>(undefined);
  const picked = usePicked(LIST, useMemo(() => (edit ? q.slice(1).map((i) => ({ k: i.queue_item_id, at: { h: "named", path: [{ t: i.three_line.line1, s: i.three_line.line2 }] } })) : []), [q, edit]));
  /** The songs meant by one of them: all that are selected if it's one of those. */
  const meant = (id: number) => (picked.has(id) ? q.slice(1).map((i) => i.queue_item_id).filter((i) => picked.has(i)) : [id]);
  useEffect(() => () => stop.current?.(), []);

  const down = (e: PointerEvent, i: QueueItem, n: number) => {
    if (!edit || !n || e.button || e.pointerType === "touch" || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const ids = meant(i.queue_item_id), title = ids.length > 1 ? songs(ids.length) : i.two_line.line1;
    stop.current = carry(e, { box: ref.current!, fixed: 1, top: above && restOf(ref.current!), over: (s) => setDrag(s && { ids, title, ...s }), drop: (to) => {
      // Songs can have begun meanwhile, so it goes by which one it was in front of.
      const line = latest.current, before = q[to]?.queue_item_id, at = line.findIndex((x) => x.queue_item_id === before);
      move(line, ids, before === undefined ? line.length : Math.max(1, at)), clearPicked();
    } });
  };
  const latest = useRef(q);
  latest.current = q;

  const keys = (e: KeyboardEvent, i: QueueItem, n: number) => {
    if (!edit) return;
    if (e.key === "Delete") return e.preventDefault(), e.stopPropagation(), remove(meant(i.queue_item_id));
    if (!n || !e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault(), e.stopPropagation();
    move(q, [i.queue_item_id], e.key === "ArrowUp" ? n - 1 : n + 2);
  };
  const menu = (i: QueueItem, n: number): MenuItem[] => {
    const lines = songLines(i.three_line, i.image_key);
    if (!edit || !n) return [{ label: "Remove from queue", run: () => remove([i.queue_item_id]) }, clearLine(q.length - 1), null, ...lines];
    const ids = meant(i.queue_item_id), more = ids.length > 1, them = more ? `${songs(ids.length)} ` : "";
    const own: MenuItem[] = [
      { label: `Move ${them}to next`, run: () => (move(q, ids, 1), clearPicked()) },
      ...(q.length < SHOWN ? [{ label: `Move ${them}to the end`, run: () => (move(q, ids, q.length), clearPicked()) }] : []),
      { label: `Remove ${them}from queue`, run: () => remove(ids) },
      ...(more ? [] : [clearLine(q.length - 1)]),
    ];
    // Those that add it once more would only look like the ones that move it.
    const wishes = q.filter((x) => ids.includes(x.queue_item_id) && x.three_line.line2).map((x) => ({ t: song(x.three_line.line1).t, s: x.three_line.line2!, al: x.three_line.line3 }));
    return more ? [...own, null, ...addLines(wishes, "song"), null, { label: "Clear selection", run: clearPicked }] : [...own, null, ...lines.filter((l) => l?.label !== "Play next" && l?.label !== "Add to end of queue")];
  };

  // What's playing is the first in the queue.
  return (
    <ol className={`queue ${edit ? "edits" : ""} ${above?.past.length ? "haspast" : ""} ${drag ? "dragging" : ""}`} ref={ref}>
      {/* At the side it fades out towards the wave instead, scrolled or not. */}
      {!above && <Lined quiet />}
      {above && <Sitting room={above.room} seat={above.seat} />}
      <Gliding k={q.slice(0, limit ?? SHOWN).map((i) => i.queue_item_id).join()} box={() => ref.current} top={above && (() => (isReading() ? undefined : restOf(ref.current!)))} />
      {above && (all ? above.past : above.past.slice(-few)).map((p) => <Past key={`${p.at}|${p.t}`} p={p} onPlayed={() => above.seat.current?.home()} />)}
      {above && !some.length && <li className="note">{NONE}</li>}
      {some.map((i, n) => (
        <Row key={i.queue_item_id} i={i} edit={edit} className={`${n === 0 && playing ? "playing" : ""} ${drag?.ids.includes(i.queue_item_id) ? "held" : ""} ${drag?.at === n ? "dropabove" : drag?.at === some.length && n === some.length - 1 ? "dropbelow" : ""}`}
          onDown={(e) => down(e, i, n)} onKey={(e) => keys(e, i, n)} menu={() => menu(i, n)}>
          <Cover k={i.image_key} size={36} />
        </Row>
      ))}
      {!!above?.past.length && <li className="spare" aria-hidden="true" />}
      {drag && createPortal(<p className="carried" aria-hidden="true" style={{ left: drag.x + 14, top: drag.y + 10 }}>{drag.title}</p>, document.body)}
    </ol>
  );
});

function Row({ i, edit, className, children, onDown, onKey, menu }: { i: QueueItem; edit: boolean; className: string; children: ReactNode; onDown: (e: PointerEvent) => void; onKey: (e: KeyboardEvent) => void; menu: () => MenuItem[] }) {
  const id = i.queue_item_id, pick = usePick(LIST, id), l = i.three_line;
  return (
    <li data-id={id} className={`${className} ${pick.on ? "on" : ""}`} onPointerDown={onDown} onKeyDown={onKey} onClickCapture={pick.click} onDragStart={(e) => e.preventDefault()}>
      <button onClick={() => playFrom(id)} title={`Play from ${i.two_line.line1}`} aria-keyshortcuts={edit ? "Alt+ArrowUp Alt+ArrowDown Delete" : undefined} onContextMenu={(e) => (menuAt(e, menu()), (spot = get().menu ?? spot))}>
        {children}
        <span><b>{i.two_line.line1}</b><Named on={/\bplaying\b/.test(className)}><small title={i.two_line.line2}>{whoOf({ t: l.line1, a: l.line2 ?? "", al: l.line3, k: i.image_key })}</small></Named></span>
        <Best t={l.line1} a={l.line2} al={l.line3} />
        <time>{time(i.length || undefined)}</time>
      </button>
      {edit && <button className="ib out" tabIndex={-1} aria-label={`Remove ${i.two_line.line1} from the queue`} title="Remove from queue" onPointerDown={(e) => e.stopPropagation()} onClick={() => remove([id])}><Icon name="close" size={15} /></button>}
    </li>
  );
}

/** Asks once more before it empties the queue, as there's no way back. With only the playing song left
 *  it takes that out too. */
function Clear({ n }: { n: number }) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return;
    const t = setTimeout(() => setSure(false), 4000);
    return () => clearTimeout(t);
  }, [sure]);
  return <button className={`btn small ${sure ? "main" : ""}`} title={n ? "Take out everything after the song that's playing" : "Stop the music and empty the queue"} onClick={() => (sure ? (setSure(false), clear(n)) : ready() && setSure(true))}>{sure ? sureText(n) : "Clear"}</button>;
}

/** On its own, so that it can change its words while the list below is scrolled, and that isn't drawn again. */
function Head({ past, seat }: { past: boolean; seat: RefObject<Seat | null> }) {
  const q = use((s) => s.queue), name = use((s) => s.zone?.display_name) ?? "", above = useReading() && past;
  return (
    <header>
      <div key={String(above)}><h2>{above ? "Recently played" : "Queue"}</h2><small>{above ? `On ${name}` : q.length ? `${songs(q.length)}, ${roughly(queueLength(q))}` : ""}</small></div>
      {past && <IconButton icon={above ? "collapse" : "clock"} label={above ? "Back to the queue" : "Recently played"} size={17} onClick={() => (above ? seat.current?.home() : seat.current?.up())} />}
      {above && <button className="btn small" title="Everything played, in every room" onClick={() => (set({ now: false }), go({ at: "history" }))}>History</button>}
      {q.length > 0 && !above && <Clear n={q.length - 1} />}
      <IconButton icon="close" label="Close the queue" size={16} onClick={() => set({ queueOpen: false })} />
    </header>
  );
}

export function Queue() {
  const q = use((s) => s.queue), room = use((s) => s.zone?.zone_id) ?? "", name = use((s) => s.zone?.display_name) ?? "", edit = useSetting("queueedit", false), hint = useSetting("queuehint2", true);
  const on = use((s) => s.onward.find((o) => s.zone?.outputs.some((x) => x.output_id === o.output)));
  const picked = usePicked(LIST), ids = q.slice(1).map((i) => i.queue_item_id).filter((i) => picked.has(i)), n = ids.length;
  const history = use((s) => s.history), first = q[0]?.three_line;
  const past = useMemo(() => before(history, name, first), [history, name, first?.line1, first?.line2, first?.line3]);
  const seat = useRef<Seat>(null), above = useMemo(() => ({ past, room, seat }), [past, room]);
  // Keeps what it said while it closes.
  const [last, keep] = useState(n);
  useEffect(() => void (n && keep(n)), [n]);
  useOnRoot("selecting", n > 0);
  // The bar for what's selected takes room at the bottom, which can be where that song was.
  const chosen = n === 1 ? ids[0] : undefined;
  useEffect(() => {
    if (chosen === undefined) return;
    const t = setTimeout(() => {
      const row = document.querySelector(`.queuebox [data-id="${chosen}"]`), box = row?.parentElement;
      if (box && row.getBoundingClientRect().bottom > box.getBoundingClientRect().bottom - 24) row.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" });
    }, 320);
    return () => clearTimeout(t);
  }, [chosen]);
  const follows = !!on && q.length > 0 && !n, tells = q.length > 0 && !!room && hint && !n;
  return (
    <aside className={`queuebox ${follows || tells || n ? "" : "free"}`} aria-label="Queue">
      <Head past={past.length > 0} seat={seat} />
      {q.length || past.length ? <QueueList above={above} /> : <p className="note">{NONE}</p>}
      {follows && <p className="note follows" title={`One is added each time a song is over, for as long as hum runs, in its window or ${TRAY}`}><span>{on.left.toLocaleString()} more from {on.from} {on.left === 1 ? "follows" : "follow"} after these</span><button className="btn small" onClick={() => void ask("onward_stop", { zone: room })}>Stop there</button></p>}
      <div className={`fold selbar ${n ? "open" : ""}`} inert={!n}>
        <div>
          <p>
            <span role="status"><b>{songs(n || last)} selected</b></span>
            <IconButton icon="close" label="Clear selection (Esc)" size={17} onClick={clearPicked} />
            <button className="btn small" onClick={() => (move(q, ids, 1), clearPicked())}>To next</button>
            {q.length < SHOWN && <button className="btn small" onClick={() => (move(q, ids, q.length), clearPicked())}>To the end</button>}
            <button className="btn small" onClick={() => remove(ids)}>Remove</button>
          </p>
        </div>
      </div>
      {tells && (
        <p className="note hint">
          {edit ? `Click a song to jump to it, or drag it to another place. ${CTRL}+click selects several. ` : "Click a song to jump to it. hum can also move songs and take them out, once that's switched on. "}
          {!edit && <><button className="link" onClick={() => (showSettings("play"), set({ now: false }), go({ at: "settings" }))}>Open Settings</button>{" "}</>}
          <button className="link" onClick={() => save("queuehint2", false)}>Got it</button>
        </p>
      )}
    </aside>
  );
}
