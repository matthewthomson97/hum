// Who an artist is, in a window of its own. Nothing is looked up until somebody asks for it here.
import { useEffect, useState } from "react";
import { call } from "./api";
import { Popup } from "./bits";
import { visit } from "./Settings";
import { set, use } from "./store";
import type { Item } from "./types";

type Bio = { facts: string[]; text: { h: string; p: string[] }[]; url: string; more: boolean };

export const AboutButton = ({ a }: { a: Item }) => <button className="btn" onClick={() => set({ popup: "about", person: a })}>About this artist</button>;

export function AboutArtist() {
  const a = use((s) => s.person), name = a?.t ?? "", [got, setGot] = useState<Bio | null>(), [error, setError] = useState(""), [again, setAgain] = useState(0);
  useEffect(() => {
    let stop = false;
    setError("");
    setGot(undefined);
    call<Bio | null>("bio", { artist: name }).then((b) => !stop && setGot(b), (e) => !stop && setError(String(e)));
    return () => void (stop = true);
  }, [name, again]);
  return (
    <Popup title={name} className="bio" onClose={() => set({ popup: null })}>
      {error ? <><p>{error}</p><button className="btn" onClick={() => setAgain(again + 1)}>Try again</button></>
        : got === undefined ? <p role="status">Looking up {name}…</p>
        : !got ? <p>Nothing was found about {name}, or several artists have this name and hum can’t tell which one this is.</p>
        : <>
            {got.facts.length > 0 && <p className="facts">{got.facts.map((f, i) => <span key={f}>{i > 0 && <i />}{f}</span>)}</p>}
            {got.text.map((x, i) => <section key={i}>{x.h && <h3>{x.h}</h3>}{x.p.map((p, n) => <p key={n}>{p}</p>)}</section>)}
            {!got.text.length && <p>Wikipedia has no article about them in English.</p>}
            {got.url && got.text.length > 0 && <footer><button className="btn" onClick={() => visit(got.url)}>{got.more ? "Read the rest on Wikipedia" : "Open on Wikipedia"}</button><small>Text from Wikipedia, under <button className="link" onClick={() => visit("https://creativecommons.org/licenses/by-sa/4.0/")}>CC BY-SA 4.0</button></small></footer>}
          </>}
    </Popup>
  );
}
