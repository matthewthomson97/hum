// Mood playlists: say what you're in the mood for, and a language model on this PC picks songs
// from the library. The model and its settings are in Settings, Mood playlists.
import { useEffect, useMemo, useState } from "react";
import { call } from "./api";
import { Dot, Field, Rows, Segments, Toggle } from "./bits";
import { Wave } from "./Mark";
import { Icon } from "./Icon";
import { ask, get, go, openSettings, play, save, say, set, use, useSetting } from "./store";
import { Row } from "./things";
import type { MoodList, MoodSong, MoodState } from "./types";

const IDEAS = ["Rainy Sunday, slow and warm", "Cooking with friends", "Late night, headphones on", "Wake me up gently", "Loud and angry", "Background for deep work", "Sunny drive, windows down"];
const LENGTHS: [string, string][] = [["12", "12"], ["24", "24"], ["48", "48"]];
export const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;

const coming = (m: MoodState) => (m.stage === "checking" ? "Checking the download…" : `Downloading, ${Math.floor((m.done / m.size) * 100)}%`);

/** What's on the page, for coming back to it, and the albums already used for it. */
let last: { text: string; list?: MoodList; seen: string[] } = { text: "", seen: [] };
/** Goes up with each request, so an answer nobody waits for any more is dropped. */
let turn = 0;

export function MoodPage() {
  const mood = use((s) => s.mood), making = use((s) => s.moodStep), n = useSetting("mood.n", "24"), on = useSetting("mood", false);
  const [text, setText] = useState(last.text), [list, setList] = useState(last.list), [kept, setKept] = useState<MoodList[]>([]);
  const show = (l?: MoodList) => setList((last.list = l));
  useEffect(() => void ask<MoodList[]>("mood_kept").then((l) => l && setKept(l)), []);
  // An answer that came while another page was open.
  useEffect(() => void (!making && setList(last.list)), [making]);
  const type = (t: string) => setText((last.text = t));

  const make = async (q: string, more = false) => {
    if (!q.trim() || get().moodStep) return;
    const me = ++turn, not = more ? last.seen : [];
    type(q);
    set({ moodStep: "Starting the model" });
    try {
      const l = await call<MoodList>("mood_make", { q: q.trim(), n: Number(n), not });
      if (me !== turn) return;
      last.seen = [...not, ...new Set(l.songs.map((s) => s.of))];
      last.list = l;
    } catch (e) {
      if (me === turn) say(String(e), true);
    }
    if (me === turn) set({ moodStep: "" });
  };
  const stop = () => (turn++, set({ moodStep: "" }));

  const store = (l: MoodList[]) => (setKept(l), ask("mood_keep", { lists: l }));
  const saved = !!list && kept.some((k) => same(k, list));
  const refs = useMemo(() => list?.songs.map((s) => s.ref) ?? [], [list]);
  const drop = (s: MoodSong) => {
    const l = { ...list!, songs: list!.songs.filter((x) => x !== s) };
    if (saved) store(kept.map((k) => (same(k, list!) ? l : k)));
    show(l.songs.length ? l : undefined);
  };

  if (!on || !mood) return <div className="empty"><p>Mood playlists are off.</p><button className="btn main" onClick={() => openSettings("mood")}>Open its settings</button></div>;
  if (mood.stage !== "ready") {
    const busy = mood.stage !== "missing";
    return (
      <div className="empty coming">
        <p>{busy ? <><b>{coming(mood)}</b>{mood.stage === "getting" && ` ${gb(mood.done)} of ${gb(mood.size)}`}</> : "The model that picks the songs isn't on this PC yet."}</p>
        {busy && <progress aria-label="Download" value={mood.stage === "getting" ? mood.done : mood.size} max={mood.size} />}
        {busy && <p className="note">You can keep using hum. This page opens up once it's done.</p>}
        {mood.error && <p className="note bad" role="alert">{mood.error}</p>}
        <button className={`btn ${busy ? "" : "main"}`} onClick={() => openSettings("mood")}>{busy ? "Open its settings" : "Get it in Settings"}</button>
      </div>
    );
  }
  const top = (
    <div className="mood">
      <h1>Mood<Dot /></h1>
      <form className="moodask" onSubmit={(e) => (e.preventDefault(), make(text))}>
        <Field id="filter" value={text} onChange={type} label="What's the mood?" autoFocus />
        <Segments label="How many songs" value={n} options={LENGTHS.map(([v, t]) => [v, `${t} songs`])} onChange={(v) => save("mood.n", v)} />
        {making ? <button type="button" className="btn" onClick={stop}>Stop</button> : <button className="btn main" disabled={!text.trim() || !mood.enough}>Make a playlist</button>}
      </form>
      <Wave on={!!making} />
      {making ? <p className="note" role="status">{making}…</p> : !mood.enough ? <p className="note">hum is getting to know your albums. You can start in a few minutes. {mood.rated.toLocaleString()} so far.</p> : mood.rated < mood.albums && <p className="note">It picks from the {mood.rated.toLocaleString()} albums hum knows so far, out of {mood.albums.toLocaleString()}.</p>}
      {!list && <p className="acts wrap">{IDEAS.map((t) => <button key={t} className="btn small" disabled={!!making || !mood.enough} onClick={() => make(t)}>{t}</button>)}</p>}
      {kept.length > 0 && (
        <p className="acts wrap finer"><span>Saved</span>{kept.map((k, i) => <button key={i} className={`btn small ${list && same(k, list) ? "on" : ""}`} aria-pressed={!!list && same(k, list)} title={`${k.q}, ${k.songs.length} songs`} onClick={() => (type(k.q), (last.seen = []), show(k))}><span>{k.q}</span></button>)}</p>
      )}
      {list && (
        <header className="moodhead">
          <h2 title={list.q}>{list.q}</h2>
          <p className="acts wrap">
            <button className="btn main" onClick={() => play(refs)}><Icon name="play" size={18} />Play</button>
            <button className="btn" onClick={() => play(refs, "queue")}>Add to end of queue</button>
            <button className="btn" disabled={!!making} title="The same mood, from other albums" onClick={() => make(list.q, true)}>Different songs</button>
            <button className="btn" onClick={() => store(saved ? kept.filter((k) => !same(k, list)) : [list, ...kept].slice(0, 100))}>{saved ? "Delete this playlist" : "Save this playlist"}</button>
            <button className="btn" onClick={() => (type(""), (last.seen = []), show())}>Start over</button>
          </p>
        </header>
      )}
    </div>
  );
  return (
    <Rows id="mood" n={list?.songs.length ?? 0} height={() => 56} top={top}>
      {(i) => {
        const s = list!.songs[i];
        return <Row item={{ i, t: s.t, s: s.s, k: s.k, h: "action_list" }} at={s.ref} cover meta={s.al} extra={[{ label: "Play from here", run: () => play(refs.slice(i)) }, { label: "Take it out", run: () => drop(s) }]} />;
      }}
    </Rows>
  );
}
const same = (a: MoodList, b: MoodList) => a.q === b.q && JSON.stringify(a.songs.map((s) => s.ref)) === JSON.stringify(b.songs.map((s) => s.ref));

/** Its page in Settings. */
export function MoodSettings() {
  const mood = use((s) => s.mood), on = useSetting("mood", false), pause = useSetting("mood.pause", false), [sure, setSure] = useState(false);
  if (!mood) return null;
  const { stage, done, size, rated, albums, rating, error } = mood, left = albums - rated;
  return (
    <>
      <section className="part">
        <Toggle on={on} label="Mood playlists" note="Type a mood and get a playlist from your own library. A language model picks the songs, on this PC. It sees the names and genres of your albums and songs, and nothing leaves the PC" onChange={(v) => save("mood", v)} />
        {on && <p className="acts"><button className="btn" onClick={() => go({ at: "mood" })}>Open Mood</button></p>}
      </section>
      {(on || stage !== "missing") && (
        <section className="part">
          <h3>The model</h3>
          <div className="line">
            <span>
              <b>{stage === "ready" ? "On this PC" : stage === "missing" ? "Not downloaded" : coming(mood)}</b>
              <small>{stage === "ready" ? `Gemma 4 12B by Google. Takes up ${gb(size)}, and memory on the graphics card only while it works` : stage === "getting" ? `${gb(done)} of ${gb(size)}. You can keep using hum.` : `Gemma 4 12B by Google, ${gb(size)}. It works best with a graphics card with 12 GB of memory or more`}</small>
            </span>
            {stage === "missing" && <button className="btn main" onClick={() => ask("mood_get")}>Download</button>}
            {stage === "getting" && <button className="btn" onClick={() => ask("mood_stop")}>Stop</button>}
            {stage === "ready" && (sure ? <><button className="btn" onClick={() => setSure(false)}>Keep it</button><button className="btn main" onClick={() => (setSure(false), ask("mood_remove"))}>Remove it</button></> : <button className="btn" onClick={() => setSure(true)}>Remove</button>)}
          </div>
          {stage === "getting" && <progress aria-label="Download" value={done} max={size} />}
          {sure && stage === "ready" && <p className="note">Frees {gb(size)}. Saved playlists stay, and so does what hum learned about your albums.</p>}
          {error && <p className="note bad" role="alert">{error} {stage === "ready" && <button className="link" onClick={() => ask("mood_try")}>Try again</button>}</p>}
        </section>
      )}
      {on && stage === "ready" && albums > 0 && (
        <section className="part">
          <h3>Your albums</h3>
          <div className="line">
            <span>
              <b>{left ? `${rated.toLocaleString()} of ${albums.toLocaleString()} albums rated` : `All ${albums.toLocaleString()} albums rated`}</b>
              <small>{left ? "The model rates how each album sounds, once. It gives way to other programs, and you can pause it while you play a game" : "New ones are rated when they come in"}</small>
            </span>
            {left > 0 && <button className="btn" onClick={() => save("mood.pause", !pause)}>{pause ? "Carry on" : "Pause"}</button>}
          </div>
          {left > 0 && <progress aria-label="Albums rated" value={rated} max={albums} />}
          {left > 0 && !rating && !pause && !error && <p className="note">Waiting to start. hum reads your genres from Roon first.</p>}
        </section>
      )}
    </>
  );
}
