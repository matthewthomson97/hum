// The week, month or year as a handful of bold pages over the whole window, made from the covers of
// what was played. It turns when someone turns it, and holds still in between.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Cover, IconButton, useSize } from "./bits";
import { Icon } from "./Icon";
import { colours, colourful } from "./logic";
import { pixels } from "./look";
import { EASE, still } from "./motion";
import { replay } from "./replay";
import { Disc, plural, swell } from "./Stats";
import { hoursText, minutesOf, moments, mostly, shares, type Span, type Sums, type Top } from "./tally";
import { toneOf, useFaces, type useNarrowed, type useTold } from "./told";

const YOURS: Record<Span, string> = { week: "Your week", month: "Your month", year: "Your year", all: "So far" };
/** A colour for each page, all different: of the cover on it if that has any, and otherwise of the
 *  next one that was played. When the covers run out of colours, those of the charts stand in. */
function useColours(pages: (string | undefined)[], covers: string[]) {
  const [got, set] = useState<Map<string, string>>(), all = useRef([...new Set([...pages.filter((k): k is string => !!k), ...covers])]).current;
  useEffect(() => {
    let stop = false;
    Promise.all(all.map((k) => pixels(k).then(({ px }) => (px && colourful(px) ? ([k, strong(colours(px)[0])] as const) : undefined), () => undefined))).then((l) => !stop && set(new Map(l.filter((x) => !!x))));
    return () => void (stop = true);
  }, []);
  return useMemo(() => {
    const used = new Set<string>(), hues: number[] = [];
    const take = (k?: string) => {
      const c = k && !used.has(k) ? got?.get(k) : undefined;
      if (!c || hues.slice(-3).some((h) => Math.abs(((h - hue(c) + 540) % 360) - 180) < 24)) return;
      used.add(k!), hues.push(hue(c));
      return c;
    };
    return pages.map((k, i) => {
      let c = take(k);
      for (const x of all) c ??= take(x);
      return c ?? `var(--c${((i * 3) % 8) + 1})`;
    });
  }, [got]);
}
/** Yellows turn to mud when they're dark enough for white words, so they go to orange. */
const strong = ([r, g, b]: number[]) => (r > b * 1.5 && g > b * 1.5 && g > r * 0.6 && g < r * 1.2 ? [r, g * 0.55, b * 0.6] : [r, g, b]).map(Math.round).join(" ");
function hue(c: string) {
  const [r, g, b] = c.split(" ").map(Number), x = Math.max(r, g, b), d = x - Math.min(r, g, b) || 1;
  return ((x === r ? (g - b) / d : x === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360;
}

/** The line along the foot of each page, a plain sine like hum's own. */
const Edge = () => <svg className="edge" viewBox="0 0 1200 120" preserveAspectRatio="none" aria-hidden="true"><path d={`M0 60q50 -70 100 0${"t100 0".repeat(11)}V120H0Z`} /></svg>;

type Sheet = { id: string; k?: string; body: ReactNode };
export function Recap({ span, told: { tones, called }, now: { l, before, a, now }, s, onClose }: { span: Span; told: ReturnType<typeof useTold>; now: ReturnType<typeof useNarrowed>; s: Sums; onClose: () => void }) {
  const [at, setAt] = useState(0), box = useRef<HTMLDivElement>(null), page = useRef<HTMLDivElement>(null), faces = useFaces(), day = (d: Date) => d.toLocaleDateString(undefined, { day: "numeric", month: "long" });
  const pic = (t: Top) => faces.get(t.key) ?? t.k, covers = useMemo(() => [...new Set(s.albums.map((x) => x.k).filter((k): k is string => !!k))].slice(0, 12), [s]);
  const genres = useMemo(() => shares(l, tones), [l, tones]), told = useMemo(() => moments(l, before, now), [l, before, now]);
  const [artist, ...others] = s.artists, [album, ...albums] = s.albums, [tune] = s.tunes, part = mostly(s.hours), top = s.hours.indexOf(Math.max(...s.hours)), first = genres.list[0];
  const line = (t: Top, i: number, round = false) => <li key={t.key} style={{ "--i": i } as CSSProperties}><strong>{i}</strong><Cover k={round ? pic(t) : t.k} or={t.k ? [t.k, ...t.or] : t.or} size={90} className={round ? "round" : ""} /><span><b>{t.t}</b>{t.s && <small>{t.s}</small>}</span><em>{plural(t.n, "play")}</em></li>;
  const sheets: Sheet[] = [
    { id: "start", k: covers[0], body: <><div className="say"><p>{day(new Date(a * 1000))} to {day(now)}</p><h2>{YOURS[span]}<i className="dot" /></h2><p className="big">{s.seconds > 60 && `${plural(minutesOf(s.seconds), "minute")} of music${s.seconds < 3600 ? "" : `, or ${hoursText(s.seconds)}`}. `}{plural(s.songs, "play")}, {plural(s.artists.length, "artist")}, {plural(s.albums.length, "album")}.</p></div><div className={`wall ${covers.length < 6 ? "few" : ""}`}>{covers.slice(0, covers.length < 6 ? 4 : covers.length < 9 ? 6 : 9).map((k, i) => <Cover key={k} k={k} size={300} className={`c${i}`} />)}</div></> },
    ...(artist ? [{ id: "artist", k: pic(artist), body: <><div className="say"><p>Your top artist</p><h2 className={artist.t.length > 16 ? "long" : ""}>{artist.t}</h2><p className="big">{plural(artist.n, "play")}{artist.sec > 60 && `, ${plural(minutesOf(artist.sec), "minute")}`}</p>{others.length > 0 && <ol className="chart-list slim">{others.slice(0, 4).map((t, i) => line(t, i + 2, true))}</ol>}</div><Cover k={pic(artist)} or={artist.k ? [artist.k, ...artist.or] : artist.or} size={900} className="huge round" /></> }] : []),
    ...(tune ? [{ id: "songs", k: tune.k, body: <div className="say wide"><h2>Your top songs</h2><ol className="chart-list">{s.tunes.slice(0, 5).map((t, i) => line(t, i + 1))}</ol><p className="acts"><button className="btn main" onClick={() => void replay(s.tunes.slice(0, 25).map((t) => t.play))}><Icon name="play" size={18} />Play {s.tunes.length > 5 ? `your top ${Math.min(25, s.tunes.length)}` : "them"}</button></p></div> }] : []),
    ...(album ? [{ id: "album", k: album.k, body: <><div className="say"><p>The album you played most</p><h2 className={album.t.length > 16 ? "long" : ""}>{album.t}</h2><p className="big">{album.s}</p>{albums.length > 0 && <ol className="chart-list slim">{albums.slice(0, 4).map((t, i) => line(t, i + 2))}</ol>}</div><Cover k={album.k} or={album.or} size={900} className="huge" /></> }] : []),
    ...(first ? [{ id: "genres", k: covers[1] ?? covers[0], body: <><div className="say"><p>What it sounded like</p><h2 className="long">{first.part > 0.5 ? "Mostly " : "A lot of "}{called(first.name)}</h2><ul className="legend">{genres.list.map((x) => <li key={x.name}><i style={{ background: toneOf(tones, x.name) }} /><b>{called(x.name)}</b><em>{x.part < 0.01 ? "under 1%" : `${Math.round(x.part * 100)}%`}</em></li>)}</ul></div><Disc list={genres.list} tones={tones} called={called} covers={covers} /></> }] : []),
    { id: "when", k: covers[2] ?? covers[0], body: <div className="say wide"><p>When you listen</p><h2>{part ? `${part.name === "Night" ? "Late nights" : `${part.name}s`}, mostly` : "Any time of day"}</h2><p className="big">Most around {top}:00</p><Tide hours={s.hours} /></div> },
    ...(told.length > 1 ? [{ id: "moments", k: told[0].k, body: <div className="say wide"><h2>Moments</h2><ul className="moments">{told.slice(0, 6).map((m) => <li key={m.id}><Cover k={m.k} size={120} /><span><b>{m.title}</b><small>{m.text}</small></span></li>)}</ul></div> }] : []),
    { id: "end", k: album?.k, body: <div className="poster"><div className="strip-of">{covers.slice(0, 6).map((k) => <Cover key={k} k={k} size={300} />)}</div><h2>{YOURS[span]}<i className="dot" /></h2><div className="sums"><div><p>Artists</p><ol>{s.artists.slice(0, 5).map((t) => <li key={t.key}>{t.t}</li>)}</ol></div><div><p>Songs</p><ol>{s.tunes.slice(0, 5).map((t) => <li key={t.key}>{t.t}</li>)}</ol></div><div><p>Listened</p><b>{plural(minutesOf(s.seconds), "minute")}</b>{s.seconds >= 3600 && <b>{hoursText(s.seconds)}</b>}{first && <><p>Mostly</p><b>{called(first.name)}</b></>}</div></div></div> },
  ];
  // It stays as it was opened: a song that starts now doesn't change the page someone is on.
  const [fixed] = useState(sheets), n = fixed.length, sheet = fixed[at], hues = useColours(fixed.map((x) => x.k), covers);
  const turn = (to: number) => {
    if (to < 0 || to === at) return;
    if (to >= n) return leave();
    setAt(to);
    if (!still()) page.current?.animate([{ opacity: 0, transform: `translateX(${to > at ? 40 : -40}px)` }, { opacity: 1, transform: "none" }], { duration: 420, easing: EASE });
  };
  const leave = () => {
    if (still() || !box.current) return onClose();
    box.current.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(4%)" }], { duration: 220, easing: EASE, fill: "forwards" }).onfinish = onClose;
  };
  const hands = useRef({ turn, leave, at });
  hands.current = { turn, leave, at };
  useEffect(() => {
    const was = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey || e.key === "Tab") return;
      const { turn, leave, at } = hands.current, f = ({ Escape: leave, ArrowRight: () => turn(at + 1), PageDown: () => turn(at + 1), ArrowLeft: () => turn(at - 1), PageUp: () => turn(at - 1) } as Record<string, (() => void) | undefined>)[e.key];
      // The rest of hum's keys would act on a page that can't be seen. Space and Enter keep pressing a button.
      if (f) e.preventDefault(), f();
      if (f || e.key.length === 1 && e.key !== " ") e.stopPropagation();
    };
    addEventListener("keydown", key, true);
    return () => (removeEventListener("keydown", key, true), was?.focus({ preventScroll: true }));
  }, []);
  return createPortal(
    <div className="recap" role="dialog" aria-modal="true" aria-label={YOURS[span]} tabIndex={-1} ref={box} style={{ "--hue": /^var/.test(hues[at]) ? hues[at] : `rgb(${hues[at]})` } as CSSProperties}>
      <Edge />
      <header data-tauri-drag-region>
        <div className="parts">{fixed.map((x, i) => <button key={x.id} className={i <= at ? "done" : ""} aria-label={`Page ${i + 1} of ${n}`} aria-current={i === at || undefined} onClick={() => turn(i)}><i /></button>)}</div>
        <IconButton icon="close" label="Close" onClick={leave} />
      </header>
      <div className={`sheet s-${sheet.id}`} ref={page} key={sheet.id} onClick={(e) => !(e.target as HTMLElement).closest("button") && turn(at + 1)}>{sheet.body}</div>
      <footer><IconButton icon="back" label="Previous" disabled={!at} onClick={() => turn(at - 1)} /><IconButton icon={at === n - 1 ? "check" : "ahead"} label={at === n - 1 ? "Done" : "Next"} onClick={() => turn(at + 1)} /></footer>
    </div>,
    document.body,
  );
}

function Tide({ hours }: { hours: number[] }) {
  const box = useRef<HTMLDivElement>(null), { w, h } = useSize(box), line = swell(hours, w, Math.max(0, h - 40));
  return <div className="tide" ref={box}>{w > 0 && <svg width={w} height={h}><g transform="translate(0 6)"><path className="water" d={`${line}V${h - 36}H0Z`} /><path className="line" d={line} /></g>{[0, 6, 12, 18].map((x) => <text key={x} x={(x / 24) * w} y={h - 8}>{x}:00</text>)}</svg>}</div>;
}
