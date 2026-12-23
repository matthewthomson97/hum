// Albums, songs and the rest as they appear in lists, and what a click on them does.
import type { MouseEvent } from "react";
import { Icon } from "./Icon";
import { Cover, menuAt } from "./bits";
import { song } from "./logic";
import { go, openAlbum, openArtist, play, setting, use, type MenuItem } from "./store";
import type { Act, Item, Ref } from "./types";

export const step = (i: Item) => ({ i: i.i, t: i.t, s: i.s });
export const under = (r: Ref, i: Item): Ref => ({ ...r, path: [...r.path, step(i)] });
export const playable = (i: Item) => i.h === "action_list" || i.h === "action";

export function openItem(ref: Ref, i: Item) {
  // A radio station can only be played. For songs, Settings says what a click does.
  if (playable(i)) play([ref], i.h === "action" ? "now" : setting<Act>("tap", "now"));
  else go({ at: "page", ref, title: i.t, sub: i.s, image: i.k });
}

const ACTS: [Act, string][] = [["now", "Play now"], ["shuffle", "Shuffle"], ["next", "Play next"], ["queue", "Add to queue"], ["radio", "Start radio"]];
export function itemMenu(ref: Ref, i: Item, extra: MenuItem[] = []): MenuItem[] {
  const isSong = playable(i), radio = i.h === "action";
  const acts = ACTS.filter(([a]) => (radio ? a === "now" : !(isSong && a === "shuffle"))).map(([a, label]) => ({ label, run: () => void play([ref], a) }));
  const more: MenuItem[] = [...extra];
  if (!isSong) more.push({ label: "Open", run: () => openItem(ref, i) });
  if (i.s && (isSong ? !radio : ref.h === "albums" || /albums/i.test(ref.path[0]?.t ?? ""))) more.push({ label: `Go to ${i.s}`, run: () => openArtist(i.s!) });
  return more.length ? [...acts, null, ...more] : acts;
}

export function Tile({ item, at, w, round }: { item: Item; at: Ref; w: number; round?: boolean }) {
  const playing = use((s) => s.zone?.now_playing?.image_key === item.k && !!item.k);
  const menu = (e: MouseEvent) => menuAt(e, itemMenu(at, item));
  return (
    <div className={`tile ${playing ? "playing" : ""} ${round ? "round" : ""}`} onContextMenu={menu}>
      <button className="open" onClick={() => openItem(at, item)} aria-label={`${item.t}${item.s ? `, ${item.s}` : ""}`}>
        <Cover k={item.k} size={w - 20} />
        <b title={item.t}>{item.t}</b>
        <small title={item.s}>{item.s}</small>
      </button>
      <span className="quick" style={{ top: w - 58 }}>
        <button aria-label={`More for ${item.t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
        <button className="go" aria-label={`Play ${item.t}`} title="Play" onClick={() => play([at])}><Icon name="play" size={18} /></button>
      </span>
    </div>
  );
}

export function Row({ item, at, n, cover, extra, onPlay, meta }: { item: Item; at: Ref; n?: string; cover?: boolean; extra?: MenuItem[]; onPlay?: () => void; meta?: string }) {
  const { t } = song(item.t);
  const now = use((s) => {
    const l = s.zone?.now_playing?.three_line;
    return !!l && playable(item) && l.line1 === t && (!item.s || !l.line2 || l.line2 === item.s);
  });
  const go = onPlay ?? (() => openItem(at, item));
  const menu = (e: MouseEvent) => menuAt(e, itemMenu(at, item, extra));
  return (
    <div className={`row ${now ? "playing" : ""}`} onContextMenu={menu} onDoubleClick={() => playable(item) && go()}>
      <button className="lead" aria-label={playable(item) ? `Play ${t}` : `Open ${t}`} onClick={go}>
        {cover ? <Cover k={item.k} size={40} /> : <i>{n}</i>}
        {playable(item) && <Icon name="play" size={16} />}
      </button>
      <span className="name" onClick={() => !playable(item) && go()}>
        <b title={t}>{t}</b>
        {item.s && (playable(item) && item.h !== "action" ? <button className="link" onClick={() => openArtist(item.s!)}>{item.s}</button> : <small>{item.s}</small>)}
      </span>
      {meta && <small className="meta">{meta}</small>}
      <button className="ib" aria-label={`More for ${t}`} title="More" onClick={menu}><Icon name="more" size={18} /></button>
    </div>
  );
}

/** The song playing: its artist and album open their pages. */
export function Credits({ artist, album }: { artist?: string; album?: string }) {
  return (
    <>
      {artist && <button className="link artist" title={artist} onClick={() => openArtist(artist)}>{artist}</button>}
      {album && <button className="link album" title={album} onClick={() => openAlbum(album, artist)}>{album}</button>}
    </>
  );
}
