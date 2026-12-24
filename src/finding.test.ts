import { expect, test } from "vitest";
import { closest, alike, begun, counts, dealer, faces, fits, fitting, forgotten, ideas, lastOn, latest, mixName, offers, onlyOnes, pack, PLAIN, playedAlbums, rare, rightNow, sections, seeds, since, suited, taste, today, together, turn } from "./finding";
import type { Item, Play } from "./types";

const albums: Item[] = [["Greatest Hits", "Queen"], ["Greatest Hits", "ABBA"], ["Low", "Bowie"], ["Heroes", "Bowie"]].map(([t, s], i) => ({ i, t, s }));
const now = new Date(2026, 11, 23, 15);
const p = (t: string, a: string, al: string, days = 0, s?: number, hour = 9): Play => ({ t, a, al, z: "Study", at: new Date(2026, 11, 23 - days, hour).getTime() / 1000, s });

test("an album counts as played only when it's that one", () => {
  expect([...playedAlbums(albums, [p("x", "ABBA", "Greatest hits"), p("y", "Someone", "Low"), p("z", "Nobody", "Greatest Hits")])]).toEqual([1, 2]);
});

test("artists with one album", () => {
  expect(onlyOnes(albums).map((a) => a.s)).toEqual(["Queen", "ABBA"]);
});

const secs = now.getTime() / 1000;
const artist = (...l: string[]): Item[] => l.map((t, i) => ({ i, t }));

test("taste: recent, whole and repeated plays count for more, and names stay whole", () => {
  const h = [p("x", "ABBA", ""), p("y", "ABBA", ""), p("x", "Queen", ""), p("x", "Bowie", "", 300), p("x", "Low, Earth, Wind & Fire", "", 0, 40), p("x", "Earth, Wind & Fire", "")];
  const t = taste(h, [], artist("Earth, Wind & Fire"), secs), w = (n: string) => t.get(n)?.w ?? 0;
  expect(w("abba")).toBe(1);
  expect(w("queen")).toBeGreaterThan(w("bowie"));
  expect(w("queen")).toBeGreaterThan(w("low"));
  expect(t.get("earth, wind & fire")?.name).toBe("Earth, Wind & Fire");
});

test("a playlist counts as much as the listening, or stands alone", () => {
  const list = [{ i: 0, t: "Play Playlist" }, { i: 1, t: "a", s: "Can" }, { i: 2, t: "b", s: "Can, Neu!" }];
  const t = taste([p("x", "ABBA", "")], [list], [], secs);
  expect([t.get("abba")?.w, t.get("can")?.w]).toEqual([1, 1]);
  expect([...taste([], [list], [], secs).keys()]).toEqual(["can", "neu!"]);
  expect(taste([], [], [], secs).size).toBe(0);
});

test("who to ask about: the favourites, then others, filled up from the library", () => {
  const t = taste([p("x", "ABBA", ""), p("y", "ABBA", ""), p("x", "Bowie", "")], [], [], secs);
  expect(seeds(t, artist("Bowie", "Queen", "Various Artists"), 4, 1)).toEqual(["ABBA", "Bowie", "Queen"]);
  expect(seeds(t, [], 1, 1)).toEqual(["ABBA"]);
  const many = taste(Array.from({ length: 40 }, (_, i) => p("x", `A${i}`, "", i)), [], [], secs);
  const [a, b] = [seeds(many, [], 10, 1), seeds(many, [], 10, 2)];
  expect(a.slice(0, 6)).toEqual(b.slice(0, 6));
  expect(a).not.toEqual(b);
});

test("ideas leave out who you know and who's hidden, and follow the favourites", () => {
  const x = (name: string, score: number, id = name.toLowerCase()) => ({ id, name, score });
  const near = new Map([["A", [x("X", 1), x("Queen", 0.9), x("Y", 0.6)]], ["B", [x("Z", 1), x("W", 0.9), x("Y", 0.6), x("a", 1), x("Y", 0.1, "another Y")]]]);
  const t = taste([p("x", "B", ""), p("y", "B", ""), p("x", "A", "", 100)], [], [], secs);
  const l = ideas(near, t, artist("Queen"), ["z"]);
  expect(l.map((x) => x.name)).toEqual(["Y", "W", "X", "Y"]);
  expect(l[0].because).toEqual(["B", "A"]);
});

test("new releases: liked artists, then ones like them, then the rest of the library", () => {
  const r = ["Own", "Like", "Fav", "Nobody", "Hidden"].map((a, i) => ({ a, t: "New", on: `2026-12-2${i}`, by: [a.toLowerCase()] }));
  r.push({ a: "Like", t: "By another Like", on: "2026-12-28", by: ["someone else"] });
  const l = suited(r, taste([p("x", "Fav", ""), p("x", "Hidden", "")], [], [], secs), [{ id: "like", name: "like", score: 3, because: ["Fav"] }], artist("Own"), ["hidden"]);
  expect(l.map((x) => [x.a, x.like])).toEqual([["Fav", undefined], ["Like", "Fav"], ["Own", undefined]]);
});

test("nobody comes back until everybody has had a turn", async () => {
  const album = (t: string) => ({ i: 0, t }), who = [["a1", "a2"], ["b1"], ["c1", "c2"]].map((l) => ({ albums: l.map(album), spare: [] as string[] }));
  const next = dealer(who, async (a) => (a.t === "c1" ? [] : [1, 2].map((n) => `${a.t}.${n}`)));
  const out: string[] = [];
  for (let s; (s = await next()); ) if (s !== "none") out.push(s);
  expect(out).toHaveLength(8);
  expect(out.slice(0, 4).map((x) => x[0])).toEqual(["a", "b", "a", "b"]);
  expect(new Set(out).size).toBe(8);
});

test("covers grow until a mix fills the window, and never get smaller than the library's", () => {
  const cols = fitting(2900, 900, 38, 60, 130), w = (2900 - 8 * (cols - 1)) / cols;
  expect(Math.ceil(38 / cols) * (w + 60)).toBeLessThanOrEqual(900);
  expect(w).toBeGreaterThan(200);
  expect(fitting(600, 300, 38, 60, 130)).toBe(4);
  expect(fitting(2900, 900, 0, 60, 130)).toBe(21);
});

test("dates in words", () => {
  expect(["2026-12-23", "2026-12-22", "2026-12-19", "2026-12-02"].map((d) => since(d, now))).toEqual(["Out today", "Out yesterday", "Out 4 days ago", "Out 3 weeks ago"]);
  expect(today(new Date(2026, 0, 1, 23))).toBe(today(new Date(2026, 0, 1, 1)));
  expect(today(new Date(2026, 0, 2))).not.toBe(today(new Date(2026, 0, 1)));
});

const up = new Map([["Fusion", "Jazz"], ["Hard Bop", "Jazz"], ["House", "Electronic"]]);
const crates = [["Jazz"], ["Jazz", "Fusion"], ["Jazz", "Hard Bop", "Folk"], ["Folk"], ["Electronic", "House"], ["Jazz", "Fusion", "Electronic"]];
const which = (add: string[], not: string[] = [], all = false) => crates.flatMap((c, i) => (fits({ add, not, all }, up)(c) ? [i] : []));

test("genres added together, left out, any or all", () => {
  expect(which([])).toEqual([0, 1, 2, 3, 4, 5]);
  expect(which(["Jazz", "Folk"])).toEqual([0, 1, 2, 3, 5]);
  expect(which(["Jazz", "Folk"], [], true)).toEqual([2]);
  expect(which(["Jazz"], ["Electronic"])).toEqual([0, 1, 2]);
  expect(which([], ["Jazz"])).toEqual([3, 4]);
  expect(which(["Jazz", "Fusion"])).toEqual([1, 5]);
  expect(which(["Jazz", "Fusion", "Folk"])).toEqual([1, 2, 3, 5]);
});

test("a genre says how many it could still bring", () => {
  const n = (add: string[], not: string[], all: boolean) => Object.fromEntries(counts({ add, not, all }, up, crates));
  expect(n(["Folk"], [], false).Jazz).toBe(4);
  expect(n(["Folk"], [], true)).toEqual({ Jazz: 1, "Hard Bop": 1, Folk: 2 });
  expect(n([], ["Electronic"], false)).toMatchObject({ Jazz: 3, Fusion: 1, Electronic: 2 });
});

test("a click adds, the next leaves out, the third clears", () => {
  const a = turn(PLAIN, "Jazz"), b = turn(a, "Jazz");
  expect([a.add, a.not, b.add, b.not]).toEqual([["Jazz"], [], [], ["Jazz"]]);
  expect(turn(b, "Jazz")).toEqual(PLAIN);
  expect(mixName({ add: ["Jazz", "Folk", "House"], not: ["Fusion"], all: false }, up)).toBe("Jazz, Folk or House without Fusion");
  expect([mixName(b, up), mixName(PLAIN, up)]).toEqual(["Everything without Jazz", "Everything"]);
});

test("bubbles fit the box, never overlap, and larger ones hold more", () => {
  const genres = Array.from({ length: 40 }, (_, i) => ({ name: ["Pop/Rock", "Electronic", "International", "Folk", "Stage & Screen"][i % 5] + (i > 4 ? ` ${i}` : ""), n: Math.ceil(1800 / (i + 1) ** 1.4) }));
  for (const [w, h, least] of [[590, 220, 6], [1080, 420, 15], [2900, 620, 30], [590, 600, 12]]) {
    const l = pack(genres, w, h);
    expect(l.length).toBeGreaterThanOrEqual(least);
    for (const [i, a] of l.entries()) {
      expect(Math.min(a.x - a.r, a.y - a.r, w - a.x - a.r, h - a.y - a.r)).toBeGreaterThan(-0.5);
      for (const b of l.slice(0, i)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(a.r + b.r);
    }
    expect(l[0].r).toBeGreaterThan(l.at(-1)!.r);
  }
  expect(pack([], 500, 500)).toEqual([]);
});

test("forgotten albums were played, but not lately", () => {
  const h = [p("a", "Bowie", "Low", 200), p("a", "Bowie", "Heroes", 90), p("b", "Bowie", "Heroes", 80), p("c", "Queen", "Greatest Hits", 100), p("c", "Queen", "Greatest Hits", 3)];
  expect(forgotten(albums, h, secs).map((a) => a.t)).toEqual(["Heroes", "Low"]);
});

test("genres hardly played come first, tiny ones not at all", () => {
  const of = new Map(Array.from({ length: 20 }, (_, i) => [i, i < 10 ? ["Jazz"] : i < 18 ? ["Folk"] : ["Polka"]]));
  expect(rare(of, new Set([0, 1, 2, 10]), 1)).toEqual(["Folk", "Jazz"]);
});

test("right now goes by the hour, and waits for enough plays", () => {
  const h = [...Array.from({ length: 12 }, (_, i) => p("x", "Bowie", "Low", i, 200, 15)), ...Array.from({ length: 30 }, (_, i) => p("y", "Queen", "Greatest Hits", i, 200, 8)), ...Array.from({ length: 6 }, (_, i) => p("y", "Queen", "Greatest Hits", i, 200, 14))];
  expect(rightNow(albums, h, now).map((a) => a.s)).toEqual(["Bowie", "Queen"]);
  expect(rightNow(albums, h.slice(0, 12), now)).toEqual([]);
});

test("begun albums have two songs heard, the latest first", () => {
  const h = [p("a", "Bowie", "Low", 9), p("B", "Bowie", "Low", 9), p("b", "Bowie", "Low", 8), p("c", "Bowie", "Heroes", 1), p("a", "ABBA", "Greatest Hits", 3), p("b", "ABBA", "Greatest Hits", 3)];
  expect(begun(albums, h).map((b) => [b.album.s, b.heard.size])).toEqual([["ABBA", 2], ["Bowie", 2]]);
});

test("who shares albums, and whole names stay whole", () => {
  const l: Item[] = [["One", "Miles, Coltrane"], ["Two", "Coltrane / Duke"], ["Three", "Earth, Wind & Fire"], ["Four", "Miles"]].map(([t, s], i) => ({ i, t, s }));
  const w = together(l, artist("Earth, Wind & Fire"));
  expect([...w.keys()].sort()).toEqual(["coltrane", "duke", "miles"]);
  expect([...w.get("coltrane")!.with].map(([n, a]) => [n, a[0].t])).toEqual([["Miles", "One"], ["Duke", "Two"]]);
});

test("albums alike: a small genre in common says more", () => {
  const m = alike(["Jazz", "Fusion"], new Map([[0, ["Jazz"]], [1, ["Jazz", "Fusion"]], [2, ["Fusion"]], [3, ["Folk"]]]), new Map([["Jazz", 900], ["Fusion", 30]]));
  expect([...m].sort((a, b) => b[1] - a[1]).map(([i]) => i)).toEqual([1, 2, 0]);
});

test("the latest additions first, without those of unknown date", () => {
  expect(latest(albums, [5, 0, 9, 7]).map((a) => a.t)).toEqual(["Low", "Heroes", "Greatest Hits"]);
  expect(latest(albums)).toEqual([]);
});

test("albums put forward take turns between reasons, and none comes twice", () => {
  const l = offers(albums, [p("x", "ABBA", "Greatest Hits", 100), p("y", "Bowie", "Low")], now, [secs - 5, 0, 0, 0]);
  expect(l.map((o) => o.album.i).sort()).toEqual([0, 1, 3]);
  expect(l[0]).toMatchObject({ album: { i: 1 }, why: "You haven’t played this since September." });
  expect(l[1]).toMatchObject({ album: { i: 0 }, why: "New in your library, and not played yet." });
  const low = albums.slice(2, 3).map((a) => ({ ...a, s: undefined }));
  expect(offers(low, [p("y", "Bowie", "Low")], now)).toHaveLength(1);
  expect(offers([], [], now)).toEqual([]);
});

test("when something was last played", () => {
  const at = (days: number) => p("", "", "", days, 0, 23).at;
  expect([at(0), at(1), at(3)].map((x) => lastOn(x, now))).toEqual(["today", "yesterday", "on Sunday"]);
  expect(lastOn(at(20), now)).toContain("December");
});

test("a genre's cover is typical of it, and nobody's twice", () => {
  const album = (i: number, t: string, s: string): Item => ({ i, t, s, k: `k${i}` });
  const l = [album(0, "Party Hits", "Pristine Karaoke"), album(1, "Sol", "Ana"), album(2, "Luna", "Ana"), album(3, "Mix", "Bo"), album(4, "Bare", "Cy")];
  const of = new Map([[0, ["Latin"]], [1, ["Latin"]], [2, ["Latin"]], [3, ["Pop", "Latin", "Rap"]], [4, ["Pop"]]]);
  for (let day = 0; day < 9; day++) {
    const f = faces(l, of, new Map(), day);
    expect(["k1", "k2"]).toContain(f.get("Latin"));
    expect(f.get("Rap")).toBe("k3");
    expect(f.get("Pop")).toBe("k4");
  }
  // A stand-in is better than nothing.
  expect(faces([l[0]], of, new Map(), 1).get("Latin")).toBe("k0");
});

test("small genres go under the large one, however deep, and large ones with little inside together", () => {
  const up = new Map([["Indie", "Pop"], ["Shoegaze", "Indie"], ["Synth", "Pop"], ["Teen", "Pop"], ["Bop", "Jazz"]]), names = ["Pop", "Indie", "Synth", "Jazz", "Shoegaze", "Teen", "Bop", "Folk"];
  expect(sections({ names, n: new Map([["Pop", 9]]), up })).toEqual({ large: [{ name: "Pop", n: 9, l: ["Indie", "Synth", "Shoegaze", "Teen"] }], rest: ["Jazz", "Bop", "Folk"] });
});

test("the closest are those played by the same people, then those in the same rare genre", () => {
  const l: Item[] = [{ i: 0, t: "Hits", s: "Broad" }, { i: 1, t: "Neon", s: "Rare" }, { i: 2, t: "Night", s: "Near" }, { i: 3, t: "Far", s: "Other" }, ...Array.from({ length: 20 }, (_, n) => ({ i: n + 4, t: `x${n}`, s: `y${n}` }))];
  const of = new Map([[0, ["Rock"]], [1, ["Synthwave"]], [3, ["Jazz"]], ...l.slice(4, 14).map((a) => [a.i, ["Rock"]] as [number, string[]])]);
  const got = closest(l, ["Rock", "Synthwave"], of, new Map([["Rock", 11], ["Synthwave", 1], ["Jazz", 1]]), [{ id: "", name: "Near", score: 0.1 }], new Map());
  expect(got.map((x) => x.a.s).slice(0, 3)).toEqual(["Near", "Rare", "Broad"]);
  expect(got.some((x) => x.a.s === "Other")).toBe(false);
});
