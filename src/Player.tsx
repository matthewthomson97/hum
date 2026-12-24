// The bar along the bottom, and the panels that open from it.
import { Sounds } from "./Sounds";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { Cover, IconButton, Popup, Slider } from "./bits";
import { Lined } from "./Lined";
import { Icon } from "./Icon";
import { barTitle, MEANS, notches, qualityName, queueLength, roughly, sourceText, stepText, time, volumeAfter, volumeText } from "./logic";
import { QualityMark, stepIcon } from "./Mark";
import { RoomLook, Speaker, useRooms } from "./Speaker";
import { usePlayhead } from "./usePlayhead";
import { EASE, regrow, still, titleWidth } from "./motion";
import { Clock, SongString } from "./Wave";
import { Best, Credits, lineMenu, whoOf } from "./things";
import { Ring } from "./Ring";
import { ask, control, pick, playFrom, save, say, seek, set, showNow, setting, transport, use, useSetting, useStarting } from "./store";
import { Gliding, Melting } from "./melt";
import { idOf, useShown } from "./scene";
import type { Output, SignalPath, Zone } from "./types";

const LOOPS = { disabled: "loop", loop: "loop_one", loop_one: "disabled" } as const;
const change = (z: Zone, s: object) => transport("change_settings", { zone_or_output_id: z.zone_id, ...s });

export function Buttons({ big }: { big?: boolean }) {
  const rooms = useRooms();
  const z = use((s) => s.zone);
  const starting = useStarting(), on = z?.state === "playing" || starting;
  return (
    <span className={`buttons ${big ? "big" : ""}`}>
      <IconButton icon="prev" label="Previous" disabled={!z?.is_previous_allowed && !z?.now_playing?.length} onClick={() => control("previous")} />
      <button className={`play ${starting ? "starting" : ""}`} aria-label={on ? "Pause" : "Play"} aria-busy={starting} title={starting ? `Waiting for ${rooms.room(z)}. Press to stop` : on ? "Pause" : "Play"} disabled={!z?.now_playing && !starting} onClick={() => control("playpause")}>
        <Icon key={String(on)} name={on ? "pause" : "play"} size={22} />
        <Ring on={starting} playing={z?.state === "playing"} />
      </button>
      <IconButton icon="next" label="Next" disabled={!z?.is_next_allowed} onClick={() => control("next")} />
    </span>
  );
}

export function Seek() {
  const n = use((s) => s.zone?.now_playing), len = n?.length ?? 0;
  const bar = useRef<HTMLSpanElement>(null), input = useRef<HTMLInputElement>(null), clock = useRef<HTMLTimeElement>(null);
  const held = useRef(false), wide = useRef(0);
  const show = (at: number) => {
    bar.current?.style.setProperty("--p", String(len ? Math.min(1, at / len) : 0));
    const said = n ? time(at) : "";
    if (clock.current && clock.current.textContent !== said) clock.current.textContent = said;
  };
  usePlayhead((at) => {
    if (held.current) return;
    // The part that's dragged can't be seen, so it needn't keep up with every pixel.
    if (input.current && Math.abs(Number(input.current.value) - at) >= 0.95) input.current.value = String(at);
    show(at);
  }, () => (len ? (wide.current * devicePixelRatio) / len : 0));
  useEffect(() => {
    const o = new ResizeObserver(([e]) => (wide.current = e.contentRect.width));
    o.observe(bar.current!);
    return () => o.disconnect();
  }, []);
  const done = () => {
    if (held.current && input.current) seek(Number(input.current.value));
    held.current = false;
  };
  return (
    <span className="seek">
      <time ref={clock} />
      <span className={`seekbar ${len ? "" : "off"}`} ref={bar}>
        <span className="track"><i /></span><i className="knob" />
        <input ref={input} type="range" aria-label="Position" min={0} max={len || 1} step="any" defaultValue={0} disabled={!len}
          onInput={(e) => {
            held.current = true;
            show(Number(e.currentTarget.value));
            e.currentTarget.setAttribute("aria-valuetext", time(Number(e.currentTarget.value)));
          }}
          onPointerUp={done} onKeyUp={done} onBlur={done} />
      </span>
      <time>{n && !n.length ? "Live" : time(n?.length)}</time>
    </span>
  );
}

/** Where the cover of what's playing is, short of the full view: in the bar, or down the side. */
export type CoverAt = "side" | "bar";
const resized = (f: () => void) => (addEventListener("resize", f), () => removeEventListener("resize", f));
/** A low window has no room for it beside the menu, whatever was chosen. */
const useLow = () => useSyncExternalStore(resized, () => innerHeight < 780);
export function useCoverAt(): CoverAt {
  const chosen = useSetting<CoverAt>("cover", "side"), low = useLow();
  return low ? "bar" : chosen;
}
export const putCover = (at: CoverAt) => regrow(() => void save("cover", at));

export function Footer() {
  const ref = useRef<HTMLElement>(null), top = useRef(0);
  const rooms = useRooms();
  const z = use((s) => s.zone), popup = use((s) => s.popup), queueOpen = use((s) => s.queueOpen), sleep = use((s) => s.sleep), now = use((s) => s.now);
  const s = z?.settings, one = z?.outputs[0], n = useShown(), at = useCoverAt(), low = useLow();
  // Another height moves its upper edge, so it slides there from where it was. That starts once the
  // cover's flight has been measured, which needs the place it ends up in.
  useLayoutEffect(() => {
    const was = top.current, is = (top.current = ref.current!.offsetTop);
    if (was && was !== is && !still()) queueMicrotask(() => ref.current?.animate([{ transform: `translateY(${was - is}px)` }, { transform: "none" }], { duration: 380, easing: EASE }));
  }, [now, at, !n]);
  const toggle = (p: typeof popup) => set({ popup: popup === p ? null : p });
  return (
    <footer ref={ref} className={`player ${now ? "tall" : at === "bar" ? "covered" : ""}`}>
      <SongString tall={now} />
      <Melting k={idOf(n)} box={() => ref.current} />
      <div className="nowon" onContextMenu={(e) => n && lineMenu(e, n.three_line, n.image_key)}>
        {!now && n && at === "bar" && <button className="playingnow" aria-label={low ? "Open now playing" : "Move the cover to the side"} title={low ? "Full view" : "Bigger cover"} onClick={() => (low ? showNow(true) : putCover("side"))}><Cover k={n.image_key} size={200} now /></button>}
        {!now && n && <div className="words" data-melt={idOf(n)} key={n.three_line.line1}><SongTitle title={n.three_line.line1} /><p className="byline"><Credits t={n.three_line.line1} artist={n.three_line.line2} album={n.three_line.line3} /></p><Badge /></div>}
        {(now || !n) && <Badge />}
      </div>
      <div className="middle">
        <Clock />
        <IconButton icon="shuffle" label={`Shuffle: ${s?.shuffle ? "on" : "off"}`} on={s?.shuffle} disabled={!z} onClick={() => change(z!, { shuffle: !s!.shuffle })} />
        <Buttons />
        <span className={s?.loop === "loop_one" ? "one" : ""}><IconButton icon="loop" label={`Repeat: ${s?.loop === "loop_one" ? "this song" : s?.loop === "loop" ? "on" : "off"}`} on={!!s && s.loop !== "disabled"} disabled={!z} onClick={() => change(z!, { loop: LOOPS[s!.loop] })} /></span>
        <time>{n && !n.length ? "Live" : time(n?.length)}</time>
      </div>
      <div className="where">
        <IconButton icon="radio" label={`Keep playing similar music when the queue ends (Roon Radio): ${s?.auto_radio ? "on" : "off"}`} on={s?.auto_radio} disabled={!z} onClick={() => change(z!, { auto_radio: !s!.auto_radio })} />
        <button className={`btn room ${popup === "rooms" ? "on" : ""}`} aria-expanded={popup === "rooms"} title="Rooms" onClick={() => toggle("rooms")}><Speaker look={rooms.look(z?.outputs[0])} size={26} /><span>{rooms.room(z) ?? "No room"}</span></button>
        {one?.volume && <span className="vol"><Volume o={one} z={z!} /></span>}
        <IconButton icon="moon" label={sleep ? "Sleep timer is on" : "Sleep timer"} on={!!sleep} onClick={() => toggle("sleep")} />
        <IconButton icon="queue" label="Queue" on={queueOpen} onClick={() => set({ queueOpen: !queueOpen })} />
      </div>
    </footer>
  );
}

/** The song's name as large as the bar has room for: smaller before it's cut, and on two lines before it's small. */
function SongTitle({ title }: { title: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    const h2 = ref.current!, box = h2.closest<HTMLElement>(".nowon")!;
    const fit = () => {
      h2.style.fontSize = "";
      const most = parseFloat(getComputedStyle(h2).fontSize), wide = titleWidth(title), { lines, size } = barTitle(wide, h2.parentElement!.clientWidth, most);
      h2.style.fontSize = `${size}px`;
      h2.classList.toggle("two", lines === 2);
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(box);
    void document.fonts?.ready.then(fit);
    return () => o.disconnect();
  }, [title]);
  return <h2 ref={ref} title={title}>{title}</h2>;
}

/** Where each output was last sent, because Roon answers a moment later than the next click comes. */
const sent = new Map<string, { n: number; at: number }>();
const waits = new Map<string, number>();
function louder(o: Output, by: 1 | -1, notch: boolean) {
  const v = o.volume, id = o.output_id, was = sent.get(id);
  if (!v) return;
  const n = volumeAfter(v, was && Date.now() - was.at < 1500 ? was.n : v.value ?? 0, by, notch);
  if (n == null) return void transport("change_volume", { output_id: id, how: v.type === "incremental" ? "relative" : "relative_step", value: by });
  sent.set(id, { n, at: Date.now() });
  // A fast wheel only sends where it has got to.
  if (!waits.has(id)) waits.set(id, window.setTimeout(() => (waits.delete(id), transport("change_volume", { output_id: id, how: "absolute", value: sent.get(id)!.n })), 50));
}

/** One output's volume; with `z`, every output of that room moves together. */
export function Volume({ o, z }: { o: Output; z?: Zone }) {
  const rooms = useRooms();
  const v = o.volume, many = !!z && z.outputs.length > 1, all = many ? z.outputs : [o];
  const box = useRef<HTMLSpanElement>(null), [want, setWant] = useState<number | null>(null);
  // The slider holds on to where it was dragged for a moment; an arrow or the wheel takes over.
  const [moves, setMoves] = useState(0);
  const move = (by: 1 | -1, notch = false) => {
    setMoves((n) => n + 1);
    all.forEach((x) => louder(x, by, notch));
    setWant(sent.get(o.output_id)?.n ?? null);
  };
  const latest = useRef(move);
  latest.current = move;
  useEffect(() => {
    const el = box.current, count = notches();
    // Not through React, which can't keep what's behind from scrolling along.
    const turn = (e: WheelEvent) => {
      e.preventDefault();
      const by = count(e, e.timeStamp);
      if (by) latest.current(by, true);
    };
    el?.addEventListener("wheel", turn, { passive: false });
    return () => el?.removeEventListener("wheel", turn);
  }, [!v]);
  useEffect(() => {
    if (want == null) return;
    const t = setTimeout(() => setWant(null), 1500);
    return () => clearTimeout(t);
  }, [want]);
  if (!v) return <small className="fixed">Fixed volume</small>;
  const mute = <IconButton icon={v.is_muted ? "muted" : "volume"} label={v.is_muted ? "Unmute" : "Mute"} on={v.is_muted} size={18} onClick={() => all.forEach((x) => transport("mute", { output_id: x.output_id, how: v.is_muted ? "unmute" : "mute" }))} />;
  if (v.type === "incremental" || v.value == null || many)
    return <span className="volume" ref={box}>{v.is_muted != null && mute}<span className="steps"><button aria-label="Quieter" title="Quieter" onClick={() => move(-1)}>−</button><button aria-label="Louder" title="Louder" onClick={() => move(1)}>+</button></span></span>;
  const now = want ?? v.value, go = (n: number) => {
    clearTimeout(waits.get(o.output_id));
    waits.delete(o.output_id);
    sent.set(o.output_id, { n, at: Date.now() });
    setWant(n);
    transport("change_volume", { output_id: o.output_id, how: "absolute", value: n });
  };
  return (
    <span className="volume" ref={box}>
      {mute}
      <button className="ib nudge" aria-label="Quieter" title="Quieter by 1" onClick={() => move(-1)}><Icon name="back" size={16} /></button>
      <Slider key={moves} label={`Volume of ${rooms.out(o)}`} value={now} min={v.min ?? 0} max={v.max ?? 100} step={v.step || 1} text={(n) => volumeText({ type: v.type, value: n })} onChange={go} onDone={go} />
      <button className="ib nudge" aria-label="Louder" title="Louder by 1" onClick={() => move(1)}><Icon name="ahead" size={16} /></button>
      <small className="level">{volumeText({ type: v.type, value: now })}</small>
    </span>
  );
}

// ---- Rooms ----

export function Rooms() {
  const rooms = useRooms();
  const zones = use((s) => s.zones), zone = use((s) => s.zone);
  const [picked, setPicked] = useState<string[] | null>(null), [editing, setEditing] = useState("");
  const outs = zones.flatMap((z) => z.outputs);
  const main = zone?.outputs[0], can = new Set(main?.can_group_with_output_ids ?? []);
  const apply = async () => {
    if (!zone || !picked || !main) return;
    const keep = [main.output_id, ...picked.filter((id) => id !== main.output_id)];
    const now = zone.outputs.map((o) => o.output_id), gone = now.filter((id) => !keep.includes(id)), fresh = keep.some((id) => !now.includes(id));
    // Roon takes the whole new group at once, or the outputs to let go of.
    if (gone.length) await transport("ungroup_outputs", { output_ids: gone });
    if (fresh) await transport("group_outputs", { output_ids: keep });
    setPicked(null);
  };
  return (
    <Popup title={picked ? `Play together with ${main && rooms.out(main)}` : "Rooms"} className="rooms" onClose={() => set({ popup: null })}>
      {!zones.length && <p className="note">Roon has no rooms to play in right now. Turn on a speaker, or set up this PC in Settings.</p>}
      {picked ? (
        <>
          {outs.map((o) => (
            <label key={o.output_id} className={`check ${can.has(o.output_id) ? "" : "off"}`}>
              <input type="checkbox" disabled={o === main || !can.has(o.output_id)} checked={picked.includes(o.output_id)} onChange={(e) => setPicked(e.target.checked ? [...picked, o.output_id] : picked.filter((x) => x !== o.output_id))} />
              <Speaker look={rooms.look(o)} size={26} /><span>{rooms.out(o)}</span>
              {!can.has(o.output_id) && <small>a different kind of device</small>}
            </label>
          ))}
          <p className="acts"><button className="btn main" onClick={apply}>Done</button><button className="btn" onClick={() => setPicked(null)}>Cancel</button></p>
        </>
      ) : (
        zones.map((z) => {
          const here = z.zone_id === zone?.zone_id, n = z.now_playing;
          return (
            <section key={z.zone_id} className={`zone ${here ? "here" : ""}`}>
              <button className="who" aria-pressed={here} onClick={() => pick(z)}>
                <Speaker look={rooms.look(z.outputs[0])} size={38} />
                <span><b>{rooms.room(z)}</b><small>{n && z.state !== "stopped" ? `${z.state === "playing" ? "" : "Paused: "}${n.two_line.line1}` : "Nothing playing"}</small></span>
                {here && <Icon name="check" size={18} />}
              </button>
              {z.outputs.map((o) => <div key={o.output_id} className="out">{z.outputs.length > 1 && <small>{rooms.out(o)}</small>}<Volume o={o} /></div>)}
              <div className="acts">
                {here && (main?.can_group_with_output_ids?.length ?? 0) > 1 && <button className="btn small" onClick={() => setPicked(z.outputs.map((o) => o.output_id))}>{z.outputs.length > 1 ? "Change group" : "Group"}</button>}
                {!here && zone?.now_playing && <button className="btn small" onClick={() => transport("transfer_zone", { from_zone_or_output_id: zone.zone_id, to_zone_or_output_id: z.zone_id }).then((r) => r !== undefined && pick(z))}>Move the music here</button>}
                {z.outputs.some((o) => o.source_controls?.some((c) => c.supports_standby)) && <button className="btn small" onClick={() => z.outputs.forEach((o) => o.source_controls?.filter((c) => c.supports_standby).forEach((c) => transport("standby", { output_id: o.output_id, control_key: c.control_key })))}>Standby</button>}
                {z.outputs.map((o) => <button key={o.output_id} className="btn small" aria-expanded={editing === o.output_id} onClick={() => setEditing(editing === o.output_id ? "" : o.output_id)}>{z.outputs.length > 1 ? `Edit ${rooms.out(o)}` : "Edit"}</button>)}
              </div>
              {z.outputs.map((o) => editing === o.output_id && <RoomLook key={o.output_id} o={o} done={() => setEditing("")} />)}
            </section>
          );
        })
      )}
      {!picked && zones.filter((z) => z.state === "playing").length > 1 && <button className="btn" onClick={() => transport("pause_all", {})}>Pause everywhere</button>}
    </Popup>
  );
}

// ---- Stream quality ----

function usePath(): SignalPath | undefined {
  const paths = use((s) => s.quality.paths), z = use((s) => s.zone);
  return z?.outputs.map((o) => paths[o.display_name]).find(Boolean);
}

export function Badge() {
  const on = useSetting("quality", false), path = usePath(), playing = use((s) => s.zone?.state === "playing");
  const src = path && sourceText(path);
  return (
    <button className={`badge q-${on && path ? path.quality : "off"}`} title={src ? `Stream quality: ${src}, ${qualityName(path!.quality)}` : "Stream quality"} onClick={() => set({ popup: "quality" })}>
      <QualityMark q={on && path ? path.quality : undefined} moves />{!on ? <span>Stream quality</span> : path ? <span><b>{src || qualityName(path.quality)}</b>{src && <small>{qualityName(path.quality)}</small>}</span> : <span>{playing ? "Reading quality…" : "Stream quality"}</span>}
    </button>
  );
}

export const ABOUT_QUALITY = "Format, sample rate and every step on the way to the speaker. Roon has no official way to share this, so hum reads it from the connection Roon's own apps use. It only reads, it hangs up two minutes after the music stops, and it swaps the connection for a fresh one now and then so nothing builds up on your server. A Roon update can still break it.";
export function Quality() {
  const rooms = useRooms();
  const on = useSetting("quality", false), path = usePath(), note = use((s) => s.quality.note), z = use((s) => s.zone);
  return (
    <Popup title="Stream quality" className="quality" onClose={() => set({ popup: null })}>
      {!on ? (
        <><p className="note">{ABOUT_QUALITY}</p><button className="btn main" onClick={() => save("quality", true)}>Show stream quality</button></>
      ) : path ? (
        <>
          <p className={`verdict q-${path.quality}`}><QualityMark q={path.quality} /><b>{qualityName(path.quality)}</b> to {rooms.room(z)}</p>
          {MEANS[String(path.quality)] && <p className="note">{MEANS[String(path.quality)]}</p>}
          <ol className="path">
            {path.steps.map((s, n) => {
              const { title, text } = stepText(s);
              return <li key={n} className={`q-${s.quality}`}><i>{n && n === path.steps.length - 1 && stepIcon(s.kind) === "room" ? <Speaker look={rooms.look(z?.outputs[0])} size={29} /> : <Icon name={stepIcon(s.kind)} size={25} />}</i><b>{title}</b>{text.map((t) => <small key={t}>{t}</small>)}</li>;
            })}
          </ol>
          <div className="acts">
            <button className="btn small" onClick={() => navigator.clipboard.writeText(JSON.stringify(path, null, 2)).then(() => say("Copied"), () => say("Couldn't copy that.", true))}>Copy details</button>
            <button className="btn small" onClick={() => save("quality", false)}>Turn off</button>
          </div>
        </>
      ) : (
        <><p className="note">{note ?? (z?.state === "playing" ? "Waiting for Roon to say what it's sending…" : "Play something and its path from file to speaker shows up here.")}</p><button className="btn small" onClick={() => save("quality", false)}>Turn off</button></>
      )}
    </Popup>
  );
}

// ---- Sleep timer ----

export function Sleep() {
  const rooms = useRooms();
  const z = use((s) => s.zone), sleep = use((s) => s.sleep), n = z?.now_playing;
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const start = (minutes: number | "song") => z && ask("sleep", { zone: z.zone_id, minutes }).then(() => set({ popup: null }));
  return (
    <Popup title="Sleep timer" className="sleep" onClose={() => set({ popup: null })}>
      {sleep ? (
        <><p>{sleep.until ? `Pauses in ${Math.max(1, Math.round((sleep.until - Date.now() / 1000) / 60))} min.` : "Pauses when this song ends."}</p><button className="btn main" onClick={() => start(0)}>Cancel it</button></>
      ) : (
        <>
          <p className="note">Pauses {rooms.room(z) ?? "the music"} after</p>
          <p className="acts wrap">
            {[15, 30, 45, 60, 90].map((m) => <button key={m} className="btn" disabled={!z} onClick={() => start(m)}>{m} min</button>)}
            {n?.length ? <button className="btn" onClick={() => start("song")}>When this song ends</button> : null}
          </p>
        </>
      )}
    </Popup>
  );
}

// ---- The queue ----

export function QueueList({ limit }: { limit?: number }) {
  const q = use((s) => s.line), playing = use((s) => !!s.shown), ref = useRef<HTMLOListElement>(null), some = q.slice(0, limit ?? 500);
  // What's playing is the first in the queue.
  return (
    <ol className="queue" ref={ref}>
      <Lined quiet />
      <Gliding k={some.map((i) => i.queue_item_id).join()} box={() => ref.current} />
      {some.map((i, n) => (
        <li key={i.queue_item_id} data-id={i.queue_item_id} className={n === 0 && playing ? "playing" : ""}>
          <button onClick={() => playFrom(i.queue_item_id)} title={`Play from ${i.two_line.line1}`} onContextMenu={(e) => lineMenu(e, i.three_line, i.image_key)}>
            <Cover k={i.image_key} size={36}><Sounds on={n === 0 && playing} /></Cover>
            <span><b>{i.two_line.line1}</b><small title={i.two_line.line2}>{whoOf({ t: i.three_line.line1, a: i.three_line.line2 ?? "", al: i.three_line.line3, k: i.image_key })}</small></span>
            <Best t={i.three_line.line1} a={i.three_line.line2} al={i.three_line.line3} />
            <time>{time(i.length || undefined)}</time>
          </button>
        </li>
      ))}
    </ol>
  );
}

export function Queue() {
  const q = use((s) => s.queue), z = use((s) => s.zone);
  const [wait, setWait] = useState(false);
  let body: ReactNode = <QueueList />;
  if (!q.length) body = <p className="note">Nothing's queued. Right-click anything to add it.</p>;
  return (
    <aside className="queuebox" aria-label="Queue">
      <header><h2>Queue</h2><small>{q.length ? `${q.length} song${q.length === 1 ? "" : "s"}, ${roughly(queueLength(q))}` : ""}</small><IconButton icon="close" label="Close the queue" size={16} onClick={() => set({ queueOpen: false })} /></header>
      {body}
      {q.length > 0 && z && setting("queuehint", true) && !wait && <p className="note hint">Click a song to jump to it. Roon only lets its own app reorder the queue. <button className="link" onClick={() => (setWait(true), save("queuehint", false))}>Got it</button></p>}
    </aside>
  );
}
