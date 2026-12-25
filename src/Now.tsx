// Now playing, full screen: as a record, as a giant title that fills up, simply the cover, or with its lyrics.
import { useColumns } from "./Backing";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Cover, IconButton, menuAt, Segments } from "./bits";
import { Disc } from "./Disc";
import { openDrift } from "./Drift";
import { Flow, isWide } from "./flow";
import { Icon } from "./Icon";
import { Lyrics } from "./Lyrics";
import { giant, song, time, untilNext } from "./logic";
import { QueueList } from "./Queue";
import { usePlayhead } from "./usePlayhead";
import { lookAgain, placeOf, playKeeping, useNext, useRecord, type Rec } from "./record";
import { Gliding, Melting } from "./melt";
import { still } from "./motion";
import { idOf, settled, useShown } from "./scene";
import { useGuard } from "./screens";
import { useRooms } from "./Speaker";
import { play, playFrom, save, say, showNow, use, useSetting } from "./store";
import { resizing } from "./slide";
import { Best, Credits, itemMenu, lineMenu, Row, whoOf } from "./things";
import type { Item } from "./types";
import { Enlarge } from "./Whole";

export type Look = "record" | "title" | "cover" | "lyrics";
export const LOOKS: [Look, string][] = [["record", "Record"], ["title", "Giant title"], ["cover", "Cover"], ["lyrics", "Lyrics"]];

export function Now() {
  const z = use((s) => s.zone), n = useShown();
  const look = useSetting<Look>("look", "record"), rooms = useRooms();
  if (!n)
    return <main className="now"><Bar look={look} /><div className="empty"><p>Nothing is playing in {rooms.room(z) ?? "any room"}.</p><button className="btn" onClick={() => showNow(false)}>Pick something</button></div></main>;
  return (
    <main className={`now look-${look}`} aria-label="Now playing" onContextMenu={(e) => lineMenu(e, n.three_line, n.image_key)}>
      <Bar look={look} />
      {look === "record" ? <Record /> : look === "title" ? <Giant /> : look === "lyrics" ? <Lyrics /> : <Big />}
    </main>
  );
}

function Bar({ look }: { look: Look }) {
  return (
    <header className="nowbar">
      <IconButton icon="collapse" label="Back to the library" onClick={() => showNow(false)} />
      <span className="grow" />
      <Guard />
      <Segments label="Look" value={look as Look | "drift"} options={[...LOOKS, ["drift", "Drift"]]} onChange={(v) => (v === "drift" ? openDrift() : save("look", v))} />
    </header>
  );
}

/** The burn-in protection for the monitor hum is on, kept faint: it's set once and then left alone. */
function Guard() {
  const { on, here, turn } = useGuard(), where = here ? ` on ${here.name}` : "";
  return (
    <button className={"ib guard"} aria-label="Burn-in protection" aria-pressed={on} title={`Burn-in protection is ${on ? "on" : "off"}${where}`} onClick={() => (turn(!on, here), say(`Burn-in protection ${on ? "off" : "on"}${where}`))}>
      <Icon name={on ? "guard" : "unguard"} />
    </button>
  );
}

function Next() {
  const next = use((s) => s.line[1]), z = use((s) => s.zone), left = untilNext(z);
  if (!next) return null;
  return <p className="nextup" data-melt={`next ${next.queue_item_id}`}><small>Next{left != null ? `, in ${time(left)}` : ""}</small><b>{next.two_line.line1}</b><span>{next.two_line.line2}</span></p>;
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
  const soon = use((s) => s.line).slice(1, 41), ref = useRef<HTMLOListElement>(null);
  if (!soon.length) return null;
  return (
    <div className="soon">
      <h3>Next</h3>
      <ol className="queue" ref={ref}>
        <Gliding k={soon.map((i) => i.queue_item_id).join()} box={() => ref.current} />
        {soon.map((i) => <li key={i.queue_item_id} data-id={i.queue_item_id} onContextMenu={(e) => lineMenu(e, i.three_line, i.image_key)}><button title={`Play from ${i.two_line.line1}`} onClick={() => playFrom(i.queue_item_id)}><Cover k={i.image_key} size={44} /><span><b>{i.two_line.line1}</b><small title={i.two_line.line2}>{whoOf({ t: i.three_line.line1, a: i.three_line.line2 ?? "", al: i.three_line.line3, k: i.image_key })}</small></span><Best t={i.three_line.line1} a={i.three_line.line2} al={i.three_line.line3} /><time>{time(i.length || undefined)}</time></button></li>)}
      </ol>
    </div>
  );
}

function Giant() {
  const n = useShown()!, fill = useRef<HTMLSpanElement>(null), all = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  const title = n.three_line.line1, [words, space] = useMemo(() => measure(title), [title]);
  const queue = useColumns().queue, [alone, setAlone] = useState(queue), [wide, setWide] = useState(false), [{ w, h }, setSize] = useState({ w: 0, h: 0 }), flow = useRef<Flow>(null);
  const read = () => setSize((s) => ((w, h) => (s.w === w && s.h === h ? s : { w, h }))(box.current!.clientWidth, box.current!.clientHeight));
  const latest = useRef({ queue, alone });
  latest.current = { queue, alone };
  useLayoutEffect(read, [wide, alone]);
  useLayoutEffect(() => {
    const el = all.current!, parts = (flow.current = new Flow(el));
    let was = isWide(el.clientWidth, el.clientHeight, false);
    setWide(was);
    // While the queue comes or goes, all of it takes its new place at once and glides there from outside.
    const [resized, off] = resizing(() => (setWide((was = isWide(el.clientWidth, el.clientHeight, was))), setAlone(latest.current.queue), read()), () => {
      const now = isWide(el.clientWidth, el.clientHeight, was), swaps = now !== was;
      was = now;
      parts.change(() => (setWide(now), read()), swaps);
    }), o = new ResizeObserver(resized);
    o.observe(el);
    return () => (off(), o.disconnect());
  }, []);
  // The queue says what's next itself while it's open.
  useLayoutEffect(() => {
    if (queue !== alone) queueMicrotask(() => latest.current.alone !== queue && flow.current?.change(() => setAlone(queue), true));
  }, [queue, alone]);
  useLayoutEffect(() => flow.current?.remember());
  usePlayhead((at) => settled() && fill.current?.style.setProperty("--at", `${n.length ? Math.min(100, (at / n.length) * 100) : 100}%`), () => (n.length ? (w * 1.5) / n.length : 0));
  return (
    <div className="giantbox" ref={all}><div className={`giant ${wide ? "wide" : ""} ${alone ? "alone" : ""}`}>
      <div className="titlebox" ref={box}>
        <h1 key={title} data-melt={title} style={{ fontSize: giant(words, space, w, h) }}><span ref={fill}>{title}</span></h1>
      </div>
      <Cover k={n.image_key} size={700} now><Enlarge /></Cover>
      <Melting k={idOf(n)} box={() => all.current} stay=".giant > *" />
      <div className="credit" data-melt={`${n.three_line.line2} ${n.three_line.line3}`}><Credits t={n.three_line.line1} artist={n.three_line.line2} album={n.three_line.line3} /></div>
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
      const rest = [...col.children].reduce((n, el) => (el === h1 || el.matches(".listed, .songs, .ghost") ? n : n + (el as HTMLElement).offsetHeight + parseFloat(getComputedStyle(el).marginTop)), 0);
      setSize(giant(words, space, col.clientWidth - parseFloat(getComputedStyle(col).paddingLeft), Math.min((col.clientHeight - rest - 14) * share, most * 6), most));
    };
    fit();
    const [resized, off] = resizing(fit), o = new ResizeObserver(resized);
    o.observe(col);
    return () => (off(), o.disconnect());
  });
  return <h1 key={title} data-melt={title} ref={ref} style={{ fontSize: size }}>{title}</h1>;
}

function Big() {
  const box = useRef<HTMLDivElement>(null), n = useShown()!, next = useNext(), rec = useRecord(lineOf(n), next && lineOf(next));
  const album = !!rec && rec.tracks.length > 1;
  return (
    <div className="bigbox" ref={box}><div className="bigcover">
      <Melting k={`${idOf(n)} ${album && rec.title}`} box={() => box.current} stay=".bigcover > div > *" />
      <Cover k={n.image_key} size={1100} now><Enlarge /></Cover>
      <div><Fitted title={n.three_line.line1} most={Math.max(38, Math.min(130, innerWidth * 0.042, innerHeight * 0.1))} share={album ? 0.45 : 1} /><Credits melts t={n.three_line.line1} artist={n.three_line.line2} album={n.three_line.line3} />{album ? <Songs rec={rec} t={n.three_line.line1} /> : <Next />}</div>
    </div></div>
  );
}

/** The songs of the album that's playing. One that's clicked goes in next and is skipped to, so the queue stays. */
function Songs({ rec, t }: { rec: Rec; t: string }) {
  const on = placeOf(rec.tracks, t), ref = useRef<HTMLOListElement>(null);
  const was = useRef(rec);
  useLayoutEffect(() => {
    const el = ref.current!, li = el.children[on] as HTMLElement | undefined, smooth = was.current === rec && !still();
    was.current = rec;
    if (li) el.scrollTo({ top: li.offsetTop - el.offsetTop - (el.clientHeight - li.offsetHeight) / 2, behavior: smooth ? "smooth" : "instant" });
  }, [rec, on]);
  return (
    <ol className="songs" data-melt={`songs ${rec.title}`} ref={ref} aria-label={`Songs of ${rec.title}`}>
      {rec.tracks.map((i, k) => <li key={k} className={rec.have?.includes(true) && !rec.have[k] ? "away" : ""} onContextMenu={(e) => (e.stopPropagation(), menuAt(e, itemMenu(i.at!, i, [], rec.title)))}><button aria-current={k === on || undefined} title={k === on ? undefined : `Play ${song(i.t).t}${rec.have?.includes(true) && !rec.have[k] ? ", which isn't in your library" : ""}`} onClick={() => k !== on && void playKeeping(i.at!, i.t)}><i>{k + 1}</i><span>{song(i.t).t}</span><Best t={song(i.t).t} a={i.s ?? rec.artist} al={rec.title} /></button></li>)}
    </ol>
  );
}

const lineOf = (n: { three_line: { line1: string; line2?: string; line3?: string } }) => ({ t: n.three_line.line1, a: n.three_line.line2 ?? "", al: n.three_line.line3 ?? "" });
const none: Item[] = [];
/** Between two songs Roon can say it's loading: the record just goes on as it was. */
function useSpinning() {
  const state = use((s) => s.zone?.state), last = useRef(false);
  if (state !== "loading") last.current = state === "playing";
  return last.current;
}
/** Says that the record isn't the whole album, so that it doesn't look like a short one. */
function Rest({ line, n }: { line: ReturnType<typeof lineOf>; n: number }) {
  const [busy, setBusy] = useState(false), here = useRef(true);
  useEffect(() => ((here.current = true), () => void (here.current = false)), []);
  return (
    <p className="rest">
      <span>{busy ? "Looking for the rest of this album…" : `Only ${n === 1 ? "this song" : `${n} songs`} of the album could be found in Roon.`}</span>
      {!busy && <button className="link" onClick={() => (setBusy(true), void lookAgain(line).finally(() => here.current && setBusy(false)))}>Look again</button>}
    </p>
  );
}
function Record() {
  const box = useRef<HTMLDivElement>(null), n = useShown()!, next = useNext(), line = lineOf(n);
  const rec = useRecord(line, next && lineOf(next)), [cut, setCut] = useState<Rec>(), few = !!rec && cut === rec;
  const spinning = useSpinning(), less = few ? rec?.less : undefined, shown = less ?? rec, single = shown?.kind === "single";
  // The queue's own panel shows it already, so the album's songs take its place here.
  const queue = useColumns().queue;
  const what = less?.of === "mine" ? "these" : shown?.kind === "songs" ? (shown.tracks.length > 1 ? "songs" : "song") : single ? "single" : "album";
  return (
    <div className="recordbox" ref={box}>
      <Melting k={`${idOf(n)} ${shown?.title} ${what} ${!!rec?.more?.length}`} box={() => box.current} stay=".side > *" />
      <div className="deck">
        <div className={`disc ${spinning ? "out" : ""} ${single ? "seven" : ""}`}><Disc have={less ? undefined : rec?.have} tracks={shown?.tracks ?? none} on={shown ? placeOf(shown.tracks, line.t) : 0} title={line.t} len={n.length} k={n.image_key} spinning={spinning} small={single} album={line.al} artist={shown?.artist || line.a} /></div>
        <Cover k={n.image_key} size={600} className="sleeve" now><Enlarge /></Cover>
      </div>
      <div className={`side ${queue ? "steady" : ""}`}>
        <Fitted title={n.three_line.line1} most={Math.max(28, Math.min(46, innerWidth * 0.03))} share={0.5} />
        <Credits melts t={n.three_line.line1} artist={n.three_line.line2} album={n.three_line.line3} />
        {/* Its place is kept, so the queue doesn't move down once the record is known. */}
        <p className={`acts wrap whole ${shown ? "seen" : ""}`} data-melt={shown && `acts ${shown.title} ${what}`}>
          {shown && <>
            <button className="btn small" title={shown.tracks.length > 1 ? `All ${shown.tracks.length} songs of ${shown.title}` : shown.title} onClick={() => play(shown.whole, "next")}><span>Add {what} next</span></button>
            <button className="btn small" title={shown.tracks.length > 1 ? `All ${shown.tracks.length} songs of ${shown.title}` : shown.title} onClick={() => play(shown.whole, "queue")}><span>Add {what} to end of queue</span></button>
            {rec?.less && <button className="btn small" title={few ? `All of ${rec.title} on the record` : rec.less.of === "mine" ? "Only the songs in your library on the record" : "Only the single on the record"} onClick={() => setCut(few ? undefined : rec)}><span>{few ? "Full album" : rec.less.of === "mine" ? "Only my songs" : "Only the single"}</span></button>}
          </>}
        </p>
        {rec?.short && <Rest key={rec.title} line={line} n={rec.tracks.length} />}
        {!!rec?.more?.length && <><h3 data-melt={`by ${rec.artist}`}>More by {rec.artist || line.a}</h3><div className="moreby" data-melt={`more ${rec.title}`}>{rec.more.map((i) => <Row key={i.i} item={i} at={i.at!} cover />)}</div></>}
        {!queue ? <div className="listed" key="queue"><h3>In the queue</h3><QueueList limit={60} /></div>
          : shown && shown.tracks.length > 1 && <div className="listed" key="songs"><h3>On this record</h3><Songs rec={shown} t={line.t} /></div>}
      </div>
    </div>
  );
}
