// Settings, Usage: what hum is doing now, and what each part of it takes from this PC. The graphs
// have their own file.
import { useEffect, useState } from "react";
import { call } from "./api";
import { asleep } from "./awake";
import { gb, Pause, ratingText } from "./Mood";
import { PastGraphs } from "./PastGraphs";
import { ask, openSettings, use, useSetting } from "./store";
import { MONITOR, mac } from "./platform";
import type { Usage } from "./types";

const EVERY = 2000;
/** The files on disk change slowly, and there can be thousands. */
const DISK = 15;

const size = (n: number) => (n >= 1e9 ? gb(n) : n >= 1e6 ? `${Math.round(n / 1e6).toLocaleString()} MB` : n ? "Under 1 MB" : "Nothing");
/** In steps of 1024, like Task Manager. */
const memory = (n: number) => (n >= 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : `${Math.round(n / 2 ** 20).toLocaleString()} MB`);
const share = (n: number) => (n < 1 ? "Under 1%" : `${Math.round(n)}%`);

function Numbers({ of }: { of?: Usage["app"] | null }) {
  const l: [string, string][] = [];
  if (of?.memory != null) l.push(["Memory", memory(of.memory)]);
  if (of?.cpu != null) l.push(["Processor", share(of.cpu)]);
  if (of?.load != null) l.push([`Graphics ${mac ? "chip" : "card"}`, share(of.load)]);
  if (of?.card != null) l.push(["Graphics memory", memory(of.card)]);
  return l.length ? <dl className="usage">{l.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl> : null;
}

const READS: Record<string, string> = { albums: "your albums", artists: "your artists", playlists: "your playlists", tracks: "your songs", genres: "your genres", composers: "your composers", radio: "your radio stations" };

export function UsagePage() {
  const [now, setNow] = useState<Usage | null>(null), [disk, setDisk] = useState<Usage["disk"]>(null);
  const mood = use((s) => s.mood), indexing = use((s) => s.indexing), tidal = use((s) => s.tidal), quality = useSetting("quality", false);
  useEffect(() => {
    let n = 0, timer = 0, gone = false;
    const look = async () => {
      if (!asleep()) {
        const u = await call<Usage>("usage", { disk: n++ % DISK === 0 }).catch(() => null);
        if (gone) return;
        if (u) setNow(u);
        if (u?.disk) setDisk(u.disk);
      }
      timer = window.setTimeout(look, EVERY);
    };
    look();
    return () => ((gone = true), clearTimeout(timer));
  }, []);

  const left = mood ? mood.albums - mood.rated : 0, off = !mood?.on || mood.stage !== "ready";
  const doing = !mood ? "" : mood.stage === "getting" ? `Downloading, ${gb(mood.done)} of ${gb(mood.size)}` : mood.stage === "checking" ? "Checking its download" : mood.stage === "missing" ? "Not downloaded, so it takes nothing" : !mood.on ? "Switched off, so it takes nothing" : mood.making ? "Picking songs for a playlist" : mood.rating ? ratingText(mood) : mood.loaded ? "Done. It closes by itself within a minute, unless you make another playlist" : left > 0 ? ratingText(mood) : "Not running, so it takes nothing. It starts when you make a playlist or get new albums";
  const jobs = Object.entries(indexing).flatMap(([k, p]) => p ? [`Reading ${READS[k] ?? k} from Roon${p.total ? `, ${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : ""}`] : []);
  if (tidal?.reading) jobs.push(`Reading dates from TIDAL, ${tidal.reading.done.toLocaleString()} so far`);
  if (quality) jobs.push("Listening for the stream quality");
  const total = now?.app.memory != null ? now.app.memory + (now.model?.memory ?? 0) : null;
  return (
    <>
      <section className="part">
        <div className="line"><span><b>All of hum</b><small>The same memory as {MONITOR} shows for hum, give or take a little{mac && now?.model?.memory ? ". The model's file counts here too, which it leaves out" : ""}</small></span>{total != null && <b className="much">{memory(total)}</b>}</div>
      </section>
      <PastGraphs />
      <section className="part">
        <h3>The app itself</h3>
        <div className="line"><span><b>Showing your music and controlling Roon</b><small>Its windows, the covers on screen and your library's list. The sound goes from Roon to the speakers, not through hum</small>{jobs.map((j) => <small key={j}>{j}</small>)}</span></div>
        <Numbers of={now?.app} />
      </section>
      {mood && (
        <section className="part">
          <h3>The model for mood playlists</h3>
          <div className="line">
            <span><b>{doing}</b><small>{mood.loaded ? `It needs about ${mood.old ? 8 : 15} GB while it's open${mac ? "" : ", most of it on the graphics card"}` : "It only takes memory while it works"}</small></span>
            {mood.stage === "getting" && <button className="btn" onClick={() => ask("mood_stop")}>Stop</button>}
            {!off && <Pause />}
            {mood.loaded && !mood.rating && !mood.making && <button className="btn" onClick={() => ask("mood_free")}>Free its memory</button>}
            {(off && mood.stage !== "getting") && <button className="btn" onClick={() => openSettings("mood")}>Its settings</button>}
          </div>
          {!off && left > 0 && <progress aria-label="Albums rated" value={mood.rated} max={mood.albums} />}
          <Numbers of={now?.model} />
        </section>
      )}
      <section className="part">
        <h3>On the disk</h3>
        {disk ? (
          <>
            {disk.model > 0 && <Kept name="The model" note="Remove it in Mood playlists" n={disk.model} />}
            <Kept name="Covers" note="So they show at once. The oldest go when there's more than 500 MB, each time hum starts" n={disk.covers} />
            {disk.window > 0 && <Kept name="The window" note={mac ? "What Safari's engine keeps to draw it" : "What Windows' web view keeps to draw it"} n={disk.window} />}
            <Kept name="Everything else" note="Your library's list, history, settings, ratings and mood playlists" n={disk.rest} />
          </>
        ) : <p className="note">Adding it up…</p>}
      </section>
    </>
  );
}
const Kept = ({ name, note, n }: { name: string; note: string; n: number }) => <div className="line"><span><b>{name}</b><small>{note}</small></span><b className="much">{size(n)}</b></div>;
