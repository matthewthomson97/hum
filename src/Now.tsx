// Now playing, full screen: as a record, as a giant title that fills up, or simply the cover.
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Cover, IconButton, Segments } from "./bits";
import { Disc } from "./Disc";
import { openDrift } from "./Drift";
import { Flow, isWide } from "./flow";
import { giant, time, untilNext } from "./logic";
import { Badge, QueueList } from "./Player";
import { usePlayhead } from "./playhead";
import { playFrom, save, showNow, use, useSetting } from "./store";
import { Credits, lineMenu } from "./things";

export type Look = "record" | "title" | "cover";
export const LOOKS: [Look, string][] = [["record", "Record"], ["title", "Giant title"], ["cover", "Cover"]];

export function Now() {
  const z = use((s) => s.zone), n = z?.now_playing;
  const look = useSetting<Look>("look", "record");
  if (!n)
    return <main className="panel now"><Bar look={look} /><div className="empty"><p>Nothing is playing in {z?.display_name ?? "any room"}.</p><button className="btn" onClick={() => showNow(false)}>Pick something</button></div></main>;
  return (
    <main className={`panel now look-${look}`} aria-label="Now playing" onContextMenu={(e) => lineMenu(e, n.three_line)}>
      <Bar look={look} />
      {look === "record" ? <Record /> : look === "title" ? <Giant /> : <Big />}
    </main>
  );
}

function Bar({ look }: { look: Look }) {
  return (
    <header className="nowbar">
      <IconButton icon="collapse" label="Back to the library" onClick={() => showNow(false)} />
      <span className="grow" />
      <Segments label="Look" value={look as Look | "drift"} options={[...LOOKS, ["drift", "Drift"]]} onChange={(v) => (v === "drift" ? openDrift() : save("look", v))} />
    </header>
  );
}

function Next() {
  const next = use((s) => s.queue[1]), z = use((s) => s.zone), left = untilNext(z);
  if (!next) return null;
  return <p className="nextup"><small>Next{left != null ? `, in ${time(left)}` : ""}</small><b>{next.two_line.line1}</b><span>{next.two_line.line2}</span></p>;
}

let pen: CanvasRenderingContext2D | null;
/** How wide the title's words are at each pixel of size, in the typeface they're set in. */
function measure(title: string) {
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = `800 100px "DM Sans", "Segoe UI", sans-serif`;
  const wide = (s: string) => pen!.measureText(s).width / 100 - 0.045 * s.length;
  return [title.split(/\s+/).map(wide), wide(" ")] as const;
}
/** The songs after this one, for windows with room for them. */
function Soon() {
  const soon = use((s) => s.queue).slice(1, 41);
  if (!soon.length) return null;
  return (
    <div className="soon">
      <h3>Next</h3>
      <ol className="queue">
        {soon.map((i) => <li key={i.queue_item_id}><button title={`Play from ${i.two_line.line1}`} onClick={() => playFrom(i.queue_item_id)}><Cover k={i.image_key} size={44} /><span><b>{i.two_line.line1}</b><small>{i.two_line.line2}</small></span><time>{time(i.length || undefined)}</time></button></li>)}
      </ol>
    </div>
  );
}

function Giant() {
  const n = use((s) => s.zone?.now_playing)!, fill = useRef<HTMLSpanElement>(null), all = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  const title = n.three_line.line1, [words, space] = useMemo(() => measure(title), [title]);
  const queue = use((s) => s.queueOpen), [alone, setAlone] = useState(queue), [wide, setWide] = useState(false), [{ w, h }, setSize] = useState({ w: 0, h: 0 }), flow = useRef<Flow>(null);
  const read = () => setSize({ w: box.current!.clientWidth, h: box.current!.clientHeight });
  useLayoutEffect(read, [wide, alone]);
  useLayoutEffect(() => {
    const el = all.current!, parts = (flow.current = new Flow(el));
    let was = isWide(el.clientWidth, el.clientHeight, false);
    setWide(was);
    const o = new ResizeObserver(() => {
      const now = isWide(el.clientWidth, el.clientHeight, was), swaps = now !== was;
      was = now;
      parts.change(() => (setWide(now), read()), swaps);
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  // The queue says what's next itself while it's open.
  useLayoutEffect(() => {
    if (queue !== alone) queueMicrotask(() => flow.current?.change(() => setAlone(queue), true));
  }, [queue, alone]);
  useLayoutEffect(() => flow.current?.remember());
  usePlayhead((at) => fill.current?.style.setProperty("--at", `${n.length ? Math.min(100, (at / n.length) * 100) : 100}%`));
  return (
    <div className="giantbox" ref={all}><div className={`giant ${wide ? "wide" : ""} ${alone ? "alone" : ""}`}>
      <div className="titlebox" ref={box}>
        <h1 key={title} style={{ fontSize: giant(words, space, w, h) }}><span ref={fill}>{title}</span></h1>
      </div>
      <Cover k={n.image_key} size={700} />
      <div className="credit"><Credits artist={n.three_line.line2} album={n.three_line.line3} /><Badge /></div>
      {alone ? null : wide ? <Soon /> : <Next />}
    </div></div>
  );
}

/** A title as big as its column has room for, up to `most`, however long it is. */
function Fitted({ title, most, share = 1 }: { title: string; most: number; share?: number }) {
  const ref = useRef<HTMLHeadingElement>(null), [words, space] = useMemo(() => measure(title), [title]), [size, setSize] = useState(most);
  useLayoutEffect(() => {
    const h1 = ref.current!, col = h1.parentElement!;
    const fit = () => {
      const rest = [...col.children].reduce((n, el) => (el === h1 || el.matches(".queue") ? n : n + (el as HTMLElement).offsetHeight + parseFloat(getComputedStyle(el).marginTop)), 0);
      setSize(giant(words, space, col.clientWidth - parseFloat(getComputedStyle(col).paddingLeft), Math.min((col.clientHeight - rest - 14) * share, most * 6), most));
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(col);
    return () => o.disconnect();
  });
  return <h1 key={title} ref={ref} style={{ fontSize: size }}>{title}</h1>;
}

function Big() {
  const n = use((s) => s.zone?.now_playing)!;
  return (
    <div className="bigbox"><div className="bigcover">
      <Cover k={n.image_key} size={700} />
      <div><Fitted title={n.three_line.line1} most={Math.max(34, Math.min(96, innerWidth * 0.04))} /><Credits artist={n.three_line.line2} album={n.three_line.line3} /><Badge /><Next /></div>
    </div></div>
  );
}

function Record() {
  const z = use((s) => s.zone)!, n = z.now_playing!, queue = use((s) => s.queue);
  const album = n.three_line.line3, mixed = queue.slice(0, 60).some((i) => i.three_line.line3 !== album);
  const spinning = z.state === "playing";
  return (
    <div className="recordbox">
      <div className="deck">
        <div className={`disc ${spinning ? "out" : ""}`}><Disc queue={queue} len={n.length} k={n.image_key} spinning={spinning} /></div>
        <Cover k={n.image_key} size={600} className="sleeve" />
      </div>
      <div className="side">
        <Fitted title={n.three_line.line1} most={Math.max(28, Math.min(46, innerWidth * 0.03))} share={0.5} />
        <Credits artist={n.three_line.line2} album={n.three_line.line3} />
        <Badge />
        <h3>{mixed ? "In the queue" : "On this record"}</h3>
        <QueueList limit={60} />
      </div>
    </div>
  );
}
