// Settings, Usage: what hum takes now, as big numbers, and one graph of the chosen one over time. Each
// bar has the colour of what hum was doing, and the list below says which is which, in words.
// The numbers are gathered in `past.rs` whether or not this is open; drawing only happens here.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { call } from "./api";
import { asleep } from "./awake";
import { Segments } from "./bits";
import { DOING, type Doing } from "./doing";
import { PC, mac } from "./platform";
import { above, bars, done, goingOn, lasting, times, topped, whileDoing, type Bar, type Done, type Look, type Past } from "./past";
import type { Usage } from "./types";

type Span = "ten" | "hour" | "day";
const SPANS: [Span, string][] = [["ten", "10 minutes"], ["hour", "Hour"], ["day", "Day"]];
/** How long a bar is, in seconds, how many there are, and both in words. */
const BARS: Record<Span, { every: number; n: number; each: string; all: string }> = {
  ten: { every: 30, n: 20, each: "half a minute", all: "the last 10 minutes" },
  hour: { every: 60, n: 60, each: "a minute", all: "the last hour" },
  day: { every: 1800, n: 48, each: "half an hour, by the minute", all: "the last day" },
};

/** In steps of 1024, like Task Manager. */
export const memory = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20).toLocaleString()} MB`);
export const share = (n: number) => (n < 1 ? "Under 1%" : `${Math.round(n)}%`);
const inGb = (n: number) => memory(n * 2 ** 30);
/** `i` is its place in a look, `least` the lowest top the graph has, so that next to nothing looks like it. */
const KINDS = [
  { id: "memory", name: "Memory", i: 1, least: 1, text: inGb },
  { id: "cpu", name: "Processor", i: 0, least: 10, text: share },
  { id: "load", name: `Graphics ${mac ? "chip" : "card"}`, i: 2, least: 10, text: share },
  { id: "card", name: "Graphics memory", i: 3, least: 1, text: inGb },
] as const;
type Kind = (typeof KINDS)[number];
let last: { span: Span; kind: Kind["id"] } = { span: "hour", kind: "memory" };

const TALL = 240, TOP = 10;
const clock = (t: number, s = false) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(s ? { second: "2-digit" } : {}) });
const seconds = () => Date.now() / 1000;
/** In GB, the way the graph has it. */
const scaled = ([t, v]: Look): Look => [t, v.map((n, i) => (n != null && i % 2 ? n / 1024 : n))];

type Read = Past & { span: Span; at: number };
function usePast(span: Span): Read | null {
  const [past, setPast] = useState<(Past & { day: boolean; at: number }) | null>(null), shown = useRef<Read | null>(null);
  const day = span === "day";
  useEffect(() => {
    let looks: Look[] = [], timer = 0, gone = false;
    const look = async () => {
      if (!asleep()) {
        const midnight = Math.floor(new Date().setHours(0, 0, 0, 0) / 1000);
        const p = await call<Past>("usage_past", { after: looks[looks.length - 1]?.[0] ?? 0, day, midnight }).catch(() => null);
        if (gone) return;
        if (p) {
          const at = seconds(), from = at - BARS[day ? "day" : "hour"].every * BARS[day ? "day" : "hour"].n - 60;
          looks = [...looks.filter((l) => l[0] > from), ...p.looks.map(scaled)];
          setPast({ ...p, looks, day, at });
        }
      }
      timer = window.setTimeout(look, day ? 30_000 : 5000);
    };
    look();
    return () => ((gone = true), clearTimeout(timer));
  }, [day]);
  // Until the other one has been read, the one before stays.
  return useMemo(() => (past?.day === day ? (shown.current = { ...past, span }) : shown.current), [past, day, span]);
}

export function PastGraphs({ now, note }: { now: Usage | null; note: string }) {
  const [span, setSpan] = useState<Span>(last.span), [id, setId] = useState<Kind["id"]>(last.kind), past = usePast(span);
  const total = (k: Kind) => (now?.app[k.id] == null && now?.model?.[k.id] == null ? null : (now.app[k.id] ?? 0) + (now.model?.[k.id] ?? 0));
  // The processor's share needs two looks, so its tile is there before its number is.
  const there = KINDS.filter((k) => k.i < 2 || total(k) != null || past?.looks.some((l) => l[1][k.i] != null || l[1][k.i + 4] != null));
  const kind = there.find((k) => k.id === id) ?? there[0];
  const pick = (k: Kind["id"]) => setId((last.kind = k));
  const arrows = (e: KeyboardEvent<HTMLDivElement>) => {
    const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const n = (there.indexOf(kind) + by + there.length) % there.length;
    pick(there[n].id);
    (e.currentTarget.children[n] as HTMLElement).focus();
  };
  return (
    <section className="part past">
      <h3>Right now</h3>
      <div className="takes" role="radiogroup" aria-label="What the graph shows" onKeyDown={arrows}>
        {there.map((k) => {
          const n = total(k);
          return <button key={k.id} type="button" role="radio" aria-checked={k === kind} tabIndex={k === kind ? 0 : -1} className={k === kind ? "on" : ""} onClick={() => pick(k.id)}><span>{k.name}</span><b>{n == null ? "…" : k.i % 2 ? memory(n) : share(n)}</b></button>;
        })}
      </div>
      <div className="line"><h3>{kind.name} over time</h3><span className="grow" /><Segments label="How far back" value={span} options={SPANS} onChange={(v) => setSpan((last.span = v))} /></div>
      {past ? <Graph past={past} kind={kind} /> : <p className="note reading">Reading…</p>}
      <p className="note">{past && `Each bar is the most in ${BARS[past.span].each}. `}{note} hum keeps one day of this, on this {PC} only.</p>
    </section>
  );
}

/** "Highest today: 9.4 GB, at 11:31 am while rating albums". For the graphics only what the graph shows is known. */
function Highest({ past, kind, l, today }: { past: Read; kind: Kind; l: Bar[]; today: [number, number] | null }) {
  const most = l.reduce<Bar | null>((a, b) => (b.all != null && b.all > (a?.all ?? -1) ? b : a), null);
  if (!today && !most) return <p className="highest">hum has only just started measuring. Give it a few seconds.</p>;
  return today
    ? <p className="highest">Highest today: <b>{kind.text(today[1])}</b>, at {clock(today[0])}{whileDoing(goingOn(past.did, today[0] - 5, today[0]))}</p>
    : <p className="highest">Highest in {BARS[past.span].all}: <b>{kind.text(most!.all!)}</b>, at {clock(most!.from)}{most!.what && whileDoing([most!.what])}</p>;
}

function Graph({ past, kind }: { past: Read; kind: Kind }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [at, setAt] = useState<number | null>(null), [seen, setSeen] = useState(0), [lit, setLit] = useState<Doing | null>(null);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const { every, n } = BARS[past.span];
  // Bars start on the minute or half hour by the clock on the wall, so they stand still while time goes on.
  const away = -new Date(past.at * 1000).getTimezoneOffset() * 60, to = Math.ceil((past.at + away) / every) * every - away, from = to - every * n;
  const most = useMemo<[number, number] | null>(() => { const t = kind.i < 2 ? past.top[kind.i] : null; return t && [t[0], kind.i % 2 ? t[1] / 1024 : t[1]]; }, [past, kind]);
  const l = useMemo(() => topped(bars(past.looks, past.did, kind.i, from, every, n), past.did, most), [past, kind, from, every, n, most]);
  const list = useMemo(() => done(past.did, past.looks, kind.i, l, from, past.at), [past, kind, l, from]);
  const top = above(Math.max(0, ...l.map((b) => b.all ?? 0)), kind.least), x = (t: number) => ((t - from) / (to - from)) * w, tall = (v: number) => (v / top) * (TALL - TOP);
  const wide = w / n, space = Math.min(4, wide * 0.25), marks = w ? times(from, to, w) : [];
  const idle = l.flatMap((b) => (b.all != null && !b.what ? [b.all] : []));

  const move = (i: number) => (setAt(i), setSeen(i));
  const point = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect(), i = Math.floor(((e.clientX - r.left) / r.width) * n);
    if (i >= 0 && i < n) move(i);
    else setAt(null);
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    move(Math.min(n - 1, Math.max(0, (at ?? n) + by)));
  };
  // What was last pointed at stays in the box while it fades away.
  const on = at != null, i = Math.min(at ?? seen, n - 1), bar = l[i], mid = (i + 0.5) * wide, during = goingOn(past.did, bar.from, Math.min(bar.to, past.at) - 1);
  const faded = (b: Bar, k: number) => (lit ? !goingOn(past.did, b.from, b.to - 1).includes(lit) : on && k !== i);
  return (
    <>
      <Highest past={past} kind={kind} l={l} today={most} />
      <div className="graph" tabIndex={0} role="group" aria-label={`${kind.name} over time. The arrow keys move through it`} onKeyDown={key} onBlur={() => setAt(null)}>
        <div className="scale" aria-hidden="true">{[top, top / 2, 0].map((v) => <small key={v} style={{ bottom: tall(v) }}>{v ? kind.text(v).replace(".0 ", " ") : "0"}</small>)}</div>
        <div className="plot" ref={box} onPointerMove={point} onPointerLeave={() => setAt(null)}>
          <svg height={TALL} aria-hidden="true">
            <path d={[top, top / 2, 0].map((v) => `M0 ${TALL - tall(v) - 0.5}H${w}`).join("")} />
            {l.map((b, k) => {
              if (b.all == null) return null;
              const h = Math.max(4, tall(b.all));
              return <rect key={b.from} className={faded(b, k) ? "faded" : ""} x={k * wide + space / 2} y={TALL - h} width={Math.max(1, wide - space)} height={h} rx={Math.min(3, wide / 4)} style={{ fill: b.what ? DOING[b.what].colour : undefined }} />;
            })}
          </svg>
          <div className={`solid ${on ? "on" : ""}`} aria-live="polite" style={mid > w / 2 ? { right: w - mid + wide / 2 + 10 } : { left: mid + wide / 2 + 10 }}>
            <small>{clock(bar.from, past.span === "ten")} to {i === n - 1 ? "now" : clock(bar.to, past.span === "ten")}</small>
            {bar.all == null ? <span>hum wasn't measuring</span> : <b>{kind.text(bar.all)}</b>}
            {bar.app != null && bar.model != null && <span>{kind.text(bar.app)} the app, {kind.text(bar.model)} the model</span>}
            <ul>{during.map((k) => <li key={k}><i style={{ background: DOING[k].colour }} />{DOING[k].name}</li>)}</ul>
          </div>
          <div className="times" aria-hidden="true">{marks.map((m) => <small key={m} style={{ left: x(m), transform: `translateX(${x(m) < 32 ? 0 : -50}%)` }}>{clock(m)}</small>)}<small style={{ right: 0 }}>now</small></div>
        </div>
      </div>
      <table className="did">
        <thead><tr><th>What hum was doing</th><th>How long</th><th>When</th><th>Highest</th></tr></thead>
        <tbody>
          {list.map((d) => (
            <tr key={d.what} onPointerEnter={() => setLit(d.what)} onPointerLeave={() => setLit(null)}>
              <th scope="row"><i style={{ background: DOING[d.what].colour }} />{DOING[d.what].name}</th><td>{lasting(d.long)}</td><td>{when(d, from)}</td><td>{d.most == null ? "" : kind.text(d.most)}</td>
            </tr>
          ))}
          {idle.length > 0 && <tr><th scope="row"><i />{"Nothing in the background"}</th><td /><td /><td>{kind.text(Math.max(...idle))}</td></tr>}
        </tbody>
      </table>
    </>
  );
}
function when({ times, from, to }: Done, start: number) {
  if (times > 1) return `${times} times, ${to == null ? "and now" : `last at ${clock(from)}`}`;
  if (to == null) return `Since ${clock(from)}`;
  if (from < start) return `Until ${clock(to)}`;
  return clock(from) === clock(to) ? `At ${clock(from)}` : `${clock(from)} to ${clock(to)}`;
}
