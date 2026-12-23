import { expect, test } from "vitest";
import { familiar, gone, lost, placed, spanOf, sure, travel, type Era } from "./eras";
import type { Item, Play } from "./types";

const at = (y: number, m: number) => y * 12 + m - 1;
test("playlists named after a time", () => {
  const half = { from: at(2026, 7), to: at(2026, 12) };
  for (const n of ["JUL-DEC 2026", "Jul - Dec 2026", "jul–dec ’26", "July to December 2026", "2026 JUL/DEC", "JULDEC 2026".replace("JULDEC", "Jul Dec"), "H2 2026", "Jul-Dec26"]) expect(spanOf(n), n).toEqual(half);
  expect(spanOf("DEC-FEB 2024")).toEqual({ from: at(2023, 12), to: at(2024, 2) });
  expect(spanOf("Nov 2022 - Mar 2023")).toEqual({ from: at(2022, 11), to: at(2023, 3) });
  expect(spanOf("Sept 2021")).toEqual({ from: at(2021, 9), to: at(2021, 9) });
  expect(spanOf("2019")).toEqual({ from: at(2019, 1), to: at(2019, 12) });
  for (const n of ["Best of 2026", "March", "May", "Rain", "26", "1979 by someone", "Top 40", "Marching 2020", "Jan-Jun", "", "DEC 2026 - JAN 2020"]) expect(spanOf(n), n).toBeUndefined();
});

const now = new Date(2026, 11, 23), song = (i: number, t: string, s: string, k?: string): Item => ({ i, t, s, k });
const eras: Era[] = [
  { name: "JUL-DEC 2026", ...spanOf("JUL-DEC 2026")!, songs: [song(1, "One", "Can", "k1"), song(2, "Two", "Neu!")] },
  { name: "JAN-JUN 2023", ...spanOf("JAN-JUN 2023")!, songs: [song(1, "One", "Can", "k1"), song(2, "Three", "Can"), song(3, "Four", "Low", "k3"), song(4, "Five", "Low")] },
  { name: "JAN-JUN 2021", ...spanOf("JAN-JUN 2021")!, songs: [song(1, "Six", "Low", "k3"), song(2, "Seven", "Wire")] },
];
const plays: Play[] = [{ t: "Five", a: "Low", al: "x", z: "Study", at: now.getTime() / 1000 - 900 }];
const fam = familiar(eras, plays, new Set(), now);

test("what's familiar is on the newest playlists or played a few times lately", () => {
  expect([...fam].sort()).toEqual(["can", "neu!"]);
  expect(familiar([], [...plays, ...plays, ...plays], new Set(), now)).toEqual(new Set(["low"]));
});

test("songs from back then, without what's still around", () => {
  expect(gone(eras[1], eras, plays, fam, new Set(), now, 1).map((i) => i.t)).toEqual(["Four", "Three"]);
});

test("albums lost sight of, the ones that say when first", () => {
  const albums: Item[] = [song(0, "A", "Can", "k1"), song(1, "B", "Low", "k3"), song(2, "C", "Wire", "k9"), song(3, "D", "Can", "k8"), song(4, "E", "Else", "k7"), song(5, "F", "New", "k6"), song(6, "G", "Played", "k5")];
  const secs = now.getTime() / 1000, added = [0, 0, 0, new Date(2019, 5, 1).getTime() / 1000, 0, secs - 86400, 0];
  const l = lost(albums, { eras, history: plays, last: new Map([[6, secs - 9]]), fam, known: new Set(), added, now, seed: 1 });
  expect(l.map((x) => [x.album.t, x.why, x.year])).toEqual([
    ["B", "From JAN-JUN 2023", 2023],
    ["C", "Artist from JAN-JUN 2021", 2021],
    ["D", "", 2019],
    ["E", "Not played in hum yet", undefined],
  ]);
});

test("the day it was last edited counts, unless many came in together", () => {
  const e = (name: string, d?: Date) => ({ name, ...spanOf(name)!, edited: d && d.getTime() / 1000 }), to = (l: ReturnType<typeof e>[]) => placed(l).map((x) => [x.name, x.to]);
  expect(to([e("JAN-JUN 2019", new Date(2026, 10, 3)), e("JUL-DEC 2026", new Date(2026, 11, 20)), e("2020")])).toEqual([["JUL-DEC 2026", at(2026, 12)], ["JAN-JUN 2019", at(2026, 11)], ["2020", at(2020, 12)]]);
  const day = (h: number) => new Date(2025, 2, 3, h);
  expect(to([e("JAN-JUN 2019", day(1)), e("JUL-DEC 2019", day(5)), e("JAN-JUN 2020", day(9)), e("JUL-DEC 2026", new Date(2026, 11, 20))]).map((x) => x[1])).toEqual([at(2026, 12), at(2020, 6), at(2019, 12), at(2019, 6)]);
});

test("hundreds of albums added on one day say nothing about when", () => {
  const albums = Array.from({ length: 50 }, (_, i) => song(i, `T${i}`, `S${i}`)), t = new Date(2019, 5, 1).getTime() / 1000;
  const l = lost(albums, { eras: [], history: [], last: new Map(), fam: new Set(), known: new Set(), added: albums.map((_, i) => (i ? t : t + 9e6)), now, seed: 1 });
  expect(l).toHaveLength(50);
  expect(l.filter((x) => x.year).map((x) => x.album.i)).toEqual([0]);
});

test("a month is only said when it's sure", () => {
  const on = (y: number, m: number, d = 3) => new Date(y, m - 1, d).getTime() / 1000;
  const e = (name: string, ...added: number[]): Era => ({ name, ...spanOf(name)!, songs: added.map((a, i) => ({ ...song(i, `${name} ${i}`, "Low", `${name} ${i}`), added: a })) });
  const spread = [1, 2, 3, 4, 5, 6].map((m) => on(2021, m)), brought = Array.from({ length: 30 }, () => on(2022, 9));
  const l = sure([e("JAN-JUN 2021", ...spread, on(2025, 1)), e("JUL-DEC 2022", ...brought), e("JAN-JUN 2019", ...brought)]);
  expect(l[0].songs.map((s) => s.added)).toEqual([...spread, undefined]);
  expect([...l[1].songs, ...l[2].songs].some((s) => s.added)).toBe(false);
  // The tile, its year and the playlist agree.
  const albums = [song(0, "A", "Low", "JAN-JUN 2021 2"), song(1, "B", "Low", "JUL-DEC 2022 1"), song(2, "C", "Low", "JAN-JUN 2021 6")];
  const x = lost(albums, { eras: l, history: [], last: new Map(), fam: new Set(), known: new Set(), added: [0, on(2019, 2), on(2021, 4)], now, seed: 1 }).sort((a, b) => a.album.i - b.album.i);
  expect(x.map((y) => [y.added, y.why, y.year])).toEqual([["Added Mar 2021", "From JAN-JUN 2021", 2021], [undefined, "From JUL-DEC 2022", 2022], ["Added Apr 2021", "From JAN-JUN 2021", 2021]]);
});

test("travelling goes from the oldest on", () => {
  expect(travel([{ to: 9, songs: [5, 6] }, { to: 2, songs: [1, 2, 3, 4, 9, 9] }, { to: 5, songs: [] }])).toEqual([1, 2, 3, 4, 9, 5, 6]);
});
