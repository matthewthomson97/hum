// Now playing, full screen: as a record, as a giant title that fills up, or simply the cover.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Cover, IconButton, Segments, useSize } from "./bits";
import { giant, time, untilNext } from "./logic";
import { Badge, QueueList } from "./Player";
import { save, seek, set, transport, use, useSetting } from "./store";
import { Credits } from "./things";
import type { QueueItem } from "./types";

export type Look = "record" | "title" | "cover";
export const LOOKS: [Look, string][] = [["record", "Record"], ["title", "Giant title"], ["cover", "Cover"]];

/** Where the song is right now, between the once-a-second updates from Roon. */
function useAt() {
  const z = use((s) => s.zone), at = z?.now_playing?.seek_position ?? 0, on = z?.state === "playing";
  const from = useRef({ at, t: 0 });
  const [now, setNow] = useState(at);
  useEffect(() => {
    from.current = { at, t: performance.now() };
    setNow(at);
    if (!on) return;
    const t = setInterval(() => setNow(from.current.at + Math.min(1.5, (performance.now() - from.current.t) / 1000)), 250);
    return () => clearInterval(t);
  }, [at, on]);
  return now;
}

export function Now() {
  const z = use((s) => s.zone), n = z?.now_playing;
  const look = useSetting<Look>("look", "record");
  if (!n)
    return <main className="panel now"><Bar look={look} /><div className="empty"><p>Nothing is playing in {z?.display_name ?? "any room"}.</p><button className="btn" onClick={() => set({ now: false })}>Pick something</button></div></main>;
  return (
    <main className={`panel now look-${look}`} aria-label="Now playing">
      <Bar look={look} />
      {look === "record" ? <Record /> : look === "title" ? <Giant /> : <Big />}
    </main>
  );
}

function Bar({ look }: { look: Look }) {
  return (
    <header className="nowbar">
      <IconButton icon="collapse" label="Back to the library" onClick={() => set({ now: false })} />
      <span className="grow" />
      <Segments label="Look" value={look} options={LOOKS} onChange={(v) => save("look", v)} />
    </header>
  );
}

function Next() {
  const next = use((s) => s.queue[1]), z = use((s) => s.zone), left = untilNext(z);
  if (!next) return null;
  return <p className="nextup"><small>Next{left != null ? `, in ${time(left)}` : ""}</small><b>{next.two_line.line1}</b><span>{next.two_line.line2}</span></p>;
}

function Giant() {
  const n = use((s) => s.zone?.now_playing)!, at = useAt(), box = useRef<HTMLDivElement>(null), { w, h } = useSize(box);
  const title = n.three_line.line1;
  const pct = n.length ? Math.min(100, (at / n.length) * 100) : 100;
  return (
    <div className="giant">
      <div className="titlebox" ref={box}>
        <h1 style={{ fontSize: Math.max(28, giant(title, w, h)), "--at": `${pct}%` } as CSSProperties}>{title}</h1>
      </div>
      <div className="line"><Cover k={n.image_key} size={190} /><div><Credits artist={n.three_line.line2} album={n.three_line.line3} /><Badge /></div><Next /></div>
    </div>
  );
}

function Big() {
  const n = use((s) => s.zone?.now_playing)!;
  return (
    <div className="bigcover">
      <Cover k={n.image_key} size={700} />
      <div><h1>{n.three_line.line1}</h1><Credits artist={n.three_line.line2} album={n.three_line.line3} /><Badge /><Next /></div>
    </div>
  );
}

function Record() {
  const z = use((s) => s.zone)!, n = z.now_playing!, queue = use((s) => s.queue);
  const spinning = z.state === "playing";
  return (
    <div className="recordbox">
      <div className="deck">
        <div className={`disc ${spinning ? "out" : ""}`}><Disc queue={queue} at={useAt()} len={n.length} k={n.image_key} zone={z.zone_id} spinning={spinning} /></div>
        <Cover k={n.image_key} size={600} className="sleeve" />
      </div>
      <div className="side">
        <h1>{n.three_line.line1}</h1>
        <Credits artist={n.three_line.line2} album={n.three_line.line3} />
        <Badge />
        <h3>On this record</h3>
        <QueueList limit={60} />
      </div>
    </div>
  );
}

const OUTER = 288, INNER = 118, MOST = 14;
/** Every song in the queue is a band on the record, as wide as it is long; the first is playing. */
function Disc({ queue, at, len, k, zone, spinning }: { queue: QueueItem[]; at: number; len?: number; k?: string; zone: string; spinning: boolean }) {
  const songs = queue.slice(0, MOST), lens = songs.map((s) => Math.max(40, s.length || 200)), all = lens.reduce((a, b) => a + b, 0) || 1;
  let r = OUTER;
  const bands = songs.map((s, i) => {
    const w = (lens[i] / all) * (OUTER - INNER), band = { s, from: r, w };
    r -= w;
    return band;
  });
  const done = len ? Math.min(1, at / len) : 0;
  return (
    <svg viewBox="0 0 600 600" role="group" aria-label="The queue as a record">
      <circle cx="300" cy="300" r="298" fill="#0b0c0f" />
      <circle cx="300" cy="300" r="297" fill="none" stroke="rgba(255,255,255,.14)" />
      {bands.map(({ s, from, w }, i) => (
        <g key={s.queue_item_id} className="band"
          onClick={(e) => {
            if (i) return transport("play_from_here", { zone_or_output_id: zone, queue_item_id: s.queue_item_id });
            // On the song that's playing, how far in from the edge is how far into the song.
            const b = e.currentTarget.ownerSVGElement!.getBoundingClientRect(), d = Math.hypot(e.clientX - b.left - b.width / 2, e.clientY - b.top - b.height / 2) * (600 / b.width);
            if (len) seek(Math.max(0, Math.min(1, (from - d) / w)) * len);
          }}>
          <title>{i ? `Play from ${s.two_line.line1}` : s.two_line.line1}</title>
          <circle cx="300" cy="300" r={from - w / 2} fill="none" stroke={i % 2 ? "#16181e" : "#23262f"} strokeWidth={Math.max(1, w - 2.5)} />
          {Array.from({ length: Math.max(0, Math.floor(w / 5) - 1) }, (_, j) => <circle key={j} cx="300" cy="300" r={from - 5 * (j + 1)} fill="none" stroke="rgba(255,255,255,.045)" />)}
          {i === 0 && done > 0 && <circle cx="300" cy="300" r={from - (w * done) / 2} fill="none" stroke="var(--glow)" strokeOpacity=".82" strokeWidth={Math.max(1.5, w * done)} />}
        </g>
      ))}
      <g className={spinning ? "spin" : "spin still"}>
        <clipPath id="label"><circle cx="300" cy="300" r="104" /></clipPath>
        <circle cx="300" cy="300" r="108" fill="#0b0c0f" />
        <foreignObject x="196" y="196" width="208" height="208" clipPath="url(#label)"><Cover k={k} size={200} /></foreignObject>
      </g>
      <path d="M300 12A288 288 0 0 1 480 75L300 300zM300 588A288 288 0 0 1 120 525L300 300z" fill="rgba(255,255,255,.035)" pointerEvents="none" />
      <circle cx="300" cy="300" r="7" fill="#0b0c0f" />
    </svg>
  );
}
