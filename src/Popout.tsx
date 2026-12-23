// What a click on the icon by the clock opens.
import { useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { inApp } from "./api";
import { Glass } from "./App";
import { Cover } from "./bits";
import { Icon } from "./Icon";
import { Buttons, Seek, Volume } from "./Player";
import { Speaker, useRooms } from "./Speaker";
import { Melting } from "./melt";
import { idOf, useShown } from "./scene";
import { pick, use } from "./store";

const popout = (on: boolean) => inApp && invoke("popout", { on });

export function Popout() {
  const z = use((s) => s.zone), zones = use((s) => s.zones), up = use((s) => s.status.status === "connected");
  const rooms = useRooms();
  const [choosing, setChoosing] = useState(false);
  const box = useRef<HTMLDivElement>(null), n = useShown(), o = z?.outputs[0];
  const esc = (e: React.KeyboardEvent) => {
    if (e.key !== "Escape") return;
    if (choosing) setChoosing(false);
    else popout(false);
  };
  return (
    <>
      <Glass />
      <main className="popout" onKeyDown={esc} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && !document.hasFocus() && setChoosing(false)}>
        {choosing ? (
          <ul className="choose" aria-label="Rooms">
            {zones.map((r) => (
              <li key={r.zone_id}>
                <button autoFocus={r.zone_id === z?.zone_id} aria-pressed={r.zone_id === z?.zone_id} onClick={() => { pick(r); setChoosing(false); }}>
                  <Speaker look={rooms.look(r.outputs[0])} size={30} />
                  <span><b>{rooms.room(r)}</b><small>{r.now_playing && r.state !== "stopped" ? `${r.state === "playing" ? "" : "Paused: "}${r.now_playing.two_line.line1}` : "Nothing playing"}</small></span>
                  {r.zone_id === z?.zone_id && <Icon name="check" size={18} />}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <div className="what" ref={box}>
              <Melting k={idOf(n)} box={() => box.current} />
              <Cover k={n?.image_key} size={96} now />
              <p data-melt={idOf(n)}><b>{n?.three_line.line1 || (up ? "Nothing playing" : "Looking for Roon")}</b>{n && <><span>{n.three_line.line2}</span><small>{n.three_line.line3}</small></>}</p>
            </div>
            <Seek />
            <Buttons />
            <div className="vol">{o ? <Volume o={o} z={z} /> : <small className="fixed">No room</small>}</div>
          </>
        )}
        <div className="foot">
          <button className={`btn room ${choosing ? "on" : ""}`} aria-expanded={choosing} disabled={!zones.length} title="Rooms" onClick={() => setChoosing(!choosing)}><Speaker look={rooms.look(z?.outputs[0])} size={26} /><span>{rooms.room(z) ?? "No room"}</span></button>
          <button className="btn" onClick={() => inApp && invoke("mini", { on: false })}>Open hum</button>
        </div>
      </main>
    </>
  );
}
