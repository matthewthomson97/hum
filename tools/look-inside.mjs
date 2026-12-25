// Looks inside the running app's window (its WebView2 must listen on port 9222) while it's
// connected to the pretend Roon Server, plays an album, and saves pictures to the folder given.
// A Mac's web view can't be looked into like that, so there hum itself lets this in, if it's built with
// the `look` feature (see look.rs). The checks are the same.
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import WebSocket from "ws";

const out = process.argv[2] ?? ".";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const mac = process.platform === "darwin";
let page;
for (let i = 0; i < 60 && !page; i++) {
  await wait(1000);
  if (mac) page = await new Promise((ok) => {
    const s = new WebSocket("ws://127.0.0.1:9222").on("open", () => (s.close(), ok({ webSocketDebuggerUrl: "ws://127.0.0.1:9222" }))).on("error", () => ok(null));
  });
  else page = await fetch("http://127.0.0.1:9222/json").then((r) => r.json()).then((l) => l.find((p) => p.type === "page"), () => null);
}
if (!page) throw new Error("Hum's window never opened");
let ws, id = 0, view = "main";
const look = async (at) => {
  ws = new WebSocket(at.webSocketDebuggerUrl);
  await new Promise((r) => ws.on("open", r));
};
await look(page);
const send = (method, params = {}) =>
  new Promise((ok) => {
    const n = ++id;
    ws.on("message", function hear(m) {
      const d = JSON.parse(m);
      if (d.id === n) (ws.off("message", hear), ok(d.result));
    });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
/** What a script comes to on a Mac. A promise can't be handed over, so it leaves its answer behind. */
const ask = (js, place) => new Promise((ok) => {
  const n = ++id;
  ws.on("message", function hear(m) {
    const d = JSON.parse(m);
    if (d.id === n) (ws.off("message", hear), ok(d.value));
  });
  ws.send(JSON.stringify({ id: n, window: view, js, place }));
});
async function onMac(expression) {
  let one = true;
  try { new Function(`return (${expression}\n)`); } catch { one = false; }
  const key = `look${++id}`;
  await ask(`window.${key} = null; (async () => { ${one ? `return (${expression}\n)` : expression} })().then((v) => (window.${key} = { v }), (e) => (window.${key} = { e: String(e) })); 1`);
  for (let i = 0; i < 100; i++) {
    const r = await ask(`JSON.stringify(window.${key} ?? null)`), got = r && JSON.parse(r);
    if (got) return got.e && console.log("      went wrong:", got.e), got.v;
    await wait(50);
  }
}
const js = async (expression) => mac ? onMac(expression) : (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
let bad = 0;
async function check(what, expression, seconds = 20) {
  let v;
  for (let i = 0; i < seconds * 2 && !(v = await js(expression)); i++) await wait(500);
  if (!v) bad++;
  console.log(v ? "ok   " : "FAIL ", what);
}
const shot = async (name) => {
  if (mac) return void execFileSync("screencapture", ["-x", `${out}/${name}.png`]);
  fs.writeFileSync(`${out}/${name}.png`, Buffer.from((await send("Page.captureScreenshot")).data, "base64"));
  // Small enough to read back from the build log.
  if (process.env.PICTURES_IN_LOG) console.log(`${name}.jpg ${(await send("Page.captureScreenshot", { format: "jpeg", quality: 45 })).data}`);
};

// Build machines have Windows' animations switched off. Most people don't, so it's looked at with them.
const still = await js(`matchMedia("(prefers-reduced-motion: reduce)").matches`);
console.log("      the system's own animations:", still ? "off" : "on");
const moves = !mac || !still;
if (!mac) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
const nav = (name) => js(`[...document.querySelectorAll(".side nav button")].find((b) => b.textContent === "${name}").click()`);
await check("opens on Home, with something on it", `document.querySelector(".home h1")?.textContent === "Home" && [...document.querySelectorAll(".home .cover img")].some((i) => i.naturalWidth > 0)`);
await wait(1500);
await shot("home");
await nav("Albums");
await check("albums from the server", `document.querySelectorAll(".tile").length > 5`);
await check("covers", `[...document.querySelectorAll(".tile img")].some((i) => i.naturalWidth > 0)`);
await check("Kal's typeface", `document.fonts.check("700 20px 'DM Sans'")`);
await check("the top of a page fades only once it is scrolled", `(() => { const e = document.querySelector(".rows"), c = getComputedStyle(e); return e.scrollTop === 0 && c.getPropertyValue("--over") === "0px" && parseFloat(c.getPropertyValue("--under")) > 20; })()`);
await js(`document.querySelector(".tile .go").click()`);
await check("playing", `!!document.querySelector(".tile.playing") && !!document.querySelector('.player [aria-label="Pause"]')`);
await check("glass behind it", `[...document.querySelectorAll(".glass canvas")].some((c) => { const x = new OffscreenCanvas(8, 8).getContext("2d"); return c.width > 300 && (x.drawImage(c, 0, 0, 8, 8), x.getImageData(4, 4, 1, 1).data[3] === 255); })`);
await check("stream quality", `/kHz/.test(document.querySelector(".player .badge").textContent)`);
await shot("library");
// In a low window the cover is in the bar, and opens the full view from there.
await js(`(document.querySelector(".playingnow .big") ?? document.querySelector(".player .playingnow")).click()`);
await check("now playing", `!!document.querySelector(".recordbox .disc.out")`);
await wait(1500);
await shot("record");
await js(`document.querySelector('.now [aria-label="Lyrics"]').click()`);
await check("the song's words", `document.querySelectorAll(".lyricsbox [data-n]").length > 3`);
await wait(1200);
await shot("lyrics");
await js(`document.querySelector('.now [aria-label="Record"]').click()`);
await wait(1000);
// The next song, by the button: everything changes over, and nothing of the last one stays behind.
await js(`window.was = document.querySelector(".now h1").textContent; document.querySelector('.player [aria-label="Next"]').click()`);
await check("the next song comes on", `!document.querySelector(".now .ghost") && document.querySelector(".now h1").textContent !== window.was`);
// Without the system's animations it lies still.
if (moves) await check("on a record that turns", `document.querySelector(".vinyl .turns")?.getAnimations()[0]?.playState === "running" && document.querySelector(".vinyl .turns").getAnimations()[0].playbackRate > 0.5`);
// Away from the middle of the screen, from where the cover has the longest way. The film shows how it goes.
if (mac) {
  await ask("", [120, 90, 1000, 640]);
  await wait(1500);
  spawn("screencapture", ["-x", "-v", "-V", "9", `${out}/whole.mov`], { stdio: "ignore" });
  await wait(2500);
}
await js(`window.before = innerWidth * innerHeight; document.querySelector(".now .enlarge").click()`);
await check("the cover on the whole screen", `document.documentElement.dataset.whole === "on" && innerWidth === screen.width && innerHeight === screen.height && Math.round(document.querySelector(".wholecover .cover").getBoundingClientRect().height) === Math.min(innerWidth, innerHeight)`);
await wait(500);
await shot("whole");
await js(`document.querySelector(".wholescreen").click()`);
await check("and back in its place", `!document.querySelector(".wholescreen") && innerWidth * innerHeight === window.before`);
// A click right after it is taken for one on the way out.
await wait(1000);
// With the real pointer, as the page alone doesn't know about one over the round buttons.
if (mac) {
  const point = (x, y) => execFileSync("osascript", ["-l", "JavaScript", "-e", `ObjC.import("CoreGraphics"); for (const d of [0, 1, 2]) { $.CGEventPost(0, $.CGEventCreateMouseEvent(null, 5, { x: ${x} + d, y: ${y} }, 0)); delay(0.05); }`]);
  point(600, 400);
  await wait(500);
  spawn("screencapture", ["-x", "-v", "-V", "9", `${out}/corner.mov`], { stdio: "ignore" });
  await wait(2500);
  point(145, 112);
  await check("the round buttons in the place of the name", `!!document.querySelector(".titlebar.near")`, 5);
  await wait(1500);
  await check("for as long as the pointer is there, with the name gone", `!!document.querySelector(".titlebar.near") && getComputedStyle(document.querySelector(".brand")).color.endsWith(", 0)")`, 1);
  await shot("corner");
  console.log(await js(`JSON.stringify([document.querySelectorAll(".brand").length, document.elementsFromPoint(40, 20).map((e) => e.tagName + "." + e.className), [...document.body.children].map((e) => e.tagName + "." + e.className + "#" + e.id)])`));
  point(600, 400);
  await check("and the name again after that", `!document.querySelector(".titlebar.near")`, 5);
}
await js(`window.before = innerWidth * innerHeight; document.querySelector('.now [aria-label="Drift"]').click()`);
await check("Drift, over the whole screen", `!!document.querySelector(".drift.lit") && innerWidth === screen.width && innerHeight === screen.height`);
await check("the system says how long nobody was here", `window.__TAURI_INTERNALS__.invoke("idle").then((n) => Number.isInteger(n) && n < 86400)`);
if (mac) {
  const kept = /\(hum\).*PreventUserIdleDisplaySleep/.test(execFileSync("pmset", ["-g", "assertions"]).toString());
  if (!kept) bad++;
  console.log(kept ? "ok   " : "FAIL ", "the screen is kept on");
} else await check("the screen can be kept on", `navigator.wakeLock.request("screen").then((l) => l.release().then(() => true), () => false)`);
await wait(2000);
await shot("drift");
// With a real click: whatever lies over the button would get it instead. On a Mac it's the page that finds
// out what's there.
const EVENTS = { mouseMoved: ["pointermove"], mousePressed: ["pointerdown", "mousedown"], mouseReleased: ["pointerup", "mouseup", "click"] };
const mouse = (type, x, y, more = {}) => mac ? js(`${JSON.stringify(EVENTS[type])}.forEach((t) => (document.elementFromPoint(${x}, ${y}) ?? document.body).dispatchEvent(new (t.startsWith("p") ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, screenX: ${x}, screenY: ${y} })))`) : send("Input.dispatchMouseEvent", { type, x, y, ...more });
await mouse("mouseMoved", 300, 300);
await mouse("mouseMoved", 340, 330);
await wait(700);
const at = await js(`(() => { const r = [...document.querySelectorAll(".drift button")].find((b) => b.textContent === "Leave Drift").getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
await mouse("mouseMoved", ...at);
for (const type of ["mousePressed", "mouseReleased"]) await mouse(type, ...at, { button: "left", clickCount: 1 });
await check("and back out of it with a click", `!document.querySelector(".drift") && innerWidth * innerHeight === window.before`);
// It keeps clicks off the page for a moment after it closes.
await wait(1000);
await js(`document.querySelector('.now [aria-label="Back to the library"]').click()`);
// The left menu, and the pages that nothing else here opens.
await js(`[...document.querySelectorAll(".side .folds-out")].find((d) => d.textContent === "Albums").querySelector(".chev").click()`);
await check("the menu unfolds to what was played", `!!document.querySelector(".side .lately img")`);
await shot("menu");
await js(`[...document.querySelectorAll(".side .folds-out")].find((d) => d.textContent === "Albums").querySelector(".chev").click()`);
for (const [name, there] of [["Discover", `document.querySelector("main h1")?.textContent === "Discover"`], ["Stats", `!!document.querySelector(".stats") && document.querySelector("main h1")?.textContent === "Stats"`]]) {
  await nav(name);
  await check(name, there);
  await wait(1200);
  await shot(name.toLowerCase());
}
await nav("TIDAL");
await check("TIDAL's page, in rows of covers", `document.querySelector("main h1")?.textContent === "TIDAL" && document.querySelectorAll(".service .disc-row .tile img").length > 3`);
await wait(1200);
await shot("tidal");
await nav("Tracks");
await check("songs", `document.querySelectorAll(".lib .sel .row").length > 5`);
await js(`[...document.querySelectorAll(".lib .sel .row")].slice(1, 3).forEach((r) => r.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ${mac ? "metaKey" : "ctrlKey"}: true })))`);
await check("two of them selected", `/^2 songs selected/.test(document.querySelector(".selbar.open")?.textContent ?? "")`);
await wait(600);
await shot("tracks");
await js(`document.querySelector('.selbar [aria-label^="Clear selection"]').click()`);
await check("and let go again", `!document.querySelector(".selbar.open")`);
await check("TIDAL and mood playlists answer", `Promise.all(["tidal", "mood_state"].map((cmd) => window.__TAURI_INTERNALS__.invoke("call", { cmd, args: {} }))).then(([t, m]) => !!t && m.stage === "missing", () => false)`);
// What only the system can say: the monitors, and what hum takes from the computer.
const invoke = (what) => js(`window.__TAURI_INTERNALS__.invoke(${what}).then((v) => JSON.stringify(v), String)`);
console.log("      the monitors:", await invoke(`"screens"`));
await check("it knows the monitor it's on", `window.__TAURI_INTERNALS__.invoke("screens").then((l) => ${mac ? "l.filter((s) => s.here).length === 1" : "true"})`);
await invoke(`"call", { cmd: "usage", args: {} }`);
await wait(1500);
console.log("      what it uses:", await invoke(`"call", { cmd: "usage", args: { disk: true } }`));
await check("Usage has numbers", `window.__TAURI_INTERNALS__.invoke("call", { cmd: "usage", args: {} }).then((u) => u.app.memory > 1e7, () => false)`);
await check("the log is kept", `window.__TAURI_INTERNALS__.invoke("call", { cmd: "log", args: {} }).then((l) => l.length > 50, () => false)`);
await nav("Settings");
await check("settings, with updates", `!!document.querySelector(".settabs") && /Check for updates/.test(document.querySelector(".setfoot").textContent) && /hum \\d/.test(document.querySelector(".setfoot").textContent)`);
await wait(600);
await shot("settings");
// The popout by the clock, opened as a click on the icon would.
const opened = await js(`window.__TAURI_INTERNALS__.invoke("popout", { on: true }).then(() => "", String)`);
if (opened) console.log("      the popout said:", opened);
await wait(3000);
const seen = `window.__TAURI_INTERNALS__.invoke("plugin:window|is_visible", { label: "popout" })`;
await check("the popout opens and stays", seen);
const big = ws, small = mac ? page : await fetch("http://127.0.0.1:9222/json").then((r) => r.json()).then((l) => l.find((p) => p.url.endsWith("?popout")));
if (small) {
  await look(small);
  if (mac) view = "popout";
  await check("with the song and its controls", `!!document.querySelector('.popout [aria-label="Pause"]') && !!document.querySelector(".popout .what b").textContent`);
  await shot("popout");
  await js(`document.querySelector(".popout .foot .btn:last-child").click()`);
  ws.close();
  ws = big;
  view = "main";
} else bad++;
await check("and goes when hum is opened", `${seen}.then((v) => !v)`);
if (bad) console.log((await js("document.body.innerText"))?.slice(0, 1500));
process.exit(bad ? 1 : 0);
