import { expect, test } from "vitest";
import { fold, heardBy, inLine, judge, likeness, namesakes, NOGENRES, once, peopleIn, pictures, together, whoIs, type Genres, type Said, type Verdicts } from "./artists";
import { credits, onlyOnes } from "./finding";
import { artistsIn, fitting, kindsOf, tell, waiting } from "./tally";
import type { Item, Play } from "./types";

const artist = (i: number, t: string, n = 1, k?: string): Item => ({ i, t, s: `${n} Album${n === 1 ? "" : "s"}`, k, h: "list" });
const album = (t: string, s: string, k = `cover ${t} ${s}`): Item => ({ i: 0, t, s, k, h: "list" });
const about: Record<string, string[]> = { Sol: ["R&B", "Soul", "Dream Pop"], Luna: ["R&B", "Soul", "Dream Pop"], Porch: ["Folk", "Old Folk"], Warehouse: ["Electronic", "Techno"], Hall: ["Pop/Rock"], Yard: ["Pop/Rock"], Big: ["Pop/Rock", "Indie"], Small: ["Pop/Rock", "Indie"] };
const g: Genres = { of: (a) => about[a.t] ?? [], up: new Map([["Soul", "R&B"], ["Dream Pop", "Pop/Rock"], ["Old Folk", "Folk"], ["Techno", "Electronic"], ["Indie", "Pop/Rock"]]), n: new Map([["R&B", 300], ["Soul", 40], ["Dream Pop", 60], ["Old Folk", 8], ["Techno", 9], ["Pop/Rock", 500], ["Indie", 250]]), all: 1000 };
const of = (l: Item[], pages: Item[][], own = pictures(l), genres = g) => judge(l, own, pages, genres).of;
const two = (t: string, u = t) => [artist(0, t), artist(1, u)];

test("names that differ only in capitals, accents, The and &", () => {
  expect(likeness("The Night Owls")).toBe(likeness("night owls"));
  expect(likeness("Simon & Garfunkel")).toBe(likeness("Simon and Garfunkel"));
  expect(likeness("Beyoncé")).toBe(likeness("BEYONCE"));
  expect(likeness("¿Téo?")).not.toBe(likeness("Teo"));
  expect([...namesakes([artist(0, "Various Artists"), artist(1, "Various Artists"), artist(2, "A"), artist(3, "a")]).keys()]).toEqual(["a"]);
});

test("the same artist needs a clear reason", () => {
  expect(of(two("¿Téo?"), [[album("Sol", "¿Téo?")], [album("Luna", "¿Téo?")]])).toEqual([0, 0]);
  expect(of(two("Dan Smith"), [[album("Porch", "Dan Smith")], [album("Warehouse", "Dan Smith")]])).toEqual([0, 1]);
  // Only a large genre, or nothing known at all, isn't one.
  expect(of(two("A"), [[album("Hall", "A")], [album("Yard", "A")]])).toEqual([0, 1]);
  expect(of(two("A"), [[album("Big", "A")], [album("Small", "A")]])).toEqual([0, 1]);
  expect(of(two("A"), [[], []], new Map(), NOGENRES)).toEqual([0, 1]);
  // Somebody they both made something with, or the very same album.
  expect(of(two("A"), [[album("x", "A, Willow")], [album("y", "Willow, A")]])).toEqual([0, 0]);
  expect(of(two("A"), [[album("x", "Various Artists")], [album("y", "Various Artists")]])).toEqual([0, 1]);
  expect(of(two("A"), [[album("Paper Moons", "A", "1")], [album("Paper Moons", "A", "2")]])).toEqual([0, 0]);
  expect(of(two("A"), [[album("Greatest Hits", "A", "1")], [album("Greatest Hits", "A", "2")]])).toEqual([0, 1]);
  expect(of(two("Dan Smith"), [[album("Dan Smith", "Dan Smith", "1")], [album("Dan Smith", "Dan Smith", "2")]])).toEqual([0, 1]);
});

test("only a picture of Roon's own says it's them", () => {
  const l = [artist(0, "A", 1, "p"), artist(1, "A", 1, "p"), artist(2, "A", 1, "tidal_artist_1"), artist(3, "A", 1, "tidal_artist_1"), artist(4, "A", 1, "c"), artist(5, "A", 1, "c")];
  const own = pictures(l, [4, 5]);
  expect([...own]).toEqual([[0, "p"], [1, "p"]]);
  expect(of(l, l.map(() => []), own)).toEqual([0, 0, 2, 3, 4, 5]);
});

const list = [artist(0, "Abba"), artist(1, "¿Téo?", 1, "t1"), artist(2, "¿Téo?", 2, "t2"), artist(3, "Dan Smith", 2, "d1"), artist(4, "Dan Smith", 1, "d2"), artist(5, "Night Owls", 3), artist(6, "The Night Owls", 1)];
const own = pictures(list), pages = [[album("Sol", "¿Téo?")], [album("Luna", "¿Téo?"), album("Luna II", "¿Téo?")]], smiths = [[album("Porch", "Dan Smith"), album("Barn", "Dan Smith")], [album("Warehouse", "Dan Smith")]];
const known: Verdicts = { [likeness("¿Téo?")]: judge(list.slice(1, 3), own, pages, g), [likeness("Dan Smith")]: judge(list.slice(3, 5), own, smiths, g), "night owls": { who: [{ t: "Night Owls", al: ["Hoot"] }, { t: "The Night Owls", al: ["Late"] }], of: [0, 0] } };
const shown = fold(list, own, known, []);
const brief = (l: Item[]) => l.map((a) => `${a.t} ${a.s}`);

test("one of each, with everything together", () => {
  expect(brief(shown)).toEqual(["Abba 1 Album", "¿Téo? 3 Albums", "Dan Smith 2 Albums", "Dan Smith 1 Album", "Night Owls 4 Albums"]);
  expect(shown[1].same?.map((x) => x.i)).toEqual([2, 1]);
  expect(shown[1].k).toBe("t2");
  // Not looked at yet, or about other entries: as Roon has it.
  expect(fold(list, own, {}, [])).toBe(list);
  expect(fold(list, new Map([[1, "new"]]), { [likeness("¿Téo?")]: known[likeness("¿Téo?")] }, [])).toBe(list);
});

test("a real picture goes before one that was found or lent", () => {
  const l = [artist(0, "A", 3, "cover"), artist(1, "A", 2, "tidal_artist_1"), artist(2, "A", 1, "roon")], v = (n: number) => ({ a: { who: l.slice(0, n).map((x) => ({ t: "A", k: pictures(l, [0]).get(x.i), al: [] })), of: [0, 0, 0].slice(0, n) } });
  expect(fold(l, pictures(l, [0]), v(3), [])[0].k).toBe("roon");
  expect(fold(l.slice(0, 2), pictures(l.slice(0, 2), [0]), v(2), [])[0].k).toBe("tidal_artist_1");
});

test("joined and separated by hand, also after the list has moved", () => {
  const groups = namesakes(list), who = (n: number) => whoIs(list[n], own, known, groups), say = (a: number, b: number, same: boolean): Said => ({ a: who(a), b: who(b), same });
  const by = [say(1, 2, false), say(3, 4, true), say(0, 5, true)];
  expect(brief(fold(list, own, known, by))).toEqual(["¿Téo? 1 Album", "¿Téo? 2 Albums", "Dan Smith 3 Albums", "Night Owls 5 Albums"]);
  const moved = [artist(0, "Aaa"), ...list.map((a) => ({ ...a, i: a.i + 1 }))];
  expect(brief(fold(moved, pictures(moved), known, by))).toEqual(["Aaa 1 Album", "¿Téo? 1 Album", "¿Téo? 2 Albums", "Dan Smith 3 Albums", "Night Owls 5 Albums"]);
  // Merged in Roon in the meantime: nothing left to say.
  expect(brief(fold(list.slice(0, 2), own, known, by))).toEqual(["Abba 1 Album", "¿Téo? 1 Album"]);
});

const play = (a: string, al: string, at = 1): Play => ({ t: "x", a, al, z: "", at });
test("plays go to the right person", () => {
  const p = peopleIn(shown), h = [play("¿Téo?", "Sol"), play("¿Téo?", "Luna", 5), play("Dan Smith", "Warehouse"), play("Dan Smith", "Porch"), play("Dan Smith", "Barn"), play("The Night Owls, Abba", "Late")];
  expect(p.who("dan smith", "Warehouse")?.i).toBe(4);
  expect(p.who("Dan Smith")?.i).toBe(3);
  expect(inLine(p, "The Night Owls, Abba").map((a) => a.t)).toEqual(["Night Owls", "Abba"]);
  expect(credits("The Night Owls, Someone", p.names)).toEqual(["Night Owls", "Someone"]);
  expect([...heardBy(h, shown)].map(([k, x]) => [k, x.n, x.last])).toEqual([["2", 2, 5], ["4", 1, 1], ["3", 2, 1], ["5", 1, 1], ["0", 1, 1]]);
  // Stats counts all their names together, and keeps two people with one name apart, on their own pages too.
  const none = { of: new Map<number, string[]>(), n: new Map<string, number>(), up: new Map<string, string>(), names: [] };
  const lib = { albums: [album("Porch", "Dan Smith"), album("Warehouse", "Dan Smith")].map((a, i) => ({ ...a, i })), known: p.names, people: p, genres: none, kinds: kindsOf(none) }, all = tell(h, lib), top = artistsIn(all);
  expect(top.map((x) => `${x.t} ${x.n}`).sort()).toEqual(["Abba 1", "Dan Smith 1", "Dan Smith 2", "Night Owls 1", "¿Téo? 2"]);
  expect(top.map((x) => all.filter(fitting([x.cut], {}, all, p)).length)).toEqual(top.map((x) => x.n));
  expect(waiting(lib.albums, new Set(), top.find((x) => x.t === "Dan Smith" && x.n === 1)!.cut, lib)?.l.map((a) => a.t)).toEqual(["Warehouse"]);
  expect(onlyOnes([album("Sol", "¿Téo?"), album("Luna", "¿Téo?"), album("Warehouse", "Dan Smith"), album("Porch", "Dan Smith"), album("Barn", "Dan Smith")], shown).map((a) => a.t)).toEqual(["Warehouse"]);
});

test("search results and pages have each once too", () => {
  const found = [{ ...list[1], i: 0 }, { ...list[4], i: 1 }, { ...list[2], i: 2 }, { ...album("¿Téo?", "¿Téo?", "t1"), i: 3 }], out = once(found, shown);
  expect(brief(out)).toEqual(["¿Téo? 3 Albums", "Dan Smith 1 Album", "¿Téo? ¿Téo?"]);
  expect(out[0].at).toEqual({ h: "artists", path: [{ i: 2, t: "¿Téo?", s: "2 Albums" }] });
  expect(once(found, list)).toBe(found);
  expect(together([{ items: [album("Sol", "x"), album("Luna", "x")] }, { items: [album("Luna", "x"), album("New", "x")] }]).map((i) => `${i.i} ${i.t}`)).toEqual(["0 Sol", "1 Luna", "2 New"]);
});

test("quick with thousands of artists", () => {
  const many = Array.from({ length: 12000 }, (_, i) => artist(i, `Artist ${i % 11900}`)), v: Verdicts = {};
  for (const [k, l] of namesakes(many)) v[k] = { who: l.map((x) => ({ t: x.t, al: [`a${x.i}`] })), of: [0, 0] };
  const from = performance.now(), l = fold(many, new Map(), v, []);
  heardBy(Array.from({ length: 20000 }, (_, i) => play(`Artist ${i % 11900}`, "")), l);
  expect(l.length).toBe(11900);
  console.log(`12,000 artists and 20,000 plays: ${Math.round(performance.now() - from)} ms`);
  expect(performance.now() - from).toBeLessThan(1500);
});
