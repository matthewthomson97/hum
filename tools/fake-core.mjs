// A pretend Roon Server, for development and tests: the extension API (websocket and covers) on
// FAKE_PORT (9330), and just enough of the signal path connection on FAKE_PORT + 2.
// Everything in its library is made up. It is strict where Roon is: browse keys die when their
// session moves on, lists load at most 100 at a time, and playing needs a zone.
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import { createHash } from "node:crypto";
import { WebSocketServer } from "ws";

const PORT = Number(process.env.FAKE_PORT ?? 9330);
const ALBUMS = Number(process.env.FAKE_ALBUMS ?? 640);
const SPEED = Number(process.env.FAKE_SPEED ?? 1);
const STUBBORN = !!process.env.FAKE_STUBBORN; // a paused room ignores seek and previous
// Answers that take their time, in milliseconds: FAKE_SLOW="pause_all:2500,browse:300".
const LATE = new Map((process.env.FAKE_SLOW ?? "").split(",").filter(Boolean).map((x) => x.split(":")));
const APPROVE = Number(process.env.FAKE_APPROVE ?? 0); // ms before the extension is "enabled"
const CORE_ID = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";

// Real names, to try the mood playlists with: a file with [{ title, artist, genre, tracks: ["…"] }].
const REAL = process.env.FAKE_LIBRARY && JSON.parse(fs.readFileSync(process.env.FAKE_LIBRARY, "utf8"));

// ---- Made-up music ----
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const FIRST = "Ida,Marlow,Hester,Delroy,Kasumi,Lou,Anouk,Tomas,Priya,Fenn,Odile,Rafe,Sunniva,Jonah,Mireille,Oskar,Tamsin,Bao,Celeste,Wim".split(",");
const LAST = "Lund,Pike,Vance,Finch,Drive,Tillery,Brandt,Okafor,Sayle,Quill,Arden,Moss,Reyes,Holloway,Strand,Vetter,Nakano,Bell,Ferreira,Dunmore".split(",");
const BAND = ["Static", "Pale Antlers", "Void Choir", "Sugar Riot", "The Yes Men Choir", "Hollis Chamber Players", "Night Ferry", "Glass Harbour", "Tin Parade", "Low Tide Radio"];
const W1 = "Long,Red,Quiet,Wet,Paper,Second,Northern,Hollow,Golden,Slow,Electric,Broken,Early,Distant,Velvet,Salt,Winter,Open,Silver,Lost".split(",");
const W2 = "Rooms,Neon,Mile,Letters,Harbour,Sundays,Machines,Weather,Gardens,Signals,Hours,Rivers,Windows,Maps,Engines,Lanterns,Tides,Postcards,Orchards,Highways".split(",");
const W3 = "Door Two,Hold the Line Open,Fuse,Kitchen Early,Stairwell,The Long Window,Understory,Snow Line,Mast Year,Last Tram,Umbrella Weather,Arcade Closing,Gas Food Nothing,Cavity,Pollen Count,Sweet Tooth,Dear Rosalind,Flatwound,Postmark,Eighth and Rain,Off Duty,Medallion,Washboard,No Shoulder,Undertow,Half a Moon,Carousel,Blue Wire,Ferry Song,Little Engine".split(",");
const GENRES = REAL ? [...new Set(REAL.map((a) => a.genre))] : ["Jazz", "Electronic", "Pop/Rock", "Classical", "Folk", "R&B", "Ambient", "International"];
// Smaller genres inside the larger ones, as Roon has them.
const INSIDE = { Jazz: ["Hard Bop", "Fusion", "Vocal Jazz", "Free Jazz"], Electronic: ["House", "Techno", "Downtempo", "IDM"], "Pop/Rock": ["Alternative/Indie Rock", "Art Rock", "Singer/Songwriter", "Punk", "Dream Pop"], Classical: ["Chamber Music", "Piano", "Orchestral"], Folk: ["Traditional Folk", "Contemporary Folk"], "R&B": ["Soul", "Funk"], International: ["Afrobeat", "Brazilian"] };
// Bigger libraries have more of them: FAKE_GENRES=40.
for (let i = 0; GENRES.length < Number(process.env.FAKE_GENRES ?? 8); i++) GENRES.push(["Blues", "Country", "Reggae", "Rap", "Stage & Screen", "New Age", "Religious", "Latin", "Easy Listening", "Avant-Garde", "Children's", "Comedy/Spoken", "Holiday"][i] ?? `Genre ${i}`);
// As many genres, as deep, and as uneven as a real library has them: FAKE_DEEP=1.
const DEEP = !!process.env.FAKE_DEEP, BIG = { "Pop/Rock": 2631, Electronic: 732, Rap: 502, "R&B": 454, "Stage & Screen": 34, Country: 27, Latin: 11, Folk: 10, International: 9, Jazz: 5, Reggae: 3, "New Age": 3, Religious: 2, Holiday: 2, Vocal: 2, Classical: 1, Blues: 1, "Children's": 0, "Easy Listening": 0, "Avant-Garde": 0, "Comedy/Spoken": 0 };
if (DEEP) {
  const put = (g, l) => (INSIDE[g] = l.split(","));
  for (const g of Object.keys(INSIDE)) delete INSIDE[g];
  GENRES.splice(0, GENRES.length, ...Object.keys(BIG));
  put("Pop/Rock", "Alternative/Indie Rock,Pop,Dance-Pop,Contemporary Pop/Rock,Contemporary Singer/Songwriter,Teen Pop,Adult Contemporary,Social Media Pop,Dance-Rock,Synth Pop,Album Rock,Soft Rock,Hard Rock,Heavy Metal,Post-Grunge,Pop Idol,Punk/New Wave,AM Pop,Blues-Rock,Euro-Pop,Singer/Songwriter,Psychedelic/Garage,American Trad Rock,Aussie Rock,Prog-Rock,Asian Pop,Rock & Roll,Arena Rock,Neo-Prog,British Trad Rock,Country-Rock,Early Pop/Rock,Art Rock,Roots Rock,Jazz-Rock,Rap-Rock,Baroque Pop,Heartland Rock,Detroit Rock,Folk-Rock,Instrumental Rock,Brill Building Pop,Jam Bands,Southern Rock,Bright Side,Glam Rock,Proto-Punk,Latin Rock,Teen Idols,Retro-Rock,Pub Rock,Euro-Disco,Indipop,International Pop,Experimental,British Folk-Rock");
  put("Alternative/Indie Rock", "Indie Pop,Alternative Pop/Rock,Indie Electronic,Indie Rock,Alternative Singer/Songwriter,Britpop,Dream Pop,Grunge,Shoegaze,Lo-Fi,Emo,Chamber Pop,Indie Folk,Post-Rock,Punk Revival");
  put("Electronic", "House,Club/Dance,Electronica,Downtempo,Ambient,Techno,Left-Field House,EDM,Trip-Hop,Deep House,Trance,IDM,Progressive House,Dubstep,Drum'n'Bass,Garage,Tropical House,Tech-House,Electro,Big Beat,Microhouse,Experimental Electronic");
  put("Rap", "Contemporary Rap,Pop-Rap,Alternative Rap,Southern Rap,Trap,West Coast Rap,East Coast Rap,Hardcore Rap,Underground Rap,Gangsta Rap,Midwest Rap,Jazz-Rap,Golden Age,British Rap,Cloud Rap,Old-School Rap");
  put("R&B", "Contemporary R&B,Alternative R&B,Neo-Soul,Soul,Urban,Funk,Disco,Quiet Storm,Motown,New Jack Swing,Adult Contemporary R&B,Retro-Soul");
  put("Stage & Screen", "Soundtracks,Film Score,Original Score,Musicals,Video Game Music");
  put("Country", "Contemporary Country,Country-Pop,Americana,Traditional Country,Alternative Country");
  put("International", "Afrobeats,African,Scandinavian"), put("Latin", "Latin Pop,Reggaeton,Latin Urban"), put("Folk", "Contemporary Folk,Indie Folk Revival"), put("Jazz", "Contemporary Jazz,Vocal Jazz");
}
const artists = [...BAND, ...FIRST.flatMap((f, i) => [0, 7].map((k) => `${f} ${LAST[(i + k) % LAST.length]}`))];
// Mostly single saved songs, by several hundred people, some with very long names and credits: FAKE_ONE=1.
const ONE = !!process.env.FAKE_ONE;
if (ONE) artists.push(...FIRST.flatMap((f) => LAST.map((l) => `${f} ${l}`)).filter((a) => !artists.includes(a)));
const FORMATS = [["FLAC", 44100, 16], ["FLAC", 96000, 24], ["FLAC", 192000, 24], ["FLAC", 48000, 24], ["ALAC", 44100, 16], ["MP3 320kbps", 44100, 16]];
const seen = new Set();
const albums = [];
while (albums.length < ALBUMS) {
  let t = `${pick(W1)} ${pick(W2)}`;
  // Every fortieth is by two artists.
  const a = pick(artists) + (albums.length % 40 === 7 ? `, ${artists[((albums.length / 8) | 0) % artists.length]}` : "");
  if (seen.has(t + a)) t += ` (${["Deluxe", "Live", "Remastered", "Volume Two"][albums.length % 4]})`;
  if (seen.has(t + a)) continue;
  seen.add(t + a);
  const key = `c${String(albums.length).padStart(5, "0")}`;
  const n = ONE && albums.length % 7 ? 1 : 4 + Math.floor(rnd() * 10);
  if (ONE && albums.length % 23 === 4) t = `${t}: The Complete Recordings and Everything Else They Left Behind in the ${pick(W1)} House, 1994–2011 (Expanded 30th Anniversary Edition)`;
  const album = { title: t, artist: a, key, genre: GENRES[Math.floor(rnd() ** 1.9 * GENRES.length)], format: pick(FORMATS), tracks: [] };
  for (let i = 0; i < n; i++) album.tracks.push({ title: `${pick(W3)}${i > 7 ? ` ${i}` : ""}`, artist: a, album: t, key, len: 120 + Math.floor(rnd() * 260), format: album.format });
  if (ONE && albums.length % 9 === 2) album.tracks[0].title = "The Long Way Back to Where We Started Before Anybody Knew What Any of It Was For (Extended Version) [feat. Night Ferry & Glass Harbour]";
  if (ONE && albums.length % 5 === 3) for (const t of album.tracks) t.artist = `Producer ${pick(LAST)}, ${a}, ${pick(FIRST)} ${pick(LAST)}, ${pick(FIRST)} ${pick(LAST)}, ${pick(FIRST)} ${pick(LAST)}`;
  // Some are in two genres, and most are in a smaller one too.
  const n1 = albums.length, second = n1 % 3 ? [] : [GENRES[(GENRES.indexOf(album.genre) + 1 + (n1 % 4)) % GENRES.length]];
  album.genres = [album.genre, ...second];
  for (const g of [...album.genres]) if (INSIDE[g] && n1 % 5) album.genres.push(INSIDE[g][Math.floor((n1 % INSIDE[g].length) * ((n1 % 7) / 6))]);
  // By artist, so that somebody's albums are mostly in the same ones.
  if (DEEP) {
    const by = artists.indexOf(a.split(", ")[0]), own = (n) => createHash("md5").update(`${by} ${n}`).digest().readUInt32LE() / 2 ** 32, few = (l, x) => l[Math.floor(l.length * x ** 2.2)];
    album.genres = GENRES.filter((g, i) => own(i + 1) * 0.8 + rnd() * 0.2 < BIG[g] / 4169 || (!i && by % 9 === 0)), album.genre = album.genres[0];
    for (let i = 0; i < album.genres.length; i++) if (INSIDE[album.genres[i]]) for (let n = 0; n < 2; n++) album.genres.push(few(INSIDE[album.genres[i]], own(50 + i + n) * 0.7 + rnd() * 0.3));
    album.genres = [...new Set(album.genres)];
  }
  albums.push(album);
}
// Some are there twice or three times, as Roon does with versions, and two only share a name: FAKE_TWICE=1.
if (process.env.FAKE_TWICE) {
  const again = (n, k, tracks) => albums.push({ ...albums[n], key: k, tracks: tracks ?? albums[n].tracks });
  again(0, "c90000"), again(0, "c90001"), again(5, "c90002", [...albums[5].tracks.slice(2), ...albums[6].tracks.slice(0, 5)]), again(9, "c90003", albums[30].tracks.map((t, i) => ({ ...t, title: `Other ${i}` })));
}
if (REAL) {
  albums.length = 0;
  REAL.forEach((a, i) => {
    const key = `c${String(i).padStart(5, "0")}`;
    albums.push({ ...a, genres: [a.genre], key, format: FORMATS[0], tracks: a.tracks.map((title) => ({ title, artist: a.artist, album: a.title, key, len: 200, format: FORMATS[0] })) });
  });
}
// What TIDAL would have and the library doesn't: only search finds these.
const OUTSIDE = ["Paper Lions", "Orla Finnegan", "The Slow Clocks", "Mira Tan", "Copper Coast", "Juno Abbey", "Dust & Daughters", "Hal Verity", "Sea Legs", "Ines Marchetti", "Tall Weeds", "Nine Mile Radio", "Fable House", "Rosa Quint", "Dan Smith"];
/** Several artists have this name. */
const NAMESAKE = "Dan Smith";
const beyond = OUTSIDE.map((a, i) => ({ title: `${W1[(i * 3) % 20]} ${W2[(i * 7) % 20]}`, artist: a, key: `c${90000 + i * 7}` }))
  .concat(artists.slice(0, 7).map((a, i) => ({ title: `${W1[(i * 5 + 2) % 20]} ${W2[(i * 3 + 1) % 20]} II`, artist: a, key: `c${91000 + i * 11}` })))
  .map((a) => ({ ...a, tracks: [1, 2, 3, 4].map((n) => ({ title: pick(W3), artist: a.artist, album: a.title, key: a.key, len: 200 + n, format: FORMATS[0] })) }));
// An album of which the library has two songs, a single from an album, and one that's on no album.
if (process.env.FAKE_TWICE) {
  const whole = albums.find((a, i) => i > 50 && a.tracks.length > 11), of = albums.find((a) => a !== whole && a.tracks.length === 8);
  beyond.push({ ...whole, key: "c95000" });
  whole.tracks = [whole.tracks[2], whole.tracks[6]].map((t) => ({ ...t }));
  const single = (title, artist, key) => albums.push({ ...of, title, artist, key, tracks: [{ ...of.tracks[0], title, artist, album: title, key }] });
  single(of.tracks[3].title, of.artist, "c95001"), single("Nowhere Else", artists[3], "c95002");
  // One song of an album, where search has a page with both versions of it: Roon with "Chapter II".
  const b = albums.find((a, i) => i > 80 && a !== whole && a !== of && a.tracks.length > 10);
  b.whole = { ...b, key: "c95003" }, b.tracks = [{ ...b.tracks[1], n: 2 }];
  console.log("one song of:", b.title);
  console.log("partly here:", whole.title, "| single:", of.tracks[3].title, "from", of.title);
}
// Two songs of an album are in the library, and the whole one looks the same in search, which finds
// nothing with "(Deluxe)" in it: FAKE_PART=1. With FAKE_PART=2 the whole one isn't there at all.
const PART = Number(process.env.FAKE_PART ?? 0);
if (PART) {
  const a = albums.find((a, i) => i > 60 && a.tracks.length > 11);
  a.title += " (Deluxe)", a.tracks = a.tracks.map((t, i) => ({ ...t, album: a.title, artist: i === 2 ? `${t.artist}, ${artists[4]}` : t.artist }));
  if (PART === 1) beyond.push({ ...a });
  a.tracks = [{ ...a.tracks[0], n: 1 }, { ...a.tracks[2], n: 3 }];
  console.log("two songs of:", a.title, "by", a.artist);
}
// Artists that Roon has twice, and people who only share a name: FAKE_SAME=1. `entry` says whose it is.
if (process.env.FAKE_SAME) {
  const add = (artist, entry, title, genres) => {
    const key = `c${97000 + albums.length}`;
    albums.push({ title, artist, entry, key, genre: genres[0], genres, format: FORMATS[0], tracks: [1, 2, 3, 4].map((n) => ({ title: `${title} ${n}`, artist, album: title, key, len: 200 + n, format: FORMATS[0] })) });
  };
  add("¿Téo?", 1, "Sol", ["R&B", "Soul", "Pop/Rock", "Dream Pop"]), add("¿Téo?", 2, "Luna Park", ["R&B", "Soul", "Pop/Rock", "Dream Pop"]), add("¿Téo?", 2, "Mañana Blue", ["R&B", "Soul"]);
  add("Dan Smith", 1, "Porch Songs", ["Folk", "Traditional Folk"]), add("Dan Smith", 1, "Barn Door", ["Folk", "Contemporary Folk"]), add("Dan Smith", 2, "Warehouse", ["Electronic", "Techno"]);
  add("The Night Owls", 1, "Hoot", ["Jazz", "Fusion", "Vocal Jazz"]), add("Night Owls", 1, "Late Flight", ["Jazz", "Fusion", "Vocal Jazz"]);
  add("Rosé", 1, "Pink Hour", ["Pop/Rock", "Punk"]), add("Rose", 1, "Thorns", ["Classical", "Piano"]);
  // Nothing says whether these are the same.
  add("Juno Vale", 1, "Atlas", ["Pop/Rock"]), add("Juno Vale", 2, "Meridian", ["Ambient"]);
}
// Songs on somebody else's album: FAKE_GUEST=1. Roon names everybody who worked on them, and TIDAL (`tidal`)
// only who's on them. One was saved by itself, one is there because its album is.
if (process.env.FAKE_GUEST) {
  const add = (title, artist, songs) => {
    const key = `c${98000 + albums.length}`;
    albums.push({ title, artist, key, genre: GENRES[0], genres: [GENRES[0]], format: FORMATS[0], tracks: songs.map(([title, artist, tidal]) => ({ title, artist, tidal, album: title, key, len: 200, format: FORMATS[0] })) });
  };
  add("Aa Harbour Street", "Night Ferry", [["Saved Duet", "Rafe Lund, Night Ferry, Vesper Lane", ["Night Ferry", "Vesper Lane"]]]);
  add("Aa Lantern Road", "Night Ferry", [["Opening", "Night Ferry"], ["Album Duet", "Night Ferry, Vesper Lane", ["Night Ferry", "Vesper Lane"]], ["Written Together", "Vesper Lane, Night Ferry", ["Night Ferry"]]]);
  add("Zz Own Record", "Vesper Lane", [["Her Own", "Vesper Lane"]]);
}
// Roon sorts by title, ignoring case.
albums.sort((x, y) => x.title.localeCompare(y.title));
const playlists = ["Sunday, slowly", "Loud ones", "Driving after dark", "Dinner", "Headphones only", "New to me", "Rain", "Kitchen dancing", "Deep focus", "Best of 2026", "Road trip", "Late"].map((title, i) => {
  const tracks = Array.from({ length: 8 + i * 13 }, () => pick(pick(albums).tracks));
  return { title, tracks };
});
// Every third album is MQA, though its format doesn't say so, and a playlist has some of it: FAKE_MQA=1.
const MQA = (t) => !!process.env.FAKE_MQA && [...t.album].reduce((n, c) => n + c.charCodeAt(0), 0) % 3 === 0;
if (process.env.FAKE_MQA) playlists.push({ title: "MQA", tracks: albums.flatMap((a) => a.tracks.filter(MQA)).slice(0, 60) });
// Named after a time, and brought into TIDAL together except for the newest.
// FAKE_YEARS=1 is an account that goes back years: playlists for every half year since 2018, those
// up to the middle of 2022 brought in on one day, few saved albums, a saved song of nearly every one, and ten mixes.
const YEARS = !!process.env.FAKE_YEARS, halves = Array.from({ length: 18 }, (_, i) => ({ y: 2026 - (i >> 1), h: 1 - (i % 2) }));
const times = (YEARS ? halves.map(({ y, h }) => `H${h + 1} ${y % 100}`) : ["H2 2026", "H1 2026", "H2 2025", "H1 2025", "H2 2023", "H1 2021"]).map((title, i) => ({ title, tracks: Array.from({ length: YEARS ? 90 : 24 + i * 6 }, (_, n) => { const a = albums[(i * 397 + n * 53) % albums.length]; return a.tracks[n % a.tracks.length]; }) }));
const BROUGHT = Date.UTC(2022, 8, 14, 5), added = (i, n) => { const { y, h } = halves[i % 18]; return new Date(y < 2022 || (y === 2022 && !h) ? BROUGHT + n * 1000 : Date.UTC(y, h * 6 + (n % 6), 1 + (n % 27))).toISOString(); };
playlists.push(...times);
// A very long one, with a cover on TIDAL only: FAKE_LONG=6475.
const LONG = Number(process.env.FAKE_LONG ?? 0);
if (LONG) playlists.push({ title: "Everything", tracks: Array.from({ length: LONG }, (_, n) => { const a = albums[(n * 7) % albums.length]; return { ...a.tracks[n % a.tracks.length], title: `${a.tracks[n % a.tracks.length].title} ${n}` }; }) });
// Roon has no picture for these.
const BARE = ["Dinner", "Late", "Everything"];
const stations = ["Radio Paradise", "FIP", "KEXP", "Double J", "BBC Radio 6 Music"];

// Every fifth album and every third artist without a picture in Roon: FAKE_BARE=1. TIDAL has the
// albums', and those of half the artists.
const noArt = new Set(process.env.FAKE_BARE ? albums.filter((_, i) => i % 5 === 1) : []), noFace = new Set(process.env.FAKE_BARE ? artists.filter((_, i) => i % 3 === 0) : []);
const noKeys = new Set([...noArt].map((a) => a.key)), shownKey = (t) => (noKeys.has(t.key) ? null : t.key);
const faced = (a) => artists.indexOf(a) % 2 === 0;

// ---- Browsing ----
const actions = (tracks, extra = []) => ({
  hint: "action_list",
  title: "Play",
  items: () => ["Play Now", ...extra, "Add Next", "Queue", "Start Radio"].map((t) => ({ title: t, hint: "action", run: (zone) => act(zone, t, tracks) })),
});
// Pictures that are named but can't be had, for every fourth cover: FAKE_BROKEN=1 for an error,
// FAKE_BROKEN=2 for a fine answer with nothing in it.
const BROKEN = Number(process.env.FAKE_BROKEN ?? 0);
// Lists name a song's writers and producers too, as Roon's do, and what's playing doesn't: FAKE_CREDITS=1.
const CREDITS = !!process.env.FAKE_CREDITS, credited = ({ title: t, artist: a }) => (CREDITS && t.length % 3 ? (t.length % 3 === 1 ? `Jo Writer, ${a}, Al Producer` : `${a}, Jo Writer`) : a);
const trackItem = (t, n) => ({ title: n ? `${n}. ${t.title}` : t.title, subtitle: `[[1|${credited(t)}]]`, image_key: t.key, hint: "action_list", open: () => ({ ...actions([t]), title: t.title }) });
const albumPage = (a) => ({ title: a.title, subtitle: a.artist, image_key: noArt.has(a) ? null : a.key, items: () => [{ title: "Play Album", hint: "action_list", open: () => actions(a.tracks, ["Shuffle"]) }, ...a.tracks.map((t, i) => trackItem(t, t.n ?? i + 1))] });
const albumItem = (a, nested) => ({ title: a.title, subtitle: a.artist, image_key: noArt.has(a) ? null : a.key, hint: "list", open: () => (nested ? { title: a.title, items: () => [albumItem(a), ...(a.whole ? [albumItem(a.whole)] : [])] } : albumPage(a)) });
const artistItem = (name, entry) => {
  const mine = () => (OUTSIDE.includes(name) ? beyond : albums).filter((a) => a.artist === name && a.entry === entry);
  return { title: name, subtitle: `${mine().length} Albums`, image_key: noFace.has(name) ? null : mine()[0]?.key, hint: "list", open: () => ({ title: name, items: () => [{ title: "Play Artist", hint: "action_list", open: () => actions(mine().flatMap((a) => a.tracks), ["Shuffle"]) }, ...mine().map((a) => albumItem(a))] }) };
};
const playlistItem = (p) => ({ title: p.title, subtitle: `${p.tracks.length} Tracks`, image_key: BARE.includes(p.title) ? null : p.tracks[0].key, hint: "list", open: () => ({ title: p.title, subtitle: `${p.tracks.length} Tracks`, items: () => [{ title: "Play Playlist", hint: "action_list", open: () => actions(p.tracks, ["Shuffle"]) }, ...p.tracks.map((t) => trackItem(t))] }) });
const list = (title, items) => ({ title, items });
const listItem = (title, items, subtitle) => ({ title, subtitle, hint: "list", open: () => list(title, items) });
const allArtists = () => [...new Set(albums.flatMap((a) => a.artist.split(", ").map((n) => `${n}|${a.entry ?? ""}`)))].sort().map((x) => artistItem(x.split("|")[0], Number(x.split("|")[1]) || undefined));
const inGenre = (g) => albums.filter((a) => a.genres.includes(g));
const genreItem = (g) => ({ title: g, subtitle: `${new Set(inGenre(g).map((a) => a.artist)).size} Artists, ${inGenre(g).length} Albums`, hint: "list", open: () => list(g, () => [{ title: "Play Genre", hint: "action_list", open: () => actions(inGenre(g)[0]?.tracks ?? []) }, listItem("Artists", () => allArtists().slice(0, 9)), listItem("Albums", () => inGenre(g).map((a) => albumItem(a))), ...(INSIDE[g] ?? []).map(genreItem)]) });
const stationItem = (s) => ({ title: s, subtitle: "Live radio", hint: "action", run: (zone) => { zone.queue = [{ title: s, artist: "Live radio", album: "", key: null, len: 0, format: ["AAC 320kbps", 44100, 16], id: qid++ }]; zone.pos = 0; zone.state = "playing"; changed(zone, true); } });
// What Roon might have under TIDAL. Its real lists aren't documented, so there's one of every kind.
/** What Roon asks the service for takes a while: FAKE_SLOW=3000. Some come without songs at first, and some always. */
const SLOW = Number(process.env.FAKE_SLOW ?? 0), asked = new Map();
const EDITORIAL = ["Paper Lanterns", "Open Door", "Slow Starter", "Desk Lamp", "Rooftops", "Late Shift", "Rainy Tuesday", "Six Strings", "Bright Side", ...Array.from({ length: Number(process.env.FAKE_OFFERS ?? 0) }, (_, i) => `Shelf${i + 1}`)].map((title, i) => ({ title, tracks: albums.slice(i * 11 + 2, i * 11 + 22).map((a) => a.tracks[0]) }));
const editorial = (p) => ({ title: p.title, subtitle: `${p.tracks.length} Tracks`, hint: "list", slow: true, open: () => {
  asked.set(p.title, (asked.get(p.title) ?? 0) + 1);
  const none = p.title === "Open Door" || (p.title === "Slow Starter" && asked.get(p.title) < 3);
  return { title: p.title, subtitle: `${p.tracks.length} Tracks`, items: () => [{ title: "Play Playlist", hint: "action_list", open: () => actions(p.tracks, ["Shuffle"]) }, ...(none ? [] : p.tracks.map((t) => trackItem(t)))] };
} });
const tidalOffer = () => {
  const l = (from, n) => () => albums.slice(from, from + n).map((a) => albumItem(a)), p = (from, n) => () => playlists.slice(from, from + n).map(playlistItem);
  return [
    listItem("What's New", () => [listItem("Albums", l(5, 40)), listItem("Playlists", () => [listItem("Recommended", () => EDITORIAL.map(editorial)), listItem("Exclusive", () => EDITORIAL.slice(1, 3).map(editorial))]), listItem("Tracks", () => albums.slice(9, 40).map((a) => trackItem(a.tracks[0])))]),
    listItem("New Albums", l(60, 40)),
    listItem("Top Tracks", () => albums.slice(100, 140).map((a) => trackItem(a.tracks[1] ?? a.tracks[0]))),
    listItem("Playlists", p(0, 12)),
    listItem("Genres", () => GENRES.slice(0, 12).map((g) => listItem(g, () => [listItem("Albums", () => inGenre(g).slice(0, 30).map((a) => albumItem(a))), listItem("Playlists", p(1, 6))]))),
    listItem("Nothing Here", () => []),
    listItem("Your Favorites", () => [listItem("Albums", l(20, 30)), listItem("Artists", () => allArtists().slice(0, 20))]),
  ];
};
const roots = {
  albums: () => list("Albums", () => albums.map((a) => albumItem(a))),
  artists: () => list("Artists", allArtists),
  playlists: () => list("Playlists", () => playlists.map(playlistItem)),
  genres: () => list("Genres", () => GENRES.map(genreItem)),
  composers: () => list("Composers", () => artists.slice(0, 5).map(artistItem)),
  internet_radio: () => list("My Live Radio", () => stations.map(stationItem)),
  settings: () => list("Settings", () => []),
  browse: () => list("Explore", () => [
    listItem("Library", () => [listItem("Artists", allArtists), listItem("Albums", () => albums.map((a) => albumItem(a))), listItem("Tracks", () => albums.flatMap((a) => a.tracks).sort((x, y) => x.title.localeCompare(y.title)).map((t) => trackItem(t))), listItem("Composers", () => artists.slice(0, 5).map(artistItem)), ...(process.env.FAKE_TAGS ? [listItem("Tags", () => [listItem("Summer", () => albums.slice(3, 9).map((a) => albumItem(a)))])] : [])]),
    listItem("Playlists", () => playlists.map(playlistItem)),
    listItem("Genres", () => GENRES.map(genreItem)),
    listItem("My Live Radio", () => stations.map(stationItem)),
    ...(process.env.FAKE_NO_TIDAL ? [] : [listItem("TIDAL", tidalOffer)]),
    listItem("Settings", () => [listItem("Profile", () => [], "Someone")]),
  ]),
  search: (q = "") => {
    if (PART && q.includes("(Deluxe)")) q = "nothing like it";
    const has = (s) => s.toLowerCase().includes(q.toLowerCase());
    const ar = [...allArtists(), ...OUTSIDE.map((a) => artistItem(a))].filter((a) => has(a.title)), al = [...albums, ...beyond].filter((a) => has(a.title) || has(a.artist) || has(`${a.artist} ${a.title}`) || has(`${a.title} ${a.artist}`)), tr = [...albums, ...beyond].flatMap((a) => a.tracks).filter((t) => has(t.title) || has(t.artist) || has(`${t.title} ${t.artist}`));
    const cat = (t, x) => x.length ? [{ ...listItem(t, () => x), subtitle: `${x.length} Results` }] : [];
    return list("Search", () => [...(ar[0] ? [ar[0]] : al[0] ? [albumItem(al[0], true)] : []), ...cat("Artists", ar), ...cat("Albums", al.map((a) => albumItem(a, true))), ...cat("Tracks", tr.map((t) => trackItem(t)))]);
  },
};

const sessions = new Map();
let keyN = 1;
function level(page) {
  return { page, items: page.items(), keys: new Map() };
}
function show(l, n) {
  return { title: l.page.title, subtitle: l.page.subtitle ?? null, image_key: l.page.image_key ?? null, hint: l.page.hint ?? null, count: l.items.length, level: n, display_offset: null };
}
function browse(b) {
  const id = `${b.hierarchy}/${b.multi_session_key ?? ""}`;
  if (!roots[b.hierarchy]) return ["InvalidHierarchy"];
  let s = sessions.get(id);
  if (!s || b.pop_all) {
    s = [level(roots[b.hierarchy](b.input))];
    sessions.set(id, s);
  }
  for (let i = 0; i < (b.pop_levels ?? 0) && s.length > 1; i++) s.pop();
  if (b.item_key) {
    const at = s.findIndex((l) => l.keys.has(b.item_key));
    if (at < 0) return ["InvalidItemKey"];
    const it = s[at].keys.get(b.item_key);
    s.length = at + 1;
    if (it.run) {
      const zone = findZone(b.zone_or_output_id);
      if (!zone) return ["Success", { action: "message", is_error: true, message: "Zone not found" }];
      it.run(zone);
      s.length = Math.max(1, s.length - 1);
      return MUTE.includes("add") ? null : ["Success", { action: "none" }];
    }
    s.push(level(it.open()));
    if (it.slow && SLOW) return ["Success", { action: "list", list: show(s.at(-1), s.length - 1) }, SLOW];
  }
  return ["Success", { action: "list", list: show(s.at(-1), s.length - 1) }];
}
function load(b) {
  const s = sessions.get(`${b.hierarchy}/${b.multi_session_key ?? ""}`);
  if (!s) return ["InvalidSession"];
  const l = s.at(-1), from = b.offset ?? 0;
  const items = l.items.slice(from, from + Math.min(b.count ?? 100, 100)).map((it) => {
    const k = `${s.length - 1}:${keyN++}`;
    l.keys.set(k, it);
    return { title: it.title, subtitle: it.subtitle ?? null, image_key: it.image_key ?? null, item_key: k, hint: it.hint };
  });
  return ["Success", { items, offset: from, list: show(l, s.length - 1) }];
}

// ---- Zones ----
let qid = 1;
const out = (id, name, volume) => ({ output_id: id, display_name: name, volume, can_group_with_output_ids: ["o1", "o2", "o3"].includes(id) ? ["o1", "o2", "o3"] : [id], source_controls: [{ control_key: "1", display_name: name, supports_standby: id !== "o4", status: "selected" }] });
const vol = (value) => ({ type: "number", min: 0, max: 100, value, step: 1, is_muted: false, hard_limit_min: 0, hard_limit_max: 100, soft_limit: 100 });
const zone = (id, outs) => ({ id, outs, queue: [], pos: 0, state: "stopped", settings: { loop: "disabled", shuffle: false, auto_radio: true } });
let zones = [
  zone("z1", [out("o1", "This PC", vol(42))]),
  zone("z2", [out("o2", "Living Room", vol(30))]),
  zone("z3", [out("o3", "Study", { type: "db", min: -80, max: 0, value: -32, step: 0.5, is_muted: false })]),
  zone("z4", [out("o4", "Workshop", { type: "incremental" })]),
];
// FAKE_ROOMS="KEF LSX II,Kitchen" gives them other names.
(process.env.FAKE_ROOMS ?? "").split(",").forEach((n, i) => { if (n && zones[i]) zones[i].outs[0].display_name = n; });
const findZone = (id) => zones.find((z) => z.id === id || z.outs.some((o) => o.output_id === id));
const name = (z) => z.outs.map((o) => o.display_name).join(" + ");
const view = (z) => {
  const t = z.queue[0];
  return {
    zone_id: z.id, display_name: name(z), state: z.state, settings: z.settings, outputs: z.outs.map((o) => ({ ...o, zone_id: z.id })),
    is_previous_allowed: !!t, is_next_allowed: z.queue.length > 1, is_pause_allowed: z.state === "playing", is_play_allowed: !!t && z.state !== "playing", is_seek_allowed: !!t?.len,
    queue_items_remaining: z.queue.length, queue_time_remaining: z.queue.reduce((a, t) => a + t.len, 0) - z.pos,
    ...(t ? { now_playing: { seek_position: z.pos, length: t.len || null, image_key: shownKey(t), one_line: { line1: `${t.title} - ${t.artist}` }, two_line: { line1: t.title, line2: t.artist }, three_line: { line1: t.title, line2: t.artist, line3: t.album } } } : {}),
  };
};
const qItem = (t) => ({ queue_item_id: t.id, length: t.len, image_key: shownKey(t), one_line: { line1: t.title }, two_line: { line1: t.title, line2: t.artist }, three_line: { line1: t.title, line2: t.artist, line3: t.album } });
const PHOTOS = process.env.FAKE_COVERS ? fs.readdirSync(process.env.FAKE_COVERS).sort().map((f) => fs.readFileSync(`${process.env.FAKE_COVERS}/${f}`)) : [];
const zoneSubs = new Set(), queueSubs = new Set();
function changed(z, queue) {
  for (const s of zoneSubs) s("Changed", { zones_changed: [view(z)] });
  if (queue) for (const s of queueSubs) if (findZone(s.zone) === z) s.send("Changed", { changes: [{ operation: "remove", index: 0, count: 100000 }, { operation: "insert", index: 0, items: z.queue.map(qItem) }] });
  paths();
}
// Speakers that take a while to wake up: FAKE_WAKE milliseconds.
const WAKE = Number(process.env.FAKE_WAKE ?? 0);
function begin(z) {
  if (!WAKE || z.state === "playing") return void (z.state = "playing");
  z.state = "loading";
  setTimeout(() => z.state === "loading" && ((z.state = "playing"), changed(z)), WAKE);
}
// Songs Roon says yes to and then doesn't add: FAKE_DROP="Title,Another title".
// Songs TIDAL says can't be streamed: FAKE_OFF="Title,Another title".
const OFF = (process.env.FAKE_OFF ?? "").split(",").filter(Boolean);
const DROP = (process.env.FAKE_DROP ?? "").split(",").filter(Boolean);
// What Roon does without ever answering: FAKE_MUTE="play_from_here,control". "add" is for the queue.
const MUTE = (process.env.FAKE_MUTE ?? "").split(",");
// FAKE_DEAF=1: until the song that was put on plays, Roon says yes to what's queued and adds nothing.
const DEAF = !!process.env.FAKE_DEAF;
function act(z, what, tracks) {
  if (DEAF && z.state === "loading" && (what === "Add Next" || what === "Queue")) return;
  if (what === "Add Next" || what === "Queue") tracks = tracks.filter((t) => !DROP.includes(t.title));
  if (!tracks.length) return;
  // Put on by itself, such a song only buffers.
  if (DROP.includes(tracks[0].title) && what === "Play Now") return void (([z.queue, z.pos, z.state] = [tracks.map((t) => ({ ...t, id: qid++ })), 0, "loading"]), changed(z, true));
  const add = tracks.map((t) => ({ ...t, id: qid++ }));
  if (what === "Shuffle") add.sort(() => Math.random() - 0.5);
  if (what === "Queue") z.queue.push(...add);
  else if (what === "Add Next") z.queue.splice(1, 0, ...add);
  else [z.queue, z.pos] = [add, 0];
  if (z.state !== "playing" && what !== "Queue" && what !== "Add Next") begin(z);
  changed(z, true);
}
setInterval(() => {
  const seeks = [];
  for (const z of zones) {
    if (z.state !== "playing") continue;
    z.pos += 1;
    if (z.queue[0]?.len && z.pos >= z.queue[0].len) {
      z.queue.shift();
      z.pos = 0;
      if (!z.queue.length) z.state = "stopped";
      changed(z, true);
    } else seeks.push({ zone_id: z.id, seek_position: z.pos, queue_time_remaining: 0 });
  }
  if (seeks.length) for (const s of zoneSubs) s("Changed", { zones_seek_changed: seeks });
}, 1000 / SPEED);

const outOf = (id) => zones.flatMap((z) => z.outs.map((o) => [z, o])).find(([, o]) => o.output_id === id) ?? [];
const transport = {
  control({ zone_or_output_id, control }) {
    const z = findZone(zone_or_output_id);
    if (!z) return "ZoneNotFound";
    if (control === "next") { (z.past ??= []).push(z.queue.shift()); z.pos = 0; if (!z.queue.length) z.state = "stopped"; }
    else if (control === "previous") { if (z.state === "playing" && z.pos < 3 && z.past?.length) z.queue.unshift(z.past.pop()); if (!STUBBORN || z.state === "playing") z.pos = 0; }
    else if (control === "stop") z.state = "stopped";
    else if (control === "pause" || (control === "playpause" && z.state === "playing")) z.state = "paused";
    else if (z.queue.length) begin(z);
    changed(z, control === "next" || control === "previous");
  },
  seek({ zone_or_output_id, how, seconds }) { const z = findZone(zone_or_output_id); if (STUBBORN && z.state !== "playing") return changed(z); z.pos = Math.max(0, how === "relative" ? z.pos + seconds : seconds); changed(z); },
  change_volume({ output_id, how, value }) {
    const [z, o] = outOf(output_id);
    if (!o) return "OutputNotFound";
    const v = o.volume;
    if (v.type !== "incremental") v.value = Math.min(v.max, Math.max(v.min, how === "absolute" ? value : v.value + value * (how === "relative_step" ? v.step : 1)));
    changed(z);
  },
  mute({ output_id, how }) { const [z, o] = outOf(output_id); o.volume.is_muted = how === "mute"; changed(z); },
  change_settings({ zone_or_output_id, ...s }) {
    // The real server takes the settings beside the zone id, not inside "settings".
    const z = findZone(zone_or_output_id);
    if (s.loop === "next") s.loop = { disabled: "loop", loop: "loop_one", loop_one: "disabled" }[z.settings.loop];
    Object.assign(z.settings, s); changed(z);
  },
  play_from_here({ zone_or_output_id, queue_item_id }) { const z = findZone(zone_or_output_id); const i = z.queue.findIndex((t) => t.id === queue_item_id); if (i < 0) return "ItemNotFound"; (z.past ??= []).push(...z.queue.splice(0, i)); z.pos = 0; z.state = "playing"; changed(z, true); },
  transfer_zone(b) { const f = findZone(b.from_zone_or_output_id), t = findZone(b.to_zone_or_output_id); [t.queue, t.pos, t.state] = [f.queue, f.pos, f.state]; [f.queue, f.pos, f.state] = [[], 0, "stopped"]; changed(f, true); changed(t, true); },
  group_outputs({ output_ids }) {
    const first = findZone(output_ids[0]);
    const outs = output_ids.map((id) => outOf(id)[1]);
    const gone = [];
    for (const z of [...zones]) if (z !== first) { z.outs = z.outs.filter((o) => !outs.includes(o)); if (!z.outs.length) gone.push(z.id); }
    zones = zones.filter((z) => !gone.includes(z.id));
    first.outs = outs;
    for (const s of zoneSubs) s("Changed", { zones_removed: gone, zones_changed: [view(first)] });
    paths();
  },
  ungroup_outputs({ output_ids }) {
    const added = [];
    const z = findZone(output_ids[0]);
    for (const id of output_ids.slice(output_ids.length === z.outs.length ? 1 : 0)) { const o = outOf(id)[1]; z.outs = z.outs.filter((x) => x !== o); const n = zone(`z${100 + keyN++}`, [o]); zones.push(n); added.push(n); }
    for (const s of zoneSubs) s("Changed", { zones_added: added.map(view), zones_changed: [view(z)] });
    paths();
  },
  standby({ output_id }) { const [z] = outOf(output_id); z.state = "stopped"; changed(z); },
  pause_all() { for (const z of zones) if (z.state === "playing") { z.state = "paused"; changed(z); } },
};

// ---- The websocket ----
const ARTICLE = `NAME are a band from a town by the sea, formed by four friends who met at school. Their songs are known for long endings and quiet beginnings.

They have made albums and toured in many countries.

== History ==
=== Early years ===
NAME began in a garage. ${"They played wherever there was a stage, and wrote on the way home. ".repeat(6)}

=== Later ===
${"The second album took them two winters, in a house without a telephone. ".repeat(6)}

== Musical style ==
${"Critics heard the sea in it, and the band never said they were wrong. ".repeat(5)}

== Discography ==
A list of albums`;
/** Stands in for MusicBrainz and ListenBrainz (point HUM_MUSICBRAINZ, HUM_LABS, HUM_LISTENBRAINZ, HUM_WIKIDATA and HUM_WIKIPEDIA here). */
function databases(u) {
  const name = /artist:"(.*)"/.exec(u.searchParams.get("query") ?? "")?.[1];
  if (u.pathname === "/ws/2/artist") return { artists: [...artists, ...OUTSIDE].flatMap((a, i) => (a === name ? [{ id: `mb-${i}`, name: a, score: 100 }] : [])) };
  // Who one is, by way of Wikidata to the article at Wikipedia. The second artist has none.
  const one = /^\/ws\/2\/artist\/mb-(\d+)$/.exec(u.pathname)?.[1];
  if (one) return { type: "Group", area: { name: "France" }, "begin-area": { name: "Paris" }, "life-span": { begin: "1993-01", end: "2021-02-22", ended: true }, relations: one === "1" ? [] : [{ type: "streaming", url: { resource: `https://tidal.com/artist/${one}` } }, { type: "wikidata", url: { resource: `https://www.wikidata.org/wiki/Q${+one + 100}` } }] };
  if (u.pathname === "/w/api.php" && u.searchParams.get("action") === "wbgetentities") return ((q) => ({ entities: { [q]: { sitelinks: { enwiki: { title: `${[...artists, ...OUTSIDE][q.slice(1) - 100]} (band)` } } } } }))(u.searchParams.get("ids"));
  if (u.pathname === "/w/api.php") return ((t) => ({ query: { pages: [{ title: t, extract: ARTICLE.replaceAll("NAME", t.replace(" (band)", "")) }] } }))(u.searchParams.get("titles"));
  if (u.pathname === "/similar-artists/json") {
    const n = Number(/\d+/.exec(u.searchParams.get("artist_mbids"))[0]);
    const all = [...artists, ...OUTSIDE], id = (a) => `mb-${all.indexOf(a)}`;
    // The namesake is played by the same people, but what Roon has by that name is somebody else's.
    return [...[artists[(n + 1) % artists.length], ...[0, 1, 2, 3, 4].map((k) => OUTSIDE[(n + k * 3) % (OUTSIDE.length - 1)])].map((a, k) => ({ artist_mbid: id(a), name: a, score: 900 - k * 120 })), { artist_mbid: "other", name: NAMESAKE, score: 850 }];
  }
  if (u.pathname === "/ws/2/release-group") {
    const id = u.searchParams.get("artist"), a = [...artists, ...OUTSIDE][+id.slice(3)], l = id === "other" ? [{ title: "On Somebody Else's Record", "primary-type": "Album" }] : [...albums, ...beyond].filter((x) => x.artist === a).map((x) => ({ title: x.title, "primary-type": "Album" }));
    return { "release-group-count": l.length, "release-groups": l.slice(0, 100) };
  }
  if (u.pathname === "/1/explore/fresh-releases/") return { payload: { releases: beyond.map((a, i) => ({ release_name: a.title, artist_credit_name: a.artist, artist_mbids: [a.artist === NAMESAKE ? "other" : `mb-${artists.length + OUTSIDE.indexOf(a.artist)}`], release_date: new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), release_group_primary_type: "Album" })) } };
}
// ---- TIDAL, as far as hum asks it (point HUM_TIDAL_LOGIN, HUM_TIDAL_AUTH and HUM_TIDAL_API here) ----
// Strict where TIDAL is: 20 to a page, a sign-in code works once and only with its verifier, and
// access tokens run out. Two in three albums are there, the last in the list added most recently.
const TIDAL_LIFE = Number(process.env.FAKE_TIDAL_LIFE ?? 86400);
let scope = "collection.read playlists.read recommendations.read collection.write playlists.write search.read";
/** What search has shown, by id, for when it's added. */
const made = new Map();
const codes = new Map(), tokens = new Map();
let busy = 1, busyFor = "1", busyTill = 0, signedIn = process.env.FAKE_TIDAL_REVOKED ? null : "refresh-1";
const day = (n) => new Date(Date.UTC(2026, 11, 20) - n * 864e5).toISOString();
const tAlbums = albums.map((a, i) => ({ a, i })).filter(({ i }) => (YEARS ? i % 52 === 1 : i % 3)).reverse().map(({ a, i }, n) => ({ type: "albums", id: `al${i}`, title: a.title.replace(" (Remastered)", ""), artist: a.artist, at: YEARS ? added((n * 7) % 18, n) : day(n) }));
const tTracks = albums.slice(0, YEARS ? 3600 : 30).map((a, i) => ({ type: "tracks", id: `tr${i}`, title: a.tracks[0].title, artist: a.artist, on: a.tracks[0].tidal, at: YEARS ? added((i * 5) % 18, i) : day(i * 2), album: { id: `al${i}`, title: a.title, artist: a.artist } }));
const tLists = [...playlists.slice(0, 10), ...times, ...playlists.filter((p) => p.title === "Everything")].map((p, i) => ({ type: "playlists", id: `pl${i}`, p, at: day(i * 9), edited: YEARS && i > 9 && i < 28 ? added(i - 10, 5) : day(i === 10 ? 2 : i > 10 ? 400 : i * 9), items: p.tracks.map((t, n) => ({ type: "tracks", id: `t${i}-${n}`, title: t.title, artist: t.artist, at: YEARS && i > 9 && i < 28 ? added(i - 10, n) : day(p.tracks.length > 5000 ? (p.tracks.length - n) / 10 : (n * 7) % p.tracks.length) })) }));
const tEditorial = EDITORIAL.map((p, i) => ({ type: "playlists", id: `ed${i}`, p, at: day(1), edited: day(1), items: p.tracks.map((t, n) => ({ type: "tracks", id: `ed${i}-${n}`, title: t.title, artist: t.artist })) }));
const tMixes = [...Array.from({ length: YEARS ? 8 : 3 }, (_, i) => ["Daily", `My Mix ${i + 1}`]), ["Discovery", "My Daily Discovery"], ["NewRelease", "My New Arrivals"]].map(([of, name], i) => {
  const from = albums.filter((a) => a.tracks[1]).slice(i * 30 + (YEARS ? 700 : 0), i * 30 + (YEARS ? 740 : 24)), items = from.map((a, n) => ({ type: "tracks", id: `m${i}-${n}`, title: n === 2 ? `${a.tracks[1].title} (2011 Remaster)` : a.tracks[1].title, artist: a.artist }));
  items[1] = { type: "tracks", id: `m${i}-x`, title: "Not In Roon", artist: "Nobody At All" };
  return { type: "playlists", id: `mix${i}`, of, name, sub: [...new Set(from.slice(0, 3).map((a) => a.artist))].join(", ") + " and more", items };
});
function tidalPage(u, all, base, doc) {
  const from = Number(u.searchParams.get("page[cursor]")?.slice(1) ?? 0), some = all.slice(from, from + 20), more = from + 20 < all.length;
  return { ...doc(some), links: { self: base, ...(more ? { next: `${base}?page%5Bcursor%5D=c${from + 20}`, meta: { nextCursor: `c${from + 20}` } } : {}) } };
}
// Some in high resolution, some of those in Dolby Atmos as well.
const tagsOf = (x) => { const n = [...x.title].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % 6; return [n < 3 ? "HIRES_LOSSLESS" : "LOSSLESS", ...(n === 0 ? ["DOLBY_ATMOS"] : [])]; };
// When an album came out: mostly lately, some long ago.
const outOn = (x) => { const n = [...`${x.title}${x.artist}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7); return `${2026 - Math.floor((n / 9973) ** 2.2 * 68)}-${String(1 + (n % 11)).padStart(2, "0")}-${String(1 + (n % 27)).padStart(2, "0")}`; };
const on = (x) => x.on ?? [x.artist];
const byArtist = (x) => ({ artists: { data: on(x).map((a) => ({ type: "artists", id: `ar-${a}` })) } });
// With FAKE_UNDATED, three in seven of the saved songs come without the day of their album: the album is
// left out, TIDAL doesn't name it, or it has no day and only another copy of the recording does.
const lacks = (x) => (process.env.FAKE_UNDATED && x.id.startsWith("tr") ? Number(x.id.slice(2)) % 7 : 0);
const coded = (x) => `FAKE${x.id}`.toUpperCase();
// Songs asked for by number or by recording. FAKE_TRACKS_SHUT refuses more than one at a time.
const lookUp = (ids, codes) => {
  const some = tTracks.filter((x) => ids.includes(x.id) || codes.includes(coded(x))), p = withAlbums(some), full = p.included.filter((x) => x.type === "tracks");
  const data = full.map((x) => ({ ...x, id: codes.length ? `again-${x.id}` : x.id, attributes: { ...x.attributes, isrc: coded(x) }, relationships: { ...x.relationships, albums: { data: lacks(x) === 2 && !codes.length ? [] : [{ type: "albums", id: some.find((t) => t.id === x.id).album.id }] } } }));
  const bare = codes.length ? [] : some.filter((x) => lacks(x) === 3).map((x) => x.album.id);
  return { data, included: [...p.included.filter((x) => x.type === "artists"), ...some.map(({ album: a }) => ({ type: "albums", id: a.id, attributes: { title: a.title, ...(bare.includes(a.id) ? {} : { releaseDate: outOn(a) }) }, relationships: byArtist(a) }))] };
};
// Songs with the albums they're on. The first album isn't saved, but its song is.
const withAlbums = (some) => {
  const p = named(some);
  p.included.forEach((x, i) => some[i] && (x.relationships.albums = { data: [{ type: "albums", id: some[i].album.id }] }));
  p.included.push(...some.map(({ album: a }) => ({ type: "albums", id: a.id, attributes: { title: a.title, mediaTags: tagsOf(a), releaseDate: outOn(a), duration: "PT43M10S" }, relationships: byArtist(a) })));
  for (const x of some) {
    const how = lacks(x), album = p.included.findIndex((i) => i.type === "albums" && i.id === x.album.id);
    if (how === 1 || how === 2) p.included.splice(album, 1);
    if (how === 2) p.included.find((i) => i.id === x.id).relationships.albums = { data: [] };
    if (how === 3) delete p.included[album].attributes.releaseDate;
  }
  return p;
};
const picture = (id) => ({ type: "artworks", id, attributes: { mediaType: "IMAGE", files: [160, 320, 640, 1080].map((w) => ({ href: `http://${HERE}/tidal-cover/${id}/${w}.svg`, meta: { width: w, height: w } })) } });
/** Adds the pictures of the albums and artists on a page. */
const illustrated = (p) => {
  const pics = [];
  for (const x of p.included) {
    const rel = x.type === "artists" ? faced(x.attributes.name) && "profileArt" : x.type === "albums" && "coverArt";
    if (!rel) continue;
    const id = `pic${x.type}${[...x.id].map((c) => c.charCodeAt(0)).join("")}`;
    (x.relationships ??= {})[rel] = { data: [{ type: "artworks", id }] };
    pics.push(picture(id));
  }
  p.included.push(...pics);
  return p;
};
const named = (some) => ({
  data: some.map((x) => ({ type: x.type, id: x.id, meta: { addedAt: x.at } })),
  included: [...some.map((x) => ({ type: x.type, id: x.id, attributes: { title: x.title, mediaTags: tagsOf(x), availability: OFF.includes(x.title) || x.id === process.env.FAKE_OFF_AT ? ["DJ"] : ["STREAM", "DJ"], ...(x.type === "albums" ? { releaseDate: outOn(x), duration: "PT43M10S" } : {}) }, relationships: byArtist(x) })), ...[...new Set(some.flatMap(on))].map((a) => ({ type: "artists", id: `ar-${a}`, attributes: { name: a } }))],
});
const listed = (l) => ({ type: "playlists", id: l.id, relationships: { coverArt: { data: [{ type: "artworks", id: `art-${l.id}` }] } }, attributes: { name: l.p.title, playlistType: l.id === "pl4" ? "EDITORIAL" : "USER", numberOfItems: l.items.length, createdAt: l.at, lastModifiedAt: l.edited } });
const artOf = (l) => ({ type: "artworks", id: `art-${l.id}`, attributes: { mediaType: "IMAGE", files: [160, 640, 1080].map((w) => ({ href: `http://${HERE}/tidal-cover/${l.id}/${w}.svg`, meta: { width: w, height: w } })) } });
let HERE = "";
function tidal(req, u, body) {
  HERE = req.headers.host;
  const pic = /^\/tidal-cover\/(\w+)\/(\d+)/.exec(u.pathname);
  if (pic) return [200, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="hsl(${[...pic[1]].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)} 60% 45%)"/><circle cx="50" cy="50" r="30" fill="#fff8"/><text x="50" y="54" font-size="10" text-anchor="middle">TIDAL ${pic[2]}</text></svg>`, { "Content-Type": "image/svg+xml" }];
  // TIDAL has had enough, for `n` questions, each time asking for `s` seconds.
  if (u.pathname === "/fake/busy") return (busy = +u.searchParams.get("n")), (busyFor = u.searchParams.get("s")), [200, {}];
  // Someone adds a song to the last playlist.
  if (u.pathname === "/fake/add") {
    const l = tLists.at(-1), now = new Date(Date.UTC(2026, 11, 22)).toISOString();
    l.items.push({ type: "tracks", id: "added", title: "Brand New", artist: artists[0], at: now });
    return (l.edited = now), [200, {}];
  }
  // Someone saves a song in TIDAL's own app, and Roon notices `roon` seconds later: /fake/save?t=Title&a=Artist&roon=60.
  if (u.pathname === "/fake/save") {
    const p = u.searchParams, title = p.get("t") ?? "Brand New Morning", artist = p.get("a") ?? artists[0], on = p.get("al") ?? title, id = `new${tTracks.length}`, key = `c${98000 + tTracks.length}`;
    tTracks.unshift({ type: "tracks", id, title, artist, at: new Date().toISOString(), album: { id: `al${id}`, title: on, artist } });
    const a = { title: on, artist, key, genre: GENRES[0], genres: [GENRES[0]], format: FORMATS[1], tracks: [] };
    a.tracks.push({ title, artist, album: on, key, len: 200, format: FORMATS[1] });
    // Its search has it right away.
    beyond.push(a);
    setTimeout(() => (beyond.splice(beyond.indexOf(a), 1), albums.push(a), albums.sort((x, y) => x.title.localeCompare(y.title))), Number(p.get("roon") ?? 60) * 1000);
    return [200, {}];
  }
  const q = u.searchParams;
  if (u.pathname === "/authorize") {
    const code = crypto.randomUUID();
    const scopes = q.get("scope").split(" ");
    // An app without the scopes for adding: FAKE_TIDAL_LOOK=1.
    if (process.env.FAKE_TIDAL_LOOK && scopes.includes("search.read")) return [302, {}, { Location: `${q.get("redirect_uri")}?error=invalid_scope&state=${q.get("state")}` }];
    if (process.env.FAKE_TIDAL_NO_MIXES && scopes.includes("recommendations.read")) return [302, {}, { Location: `${q.get("redirect_uri")}?error=invalid_scope&state=${q.get("state")}` }];
    codes.set(code, { scope: q.get("scope"), challenge: q.get("code_challenge"), id: q.get("client_id"), back: q.get("redirect_uri") });
    return [302, {}, { Location: `${q.get("redirect_uri")}?code=${code}&state=${q.get("state")}` }];
  }
  if (u.pathname === "/v1/oauth2/token") {
    const f = new URLSearchParams(body), give = (extra) => { const t = crypto.randomUUID(); tokens.set(t, Date.now() + TIDAL_LIFE * 1000); return [200, { access_token: t, token_type: "Bearer", expires_in: 86400, scope, ...extra }]; };
    if (f.get("grant_type") === "refresh_token") return f.get("refresh_token") === signedIn ? give({}) : [400, { error: "invalid_grant" }];
    const c = codes.get(f.get("code"));
    codes.delete(f.get("code"));
    const right = c && c.id === f.get("client_id") && c.back === f.get("redirect_uri") && createHash("sha256").update(f.get("code_verifier")).digest("base64url") === c.challenge;
    if (right) scope = c.scope;
    return right ? give({ refresh_token: (signedIn = "refresh-1") }) : [400, { error: "invalid_grant" }];
  }
  if (!u.pathname.startsWith("/v2/")) return;
  if ((tokens.get(req.headers.authorization?.slice(7)) ?? 0) < Date.now()) return [401, { errors: [{ status: "401" }] }];
  // Those that were already on their way when it said so count as the same refusal.
  if (busy > 0 || Date.now() < busyTill) return Date.now() >= busyTill && (busy--, (busyTill = Date.now() + busyFor * 1000)), [429, { errors: [{ status: "429" }] }, { "Retry-After": busyFor }];
  const path = u.pathname.slice(3), page = (all, doc) => [200, tidalPage(u, all, path, doc)];
  const no = (status, code) => [status, { errors: [{ status: String(status), code }] }];
  // Search: everything that has one of the words, under one result. Some songs aren't there: FAKE_TIDAL_LACKS="Title".
  if (path === "/searchResults") {
    if (!scope.includes("search.read")) return no(403);
    const words = (q.get("filter[query]") ?? "").toLowerCase().split(" "), fits = (x) => words.filter((w) => `${x.title} ${x.artist}`.toLowerCase().includes(w)).length, lacks = (process.env.FAKE_TIDAL_LACKS ?? "").split(",");
    const lists = tEditorial.filter((l) => words.some((w) => l.p.title.toLowerCase().includes(w)));
    if (q.get("include").startsWith("playlists")) return [200, { data: [{ type: "searchResults", id: "one", relationships: { playlists: { data: lists.map(({ type, id }) => ({ type, id })) } } }], included: [...lists.map((l) => ({ ...listed(l), attributes: { ...listed(l).attributes, playlistType: "EDITORIAL" } })), ...lists.map(artOf)] }];
    const kind = q.get("include").startsWith("albums") ? "albums" : "tracks", all = [...albums, ...beyond];
    const some = (kind === "albums" ? all.map((a) => ({ type: kind, id: `a-${a.key}`, title: a.title, artist: a.artist })) : all.flatMap((a) => a.tracks.map((t, n) => ({ type: kind, id: `x-${a.key}-${n}`, title: t.title, artist: t.artist, album: { id: `a-${a.key}`, title: a.title, artist: a.artist } })))).filter((x) => !lacks.includes(x.title));
    const best = some.map((x) => [fits(x), x]).sort((a, b) => b[0] - a[0]).slice(0, 20).map((x) => x[1]), p = kind === "albums" ? named(best) : withAlbums(best);
    for (const x of best) made.set(x.id, x);
    return [200, { data: [{ type: "searchResults", id: "one", attributes: { query: q.get("filter[query]") }, relationships: { [kind]: { data: p.data.map(({ type, id }) => ({ type, id })) } } }], included: p.included }];
  }
  if (req.method === "POST") {
    if (req.headers["content-type"] !== "application/vnd.api+json" || !req.headers["idempotency-key"]) return no(400);
    const b = JSON.parse(body), at = new Date().toISOString();
    if (path === "/playlists") {
      if (!scope.includes("playlists.write")) return no(403);
      if (b.data.type !== "playlists" || !["PUBLIC", "UNLISTED"].includes(b.data.attributes.accessType)) return no(400);
      const id = crypto.randomUUID();
      tLists.push({ type: "playlists", id, p: { title: b.data.attributes.name, tracks: [] }, at, edited: at, items: [] });
      return [201, { data: { type: "playlists", id, attributes: { name: b.data.attributes.name } } }];
    }
    const kind = /^\/userCollection(Albums|Tracks)\/me\/relationships\/items$/.exec(path)?.[1], l = tLists.slice(6).find((x) => path === `/playlists/${x.id}/relationships/items`);
    if (!kind && !l) return no(404);
    if (!scope.includes(kind ? "collection.write" : "playlists.write")) return no(403);
    if (b.data.length > 20 || b.data.some((x) => x.type !== (kind ?? "Tracks").toLowerCase())) return no(400);
    const into = l ? l.items : kind === "Albums" ? tAlbums : tTracks, had = new Set(into.map((x) => x.id)), again = b.data.filter((x) => had.has(x.id));
    if (kind && again.length) return no(409, "DUPLICATE_ITEMS_IN_COLLECTION");
    const known = [...into, ...tTracks, ...tLists.flatMap((x) => x.items)];
    const fresh = b.data.filter((x) => l && b.meta?.onDuplicates !== "SKIP" ? true : !had.has(x.id)).map((x) => ({ ...(made.get(x.id) ?? known.find((k) => k.id === x.id) ?? { type: x.type, title: "Something", artist: "Somebody", album: { id: "none", title: "None", artist: "Somebody" } }), id: x.id, at }));
    if (l) into.push(...fresh), (l.edited = at);
    else into.unshift(...fresh);
    return [200, { data: fresh.map(({ type, id }) => ({ type, id, meta: { addedAt: at } })), meta: { skipped: again.map(({ type, id }) => ({ type, id, reason: "ALREADY_PRESENT" })) } }];
  }
  if (path === "/userCollectionAlbums/me/relationships/items") return page(tAlbums, q.get("include").includes("coverArt") ? (l) => illustrated(named(l)) : named);
  if (path === "/tracks") {
    const ids = q.getAll("filter[id]"), codes = q.getAll("filter[isrc]");
    if (process.env.FAKE_TRACKS_SHUT) return [403, { errors: [{ status: "403" }] }];
    return ids.length + codes.length > 20 ? [400, { errors: [{ status: "400" }] }] : [200, lookUp(ids, codes)];
  }
  if (path.startsWith("/tracks/")) {
    const p = lookUp([path.slice(8)], []);
    return p.data.length ? [200, { ...p, data: p.data[0] }] : [404, { errors: [{ status: "404" }] }];
  }
  if (path === "/userCollectionTracks/me/relationships/items") {
    const more = q.get("include").split(",").includes("items.albums.artists");
    return more && process.env.FAKE_TIDAL_LITTLE ? [400, { errors: [{ status: "400" }] }] : page(tTracks, more ? (l) => (q.get("include").includes("coverArt") ? illustrated(withAlbums(l)) : withAlbums(l)) : named);
  }
  if (path === "/userCollectionPlaylists/me/relationships/items") return page(tLists.slice(0, 8), (l) => ({ data: l.map((x) => ({ type: "playlists", id: x.id, meta: { addedAt: x.at } })), included: [...l.map(listed), ...l.map(artOf)] }));
  if (path === "/playlists") return page(tLists.slice(6), (l) => ({ data: l.map(listed), included: q.get("include") === "coverArt" ? l.map(artOf) : [] }));
  // Mixes: mostly songs from the library, one Roon can't find, and one with another pressing named.
  if (/^\/user(Daily|Discovery|NewRelease)Mixes\/me\/relationships\/items$/.test(path)) {
    if (!scope.includes("recommendations.read")) return [403, { errors: [{ status: "403" }] }];
    return page(tMixes.filter((m) => path.includes(m.of)), (l) => ({ data: l.map((x) => ({ type: "playlists", id: x.id })), included: l.map((m) => ({ type: "playlists", id: m.id, attributes: { name: m.name, description: m.sub, numberOfTrackItems: m.items.length, playlistType: "MIX" } })) }));
  }
  const of = [...tAlbums, ...tTracks.map((x) => x.album)].find((x) => path === `/albums/${x.id}/relationships/items`), songsOf = of && albums.find((a) => a.title === of.title && a.artist === of.artist);
  if (songsOf) return page(songsOf.tracks.map((t, n) => ({ type: "tracks", id: `${of.id}-${n}`, title: t.title, artist: songsOf.artist, on: t.tidal })), named);
  const other = [...albums, ...beyond].find((a) => path === `/albums/a-${a.key}/relationships/items`);
  if (other) return page(other.tracks.map((t, n) => ({ type: "tracks", id: `x-${other.key}-${n}`, title: t.title, artist: t.artist })), named);
  // An artist's page: their songs in no particular order, and some of what the library doesn't have.
  const star = /^\/artists\/([^/]+)\/relationships\/(tracks|albums|similarArtists)$/.exec(path), who = star && decodeURIComponent(star[1]).replace(/^ar-/, "");
  if (star) {
    const name = /^\d+$/.test(who) ? [...artists, ...OUTSIDE][who] : who, from = [...albums, ...beyond].filter((a) => a.artist.split(", ").includes(name)), have = new Set(), pop = (x) => ([...(x.title ?? "")].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) / 997);
    if (!name) return [404, { errors: [{ status: "404" }] }];
    if (star[2] === "tracks") {
      if (q.get("collapseBy") !== "FINGERPRINT") return [400, { errors: [{ status: "400" }] }];
      const songs = from.flatMap((a) => a.tracks.map((t) => ({ type: "tracks", id: `s-${a.key}-${t.title}`, title: t.title, artist: t.artist, album: { id: `a-${a.key}`, title: a.title, artist: a.artist } }))).filter((t) => !have.has(t.title) && have.add(t.title));
      return page(songs, (l) => { const p = illustrated(withAlbums(l)); p.included.forEach((x) => (x.attributes.popularity = pop(x.attributes))); return p; });
    }
    if (star[2] === "albums") return page(from.map((a) => ({ type: "albums", id: `a-${a.key}`, title: a.title, artist: a.artist })), (l) => { const p = illustrated(named(l)); p.included.forEach((x) => x.type === "albums" && Object.assign(x.attributes, { popularity: pop(x.attributes), albumType: ["ALBUM", "SINGLE", "ALBUM", "EP"][+x.id.slice(-1) % 4] })); return p; });
    const n = [...artists, ...OUTSIDE].indexOf(name), near = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => (k % 2 ? OUTSIDE[(n + k) % (OUTSIDE.length - 1)] : artists[(n + k) % artists.length]));
    return page([...new Set(near)].map((a) => ({ type: "artists", id: `ar-${a}`, name: a })), (l) => illustrated({ data: l.map((x) => ({ type: x.type, id: x.id })), included: l.map((x) => ({ type: x.type, id: x.id, attributes: { name: x.name } })) }));
  }
  const l = [...tMixes, ...tLists, ...tEditorial].find((x) => path === `/playlists/${x.id}/relationships/items`);
  return l ? page(q.get("sort") === "-addedAt" ? [...l.items].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)) : l.items, named) : [404, { errors: [{ status: "404" }] }];
}
const server = http.createServer(async (req, res) => {
  let body = "";
  for await (const part of req) body += part;
  const t = tidal(req, new URL(req.url, "http://x"), body);
  if (t) {
    if (process.env.FAKE_LOG) console.log(req.method, req.url, t[0]);
    // How long TIDAL takes to answer: FAKE_TIDAL_WAIT=700.
    const give = () => res.writeHead(t[0], { "Content-Type": "application/vnd.api+json", ...t[2] }).end(typeof t[1] === "string" ? t[1] : JSON.stringify(t[1]));
    return req.url.startsWith("/v2/") ? void setTimeout(give, Number(process.env.FAKE_TIDAL_WAIT ?? 0)) : give();
  }
  const said = databases(new URL(req.url, "http://x"));
  if (said) {
    if (process.env.FAKE_LOG) console.log(req.url);
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(said));
  }
  const m = /^\/api\/image\/c(\d+)\?.*width=(\d+)/.exec(req.url);
  if (!m) return res.writeHead(404).end();
  if (BROKEN && m[1] % 4 === 1) return res.writeHead(BROKEN === 2 ? 200 : 404, { "Content-Type": "image/jpeg" }).end();
  // FAKE_COVERS=folder has photos for covers: 0.jpg, 1.jpg and so on.
  if (PHOTOS.length) return res.writeHead(200, { "Content-Type": "image/jpeg" }).end(PHOTOS[Number(m[1]) % PHOTOS.length]);
  res.writeHead(200, { "Content-Type": "image/svg+xml" }).end(cover(Number(m[1]), Number(m[2])));
});
new WebSocketServer({ server, path: "/api" }).on("connection", (ws) => {
  const mine = [];
  const send = (verb, id, name, body) => {
    const b = body === undefined ? null : Buffer.from(JSON.stringify(body));
    ws.send(Buffer.concat([Buffer.from(`MOO/1 ${verb} ${name}\nRequest-Id: ${id}\n${b ? `Content-Length: ${b.length}\nContent-Type: application/json\n` : ""}\n`), b ?? Buffer.alloc(0)]));
  };
  let pings = 0;
  const ping = setInterval(() => send("REQUEST", pings++, "com.roonlabs.ping:1/ping"), 3000);
  ws.on("close", () => { clearInterval(ping); mine.forEach((f) => f()); });
  ws.on("message", (data) => {
    const text = data.toString("utf8"), cut = text.indexOf("\n\n");
    const [, verb, full] = /^MOO\/1 (\w+) (.*)/.exec(text), id = /Request-Id: (\d+)/.exec(text)[1];
    if (verb !== "REQUEST") return;
    const [svc, method] = full.split("/"), body = cut + 2 < text.length ? JSON.parse(text.slice(cut + 2)) : {};
    const done = (n, b) => (LATE.has(method) ? void setTimeout(() => send("COMPLETE", id, n, b), Number(LATE.get(method))) : send("COMPLETE", id, n, b));
    if (process.env.FAKE_LOG) console.log(full, JSON.stringify(body));
    if (method === "info") return done("Success", { core_id: CORE_ID, display_name: "Pretend Roon", display_version: "2.0 (build 1500)" });
    if (method === "register") return void setTimeout(() => send("CONTINUE", id, "Registered", { core_id: CORE_ID, display_name: "Pretend Roon", display_version: "2.0", token: "t0k3n", provided_services: [], http_port: PORT }), body.token ? 0 : APPROVE);
    if (svc === "com.roonlabs.browse:1") {
      const r = method === "browse" ? browse(body) : load(body);
      return r?.[2] ? void setTimeout(() => done(r[0], r[1]), r[2]) : r ? done(...r) : undefined;
    }
    if (method === "subscribe_zones") {
      const s = (n, b) => send("CONTINUE", id, n, b);
      zoneSubs.add(s); mine.push(() => zoneSubs.delete(s));
      return s("Subscribed", { zones: zones.map(view) });
    }
    if (method === "subscribe_queue") {
      const s = { zone: body.zone_or_output_id, key: body.subscription_key, send: (n, b) => send("CONTINUE", id, n, b), end: () => done("Unsubscribed") };
      queueSubs.add(s); mine.push(() => queueSubs.delete(s));
      return s.send("Subscribed", { items: (findZone(s.zone)?.queue ?? []).map(qItem) });
    }
    if (method === "unsubscribe_queue") {
      for (const s of queueSubs) if (s.key === body.subscription_key) { queueSubs.delete(s); s.end(); }
      return done("Unsubscribed");
    }
    if (transport[method]) {
      const r = transport[method](body) ?? "Success";
      return MUTE.includes(method) ? undefined : done(r);
    }
    done("InvalidRequest", { error: full });
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`fake core on ${PORT}, ${albums.length} albums`));

// ---- Covers: drawn to be as unlike each other as real ones ----
function cover(n, size) {
  let s = n * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280), s / 233280);
  const h = Math.floor(r() * 360), h2 = (h + 40 + Math.floor(r() * 200)) % 360, k = n % 8;
  const c = (hue, sat, l) => `hsl(${hue} ${sat}% ${l}%)`;
  const a = albums.find((x) => x.key === `c${String(n).padStart(5, "0")}`);
  const words = (fill, y, sz) => `<text x="24" y="${y}" font-family="Arial" font-weight="700" font-size="${sz}" fill="${fill}">${(a?.title ?? "").replace(/&/g, "&amp;").slice(0, 18)}</text>`;
  const photo = (sat, l1, l2, f) => `<defs><linearGradient id="g" x2=".3" y2="1"><stop stop-color="${c(h, sat, l1)}"/><stop offset="1" stop-color="${c(h2, sat, l2)}"/></linearGradient><filter id="n" x="0" y="0" width="1" height="1"><feTurbulence type="fractalNoise" baseFrequency="${f}" numOctaves="4" seed="${n}"/><feColorMatrix values="1.6 0 0 0 -.4 1.6 0 0 0 -.4 1.6 0 0 0 -.4 0 0 0 0 .55"/></filter></defs><rect width="300" height="300" fill="url(#g)"/><rect width="300" height="300" filter="url(#n)" style="mix-blend-mode:overlay"/>`;
  const body = [
    () => `${photo(45, 62, 18, ".006 .02")}<circle cx="${60 + r() * 180}" cy="${50 + r() * 90}" r="${18 + r() * 30}" fill="${c(h, 80, 84)}"/>`,
    () => `<rect width="300" height="300" fill="#f7f6f3"/>${words("#111", 40, 20)}<rect x="24" y="${120 + r() * 60}" width="${80 + r() * 160}" height="3" fill="#111"/>`,
    () => `${photo(18, 40, 12, ".012 .012")}${words("#eee", 276, 22)}`,
    () => `<rect width="300" height="300" fill="${c(h, 95, 55)}"/>${[0, 1, 2, 3, 4].map((i) => `<circle cx="${r() * 300}" cy="${r() * 300}" r="${30 + r() * 60}" fill="${c((h2 + i * 70) % 360, 95, 58)}"/>`).join("")}`,
    () => `<rect width="300" height="300" fill="#09090a"/><circle cx="150" cy="150" r="${40 + r() * 60}" fill="none" stroke="#2a2a2d" stroke-width="2"/>`,
    () => `${photo(70, 48, 26, ".02 .004")}`,
    () => `<rect width="300" height="300" fill="${c(h, 30, 88)}"/><path d="M0 300L${r() * 200} ${80 + r() * 80}L300 300z" fill="${c(h2, 45, 38)}"/>${words(c(h2, 50, 22), 44, 22)}`,
    () => `${photo(35, 70, 40, ".004 .004")}<rect x="0" y="210" width="300" height="90" fill="${c(h, 30, 14)}"/>${words("#fff", 262, 24)}`,
  ][k]();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 300 300">${body}</svg>`;
}

// ---- The signal path connection ----
const flex = (v) => { const o = []; v = BigInt(v) & 0xffffffffffffffffn; do { o.unshift(Number(v & 127n) | (o.length ? 128 : 0)); v >>= 7n; } while (v); return Buffer.from(o); };
const str = (s) => Buffer.concat([flex(Buffer.byteLength(s)), Buffer.from(s)]);
const msg = (cmd, ...b) => { const body = Buffer.concat(b); return Buffer.concat([Buffer.from([cmd]), flex(body.length), body]); };
const T = [["Endpoint", ["Name", 20], ["Zone", 23]], ["Zone", ["State", 9], ["SignalPath", 23], ["WaveformData", 23], ["Queue", 23], ["NowPlaying", 23]], ["SignalPath", ["Quality", 9], ["Elements", 23]], ["DataList<Sooloos.Broker.Api.SignalPathElement>"],
  ["SignalPathElement", ["Quality", 9], ["Source", 23], ["SampleRateConversion", 23], ["DigitalVolume", 23], ["Output", 23], ["MqaAuthentication", 23]], ["SourceSignalPathElement", ["Format", 20], ["ContentSource", 9]], ["SampleRateConversionSignalPathElement", ["From", 20], ["To", 20]], ["DigitalVolumeSignalPathElement", ["Gain", 5]], ["OutputSignalPathElement", ["OutputType", 9], ["Name", 20]], ["DataList<int>"],
  ["Queue", ["CurrentItemIndex", 0]], ["DataList<Sooloos.Broker.Api.TransportTrack>"], ["TransportItem", ["Tracks", 23]], ["TransportTrack", ["Track", 23], ["IsCurrent", 2]], ["Track", ["Title", 20], ["LengthSeconds", 0]], ["MqaAuthenticationSignalPathElement", ["Format", 20]],
  ["Library"], ["Lyrics", ["Publisher", 20], ["Text", 20], ["LyricsSooid", 14], ["LRC", 20], ["Author", 20]]];
const types = T.map(([n, ...m], i) => msg(7, flex(i + 1), str(n.startsWith("DataList") ? `Base.${n}` : `Sooloos.Broker.Api.${n}`), flex(m.length), ...m.flatMap(([a, k]) => [str(`x Sooloos.Broker.Api.${n}::${a}`), flex(k)])));
const f = (i, v) => Buffer.concat([flex(i), v]);
const inl = (t, ...fs) => { const b = Buffer.concat([...fs, flex(0)]); return Buffer.concat([flex(1), flex(t), flex(b.length), b]); };
const rate = ([n, hz, bits]) => `${n} ${hz / 1000}kHz ${bits}bit 2ch`;
// As Roon does: 2,000 numbers from 0 to 255, each of them twice, and silence at the end.
function loudness(t) {
  const n = [...t.title].reduce((s, c) => (s * 31 + c.charCodeAt(0)) >>> 0, 7);
  return Array.from({ length: 2000 }, (_, i) => (i >> 1) / 1000).map((a) => (a > 0.96 ? 0 : Math.round(Math.max(0, Math.min(255, 175 + 70 * Math.sin(a * (9 + (n % 9)) + n) - 120 * Math.exp(-(((a - 0.3 - (n % 40) / 100) / 0.04) ** 2)) + 40 * Math.sin(a * 5e3))))));
}
const listeners = new Set();
function pathsNow() {
  const m = [];
  zones.forEach((z, zi) => {
    const zo = 1000 + zi * 10, t = z.state === "stopped" ? null : z.queue[0];
    const lossy = t && /MP3|AAC/.test(t.format[0]), up = t && zi === 2;
    const els = !t ? [] : [inl(5, f(1, flex(lossy ? 1 : 3)), f(2, inl(6, f(1, str(rate(t.format))), f(2, flex(1))))), ...(t && MQA(t) ? [inl(5, f(1, flex(4)), f(6, inl(16, f(1, str("MQA Studio 44.1kHz")))))] : []), ...(up ? [inl(5, f(1, flex(4)), f(3, inl(7, f(1, str(`${t.format[1] / 1000}kHz`)), f(2, str("384kHz")))))] : []), inl(5, f(1, flex(3)), f(5, inl(9, f(1, flex([7, 13, 13, 1][zi % 4])), f(2, str(name(z))))))];
    m.push(msg(3, flex(zo + 2), flex(4), flex(els.length), ...els), msg(3, flex(zo + 1), flex(3), f(1, flex(lossy ? 1 : up ? 4 : 3)), f(2, flex(zo + 2)), flex(0)), msg(3, flex(zo), flex(2), f(1, flex(0)), f(2, flex(zo + 1)), f(3, flex(t ? zo + 3 : 0)), f(4, flex(zo + 4)), f(5, flex(t ? oid(t) : 0)), flex(0)), msg(3, flex(zo + 4), flex(11), f(1, flex(z.past?.length ?? 0)), flex(0)));
    if (t) m.push(songOf(t), msg(3, flex(zo + 3), flex(10), flex(2000), ...loudness(t).map(flex)));
    for (const o of z.outs) m.push(msg(3, flex(100 + Number(o.output_id.slice(1))), flex(1), f(1, str(o.display_name)), f(2, flex(zo)), flex(0)));
  });
  return Buffer.concat([msg(4, flex(LIBRARY), flex(17)), ...m]);
}
// The queue as Roon's own apps have it: with what was played before, and with numbers of its own.
const lineup = (z) => [...(z.past ?? []), ...z.queue], oid = (t) => 100000 + t.id * 4;
const songOf = (t) => Buffer.concat([msg(3, flex(oid(t)), flex(13), f(1, flex(oid(t) + 1)), flex(0)), msg(3, flex(oid(t) + 1), flex(12), flex(1), flex(oid(t) + 2)), msg(3, flex(oid(t) + 2), flex(14), f(1, flex(oid(t) + 3)), f(2, Buffer.from([1])), flex(0)), msg(3, flex(oid(t) + 3), flex(15), f(1, str(t.title)), f(2, flex(t.len)), flex(0))]);
// FAKE_NO_EDIT=1 is a Roon that calls these something else, and =2 one that does nothing.
const NO_EDIT = process.env.FAKE_NO_EDIT;
const LIBRARY = 50;
// Made-up words. Most songs have them timed, some only have the words, and some have none.
// FAKE_LYRICS=timed, plain or none is the same for every song, and =missing a Roon without the method.
const VERSES = [
  ["I left the kitchen light on", "in case you came back late", "The kettle knows your footsteps", "the gate knows how to wait"],
  ["And oh, we were slow to begin", "slow as the tide coming in", "Hold on to the rail, love", "and let the morning in"],
  ["There's rain inside the radio", "there's salt along the sill", "You said that you'd be gone by June and I believe you will, though every postcard says that you are standing still", "and here the clocks are standing still"],
  ["Count the lamps on the harbour wall", "one for the winter, one for the fall", "One for the name that I never could call", "and one for nothing at all"],
];
function wordsOf(t) {
  const n = [...t.title].reduce((s, c) => (s * 33 + c.charCodeAt(0)) >>> 0, 5), kind = process.env.FAKE_LYRICS ?? ["timed", "timed", "timed", "plain", "none"][n % 5];
  if (kind === "none") return null;
  const parts = [0, 1, 2, 1, 3, 1].map((v) => VERSES[(v + (n % 4)) % 4]), text = parts.map((p) => p.join("\n")).join("\n\n");
  if (kind === "plain") return { text };
  // A start without words, and a break after the third verse.
  let at = 9;
  const stamp = (s) => `[${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}]`, step = (t.len - 45) / 26;
  const lines = parts.flatMap((p, i) => [...p.map((l) => { const s = `${stamp(at)}${l}`; at += step; return s; }), ...(i === 2 ? [stamp(at)] : [])].concat(i === 2 ? ((at += 14), []) : []));
  return { text, lrc: ["[ar:Somebody]", ...lines, stamp(at)].join("\n") };
}
/** What a method does and sends back: its status, and what follows. */
function called(s, on, method, num) {
  const z = zones[(on - 1004) / 10], is = (m) => method.startsWith(`Sooloos.Broker.Api.Queue::${m}(`);
  const some = () => (num(), Array.from({ length: num() }, num));
  if (on === LIBRARY && method.startsWith("Sooloos.Broker.Api.Library::GetLyrics(")) {
    const id = num(), t = zones.flatMap(lineup).find((t) => oid(t) + 3 === id), w = t && wordsOf(t);
    if (process.env.FAKE_LYRICS === "missing") return [str("MissingMethod")];
    if (!t) return [str("InvalidTrack")];
    // Roon's own way of saying there are none.
    if (!w) return [str("NotFound")];
    return [flex(0), inl(18, ...(w.text ? [f(2, str(w.text))] : []), ...(w.lrc ? [f(4, str(w.lrc))] : []), f(5, str("A. Nobody")))];
  }
  if (NO_EDIT === "1" || !z) return [str("MissingMethod")];
  if (is("GetItems")) {
    const l = lineup(z), b = Buffer.concat([flex(l.length), ...l.map((t) => flex(oid(t)))]);
    s.write(Buffer.concat(l.map(songOf)));
    return [flex(0), flex(b.length), b];
  }
  if (is("RemoveAll")) {
    if (!NO_EDIT) [z.queue, z.past, z.pos, z.state] = [[], [], 0, "stopped"], changed(z, true);
    return [flex(0)];
  }
  const ids = some(), at = z.past?.length ?? 0, all = lineup(z), those = ids.map((i) => all.find((t) => oid(t) === i));
  if (NO_EDIT) return [flex(0)];
  if (those.some((t) => !t)) return [str("InvalidItem")];
  const rest = all.filter((t) => !those.includes(t));
  if (is("MoveItems")) {
    const point = num(), to = num(), n = rest.findIndex((t) => oid(t) === to);
    if (n < 0 || ![2, 3].includes(point)) return [str("InvalidItem")];
    rest.splice(n + (point === 2 ? 1 : 0), 0, ...those);
  } else if (!is("RemoveItems")) return [str("MissingMethod")];
  z.queue = rest.slice(at);
  changed(z, true);
  return [flex(0)];
}
function paths() { for (const s of listeners) s.write(pathsNow()); }
net.createServer((s) => {
  let step = 0, buf = Buffer.alloc(0);
  const methods = new Map();
  s.on("error", () => {}).on("close", () => listeners.delete(s)).on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (step === 0 && buf.length >= 38) { buf = buf.subarray(38); step = 1; s.write(Buffer.from("ROON\x01\x80", "latin1")); }
    if (step === 1 && buf.length >= 6) { buf = buf.subarray(6); step = 2; s.write(Buffer.concat([Buffer.from("ROON\x01\x82", "latin1"), Buffer.alloc(16, 7)])); }
    if (step === 2 && buf.length > 100) { buf = Buffer.alloc(0); step = 3; s.write(msg(1)); return; }
    if (step === 3) {
      while (buf.length > 2) {
        const cmd = buf[0] & 63, reply = buf[0] & 128; let at = 1;
        const num = () => { let v = 0; for (;;) { const b = buf[at++]; v = v * 128 + (b & 127); if (!(b & 128)) return v; } };
        const rid = reply || buf[0] & 64 ? num() : null, n = num(), end = at + n;
        if (buf.length < end) break;
        let sends;
        if (!reply && cmd === 6) { const id = num(), len = num(); methods.set(id, buf.toString("utf8", at, at + len)); }
        if (!reply && cmd === 3) sends = Buffer.concat(called(s, num(), methods.get(num()) ?? "", num));
        buf = buf.subarray(end);
        if (reply || rid === null) continue;
        // In two parts, as Roon does with long ones.
        if (sends) { const half = sends.length >> 1; s.write(Buffer.concat([Buffer.from([0x80]), flex(rid), flex(half), sends.subarray(0, half), Buffer.from([0xc0]), flex(rid), flex(sends.length - half), sends.subarray(half)])); continue; }
        s.write(Buffer.concat([Buffer.from([0xc0]), flex(rid), flex(cmd === 2 ? 2 : 0), ...(cmd === 2 ? [flex(0), flex(5)] : [])]));
        if (cmd === 2) { s.write(Buffer.concat(types)); const p = pathsNow(); s.write(p.subarray(0, 50)); setTimeout(() => { s.write(p.subarray(50)); listeners.add(s); s.write(pathsNow()); }, 50); }
      }
    }
  });
}).listen(PORT + 2, "127.0.0.1");
