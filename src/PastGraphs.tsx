// Settings, Usage: what hum took over time, with what it was doing behind the lines and below them.
// The numbers are gathered in `past.rs` whether or not this is open; drawing only happens here.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { call } from "./api";
import { asleep } from "./awake";
import { Segments } from "./bits";
import { DOING, KINDS } from "./doing";
import { PC, mac } from "./platform";
import { above, evened, goingOn, nearest, path, tints, whileDoing, type Look, type Past, type Stretch } from "./past";

type Span = "ten" | "hour" | "day";
const SPANS: [Span, string][] = [["ten", "10 minutes"], ["hour", "Hour"], ["day", "Day"]];
const LONG: Record<Span, number> = { ten: 600, hour: 3600, day: 86400 };
let last: Span = "hour";

const TALL = 84;
const GRAPHS = [
  { name: "Processor", i: 0, least: 2, text: (n: number) => (n < 1 ? `${n.toFixed(1)}%` : `${Math.round(n)}%`) },
  { name: "Memory", i: 1, least: 0.5, text: (n: number) => (n < 1 ? `${Math.round(n * 1024)} MB` : `${n.toFixed(1)} GB`) },
  { name: `Graphics ${mac ? "chip" : "card"}`, i: 2, least: 2, text: (n: number) => (n < 1 ? `${n.toFixed(1)}%` : `${Math.round(n)}%`) },
  { name: "Graphics memory", i: 3, least: 0.5, text: (n: number) => (n < 1 ? `${Math.round(n * 1024)} MB` : `${n.toFixed(1)} GB`) },
];
const clock = (t: number, s = false) => new Date(t * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(s ? { second: "2-digit" } : {}) });
const seconds = () => Date.now() / 1000;
/** In GB, the way the graph has it. */
const scaled = ([t, v]: Look): Look => [t, v.map((n, i) => (n != null && i % 2 ? n / 1024 : n))];

function usePast(span: Span) {
  const [past, setPast] = useState<(Past & { day: boolean; at: number }) | null>(null);
  const day = span === "day";
  useEffect(() => {
    let looks: Look[] = [], timer = 0, gone = false;
    const look = async () => {
      if (!asleep()) {
        const midnight = Math.floor(new Date().setHours(0, 0, 0, 0) / 1000);
        const p = await call<Past>("usage_past", { after: looks[looks.length - 1]?.[0] ?? 0, day, midnight }).catch(() => null);
        if (gone) return;
        if (p) {
          const at = seconds(), from = at - (day ? LONG.day : LONG.hour) - 60;
          looks = [...looks.filter((l) => l[0] > from), ...p.looks.map(scaled)];
          setPast({ ...p, looks, day, at });
        }
      }
      timer = window.setTimeout(look, day ? 30_000 : 5000);
    };
    look();
    return () => ((gone = true), clearTimeout(timer));
  }, [day]);
  return past?.day === day ? past : null;
}

export function PastGraphs() {
  const [span, setSpan] = useState<Span>(last), past = usePast(span);
  return (
    <section className="part past">
      <div className="line"><h3>Over time</h3><span className="grow" /><Segments label="How far back" value={span} options={SPANS} onChange={(v) => setSpan((last = v))} /></div>
      {past ? <><Highest past={past} /><Graphs past={past} span={span} /><p className="note">hum looks every 5 seconds, or every 30 while it's out of sight, and keeps one day, on this {PC} only. Each look takes {costText(past.cost)}.</p></> : <p className="note">Reading…</p>}
    </section>
  );
}

function Highest({ past: { top: [cpu, memory], did } }: { past: Past }) {
  if (!cpu) return <p className="note">hum has only just started measuring. Give it a few seconds.</p>;
  return (
    <p className="highest">
      <span><small>Highest today</small> <b>{GRAPHS[0].text(cpu[1])}</b> of the processor{whileDoing(goingOn(did, cpu[0] - 5, cpu[0]))}, at {clock(cpu[0])}</span>
      {memory && <span><small>Most memory</small> <b>{GRAPHS[1].text(memory[1] / 1024)}</b>{whileDoing(goingOn(did, memory[0] - 5, memory[0]))}, at {clock(memory[0])}</span>}
    </p>
  );
}

function Graphs({ past, span }: { past: Past & { at: number }; span: Span }) {
  const box = useRef<HTMLDivElement>(null), [w, setW] = useState(0), [at, setAt] = useState<number | null>(null), [seen, setSeen] = useState(0), [low, setLow] = useState(0);
  useEffect(() => {
    const o = new ResizeObserver(([e]) => setW(e.contentRect.width));
    o.observe(box.current!);
    return () => o.disconnect();
  }, []);
  const to = past.at, from = to - LONG[span], gap = span === "day" ? 150 : 75, x = (t: number) => ((t - from) / (to - from)) * w;
  const looks = useMemo(() => past.looks.filter((l) => l[0] >= from), [past, from]), line = useMemo(() => (span === "day" ? evened(looks, 180) : looks), [looks, span]), broken = span === "day" ? 400 : gap;
  const behind = useMemo(() => tints(past.did, from, to), [past, from, to]);
  const shown = GRAPHS.filter((g) => looks.some((l) => l[1][g.i] != null || l[1][g.i + 4] != null)), model = looks.some((l) => l[1].slice(4).some((v) => v != null));
  const kinds = KINDS.filter((k) => past.did.some((s) => s.what === k && s.from < to && (s.to ?? to) > from));
  const marks = [0, 1, 2, 3, 4].slice(w < 380 ? 2 : 0).filter((i) => w >= 380 || i % 2 === 0).map((i) => from + ((to - from) * i) / 4);

  const move = (t: number) => (setAt(t), setSeen(t));
  const point = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect(), t = from + ((e.clientX - r.left) / r.width) * (to - from);
    // Beside the pointer, so it's in view wherever the page is scrolled to.
    if (t >= from && t <= to) move(t), setLow(Math.max(0, Math.min(e.clientY - r.top - 70, r.height - 190)));
    else setAt(null);
  };
  const key = (e: KeyboardEvent) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    const near = at == null ? to : at;
    move(Math.min(to, Math.max(from, near + (by * (to - from)) / 60)));
  };
  // What was last pointed at stays in the box while it fades away.
  const t = at ?? seen, look = nearest(looks, t, gap), when = look?.[0] ?? t, on = at != null;
  return (
    <div className="graphs" tabIndex={0} role="group" aria-label="What hum took over time. The arrow keys move through it" onPointerMove={point} onPointerLeave={() => setAt(null)} onKeyDown={key} onBlur={() => setAt(null)}>
      <div className="keys"><span><i /> The app</span>{model && <span><i className="dash" /> The model for mood playlists</span>}</div>
      {shown.map((g) => {
        const most = Math.max(0, ...looks.flatMap((l) => [l[1][g.i] ?? 0, l[1][g.i + 4] ?? 0])), top = above(most, g.least), y = (v: number) => TALL - 2 - (Math.min(v, top) / top) * (TALL - 6);
        return (
          <div className="lane" key={g.name}>
            <b>{g.name}</b>
            <svg height={TALL} aria-hidden="true">
              {behind.map((s) => <rect key={`${s.what}${s.from}`} x={x(s.from)} width={Math.max(1, x(s.to) - x(s.from))} height={TALL} style={{ fill: DOING[s.what].colour }} />)}
              <path className="edge" d={`M0 ${y(top)}H${w}M0 ${y(top / 2)}H${w}M0 ${y(0)}H${w}`} />
              <path className="model" d={path(line, g.i + 4, x, y, broken)} />
              <path className="app" d={path(line, g.i, x, y, broken)} />
              {look && [g.i, g.i + 4].map((i) => look[1][i] != null && <circle key={i} className={on ? "on" : ""} cx={x(when)} cy={y(look[1][i]!)} r="4" />)}
              <text x="4" y={y(top) + 13}>{g.text(top).replace(".0", "")}</text>
            </svg>
          </div>
        );
      })}
      <div className="lane times"><b /><div>{marks.map((m, i) => <small key={i} style={{ left: x(m), transform: `translateX(${m === from ? 0 : m === to ? -100 : -50}%)` }}>{m === to ? "now" : clock(m)}</small>)}</div></div>
      {kinds.map((k) => (
        <div className="lane did" key={k}>
          <b><i style={{ background: DOING[k].colour }} />{DOING[k].name}</b>
          <svg height="16" aria-hidden="true">{past.did.filter((s: Stretch) => s.what === k && s.from < to && (s.to ?? to) > from).map((s) => {
            const a = Math.max(0, x(s.from)), b = Math.min(w, x(s.to ?? to));
            return <rect key={s.from} x={a} y="3" width={Math.max(3, b - a)} height="10" rx="3" style={{ fill: DOING[k].colour }} />;
          })}</svg>
        </div>
      ))}
      <div className="over" ref={box}>
        <i className={on ? "on" : ""} style={{ left: x(when) }} />
        <div className={`solid ${on ? "on" : ""}`} aria-live="polite" style={{ top: low, ...(x(when) > w / 2 ? { right: w - x(when) + 12 } : { left: x(when) + 12 }) }}>
          <b>{clock(when, span === "ten")}</b>
          {look ? shown.map((g) => { const a = look[1][g.i], m = look[1][g.i + 4]; return (a != null || m != null) && <span key={g.name}>{g.name}<em>{a == null ? "" : g.text(a)}{m != null && <small>{a != null && " + "}{g.text(m)} model</small>}</em></span>; }) : <span>hum wasn't measuring</span>}
          <ul>{goingOn(past.did, when - (span === "day" ? 60 : 5), when).map((k) => <li key={k}><i style={{ background: DOING[k].colour }} />{DOING[k].name}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
export const costText = (ms: number) => (ms < 1 ? "less than a millisecond" : `about ${Math.round(ms)} millisecond${Math.round(ms) === 1 ? "" : "s"}`);
