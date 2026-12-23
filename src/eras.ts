// What playlists named after a time, like "JUL-DEC 2026", say about what was listened to then: a
// record from before hum was there. Kept apart from the screens so it can be tested.
import type { Names } from "./artists";
import { credits, mixed } from "./finding";
import { plain, song } from "./logic";
import type { Item, Play } from "./types";

/** The first and last month, counted from the year 0. `to` is when it was last current. */
export type Span = { from: number; to: number };
export type Era = Span & { name: string; songs: Item[] };

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const month = (w: string) => (w === "sept" ? 8 : w.length < 3 ? -1 : MONTHS.findIndex((m) => m.startsWith(w)));
/** Words that may be around it. With any other, like "Best of 2026", it's not about when. */
const AROUND = /^(to|and|till|until|the|my|playlist|mix|music|songs|tracks)$/;

/** The time a playlist is named after, if it is. */
export function spanOf(name: string): Span | undefined {
  // "Jan-Jun26" and "H1 2026" come apart into words too.
  const words = plain(name).replace(/([a-z]{3})(\d)/g, "$1 $2").replace(/(\d)([a-z])/g, "$1 $2").split(/[^a-z\d]+/).filter((w) => w && !AROUND.test(w));
  const months: number[] = [], years: number[] = [], short: number[] = [];
  let half = 0;
  for (const w of words) {
    if (month(w) >= 0) months.push(month(w));
    else if (/^(19|20)\d\d$/.test(w)) years.push(+w);
    else if (/^\d\d$/.test(w)) short.push(2000 + +w);
    else if (/^h[12]$/.test(w) && !half) half = +w[1];
    else return;
  }
  // A year in two digits is only one next to a month.
  if (short.length && !months.length && !half) return;
  years.push(...short);
  const y = years[years.length - 1];
  if (!y || years.length > 2 || months.length > 2 || (half && (months.length || years.length > 1))) return;
  if (half) return { from: y * 12 + (half - 1) * 6, to: y * 12 + half * 6 - 1 };
  if (!months.length) return { from: years[0] * 12, to: y * 12 + 11 };
  if (months.length === 1) return years.length > 1 ? undefined : { from: y * 12 + months[0], to: y * 12 + months[0] };
  // "Dec-Feb 2026" starts the year before.
  const first = years.length > 1 ? years[0] : months[0] > months[1] ? y - 1 : y, s = { from: first * 12 + months[0], to: y * 12 + months[1] };
  return s.to >= s.from && s.to - s.from < 24 ? s : undefined;
}

const DAY = 86400;
/** Says when each was last current: by the day it was last edited, where that's known. Several
 *  edited within two days of each other were brought in together, so then it's the name that counts. */
export function placed<T extends Span>(l: (T & { edited?: number })[]): T[] {
  return l
    .map((e) => {
      const at = e.edited, together = at ? l.filter((x) => x.edited && Math.abs(x.edited - at) < 2 * DAY).length : 0;
      return at && together < 3 ? { ...e, to: monthOf(new Date(at * 1000)) } : e;
    })
    .sort((a, b) => b.to - a.to || b.from - a.from);
}

/** How long after its last month a playlist still says what's listened to now. */
const FRESH = 9;
export const monthOf = (d: Date) => d.getFullYear() * 12 + d.getMonth();
export const isNow = (e: Span, now: Date) => e.to > monthOf(now) - FRESH;

const nameOf = (i: { t: string; s?: string }) => `${plain(song(i.t).t)}\u0001${plain(i.s ?? "")}`;
/** Artists there's no need to be reminded of: on the newest dated playlists, or played a few
 *  times in the last three months. */
export function familiar(eras: Era[], history: Play[], known: Names, now: Date): Set<string> {
  const out = new Set<string>(), n = new Map<string, number>(), since = now.getTime() / 1000 - 90 * DAY;
  for (const e of eras) if (isNow(e, now)) for (const i of e.songs) for (const c of credits(i.s ?? "", known)) out.add(plain(c));
  for (const p of history) if (p.at >= since) for (const c of credits(p.a, known)) n.set(plain(c), (n.get(plain(c)) ?? 0) + 1);
  for (const [a, x] of n) if (x > 2) out.add(a);
  return out;
}

/** The songs of an older playlist that aren't on the newest ones and weren't played since hum has
 *  been there. Those by artists who are gone from them altogether come first. */
export function gone(e: Era, eras: Era[], history: Play[], fam: Set<string>, known: Names, now: Date, seed: number): Item[] {
  const since = new Set(eras.filter((x) => isNow(x, now)).flatMap((x) => x.songs.map(nameOf)));
  for (const p of history) since.add(nameOf({ t: p.t, s: p.a }));
  const l = mixed(e.songs.filter((i) => !since.has(nameOf(i))), seed), usual = (i: Item) => credits(i.s ?? "", known).some((c) => fam.has(plain(c)));
  return [...l.filter((i) => !usual(i)), ...l.filter(usual)];
}

export type Lost = { album: Item; /** In a few words, and as a sentence would have it when there's something to go by. */ why: string; say?: string; /** The year it was added, if that's known. */ year?: number };
/** Albums not heard for a long time, as far as can be told: on an older playlist but not on the
 *  newest, or added more than a year ago, and not played in hum for half a year. Artists who are
 *  still played a lot are left for last; so are albums that nothing is known about. */
export function lost(albums: Item[], o: { eras: Era[]; history: Play[]; last: Map<number, number>; fam: Set<string>; known: Names; added?: number[]; now: Date; seed: number }): Lost[] {
  const { eras, last, fam, known, added = [], now } = o, secs = now.getTime() / 1000;
  // Hundreds added on one day were brought in from somewhere else, which doesn't say when.
  const day = (at: number) => Math.floor(at / DAY), days = new Map<number, number>(), bulk = Math.max(30, albums.length * 0.04);
  for (const a of albums) if (added[a.i]) days.set(day(added[a.i]), (days.get(day(added[a.i])) ?? 0) + 1);
  const covers = new Set<string>(), old = new Map<string, Era>(), who = new Map<string, Era>();
  for (const e of eras)
    if (isNow(e, now)) e.songs.forEach((i) => i.k && covers.add(i.k));
    else
      // The latest it was on says when it was last around.
      for (const i of e.songs) {
        if (i.k && !(old.get(i.k)?.to! > e.to)) old.set(i.k, e);
        for (const c of credits(i.s ?? "", known)) if (!(who.get(plain(c))?.to! > e.to)) who.set(plain(c), e);
      }
  const ranked: Lost[][] = [[], [], [], [], []];
  for (const album of mixed(albums, o.seed)) {
    const at = last.get(album.i) ?? 0, when = added[album.i] ?? 0;
    if (at > secs - 180 * DAY || (album.k && covers.has(album.k))) continue;
    const by = credits(album.s ?? "", known), usual = by.some((c) => fam.has(plain(c)));
    // A song's cover is its album's.
    const on = album.k ? old.get(album.k) : undefined, had = by.find((c) => who.has(plain(c)));
    if (on) ranked[usual ? 2 : 0].push({ album, why: `From ${on.name}`, say: `From your ${on.name} playlist` });
    else if (when && when < secs - 365 * DAY && days.get(day(when))! <= bulk) {
      const year = new Date(when * 1000).getFullYear();
      ranked[usual ? 2 : 0].push({ album, why: `Added in ${year}`, say: `Added on TIDAL in ${year}`, year });
    } else if (when > secs - 365 * DAY) continue;
    else if (had && !usual) ranked[1].push({ album, why: `Artist from ${who.get(plain(had))!.name}`, say: `By ${had}, from your ${who.get(plain(had))!.name} playlist` });
    else ranked[usual ? 4 : 3].push({ album, why: at ? "Not played in the last six months" : "Not played in hum yet" });
  }
  return ranked.flat();
}

/** A few songs from each time, from the oldest to the newest. */
export function travel<T>(l: { to: number; songs: T[] }[], each = 2, most = 40): T[] {
  const eras = [...l].filter((e) => e.songs.length).sort((a, b) => a.to - b.to);
  return eras.flatMap((e) => e.songs.slice(0, Math.max(each, Math.min(5, Math.floor(20 / eras.length))))).slice(0, most);
}
