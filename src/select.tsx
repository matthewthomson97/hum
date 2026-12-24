// Selecting several songs in a list: Ctrl+click, Shift+click and Ctrl+A, and the bar that says how
// many there are and what can be done with them. A list hands over what can be selected in it with
// `usePicks`, and wraps its rows or covers in what it gets back. Those needn't know about any of it.
import { useOnRoot } from "./onroot";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore, type MouseEvent, type ReactNode } from "react";
import { AddButtons, addLines } from "./Adding";
import { isMine, wishOf } from "./wishes";
import { IconButton, menuAt } from "./bits";
import { Icon } from "./Icon";
import { all, clicked, inOrder, NONE, type Entry, type Key, type Picked } from "./picked";
import { MOST, play, type MenuItem } from "./store";
import type { Act, Ref } from "./types";

type List = { l: Entry[]; /** What one of them is called. */ one: string; /** All of it in one go, while it's shown the way Roon has it. */ whole?: Ref };
/** The lists on screen, the first one first. */
const lists = new Map<string, List>();
let now: Picked = NONE;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
const change = (p: Picked) => {
  if (p === now) return;
  now = p;
  tell();
};

export const picking = () => now.on.size > 0;
export const clearPicked = () => change(NONE);
/** Everything in the list that was last clicked in, or in the first one there is. The queue only
 *  counts once it's been clicked in, as it sits beside the others. */
export function pickAll() {
  const id = lists.get(now.list)?.l.length ? now.list : [...lists].find(([id, x]) => id !== "queue" && x.l.length)?.[0];
  if (id !== undefined) change(all(now, id, lists.get(id)!.l));
  return id !== undefined;
}

/** What to do with them, and whether that's too many. */
function chosen() {
  const { l = [], whole } = lists.get(now.list) ?? {}, { refs, hidden } = inOrder(now, l);
  return { refs: whole && refs.length === l.length && !hidden ? [whole] : refs, hidden };
}
/** The same for adding them to the library or a playlist, with every song by name. Not what the model
 *  picked for a mood: TIDAL wants its service kept apart from that. */
function wishes() {
  const { l = [], one } = lists.get(now.list) ?? {}, { refs } = inOrder(now, l), album = one === "album", was = now;
  if ((one !== "song" && !album) || now.list.startsWith("mood|")) return { l: [], one: "song" as const, mine: true, done: undefined };
  const w = refs.slice(0, MOST).flatMap((r) => wishOf(r) ?? []).map((x) => (album ? { t: x.t, s: x.s } : x));
  return { l: w, one: album ? ("album" as const) : ("song" as const), mine: refs.every(isMine), done: () => now === was && clearPicked() };
}
async function run(act: Act) {
  const was = now;
  // Called off or failed, they stay selected to try again.
  if ((await play(chosen().refs.slice(0, MOST), act)) && now === was) clearPicked();
}
const ACTS: [Act, string][] = [["now", "Play now"], ["next", "Play next"], ["queue", "Add to end of queue"]];
const count = (n: number, one: string) => `${n.toLocaleString()} ${one}${n === 1 ? "" : "s"}`;

export function usePicks(id: string, l: Entry[], { one = "song", whole }: { one?: string; whole?: Ref } = {}) {
  const way = JSON.stringify(whole);
  useLayoutEffect(() => {
    lists.set(id, { l, one, whole });
    tell();
  }, [id, l, one, way]);
  useEffect(() => () => void lists.delete(id), [id]);
  return (k: Key, row: ReactNode) => <Pick key={k} list={id} k={k}>{row}</Pick>;
}

/** For a list that wraps its rows itself, and has things of its own to do with them: what's selected in it. */
export function usePicked(id: string, l?: Entry[]) {
  useLayoutEffect(() => {
    if (l) lists.set(id, { l, one: "song" }), tell();
  }, [id, l]);
  useEffect(() => () => void (l && (lists.delete(id), now.list === id && clearPicked())), [id, !l]);
  return useSyncExternalStore(listen, () => (now.list === id ? now.on : NONE.on));
}
/** Whether a row is selected, and what a click on it does to that. */
export function usePick(list: string, k: Key) {
  const on = useSyncExternalStore(listen, () => now.list === list && now.on.has(k));
  const click = (e: MouseEvent) => {
    const how = { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }, l = lists.get(list)?.l ?? [];
    if (!l.some((x) => x.k === k)) return;
    if (how.ctrl || how.shift) e.preventDefault(), e.stopPropagation();
    change(clicked(now, list, l, k, how));
  };
  return { on, click };
}

function Pick({ list, k, children }: { list: string; k: Key; children: ReactNode }) {
  const { on, click } = usePick(list, k);
  const menu = (e: MouseEvent) => {
    if (!on) return;
    const them = count(now.on.size, lists.get(list)?.one ?? "song"), said: Partial<Record<Act, string>> = { now: `Play ${them} now`, next: `Play ${them} next`, queue: `Add ${them} to end of queue` };
    const items: MenuItem[] = ACTS.map(([act, label]) => ({ label: said[act] ?? label, run: () => void run(act) }));
    const w = wishes(), more = addLines(w.l, w.one, w.mine, w.done);
    menuAt(e, [...items, null, ...more, ...(more.length ? [null] : []), { label: "Clear selection", run: clearPicked }]);
  };
  // Before the row itself hears of it, so that a click to select doesn't play or open anything.
  return <div className={`sel ${on ? "on" : ""}`} onClickCapture={click} onDoubleClickCapture={(e) => (e.ctrlKey || e.metaKey || e.shiftKey) && e.stopPropagation()} onContextMenuCapture={menu}>{children}</div>;
}

export function PickBar() {
  const p = useSyncExternalStore(listen, () => now), list = useSyncExternalStore(listen, () => lists.get(now.list));
  // The queue has its own.
  const n = p.list === "queue" ? 0 : p.on.size;
  const { refs, hidden } = n ? chosen() : { refs: [], hidden: 0 }, over = refs.length > MOST;
  const text = n ? `${count(n, list?.one ?? "song")} selected` : "", note = over ? `Roon takes these one at a time, so the first ${MOST} are added` : hidden ? `${hidden.toLocaleString()} of them not in what's shown` : "";
  // Keeps what it said while it closes.
  const [last, keep] = useState({ text, note });
  useEffect(() => void (n && keep({ text, note })), [n, text, note]);
  const said = n ? { text, note } : last;
  useOnRoot("selecting", n > 0);
  return (
    <div className={`fold selbar ${n ? "open" : ""}`} inert={!n}>
      <div>
        <p>
          <span role="status"><b>{said.text}</b>{said.note && <small>{said.note}</small>}</span>
          <button className="btn main" onClick={() => run("now")}><Icon name="play" size={16} />Play now</button>
          <button className="btn" onClick={() => run("next")}>Play next</button>
          <button className="btn" onClick={() => run("queue")}>Add to end of queue</button>
          {n > 0 && <AddButtons {...wishes()} />}
          <IconButton icon="close" label="Clear selection (Esc)" size={17} onClick={clearPicked} />
        </p>
      </div>
    </div>
  );
}
