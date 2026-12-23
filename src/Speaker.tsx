// The rooms' pictures, each drawn from the front, and the name and picture someone gives them.
import { useState, type ReactNode } from "react";
import { Icon } from "./Icon";
import { save, useSetting } from "./store";
import { LOOKS, lookFor, outLook, outName, roomName, type Look, type Own, type Owns } from "./speakers";
import type { Output, Zone } from "./types";

const dot = (x: number, y: number, r = 1) => <circle cx={x} cy={y} r={r} className="full" />;
const ring = (x: number, y: number, r: number) => <circle cx={x} cy={y} r={r} />;
const box = (x: number, y: number, w: number, h: number, r = 1.5) => <rect x={x} y={y} width={w} height={h} rx={r} />;
const lit = (x: number, y: number, w: number, h: number) => <rect x={x} y={y} width={w} height={h} rx={0.6} className="full" />;
/** On a field of 32 by 32. */
const DRAWN: Record<Look, ReactNode> = {
  // One driver with the tweeter in its middle, in a small rounded box.
  lsx: <>{box(7.5, 3.5, 17, 25, 3.5)}{ring(16, 15.5, 6)}{ring(16, 15.5, 2.6)}{dot(16, 15.5)}{dot(16, 25.4, 0.7)}</>,
  // Taller and square: the same kind of driver above a woofer as wide.
  r3: <>{box(9, 1.5, 14, 29, 0.8)}{ring(16, 9.3, 4.9)}{ring(16, 9.3, 2)}{dot(16, 9.3, 0.8)}{ring(16, 21.8, 4.9)}{ring(16, 21.8, 3.2)}</>,
  // A low box with a knob at each end, and the screen and sockets on a strip of glass between.
  k13: <>{box(1.5, 10, 29, 11.5, 2)}{ring(7, 15.75, 3)}{ring(25, 15.75, 3)}{lit(12.2, 13.6, 4.2, 4.3)}{dot(18.7, 15.75)}{dot(21, 15.75, 0.7)}<path d="M6 24h3M23 24h3" /></>,
  // A bigger one between wooden sides: the wide screen on the left, two large knobs above three sockets.
  k17: <>{box(1.5, 7, 29, 17.5, 1)}<path d="M4.500 7v17.500M27.500 7v17.500" />{lit(7, 10, 8.2, 6.2)}{dot(8.1, 20.3, 1.1)}{dot(11.1, 20.3, 1.1)}{dot(14.1, 20.3, 1.1)}{ring(18.8, 13, 2.3)}{ring(24, 13, 2.3)}{dot(18.2, 20.3, 0.9)}{dot(21.300, 20.3, 0.9)}{dot(24.4, 20.3, 0.9)}</>,
  speaker: <>{box(8, 3, 16, 26, 2)}{ring(16, 9.5, 2.4)}{ring(16, 20, 5)}{dot(16, 20)}</>,
  tower: <>{box(10.5, 1.500, 11, 27, 1)}{ring(16, 6.3, 1.7)}{ring(16, 12.8, 2.9)}{ring(16, 20.6, 2.9)}<path d="M8 30.500h16" /></>,
  bar: <>{box(1.5, 12, 29, 8, 3)}{ring(7.5, 16, 1.7)}{ring(24.5, 16, 1.7)}<path d="M12.500 16h7" /></>,
  smart: <><path d="M9 8.500v15c0 2 3 3.500 7 3.500s7-1.500 7-3.500v-15" /><ellipse cx="16" cy="8.500" rx="7" ry="3.500" /><path d="M12 15.500v6M16 16.500v6M20 15.500v6" /></>,
  amp: <>{box(1.5, 7.500, 29, 16, 1.5)}{ring(16, 15.500, 4.6)}<path d="M16 15.500l2-2.600" />{dot(6.5, 15.500, 1.2)}{dot(25.5, 15.500, 1.2)}<path d="M5 26.500h4M23 26.500h4" /></>,
  dac: <>{box(3, 10, 26, 12, 2)}{ring(23, 16, 3)}{lit(7, 13.700, 8, 4.600)}</>,
  streamer: <>{box(4, 14, 24, 10, 2.500)}{dot(9, 19)}<path d="M14 19h9M11.500 10.500a6.500 6.500 0 0 1 9 0M8.800 7.500a10.500 10.500 0 0 1 14.400 0" /></>,
  headphones: <><path d="M5 20v-3.500a11 11 0 0 1 22 0V20" />{box(4, 18.500, 5.500, 9, 2)}{box(22.500, 18.500, 5.500, 9, 2)}</>,
  pc: <>{box(3, 5, 26, 17, 2)}<path d="M16 22v5M10.500 27h11" /></>,
  tv: <>{box(2, 6, 28, 17.500, 1.500)}<path d="M9 23.500l-2 3.500M23 23.500l2 3.500" /></>,
  phone: <>{box(9.500, 3, 13, 26, 3)}<path d="M14.500 25.500h3" /></>,
};
export const Speaker = ({ look, size = 24 }: { look: Look; size?: number }) => <svg className="speaker" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">{DRAWN[look]}</svg>;

const NONE: Owns = {};
/** What to call the rooms, and which picture each has. */
export function useRooms() {
  const owns = useSetting<Owns>("rooms.own", NONE);
  return {
    out: (o: Output) => outName(o, owns),
    look: (o?: Output) => (o ? outLook(o, owns) : "speaker"),
    room: (z?: Zone) => z && roomName(z, owns),
  };
}

/** Its name and picture, to change. Only hum's: in Roon it stays as it is. */
export function RoomLook({ o, done }: { o: Output; done: () => void }) {
  const owns = useSetting<Owns>("rooms.own", NONE), [name, setName] = useState(outName(o, owns)), look = outLook(o, owns);
  const keep = (own: Own) => {
    const { [o.output_id]: was, ...rest } = owns, now = { ...was, ...own };
    // What it would be anyway isn't kept, so it follows the name in Roon again.
    if (!now.name || now.name === outName(o, {})) delete now.name;
    if (now.look === lookFor(o.display_name)) delete now.look;
    save("rooms.own", Object.keys(now).length ? { ...rest, [o.output_id]: now } : rest);
  };
  const close = () => (keep({ name: name.trim() }), done());
  return (
    <form className="roomlook" onSubmit={(e) => (e.preventDefault(), close())}>
      <label>Name in hum<span className="field"><input value={name} maxLength={60} placeholder={o.display_name} onChange={(e) => setName(e.target.value)} onBlur={() => keep({ name: name.trim() })} /></span></label>
      <div className="looks" role="group" aria-label="Picture">
        {LOOKS.map(([v, t]) => <button type="button" key={v} className={v === look ? "on" : ""} aria-pressed={v === look} title={t} aria-label={t} onClick={() => keep({ look: v })}><Speaker look={v} size={34} /></button>)}
      </div>
      <button className="btn small"><Icon name="check" size={16} />Done</button>
    </form>
  );
}
