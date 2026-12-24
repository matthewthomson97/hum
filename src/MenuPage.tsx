// Settings, Left menu: what's in the menu down the side, and in which order.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { carry, type Spot } from "./carry";
import { Icon } from "./Icon";
import { Gliding } from "./melt";
import { placed, STAYS, type Entry } from "./menu";
import { hide, resetMenu, useMenu } from "./Side";
import { save } from "./store";

export function MenuPage() {
  const { entries, order, hidden, changed } = useMenu(), box = useRef<HTMLOListElement>(null), ids = entries.map((e) => e.id);
  const [drag, setDrag] = useState<(Spot & { id: string; name: string }) | null>(null), stop = useRef<() => void>(undefined), keep = useRef("");
  useEffect(() => () => stop.current?.(), []);
  const move = (id: string, at: number) => {
    const to = placed(order, ids, id, at);
    if (to) save("menu.order", to);
    return !!to;
  };
  // What's dropped goes by the list as it is by then.
  const latest = useRef(move);
  latest.current = move;
  // Moving a line in the page takes the focus off it.
  useLayoutEffect(() => {
    if (keep.current) box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(keep.current)}"] .grip`)?.focus();
    keep.current = "";
  }, [ids.join("\n")]);

  const down = (e: PointerEvent, { id, name }: Entry) => {
    if (e.button || e.pointerType === "touch" || (e.target as Element).closest("input")) return;
    stop.current = carry(e, { box: box.current!, scroller: box.current!.closest<HTMLElement>(".setbody")!, over: (s) => setDrag(s && { ...s, id, name }), drop: (at) => void latest.current(id, at) });
  };
  const keys = (e: KeyboardEvent, id: string, n: number) => {
    const at = { ArrowUp: n - 1, ArrowDown: n + 2, Home: 0, End: ids.length }[e.key];
    if (at === undefined || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(), e.stopPropagation();
    if (at >= 0 && move(id, at)) keep.current = id;
  };
  return (
    <section className="part">
      <p className="note">Drag an entry to where you want it, or pick its handle with Tab and move it with the arrow keys. What you switch off only leaves the menu. Nothing in it is lost, and you can switch it back on here.</p>
      <ol className={`arrange ${drag ? "dragging" : ""}`} ref={box}>
        <Gliding k={ids.join("\n")} box={() => box.current} />
        {entries.map((e, n) => (
          <li key={e.id} data-id={e.id} className={`${hidden.includes(e.id) ? "off" : ""} ${drag?.id === e.id ? "held" : ""} ${drag?.at === n ? "dropabove" : drag?.at === ids.length && n === ids.length - 1 ? "dropbelow" : ""}`} onPointerDown={(p) => down(p, e)}>
            <button className="grip" aria-label={`Move ${e.name}, ${n + 1} of ${ids.length}`} title="Drag, or use the arrow keys" aria-keyshortcuts="ArrowUp ArrowDown Home End" onKeyDown={(k) => keys(k, e.id, n)}><Icon name="grip" size={16} /></button>
            {e.id === STAYS ? <span className="toggle"><span><Icon name={e.icon} size={18} />{e.name}</span><small>Always there</small></span> : (
              <label className="toggle"><span><Icon name={e.icon} size={18} />{e.name}</span><input type="checkbox" role="switch" aria-label={`Show ${e.name} in the menu`} checked={!hidden.includes(e.id)} onChange={(c) => hide(e.id, !c.target.checked)} /></label>
            )}
          </li>
        ))}
      </ol>
      <p className="acts"><button className="btn" disabled={!changed} onClick={resetMenu}>Reset the menu</button></p>
      {drag && createPortal(<p className="carried" aria-hidden="true" style={{ left: drag.x + 14, top: drag.y + 10 }}>{drag.name}</p>, document.body)}
    </section>
  );
}
