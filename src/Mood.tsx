// Mood playlists: say what you're in the mood for, and a language model on this PC picks songs
// from the library. The model and its settings are in Settings, Mood playlists.
import { useEffect, useMemo, useState } from "react";
import { call } from "./api";
import { Cover, Dot, Field, Rows, Segments, SONGS, Toggle } from "./bits";
import { Wave } from "./Mark";
import { Icon } from "./Icon";
import { ago } from "./logic";
import { Anyway } from "./Working";
import { changes, keep, known, leftToGame, onMood, previous, refreshed, shown, swapped, who } from "./moods";
import { ask, get, go, openSettings, play, save, say, set, setting, use, useSetting } from "./store";
import { Row } from "./things";
import { usePicks } from "./select";
import { saveList } from "./Adding";
import { wishOf } from "./wishes";
import { CARD, PC, mac } from "./platform";
import type { MoodList, MoodSong, MoodState } from "./types";

const IDEAS = ["Rainy Sunday, slow and warm", "Cooking with friends", "Late night, headphones on", "Wake me up gently", "Loud and angry", "Background for deep work", "Sunny drive, windows down"];
const LENGTHS: [string, string][] = [["12", "12"], ["24", "24"], ["48", "48"]];
export const gb = (n: number) => `${(n / 1e9).toFixed(1)} GB`;

const coming = (m: MoodState) => (m.stage === "checking" ? "Checking the download…" : `Downloading, ${Math.floor((m.done / m.size) * 100)}%`);

export const ratingText = (m: MoodState) => `${m.paused ? (m.paused === "game" ? `Waiting for ${m.game || "what fills the screen"}` : "Paused") : m.rating ? "Rating your albums" : "Waiting to rate your albums"}, ${m.rated.toLocaleString()} of ${m.albums.toLocaleString()}`;
/** Stops the ratings and frees the memory, until it's pressed again. */
export function Pause() {
  const mood = use((s) => s.mood), pause = useSetting("mood.pause", false);
  if (!mood || mood.rated >= mood.albums) return null;
  return <button type="button" className="btn" title={pause ? undefined : `Frees the ${CARD} too, and stays paused until you carry on`} onClick={() => save("mood.pause", !pause)}>{pause ? "Carry on" : "Pause"}</button>;
}

/** What was typed, for coming back to it. */
let typed = "";
/** Goes up with each request, so an answer nobody waits for any more is dropped. */
let turn = 0;

function store(l: MoodList[]) {
  const was = get().moods;
  set({ moods: l });
  ask("mood_keep", changes(was, l));
}
const put = (l: MoodList) => store(keep(get().moods, l));
const seconds = () => Math.floor(Date.now() / 1000);

type Answer = Pick<MoodList, "songs" | "way" | "spare"> & { all: boolean };
const FRESH: [string, string][] = [["0", "None"], ["1", "A few"], ["2", "More"]];
/** How many of `n` songs come from outside the library: none, one in five, or two in five. */
const fresh = (n: number) => Math.round((n * Number(setting("mood.new", "0"))) / 5);
/** Asks the model, and hands over the answer unless it was called off. */
async function pick(args: { q: string; n: number; fresh: number; not?: string[]; had?: string[][]; add?: boolean }, done: (a: Answer) => void) {
  const me = ++turn;
  set({ moodStep: "Starting the model" });
  try {
    const a = await call<Answer>("mood_make", args);
    if (me === turn) {
      const away = !onMood(get());
      done(a);
      if (away) set({ moodReady: get().moodOpen });
      if (args.fresh && !a.songs.some((s) => s.new !== undefined)) say("Found no new artists that fit, so these are all from your library");
    }
  } catch (e) {
    if (me === turn) say(String(e), true);
  }
  if (me === turn) set({ moodStep: "" });
}
/** Nobody wants the answer any more, so the model stops too. */
export const stop = () => (turn++, set({ moodStep: "" }), void ask("mood_call_off"));
const now = (id: string) => get().moods.find((l) => l.id === id);

/** A longer list keeps its songs and gets more; a shorter one hides the last ones. */
function resize(l: MoodList, n: number) {
  save("mood.n", String(n));
  if (l.songs.length >= n || l.all) return put({ ...l, n });
  const more = n - l.songs.length;
  pick({ q: l.q, n: more, fresh: fresh(more), not: l.songs.map((s) => s.of), had: l.songs.map(who), add: true }, (a) => {
    const is = now(l.id);
    if (is) put({ ...is, n, songs: [...is.songs, ...a.songs], spare: [...(is.spare ?? []), ...(a.spare ?? [])], all: a.all });
  });
}
function refresh(l: MoodList) {
  pick({ q: l.q, n: l.n, fresh: fresh(l.n), not: [...l.songs, ...(l.before?.[0] ?? [])].map((s) => s.of) }, (a) => {
    const is = now(l.id);
    if (is) put({ ...refreshed(is, a.songs, a.all, seconds()), way: a.way, spare: a.spare });
  });
}

export function MoodPage() {
  const mood = use((s) => s.mood), making = use((s) => s.moodStep), size = useSetting("mood.n", "24"), on = useSetting("mood", false), news = useSetting("mood.new", "0");
  const lists = use((s) => s.moods), open = use((s) => s.moodOpen), list = lists.find((l) => l.id === open);
  const [text, setText] = useState(typed);
  useEffect(() => set({ moodReady: "" }), []);
  const type = (t: string) => setText((typed = t));
  const songs = useMemo(() => (list ? shown(list) : []), [list]);
  const refs = useMemo(() => songs.map((s) => s.ref), [songs]);
  const keyOf = (s: MoodSong) => `${s.t}\u0001${s.of}`;
  const tick = usePicks(`mood|${open}`, useMemo(() => songs.map((s) => ({ k: keyOf(s), at: s.ref })), [songs]));
  const n = list ? String(list.n) : size;
  const show = (l?: MoodList) => (type(l?.q ?? ""), set({ moodOpen: l?.id ?? "" }));

  const make = (q: string) => {
    q = q.trim();
    if (!q || making) return;
    const old = known(lists, q);
    if (old) {
      show(old);
      if (old.id !== open && old.n !== Number(n)) resize(old, Number(n));
      return say("You made this one before. Refresh finds other songs");
    }
    type(q);
    pick({ q, n: Number(n), fresh: fresh(Number(n)) }, (a) => {
      const l: MoodList = { id: crypto.randomUUID(), q, n: Number(n), at: seconds(), saved: false, ...a };
      put(l);
      set({ moodOpen: l.id });
    });
  };
  const drop = (s: MoodSong) => {
    const l = { ...list!, songs: list!.songs.filter((x) => x !== s) };
    if (l.songs.length) put(l);
    else remove(l);
  };
  const remove = (l: MoodList) => (store(lists.filter((x) => x.id !== l.id)), show());

  // Lists can be here without a model: from the other computer, or from before it was removed.
  const able = on && mood?.stage === "ready", some = lists.length > 0;
  if (!mood || (!on && !some)) return <div className="empty"><p>Mood playlists are off.</p><button className="btn main" onClick={() => openSettings("mood")}>Open its settings</button></div>;
  const busy = mood.stage === "getting" || mood.stage === "checking";
  if (!able && !some) {
    return (
      <div className="empty coming">
        <p>{busy ? <><b>{coming(mood)}</b>{mood.stage === "getting" && ` ${gb(mood.done)} of ${gb(mood.size)}`}</> : `The model that picks the songs isn't on this ${PC} yet.`}</p>
        {busy && <progress aria-label="Download" value={mood.stage === "getting" ? mood.done : mood.size} max={mood.size} />}
        {busy && <p className="note">You can keep using hum. This page opens up once it's done.</p>}
        {mood.error && <p className="note bad" role="alert">{mood.error}</p>}
        <button className={`btn ${busy ? "" : "main"}`} onClick={() => openSettings("mood")}>{busy ? "Open its settings" : "Get it in Settings"}</button>
      </div>
    );
  }
  const group = (title: string, l: MoodList[]) => l.length > 0 && (
    <>
      <h3>{title}</h3>
      <div className="moodlists">
        {l.map((x) => (
          <button key={x.id} title={x.q} onClick={() => show(x)}>
            <span className="four" aria-hidden="true">{[0, 1, 2, 3].map((i) => <Cover key={i} k={x.songs[i]?.k} size={Math.min(84, innerWidth * 0.024)} />)}</span>
            <span><b>{x.q}</b><small>{shown(x).length} songs{x.at ? `, ${ago(x.at)}` : ""}</small></span>
          </button>
        ))}
      </div>
    </>
  );
  const top = (
    <div className="mood">
      <h1>Mood<Dot /></h1>
      {able ? <>
      <form className="moodask" onSubmit={(e) => (e.preventDefault(), make(text))}>
        <Field id="filter" value={text} onChange={type} label="What's the mood?" autoFocus />
        <Segments label="How many songs" value={n} options={LENGTHS.map(([v, t]) => [v, `${t} songs`])} onChange={(v) => !making && (list ? resize(list, Number(v)) : save("mood.n", v))} />
        {making ? <button type="button" className="btn" onClick={stop}>Stop</button> : <button className="btn main" disabled={!text.trim() || !mood.enough}>Make a playlist</button>}
      </form>
      <div className="line"><span className="keep">Songs you don't have</span><Segments label="Songs you don't have" value={news} options={FRESH} onChange={(v) => save("mood.new", v)} />{news !== "0" && <small>By artists who aren't in your library or your history here. {list ? "Counts from the next Refresh" : ""}</small>}</div>
      <Wave on={!!making && !leftToGame(mood)} />
      {making && (leftToGame(mood) ? <div className="acts wrap"><p className="note" role="status">Waiting for {mood.game || "what fills the screen"} to close, so it has the {CARD} to itself.</p><Anyway /></div> : <p className="note" role="status">{making}…</p>)}
      {!making && mood.rated < mood.albums && (
        <div className="acts wrap"><p className="note">{mood.enough ? "You can already make playlists, from the albums rated so far." : "hum is getting to know your albums. You can start in a few minutes."} {ratingText(mood)}.</p><Pause />{mood.paused === "game" && <Anyway />}</div>
      )}
      </> : (
        <div className="acts wrap">
          <p className="note" role="status">{!on ? `Mood playlists are switched off on this ${PC}. These still play, but it can't make new ones.` : busy ? `${coming(mood)}${mood.stage === "getting" ? "." : ""} New ones can be made once the model is here.` : `These play without the model. To make new ones on this ${PC}, get it in Settings.`}</p>
          <button className="btn" onClick={() => openSettings("mood")}>Open its settings</button>
          {on && mood.error && <p className="note bad" role="alert">{mood.error}</p>}
        </div>
      )}
      {!list && (
        <>
          {able && <p className="acts wrap">{IDEAS.map((t) => <button key={t} className="btn small" disabled={!!making || !mood.enough} onClick={() => make(t)}>{t}</button>)}</p>}
          {group("Saved", lists.filter((l) => l.saved))}
          {group("Made before", lists.filter((l) => !l.saved))}
        </>
      )}
      {list && (
        <header className="moodhead">
          <h2 title={list.q}>{list.q}</h2>
          <p className="note">{songs.length} songs{list.at ? `, made ${ago(list.at)}` : ""}.{list.all && songs.length < list.n && " Nothing else in your library fits this well."}</p>
          <p className="acts wrap">
            <button className="btn main" onClick={() => play(refs)}><Icon name="play" size={18} />Play</button>
            <button className="btn" onClick={() => play(refs, "queue")}>Add to end of queue</button>
            {able && <button className="btn" disabled={!!making || !mood.enough} title="The same mood, with other songs. These stay one click away" onClick={() => refresh(list)}>Refresh</button>}
            {!!list.before?.length && <button className="btn" disabled={!!making} onClick={() => put(previous(list))}>Previous version</button>}
            <button className="btn" aria-pressed={!!list.saved} title={list.saved ? "It stays under Made before for a while" : "Lists that aren't saved go once there are 30 newer ones"} onClick={() => put({ ...list, saved: !list.saved })}>{list.saved ? "Don't save" : "Save"}</button>
            <button className="btn" title="As a playlist in your TIDAL account, which Roon shows too" onClick={() => saveList(songs.flatMap((s) => wishOf(s.ref, s.s, s.al || undefined) ?? []), list.q)}>Save to TIDAL</button>
            <button className="btn" disabled={!!making} onClick={() => remove(list)}>Delete</button>
            <button className="btn" onClick={() => show()}>All moods</button>
          </p>
        </header>
      )}
    </div>
  );
  return (
    <Rows id="mood" n={songs.length} {...SONGS} height={() => 56} top={top}>
      {(i) => {
        const s = songs[i];
        return tick(keyOf(s), <Row item={{ i, t: s.t, s: s.s, k: s.k, h: "action_list" }} at={s.ref} al={s.al || undefined} by={s.of.split("\u0001")[1]} cover onPlay={() => (setting("playon", true) && setting("tap", "now") === "now" ? play(refs.slice(i), "now", false, list!.q) : play([s.ref], setting<"now" | "next" | "queue">("tap", "now")))} fresh={s.new === undefined ? undefined : s.new ? `New to you, like ${s.new}` : "New to you, something different"} extra={[...(s.new !== undefined && list!.spare?.length ? [{ label: "Swap for another new one", run: () => put(swapped(list!, s)) }] : []), { label: "Play from here", run: () => play(refs.slice(i), "now", false, list!.q) }, { label: "Take it out", run: () => drop(s) }]} />);
      }}
    </Rows>
  );
}

/** Its page in Settings. */
export function MoodSettings() {
  const mood = use((s) => s.mood), on = useSetting("mood", false), games = useSetting("mood.games", true), [sure, setSure] = useState(false);
  if (!mood) return null;
  const { stage, done, size, old, rated, albums, rating, error } = mood, left = albums - rated;
  return (
    <>
      <section className="part">
        <Toggle on={on} label="Mood playlists" note={`Type a mood and get a playlist from your own library. A language model picks the songs, on this ${PC}. It sees the names and genres of your albums and songs, and nothing leaves the ${PC}. Only if you mix in songs you don't have, artists' names are looked up online`} onChange={(v) => save("mood", v)} />
        {on && <p className="acts"><button className="btn" onClick={() => go({ at: "mood" })}>Open Mood</button></p>}
      </section>
      {(on || stage !== "missing") && (
        <section className="part">
          <h3>The model</h3>
          <div className="line">
            <span>
              <b>{stage === "ready" ? (old ? "A better model is out" : `On this ${PC}`) : stage === "missing" ? "Not downloaded" : coming(mood)}</b>
              <small>{stage === "ready" && old ? `Gemma 4 26B knows songs much better than the 12B you have. It takes ${gb(size)} in place of 6.7 GB, and lists can't be made while it downloads` : stage === "ready" ? `Gemma 4 26B by Google. Takes up ${gb(size)} on the disk, and memory only while it works` : stage === "getting" ? `${gb(done)} of ${gb(size)}. You can keep using hum.` : `Gemma 4 26B by Google, ${gb(size)}. It works best with ${mac ? "24 GB of memory or more" : "a graphics card with 16 GB of memory"}`}</small>
            </span>
            {(stage === "missing" || (stage === "ready" && old)) && <button className="btn main" onClick={() => ask("mood_get")}>Download</button>}
            {stage === "getting" && <button className="btn" onClick={() => ask("mood_stop")}>Stop</button>}
            {stage === "ready" && (sure ? <><button className="btn" onClick={() => setSure(false)}>Keep it</button><button className="btn main" onClick={() => (setSure(false), ask("mood_remove"))}>Remove it</button></> : <button className="btn" onClick={() => setSure(true)}>Remove</button>)}
          </div>
          {stage === "getting" && <progress aria-label="Download" value={done} max={size} />}
          {sure && stage === "ready" && <p className="note">{old ? "Frees 6.7 GB" : `Frees ${gb(size)}`}. Your playlists stay and still play, and so does what hum learned about your albums.</p>}
          {on && stage === "ready" && <Toggle on={games} label="Pause while a game is open" note={`Leaves the ${CARD} to the game until you close it, also for a playlist that's being made. For a film or anything else that fills the screen, until two minutes after`} onChange={(v) => save("mood.games", v)} />}
          {error && <p className="note bad" role="alert">{error} {stage === "ready" && <button className="link" onClick={() => ask("mood_try")}>Try again</button>}</p>}
        </section>
      )}
      {on && stage === "ready" && albums > 0 && (
        <section className="part">
          <h3>Your albums</h3>
          <div className="line">
            <span>
              <b>{left ? ratingText(mood) : `All ${albums.toLocaleString()} albums rated`}</b>
              <small>{left ? "The model rates how each album sounds, once. Pausing frees its memory, and it carries on where it was" : "New ones are rated when they come in"}</small>
            </span>
            <Pause />
            {mood.paused === "game" && <Anyway />}
          </div>
          {left > 0 && <progress aria-label="Albums rated" value={rated} max={albums} />}
          {left > 0 && !rating && !mood.paused && !error && <p className="note">Waiting to start. hum reads your genres from Roon first.</p>}
        </section>
      )}
    </>
  );
}
