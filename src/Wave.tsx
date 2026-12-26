// The song as one sound wave across the window, with the dot from hum's name riding on it. While a
// song just plays, only the short piece around the dot is drawn again, once for each bit it moves.
// Everything else moves for a moment and then lies still.
import { useEffect, useLayoutEffect, useRef } from "react";
import { asleep } from "./awake";
import { time } from "./logic";
import { still } from "./motion";
import { playhead } from "./playhead";
import { drawn, mark, rides, answers, styleOf, type Style } from "./along";
import { fresh, pieces, seedFor, turning, type Shape } from "./shape";
import { seek, use, useSetting, useStarting } from "./store";
import { between, near, type Wave } from "./string";
import type { Zone } from "./types";
import { usePlayhead } from "./usePlayhead";

/** The middle of the line, from the top of the bar along the bottom. */
const MID = 46;
/** How much taller it is in the full view, and how long it takes to get there. */
const TALL = 2.5, GROWS = 500;
/** How long one song's wave takes to become the next one's. */
const TURNS = 1100;
/** How far the mouse pulls it at most, and how long it has to stay: one passing by leaves it alone. */
const PULL = 7, STAYS = 200;

/** The volume from 0 to 1, and halfway for a room that doesn't say. */
export function loudness(z?: Zone) {
  const v = z?.outputs[0]?.volume;
  if (v?.value == null || v.min == null || v.max == null || v.max <= v.min) return 0.5;
  return Math.max(0, Math.min(1, (v.value - v.min) / (v.max - v.min)));
}

/** The place the dot is being dragged to, which the clock shows too. */
let dragged: number | null = null, clock = (_: number) => {};

/** How far into the song it is. */
export function Clock() {
  const n = use((s) => s.zone?.now_playing), ref = useRef<HTMLTimeElement>(null);
  const show = (at: number) => {
    const said = n ? time(dragged ?? at) : "";
    if (ref.current && ref.current.textContent !== said) ref.current.textContent = said;
  };
  clock = show;
  usePlayhead(show);
  return <time className="gone-by" ref={ref} />;
}

export function SongString({ tall }: { tall: boolean }) {
  const z = use((s) => s.zone), n = z?.now_playing, len = n?.length ?? 0, starting = useStarting();
  const song = n ? [n.three_line.line1, n.three_line.line2, n.three_line.line3].join("\u0001") : "";
  const room = z?.zone_id ?? "", levels = use((s) => s.waves[s.zone?.outputs[0]?.display_name ?? ""]);
  const loud = loudness(z), lively = z?.state === "playing" || starting;
  const style = styleOf(useSetting("progress", "wave")), follows = useSetting("pull", true) && answers(style);
  const box = useRef<HTMLDivElement>(null), svg = useRef<SVGSVGElement>(null), input = useRef<HTMLInputElement>(null);
  const goal = useRef({ len, starting, loud, lively, tall });
  goal.current = { len, starting, loud, lively, tall };
  const m = useRef<Moving>(null);
  m.current ??= new Moving(goal, svg, input);
  const wave = m.current;

  useLayoutEffect(() => {
    const o = new ResizeObserver(([e]) => wave.resize(e.contentRect.width));
    o.observe(box.current!);
    return () => (o.disconnect(), wave.stop());
  }, []);
  wave.live = !!n && !len;
  useLayoutEffect(() => {
    const seed = song ? seedFor(room, song) : 0;
    wave.song(`${room} ${song}`, fresh(seed, levels), pieces(seed, levels));
  }, [room, song, levels]);
  useLayoutEffect(() => wave.look(style), [style]);
  useEffect(() => wave.wake(), [starting, loud, lively, tall, len]);
  useEffect(() => void (starting && wave.ripple()), [starting]);
  usePlayhead((at) => wave.play(at), () => (len ? (wave.width * devicePixelRatio) / len : 0));

  const hold = (at: number | null) => {
    wave.held = dragged = at;
    clock(playhead.at(performance.now()));
    wave.wake();
  };
  const done = () => {
    if (wave.held == null) return;
    if (len) seek(wave.held), wave.ripple();
    hold(null);
  };
  return (
    <div className={`string ${len ? "" : "off"}`} ref={box} data-style={style}>
      <svg ref={svg} aria-hidden="true"><path className="ahead" /><path className="ahead" /><path /><path /><g><path className="mark" /></g></svg>
      <input ref={input} type="range" aria-label="Position" min={0} max={len || 1} step="any" defaultValue={0} disabled={!len}
        onInput={(e) => {
          hold(Number(e.currentTarget.value));
          e.currentTarget.setAttribute("aria-valuetext", time(wave.held!));
        }}
        onPointerMove={(e) => follows && wave.pull(e.nativeEvent.offsetX, style === "wave" ? e.nativeEvent.offsetY - e.currentTarget.clientHeight / 2 : 100)} onPointerLeave={() => wave.pull()}
        onPointerUp={done} onKeyUp={done} onBlur={done} />
    </div>
  );
}

type Goal = { len: number; starting: boolean; loud: number; lively: boolean; tall: boolean };
class Moving {
  width = 0;
  /** Where the dot is being dragged to, in seconds. */
  held: number | null = null;
  private id = 0;
  private last = 0;
  private t = 0;
  private name = "";
  private shape = fresh(0);
  private tall = pieces(0);
  private style: Style = "wave";
  /** The wave it was before, while it turns into this one, and the dot's way from the last song to this one. */
  private was: { shape: Shape; since: number } | null = null;
  private trip: { from: number; since: number } | null = null;
  /** Where the dot is drawn, from 0 to 1. */
  private place = 0;
  /** Seconds into the song, as shown: it glides to a new place. */
  private at = 0;
  private stir = 0;
  private level = 0;
  private loud = 0.5;
  private born: number[] = [];
  private mouse = { x: 0, y: 0, v: 0, to: 0, at: 0, on: false };
  private staying = 0;
  private size = { from: 1, to: 1, since: -1e9 };
  /** What the long ends were drawn for. */
  private drawn = "";
  private first = true;
  constructor(private goal: { current: Goal }, private svg: { current: SVGSVGElement | null }, private input: { current: HTMLInputElement | null }) {}

  resize(width: number) {
    this.width = width;
    this.draw();
  }
  look(style: Style) {
    this.style = style;
    // One that keeps still doesn't go on with what the last one was doing.
    if (!answers(style)) this.pull(), (this.born = []), (this.stir = this.mouse.y = this.mouse.v = 0);
    this.drawn = "";
    this.draw();
  }
  /** How loud the song is may come later than the song: then only the heights change. */
  song(name: string, shape: Shape, tall: Wave["tall"]) {
    // Skipping again before it's done carries on from the wave as it is now.
    const from = this.now();
    this.shape = shape;
    this.tall = tall;
    const since = performance.now(), calm = still() || asleep() || this.first;
    this.was = calm ? null : { shape: from, since };
    // A dot that's already on its way keeps its pace.
    if (name !== this.name) this.trip = calm ? null : (this.trip ?? { from: this.place, since });
    this.name = name;
    this.drawn = "";
    this.wake();
  }
  ripple() {
    if (still() || !answers(this.style)) return;
    this.born.push(this.t);
    this.wake();
  }
  pull(x = 0, y = 0) {
    const m = this.mouse, here = arguments.length > 0 && !still();
    if (here) [m.at, m.to] = [x, Math.max(-PULL, Math.min(PULL, y * 0.25))];
    if (here && !m.on) {
      this.staying ||= window.setTimeout(() => {
        this.staying = 0;
        m.on = true;
        if (Math.abs(m.y) < 0.5) m.x = m.at;
        this.wake();
      }, STAYS);
      return;
    }
    if (!here) {
      clearTimeout(this.staying);
      this.staying = 0;
      if (!m.on) return;
      m.on = false;
    }
    this.wake();
  }
  stop() {
    clearTimeout(this.staying);
    this.staying = 0;
    cancelAnimationFrame(this.id);
    this.id = 0;
  }
  /** Something has changed: move until all of it is where it should be. */
  wake() {
    if (this.id || asleep()) return;
    this.last = performance.now();
    this.id = requestAnimationFrame(this.frame);
  }
  /** Called each time the song has moved on far enough to see it. */
  play(at: number) {
    if (this.input.current && this.held == null && Math.abs(Number(this.input.current.value) - at) >= 0.95) this.input.current.value = String(at);
    if (this.id) return;
    if (this.far(at)) return this.wake();
    this.at = at;
    this.draw();
  }
  /** Too far to be there at once. */
  private far(at: number) {
    const { len } = this.goal.current;
    return !still() && !asleep() && !!len && (Math.abs(at - this.at) / len) * this.width > 6;
  }
  live = false;
  private get grown() {
    return between(this.size.from, this.size.to, (performance.now() - this.size.since) / GROWS);
  }

  private get turned() {
    return this.was ? (performance.now() - this.was.since) / TURNS : 1;
  }
  /** The wave as it is at this moment. */
  private now() {
    return this.was ? turning(this.was.shape, this.shape, this.turned) : this.shape;
  }

  private frame = (now: number) => {
    this.id = 0;
    const g = this.goal.current, by = Math.max(0, Math.min(50, now - this.last)), calm = still() || this.first;
    this.last = now;
    this.t += by / 1000;
    const to = (v: number, goal: number, ms: number) => (calm || Math.abs(goal - v) < 0.003 ? goal : v + (goal - v) * (1 - Math.exp(-by / ms)));
    this.stir = to(this.stir, g.starting && !calm && answers(this.style) ? 1 : 0, g.starting ? 200 : 900);
    this.level = to(this.level, g.lively ? 1 : 0, 260);
    this.loud = to(this.loud, g.loud, 160);
    const tall = g.tall ? TALL : 1;
    if (tall !== this.size.to) this.size = { from: calm ? tall : this.grown, to: tall, since: performance.now() };
    this.born = this.born.filter((b) => this.t - b < 3.2);
    const m = this.mouse;
    // In small steps, so that a slow frame doesn't throw the spring off.
    for (let k = 0; k < 4; k++) {
      const d = by / 4000;
      m.v += ((m.on ? m.to : 0) - m.y) * (m.on ? 110 : 150) * d - m.v * (m.on ? 21 : 12) * d;
      m.y += m.v * d;
    }
    // It trails behind a quick mouse.
    if (m.on) m.x = Math.abs(m.at - m.x) < 0.5 ? m.at : m.x + (m.at - m.x) * (1 - Math.exp(-by / 130));
    const pulled = (m.on && m.x !== m.at) || Math.abs(m.v) > 1 || Math.abs(m.y - (m.on ? m.to : 0)) > 0.15;
    if (!pulled) [m.v, m.y] = [0, m.on ? m.to : 0];
    if (this.was && (calm || this.turned >= 1)) this.was = null;
    const gone = this.trip ? (performance.now() - this.trip.since) / TURNS : 1;
    if (calm || gone >= 1 || this.held != null) this.trip = null;
    const at = this.held ?? playhead.at(performance.now()), far = this.far(at);
    // To the next song the dot travels with the wave as it turns. Within a song it goes straight there.
    if (this.trip && g.len) this.at = between(this.trip.from, at / g.len, gone) * g.len;
    else this.at = calm || !far || this.held != null ? at : this.at + (at - this.at) * (1 - Math.exp(-by / 90));
    this.first = false;
    const moving = !!this.was || !!this.trip || far || pulled || this.stir > 0 || this.level !== (g.lively ? 1 : 0) || this.loud !== g.loud || this.born.length > 0 || performance.now() - this.size.since < GROWS;
    this.draw(moving);
    if (moving && !asleep()) this.id = requestAnimationFrame(this.frame);
  };

  private draw(moving = false) {
    const el = this.svg.current, { width } = this, { len } = this.goal.current;
    if (!el || !width) return;
    // Live radio has no end, so all of it counts as played.
    const at = len ? Math.max(0, Math.min(1, this.at / len)) * width : this.live ? width : 0;
    this.place = at / width;
    const w: Wave = { width, at, high: this.level * (4 + this.loud * 15) * this.grown, shape: this.now(), tall: this.tall, stir: this.stir, t: this.t, ripples: this.born.map((b) => this.t - b), pull: this.mouse };
    const [from, to] = near(at, width, this.style === "wave" ? 0 : 44), [rest, ahead, done, close, dot] = el.children;
    const is = `${from} ${to} ${width} ${w.high} ${this.mouse.y} ${this.mouse.x}`;
    if (moving || is !== this.drawn) {
      done.setAttribute("d", from > 0 ? drawn(this.style, w, 0, from, MID, true) : "");
      rest.setAttribute("d", to < width ? drawn(this.style, w, to, width, MID, false) : "");
      this.drawn = moving ? "" : is;
    }
    close.setAttribute("d", at > from ? drawn(this.style, w, from, at, MID, true) : "");
    ahead.setAttribute("d", to > at ? drawn(this.style, w, at, to, MID, false) : "");
    const d = mark(this.style, w), shown = dot.firstElementChild!;
    if (shown.getAttribute("d") !== d) shown.setAttribute("d", d);
    dot.setAttribute("transform", `translate(${at.toFixed(2)} ${(MID + rides(this.style, w)).toFixed(2)})`);
  }
}
