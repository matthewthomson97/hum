// What the model for mood playlists is up to, on every page: a small sign in the title bar, and
// what can be done about it once it's clicked.
import { Popup } from "./bits";
import { Icon } from "./Icon";
import { leftToGame, onMood, signOf } from "./moods";
import { ask, go, openSettings, set, use } from "./store";
import { CARD } from "./platform";
import { gb, Pause, ratingText, stop } from "./Mood";

export function Working() {
  const mood = use((s) => s.mood), making = use((s) => !!s.moodStep), ready = use((s) => s.moods.find((l) => l.id === s.moodReady)?.q), here = use(onMood);
  const sign = signOf(mood, making, ready);
  // The page itself says all that.
  if (!sign || (here && sign.of !== "getting")) return null;
  return (
    <button className="btn small working" title={sign.title} onClick={() => (sign.of === "ready" ? go({ at: "mood" }) : set({ popup: "working" }))}>
      {sign.of === "ready" ? <Icon name="check" size={14} /> : sign.waits ? <Icon name="pause" size={14} /> : <i className="turning" aria-hidden="true" />}
      <span>{sign.text}</span>
    </button>
  );
}

/** Lets the model work although a game is open. */
export function Anyway() {
  const mood = use((s) => s.mood);
  if (!mood || mood.game === null) return null;
  return <button type="button" className="btn" title={mood.anyway ? `Leaves the ${CARD} to the game again` : "Until it's closed. The next game pauses it again"} onClick={() => ask("mood_anyway", { on: !mood.anyway })}>{mood.anyway ? "Wait for it" : "Carry on anyway"}</button>;
}

export function WorkingPanel() {
  const mood = use((s) => s.mood), step = use((s) => s.moodStep);
  const close = () => set({ popup: null });
  if (!mood) return null;
  const waits = leftToGame(mood), left = mood.albums - mood.rated, rates = mood.on && mood.stage === "ready" && left > 0;
  return (
    <Popup title="Mood playlists" own className="atwork" onClose={close}>
      {step && (
        <div className="line">
          <span><b>{waits ? "Your playlist waits" : "Making a playlist"}</b><small>{waits ? "It carries on by itself" : `${step}…`}</small></span>
          <button className="btn" onClick={stop}>Stop</button>
        </div>
      )}
      {(mood.stage === "getting" || mood.stage === "checking") && (
        <>
          <div className="line">
            <span><b>{mood.stage === "checking" ? "Checking the model's download" : "Downloading the model"}</b><small>{mood.stage === "getting" ? `${gb(mood.done)} of ${gb(mood.size)}` : "This takes a minute or so"}</small></span>
            {mood.stage === "getting" && <button className="btn" onClick={() => ask("mood_stop")}>Stop</button>}
          </div>
          <progress aria-label="Download" value={mood.stage === "getting" ? mood.done : mood.size} max={mood.size} />
        </>
      )}
      {rates && (
        <>
          <div className="line"><span><b>Getting to know your albums</b><small>{ratingText(mood)}</small></span><Pause /></div>
          <progress aria-label="Albums rated" value={mood.rated} max={mood.albums} />
        </>
      )}
      {mood.game !== null && (step || rates) && (
        <div className="line">
          <span><b>{waits ? `The ${CARD} is left to` : "Carrying on next to"} {mood.game || "what fills the screen"}</b><small>{waits ? (mood.game ? "Until you close it" : "Until two minutes after") : "It may take speed from the game"}</small></span>
          <Anyway />
        </div>
      )}
      {!step && !rates && mood.stage === "ready" && <p className="note">All done.</p>}
      <p className="acts wrap"><button className="btn" onClick={() => go({ at: "mood" })}>Open Mood</button><button className="btn" onClick={() => openSettings("mood")}>Settings</button></p>
    </Popup>
  );
}
