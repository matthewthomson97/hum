// What each room is called in hum and which picture it has. Worked out from the name it has in Roon,
// unless someone picked something else.
import type { Output, Zone } from "./types";

export type Look = "lsx" | "r3" | "k13" | "k17" | "speaker" | "tower" | "bar" | "smart" | "amp" | "dac" | "streamer" | "headphones" | "pc" | "tv" | "phone";
export type Own = { name?: string; look?: Look };
export type Owns = Record<string, Own>;
export const LOOKS: [Look, string][] = [
  ["lsx", "KEF LSX II"], ["r3", "KEF R3 Meta"], ["k13", "FiiO K13 R2R"], ["k17", "FiiO K17 R2R Pro"],
  ["speaker", "Speaker"], ["tower", "Floor speaker"], ["bar", "Soundbar"], ["smart", "Smart speaker"], ["amp", "Amplifier"], ["dac", "DAC"], ["streamer", "Streamer"],
  ["headphones", "Headphones"], ["pc", "Computer"], ["tv", "TV"], ["phone", "Phone"],
];
// The first that fits counts, so a speaker comes before the box it's plugged into.
const KNOWN: [RegExp, Look][] = [
  [/\blsx/i, "lsx"], [/\br3\b/i, "r3"], [/\bk17\b/i, "k17"], [/\bk1[13]\b|\bwiim\b/i, "k13"],
  [/headphone|earphone|\biems?\b/i, "headphones"], [/sound ?bar|\b(arc|beam|playbar)\b/i, "bar"], [/\btv\b|television|bravia/i, "tv"], [/i?phone\b|pixel|galaxy|ipad|tablet/i, "phone"],
  [/floor ?stand|tower|\bls60\b|\br(5|7|11)\b/i, "tower"], [/homepod|\becho\b|\bnest\b|google home|\b(move|roam|era)\b/i, "smart"],
  [/\b(this|my) pc\b|\bpc\b|computer|desktop|laptop|macbook|\bimac\b|windows|wasapi|asio|system output/i, "pc"],
  [/\bamp(lifier)?\b|receiver|\bavr\b/i, "amp"], [/\bdac\b|fiio|topping|smsl|schiit|\bifi\b/i, "dac"], [/streamer|bluesound|\bnode\b|eversolo|raspberry|ropieee|chromecast/i, "streamer"],
];
export const lookFor = (name: string): Look => KNOWN.find(([re]) => re.test(name))?.[1] ?? "speaker";
/** The WiiM only passes the music on to the K13 R2R, so that's what it's known as. */
const nameFor = (name: string) => (/\bwiim\b/i.test(name) && !/k13/i.test(name) ? "K13 R2R" : name);

export const outName = (o: Pick<Output, "output_id" | "display_name">, owns: Owns) => owns[o.output_id]?.name || nameFor(o.display_name);
export const outLook = (o: Pick<Output, "output_id" | "display_name">, owns: Owns) => owns[o.output_id]?.look ?? lookFor(o.display_name);
/** Rooms playing together go by the first, as Roon has it. */
export function roomName(z: Pick<Zone, "display_name" | "outputs">, owns: Owns) {
  const [o, ...more] = z.outputs;
  if (!o || outName(o, owns) === o.display_name) return z.display_name;
  return more.length ? `${outName(o, owns)} + ${more.length}` : outName(o, owns);
}
