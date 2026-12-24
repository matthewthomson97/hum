// MOCKUP, not in hum: how a Home page could look. The names, numbers and dates in it are made up.
import type { ReactNode } from "react";
import { Cover, Dot } from "./bits";
import { Icon } from "./Icon";
import { sleeveKey } from "./sleeve";
import { use } from "./store";
import { Append } from "./things";
import type { Item } from "./types";
import { none, Strip } from "./ways";

type Line = { name: string; by: string; k?: string; note?: string; part?: number };
const nothing = async () => true;
const album = (name: string, note?: string, part?: number) => (l: Item[]): Line => { const a = l.find((x) => x.t === name); return { name, by: a?.s ?? "", k: a?.k, note, part }; };
const list = (name: string, note: string, from: number[][]) => (): Line => ({ name, by: "Playlist", k: sleeveKey(name, from), note });
const HALF = sleeveKey("JUL-DEC 2026", [[190, 60, 20], [20, 90, 110], [120, 40, 90]]);

const ON = [album("Slow Weather", "7 of 12 songs", 0.58), list("Kitchen dancing", "Last night", [[60, 90, 170], [200, 80, 20]]), album("Off Duty", "3 of 10 songs", 0.3), album("Marfa", "Tuesday", 1), list("Deep focus", "Tuesday", [[130, 100, 10], [150, 70, 30]]), album("Low End Letters", "8 of 9 songs", 0.89), album("Sugar Riot", "Monday", 1), list("Driving after dark", "Sunday", [[120, 40, 150], [130, 80, 40]]), album("Tidemark", "5 of 12 songs", 0.42), album("Night Shift", "Saturday", 1), list("Sunday, slowly", "18 Dec", [[50, 80, 160], [160, 30, 50]]), album("Live at the Tannery", "2 of 11 songs", 0.18), album("Quiet Machines", "17 Dec", 1), album("Crosstown", "16 Dec", 1), list("Rain", "15 Dec", [[50, 50, 150], [130, 80, 50]]), album("Rooms", "14 Dec", 1)];
const NEW = [album("Yes Yes Yes", "Today"), album("Umbrella Weather", "Yesterday"), album("Strata", "Monday"), album("Pale Antlers", "Monday"), album("Small Talk", "19 Dec"), album("Raised", "18 Dec"), album("Moth Garden", "15 Dec"), album("Long Way to Tonopah", "12 Dec"), album("The Lowland Hours", "11 Dec"), album("Void Choir", "8 Dec"), album("Brandenburg Concertos", "6 Dec"), album("Marfa", "3 Dec"), album("Tidemark", "1 Dec"), album("Night Shift", "28 Nov"), album("Rooms", "27 Nov"), album("Off Duty", "25 Nov")];
const REPEAT: [string, string, number][] = [["Arcade Closing", "Wet Neon", 31], ["Kitchen Early", "Slow Weather", 24], ["Pollen Count", "Sugar Riot", 22], ["No Shoulder", "Marfa", 19], ["Stairwell", "Crosstown", 17], ["Flatwound", "Low End Letters", 15], ["Blue Wire", "Off Duty", 14], ["Snow Line", "Pale Antlers", 12], ["Sweet Tooth", "Small Talk", 11], ["Undertow", "Tidemark", 11]];
const HALFNEW: [string, string, string][] = [["Carousel", "Yes Yes Yes", "Today"], ["Umbrella Weather", "Umbrella Weather", "Yesterday"], ["Eighth and Rain", "Strata", "Monday"], ["Understory", "Pale Antlers", "Monday"], ["Dear Rosalind", "Small Talk", "19 Dec"], ["Last Tram", "Small Talk", "19 Dec"], ["Hold the Line Open", "Raised", "18 Dec"], ["Fuse", "Moth Garden", "15 Dec"], ["Little Engine", "Long Way to Tonopah", "12 Dec"], ["The Long Window", "The Lowland Hours", "11 Dec"]];

/** How much of an album was heard: hum's wave as far as that, and a plain line after it. */
const W = 100, along = Array.from({ length: 121 }, (_, i) => `${i ? "L" : "M"}${((i / 120) * W).toFixed(2)} ${(5 - 2.6 * Math.sin((i / 120) * 20 * Math.PI)).toFixed(2)}`);
function Heard({ part }: { part: number }) {
  const at = Math.round(part * 120);
  return <svg className="heardwave" viewBox={`0 0 ${W} 10`} preserveAspectRatio="none" aria-hidden="true"><path className="rest" d={`M${part * W} 5H${W}`} /><path d={along.slice(0, at + 1).join("")} /></svg>;
}

function Sleeve({ x, w, waves }: { x: Line; w: number; waves?: boolean }) {
  return (
    <div className="tile">
      <button className="open">
        <Cover k={x.k} size={w - 20} />
        {waves && (x.part && x.part < 1 ? <Heard part={x.part} /> : <span className="heardwave" />)}
        <b title={x.name}>{x.name}</b><small>{x.by}</small><small className="when">{x.note}</small>
      </button>
      <span className="quick" style={{ top: w - 58 }}><button aria-label="More"><Icon name="more" size={18} /></button><button className="go" aria-label={`Play ${x.name}`}><Icon name="play" size={18} /></button></span>
    </div>
  );
}
function Song({ t, k, by, end }: { t: string; k?: string; by: string; end: ReactNode }) {
  return <li><button className="homesong"><span className="lead"><Cover k={k} size={52} /><Icon name="play" size={18} /></span><span className="name"><b>{t}</b><small>{by}</small></span><small className="end">{end}</small></button></li>;
}
const Head = ({ title, more }: { title: string; more: string }) => <header><h2>{title}</h2><button className="link">{more}<Icon name="ahead" size={14} /></button></header>;

export function Home() {
  const albums = use((s) => s.lists.albums?.items) ?? none;
  if (!albums.length) return null;
  const by = (name: string) => album(name)(albums), pick = by("Red Mile");
  return (
    <div className="rows home">
      <h1>Home<Dot /></h1>
      <section><Head title="Carry on" more="History" /><Strip n={ON.length} min={184} most={16} extra={36}>{(i, w) => <Sleeve x={ON[i](albums)} w={w} waves />}</Strip></section>
      <div className="homemid">
        <section className="repeat"><Head title="On repeat" more="Stats" /><ol>{REPEAT.map(([t, al, n]) => <Song key={t} t={t} k={by(al).k} by={by(al).by} end={`${n} plays`} />)}</ol></section>
        <section className="half">
          <Head title="JUL-DEC 2026" more="Open playlist" />
          <div>
            <div className="lot"><Cover k={HALF} size={260} /><p className="acts"><button className="btn main"><Icon name="play" size={18} />Play</button><button className="btn"><Icon name="shuffle" size={18} />Shuffle</button></p></div>
            <ol>{HALFNEW.map(([t, al, when]) => <Song key={t} t={t} k={by(al).k} by={by(al).by} end={when} />)}</ol>
          </div>
        </section>
        <section className="daily">
          <Head title="Forgotten about this?" more="Discover" />
          <div>
            <button className="lot"><Cover k={pick.k} size={300} /></button>
            <div className="what"><h3>{pick.name}</h3><button className="link big">{pick.by}</button><p>Added in March 2021, and not heard in hum since.</p><p className="acts"><button className="btn main"><Icon name="play" size={18} />Play</button><Append what={pick.name} add={nothing} /><button className="btn">Something else</button></p></div>
          </div>
        </section>
      </div>
      <section><Head title="Just added" more="All, newest first" /><Strip n={NEW.length} min={184} most={16} extra={18}>{(i, w) => <Sleeve x={NEW[i](albums)} w={w} />}</Strip></section>
    </div>
  );
}
