// Picking the vinyl and the label of the album that's playing, from everything there is.
import { useShown } from "./scene";
import { useEffect, useRef } from "react";
import { Cover, Popup } from "./bits";
import { useDye } from "./Disc";
import { albumKey, GAP, INNER, KINDS, OUTER, paleness, PAPERS, pour, press, pressingOf, print, type Chosen, type Kind, type Paper } from "./pressing";
import { save, set, useSetting } from "./store";

const NONE = {}, SIZE = 128;
type Tints = number[][];

function Vinyl({ id, kind, tints }: { id: string; kind: Kind; tints: Tints }) {
  const body = useRef<HTMLCanvasElement>(null), light = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    pour(body.current!, SIZE, id, kind, tints);
    press(light.current!, SIZE, [OUTER - (OUTER - INNER) / 2], GAP, INNER, [223, 230, 242], kind === "black" ? undefined : paleness(kind, tints));
  }, [id, kind, tints]);
  return <span><canvas ref={body} /><canvas ref={light} /></span>;
}
function Label({ id, paper, tints, title, artist }: { id: string; paper: Paper; tints: Tints; title: string; artist: string }) {
  const c = useRef<HTMLCanvasElement>(null);
  useEffect(() => print(c.current!, SIZE, id, paper, tints, { title, artist, side: "A", small: false }), [id, paper, tints, title, artist]);
  return <span><canvas ref={c} /></span>;
}

export function Records() {
  const n = useShown(), all = useSetting<Record<string, Chosen>>("pressings", NONE), mixed = useSetting("records", "mixed") === "mixed", dye = useDye(n?.image_key);
  const close = () => set({ popup: null });
  if (!n) return <Popup title="Pick a record" own className="records" onClose={close}><p className="note">Play something first.</p></Popup>;
  const { line1, line2 = "", line3 = "" } = n.three_line, key = albumKey(line3, line1), chosen = all[key], now = pressingOf(key, !!dye?.colourful, chosen, mixed);
  const choose = (c?: Chosen) => {
    const { [key]: _, ...rest } = all;
    save("pressings", c ? { ...rest, [key]: { ...chosen, ...c } } : rest);
    // Picking one says clearly enough that they needn't all be black.
    if (c && !mixed) save("records", "mixed");
  };
  return (
    <Popup title="Pick a record" own className="records" onClose={close}>
      <p className="note">For {line3 || line1}. hum remembers it.</p>
      {dye && <>
        <div className="presses" role="group" aria-label="Vinyl">
          {KINDS.map(([v, t]) => <button key={v} className={now.kind === v ? "on" : ""} aria-pressed={now.kind === v} onClick={() => choose({ kind: v })}><Vinyl id={key} kind={v} tints={dye.tints} />{t}</button>)}
        </div>
        <h3>Label</h3>
        <div className="presses" role="group" aria-label="Label">
          {PAPERS.map(([v, t]) => <button key={v} className={now.paper === v ? "on" : ""} aria-pressed={now.paper === v} onClick={() => choose({ paper: v })}>{v === "cover" ? <span><Cover k={n.image_key} size={64} /></span> : <Label id={key} paper={v} tints={dye.tints} title={line3 || line1} artist={line2} />}{t}</button>)}
        </div>
      </>}
      {chosen && <div className="acts"><button className="btn small" onClick={() => choose()}>Let hum pick</button></div>}
    </Popup>
  );
}
