// The words of the song, moving along with it: full screen, or in a small panel above the bar.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { call } from "./api";
import { Backing, useRaised } from "./Backing";
import { Cover, Dot, IconButton } from "./bits";
import { Melting } from "./melt";
import { still } from "./motion";
import { playhead } from "./playhead";
import { idOf, settled, useShown } from "./scene";
import { save, seek, set, showNow, use } from "./store";
import { resizing } from "./slide";
import { Credits } from "./things";
import { usePlayhead } from "./usePlayhead";
import { Enlarge } from "./Whole";
import { lineAt, timed, type Words } from "./words";

/** A line comes on this much early, as it takes a moment to light up. */
const EARLY = 0.2;
/** How long the words stay where they were scrolled to by hand. */
const READING = 6000;
/** How long the words take to move up to the next line. */
const GLIDE = 700;
/** Those of the last songs, so going back shows them at once. Null: Roon has none. */
const known = new Map<string, Words | null>();

type Got = { id: string; words?: Words | null; wrong?: string };
function useWords(): Got & { again: () => void } {
  const n = useShown(), id = idOf(n), playing = use((s) => idOf(s.zone?.now_playing)), zone = use((s) => s.zone?.zone_id), online = use((s) => s.status.status === "connected");
  const [got, setGot] = useState<Got>({ id: "" }), [tries, setTries] = useState(0);
  // Asked for by what's playing, which can be a moment ahead of what's shown.
  useEffect(() => {
    if (!playing || !zone || !online || known.has(playing)) return;
    let old = false;
    const t = setTimeout(async () => {
      try {
        const words = await call<Words | null>("lyrics", { zone });
        if (old) return;
        known.set(playing, words);
        if (known.size > 50) known.delete(known.keys().next().value!);
        setGot({ id: playing, words });
      } catch (e) {
        if (!old) setGot({ id: playing, wrong: String(e) });
      }
    }, 150);
    return () => (clearTimeout(t), void (old = true));
  }, [playing, zone, online, tries]);
  const again = useCallback(() => (setGot({ id: "" }), setTries((n) => n + 1)), []);
  return { ...(known.has(id) ? { id, words: known.get(id) } : got.id === id ? got : { id }), again };
}

/** Full screen, with the cover beside them. */
export function Lyrics() {
  const box = useRef<HTMLDivElement>(null), n = useShown()!, got = useSung();
  return (
    <div className="lyricsbox" ref={box}><div className="lyrics">
      <Melting k={got.k} box={() => box.current} />
      <div className="about">
        <Cover k={n.image_key} size={700} now><Enlarge /></Cover>
        <h1 data-melt={n.three_line.line1}>{n.three_line.line1}</h1>
        <Credits melts t={n.three_line.line1} artist={n.three_line.line2} album={n.three_line.line3} />
      </div>
      {got.view}
    </div></div>
  );
}

/** Small, beside whatever else is on screen. It stays open until it's closed. */
export function LyricsPanel() {
  const box = useRef<HTMLDivElement>(null), n = useShown(), got = useSung(), way = useRaised();
  return (
    <section className={`lyricspanel raised ${way === "side" ? "at-side" : `as-${way}`}`} aria-label="Lyrics">
      {way !== "side" && <Backing key={way} />}
      <header>
        <h2>Lyrics<Dot /></h2>
        <IconButton icon="expand" label="Lyrics full screen" size={16} onClick={() => (void save("look", "lyrics"), showNow(true))} />
        <IconButton icon="close" label="Close the lyrics" size={16} onClick={() => set({ lyricsOpen: false })} />
      </header>
      <div className="small" ref={box}>
        <Melting k={got.k} box={() => box.current} />
        {n ? got.view : <p className="nowords">Nothing is playing.</p>}
      </div>
    </section>
  );
}

/** The words, or why there are none. `k` changes along with what's shown. */
function useSung() {
  const { id, words, wrong, again } = useWords();
  const lines = useMemo(() => timed(words?.lrc), [words]), plain = !lines.length && words?.text?.trim();
  const kind = lines.length ? "timed" : plain ? "plain" : wrong ? "wrong" : words === undefined ? "" : "none";
  const k = `${id} ${kind}`;
  return {
    k,
    view: (
      <div className="sung" data-melt={k} key={k}>
        {kind === "timed" ? <Sung lines={lines} by={words!} />
          : kind === "plain" ? <div className="lines plain" tabIndex={0} aria-label="Lyrics"><p className="hint">Roon has these words without their timing, so they don’t move along.</p><p>{plain}</p><By {...words!} /></div>
          : kind === "none" ? <p className="nowords">Roon has no lyrics for this song.</p>
          : kind === "wrong" ? <div className="nowords"><p>{wrong}</p><button className="btn" onClick={again}>Try again</button></div>
          : <Finding />}
      </div>
    ),
  };
}

/** Only said when it takes a while. */
function Finding() {
  return <p className="nowords finding">Getting the lyrics…</p>;
}

const By = ({ author, publisher }: Words) => (author || publisher ? <p className="by">{[author && `Written by ${author}`, publisher].filter(Boolean).join(" · ")}</p> : null);

function Sung({ lines, by }: { lines: ReturnType<typeof timed>; by: Words }) {
  const ref = useRef<HTMLDivElement>(null), [on, setOn] = useState(() => lineAt(lines, playhead.at(performance.now()) + EARLY));
  const [reading, setReading] = useState(false), timer = useRef(0), next = useRef(1000);
  usePlayhead((at) => {
    if (!settled()) return;
    const n = lineAt(lines, at + EARLY);
    next.current = n + 1 < lines.length ? (lines[n + 1].at - EARLY - at) * 1000 : 1000;
    setOn(n);
  }, () => 500 / Math.max(33, next.current));

  const roll = useRef<HTMLDivElement>(null), moving = useRef<Animation>(null), latest = useRef({ on, reading });
  latest.current = { on, reading };
  /** How far the words still are from where they're going. */
  const off = () => (moving.current?.playState === "running" ? new DOMMatrixReadOnly(getComputedStyle(roll.current!).transform).m42 : 0);
  /** The list is scrolled to its new place at once, and the words glide there from where they were: that
   *  goes by parts of a pixel, and at hum's own pace instead of the browser's. */
  const place = useCallback((smooth: boolean) => {
    const el = ref.current, li = el?.querySelector<HTMLElement>(`[data-n="${Math.max(0, latest.current.on)}"]`);
    if (!el || !li) return;
    const was = el.scrollTop - off();
    // A little above the middle: what's to come matters more than what's been.
    el.scrollTop = li.offsetTop + li.offsetHeight / 2 - el.clientHeight * 0.42;
    const by = el.scrollTop - was;
    moving.current?.cancel();
    moving.current = null;
    if (!smooth || still() || Math.abs(by) < 0.5) return;
    // Where lines come fast, it's there before the next one.
    const time = Math.max(260, Math.min(GLIDE, next.current * 0.85));
    moving.current = roll.current!.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: time, easing: "cubic-bezier(.35,.05,.15,1)" });
  }, []);
  const first = useRef(true);
  useLayoutEffect(() => {
    if (!reading) place(!first.current);
    first.current = false;
  }, [on, reading]);
  // Another size of window has other line breaks. It also tells the size it starts with, which is no
  // reason to move: that would cut a glide short.
  useEffect(() => {
    const el = ref.current!, size = () => `${el.clientWidth} ${el.clientHeight}`;
    let was = size();
    const [resized, off] = resizing(() => was !== size() && ((was = size()), latest.current.reading || place(false))), o = new ResizeObserver(resized);
    o.observe(el);
    return () => (off(), o.disconnect());
  }, [place]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const read = () => {
    // Halfway to the next line, they stop where they are and follow the hand.
    if (moving.current) {
      const left = off();
      moving.current.cancel();
      moving.current = null;
      ref.current!.scrollTop -= left;
    }
    setReading(true);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setReading(false), READING);
  };
  return (
    <>
      <div className={`lines ${reading ? "reading" : ""}`} ref={ref} onWheel={read} onTouchMove={read} aria-label="Lyrics">
        <div className="roll" ref={roll}><ol>
          {lines.map((l, i) => (
            <li key={i} data-n={i} className={i < on ? "past" : i === on ? "on" : ""} aria-current={i === on || undefined}>
              {l.text ? <button title="Play from here" onClick={() => (setReading(false), seek(l.at))}>{l.text}</button> : <span className="rest" aria-label="Nothing sung"><i /><i /><i /></span>}
            </li>
          ))}
        </ol>
        <By {...by} /></div>
      </div>
      {reading && <button className="btn follow" onClick={() => setReading(false)}>Back to the song</button>}
    </>
  );
}
