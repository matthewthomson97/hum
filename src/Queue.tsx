// The queue: what's in it, and moving songs or taking them out where that's switched on.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Cover, IconButton, menuAt } from "./bits";
import { Icon } from "./Icon";
import { moveTo } from "./moving";
import { Lined } from "./Lined";
import { queueLength, roughly, time } from "./logic";
import { Gliding } from "./melt";
import { clearPicked, usePick, usePicked } from "./select";
import { showSettings } from "./Settings";
import { Named } from "./Sounds";
import { ask, change, control, get, go, playFrom, save, say, set, setting, use, useSetting, type MenuItem } from "./store";
import { Best, songLines, whoOf } from "./things";
import type { QueueItem } from "./types";

const LIST = "queue";
/** Roon tells of no more than this many, so what's last here needn't be the end. */
const SHOWN = 500;
const songs = (n: number) => `${n.toLocaleString()} song${n === 1 ? "" : "s"}`;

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

type Drag = { ids: number[]; /** In front of which it would go. */ at: number; x: number; y: number; title: string };

export function QueueList({ limit }: { limit?: number }) {
  const q = use((s) => s.line), playing = use((s) => !!s.shown), edit = useSetting("queueedit", false), ref = useRef<HTMLOListElement>(null), some = q.slice(0, limit ?? SHOWN);
  const [drag, setDrag] = useState<Drag | null>(null), stop = useRef<() => void>(undefined);
  const picked = usePicked(LIST, useMemo(() => (edit ? q.slice(1).map((i) => ({ k: i.queue_item_id, at: { h: "named", path: [{ t: i.three_line.line1, s: i.three_line.line2 }] } })) : []), [q, edit]));
  /** The songs meant by one of them: all that are selected if it's one of those. */
  const meant = (id: number) => (picked.has(id) ? q.slice(1).map((i) => i.queue_item_id).filter((i) => picked.has(i)) : [id]);
  useEffect(() => () => stop.current?.(), []);

  const down = (e: PointerEvent, i: QueueItem, n: number) => {
    if (!edit || !n || e.button || e.pointerType === "touch" || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const box = ref.current!, ids = meant(i.queue_item_id), from = { x: e.clientX, y: e.clientY };
    let now: Drag | null = null, frame = 0, last = from;
    const place = () => {
      const rows = [...box.querySelectorAll<HTMLElement>(":scope > [data-id]")];
      const at = rows.findIndex((r, n) => n > 0 && last.y < r.getBoundingClientRect().top + r.offsetHeight / 2);
      setDrag((now = { ids, at: at < 0 ? rows.length : at, ...last, title: ids.length > 1 ? songs(ids.length) : i.two_line.line1 }));
    };
    // Near an end the list goes on by itself.
    const roll = () => {
      const b = box.getBoundingClientRect(), by = last.y < b.top + 48 ? last.y - b.top - 48 : last.y > b.bottom - 48 ? last.y - b.bottom + 48 : 0;
      if (by) box.scrollTop += Math.max(-14, Math.min(14, by / 4)), place();
      frame = requestAnimationFrame(roll);
    };
    const moved = (e: globalThis.PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      if (!now && Math.hypot(last.x - from.x, last.y - from.y) < 5) return;
      if (!now) frame = requestAnimationFrame(roll);
      place();
    };
    const end = (drop: boolean) => {
      stop.current?.();
      if (!now) return;
      // The click that ends a drag isn't one to play the song.
      const eat = (e: Event) => (e.preventDefault(), e.stopPropagation());
      addEventListener("click", eat, { capture: true, once: true });
      setTimeout(() => removeEventListener("click", eat, true));
      const line = latest.current;
      // Songs can have begun meanwhile, so it goes by which one it was in front of.
      const before = q[now.at]?.queue_item_id, at = line.findIndex((x) => x.queue_item_id === before);
      if (drop) move(line, ids, before === undefined ? line.length : Math.max(1, at)), clearPicked();
    };
    const up = () => end(true), off = () => end(false);
    const key = (e: globalThis.KeyboardEvent) => e.key === "Escape" && now && (e.stopPropagation(), end(false));
    stop.current = () => {
      cancelAnimationFrame(frame);
      removeEventListener("pointermove", moved);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", off);
      removeEventListener("blur", off);
      removeEventListener("keydown", key, true);
      stop.current = undefined;
      setDrag(null);
    };
    addEventListener("pointermove", moved);
    addEventListener("pointerup", up);
    addEventListener("pointercancel", off);
    addEventListener("blur", off);
    addEventListener("keydown", key, true);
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
    return more ? [...own, null, { label: "Clear selection", run: clearPicked }] : [...own, null, ...lines.filter((l) => l?.label !== "Play next" && l?.label !== "Add to end of queue")];
  };

  // What's playing is the first in the queue.
  return (
    <ol className={`queue ${edit ? "edits" : ""} ${drag ? "dragging" : ""}`} ref={ref}>
      <Lined quiet />
      <Gliding k={some.map((i) => i.queue_item_id).join()} box={() => ref.current} />
      {some.map((i, n) => (
        <Row key={i.queue_item_id} i={i} edit={edit} className={`${n === 0 && playing ? "playing" : ""} ${drag?.ids.includes(i.queue_item_id) ? "held" : ""} ${drag?.at === n ? "above" : drag?.at === some.length && n === some.length - 1 ? "below" : ""}`}
          onDown={(e) => down(e, i, n)} onKey={(e) => keys(e, i, n)} menu={() => menu(i, n)}>
          <Cover k={i.image_key} size={36} />
        </Row>
      ))}
      {drag && createPortal(<p className="carried" aria-hidden="true" style={{ left: drag.x + 14, top: drag.y + 10 }}>{drag.title}</p>, document.body)}
    </ol>
  );
}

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

export function Queue() {
  const q = use((s) => s.queue), z = use((s) => s.zone), edit = useSetting("queueedit", false), hint = useSetting("queuehint2", true);
  const on = use((s) => s.onward.find((o) => s.zone?.outputs.some((x) => x.output_id === o.output)));
  const picked = usePicked(LIST), ids = q.slice(1).map((i) => i.queue_item_id).filter((i) => picked.has(i)), n = ids.length;
  // Keeps what it said while it closes.
  const [last, keep] = useState(n);
  useEffect(() => void (n && keep(n)), [n]);
  return (
    <aside className="queuebox" aria-label="Queue">
      <header>
        <h2>Queue</h2>
        <small>{q.length ? `${songs(q.length)}, ${roughly(queueLength(q))}` : ""}</small>
        {q.length > 0 && <Clear n={q.length - 1} />}
        <IconButton icon="close" label="Close the queue" size={16} onClick={() => set({ queueOpen: false })} />
      </header>
      {q.length ? <QueueList /> : <p className="note">Nothing's queued. Right-click anything to add it.</p>}
      {on && q.length > 0 && !n && <p className="note follows" title="One is added each time a song is over, for as long as hum runs, in its window or by the clock"><span>{on.left.toLocaleString()} more from {on.from} {on.left === 1 ? "follows" : "follow"} after these</span><button className="btn small" onClick={() => void ask("onward_stop", { zone: z!.zone_id })}>Stop there</button></p>}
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
      {q.length > 0 && z && hint && !n && (
        <p className="note hint">
          {edit ? "Click a song to jump to it, or drag it to another place. Ctrl+click selects several. " : "Click a song to jump to it. hum can also move songs and take them out, once that's switched on. "}
          {!edit && <><button className="link" onClick={() => (showSettings("play"), set({ now: false }), go({ at: "settings" }))}>Open Settings</button>{" "}</>}
          <button className="link" onClick={() => save("queuehint2", false)}>Got it</button>
        </p>
      )}
    </aside>
  );
}
