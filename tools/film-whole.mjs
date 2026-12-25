// Films the cover going to the whole screen and back in the installed app on Windows, and says what
// the screen showed picture by picture. For film-whole.ps1, on GitHub's machines only.
import { spawn } from "node:child_process";
import fs from "node:fs";
import WebSocket from "ws";

const [, , out, name, dist] = process.argv, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 60 && !page; i++) {
  await wait(1000);
  page = await fetch("http://127.0.0.1:9222/json").then((r) => r.json()).then((l) => l.find((p) => p.type === "page" && !/mini|popout/.test(p.url)), () => null);
}
if (!page) throw new Error("Hum's window never opened");
const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
await new Promise((r) => ws.on("open", r));
let id = 0;
const send = (method, params = {}) => new Promise((ok) => (waiting.set(++id, ok), ws.send(JSON.stringify({ id, method, params }))));
const TYPES = { js: "text/javascript", css: "text/css", html: "text/html", woff2: "font/woff2" };
ws.on("message", (m) => {
  const d = JSON.parse(m);
  if (d.id) return waiting.get(d.id)?.(d.result ?? d), waiting.delete(d.id);
  if (d.method !== "Fetch.requestPaused") return;
  // The page as it's in the repository now, in the program as it was built before.
  const path = new URL(d.params.request.url).pathname, file = `${dist}${path === "/" ? "/index.html" : path}`;
  if (!fs.existsSync(file)) return void send("Fetch.continueRequest", { requestId: d.params.requestId });
  void send("Fetch.fulfillRequest", { requestId: d.params.requestId, responseCode: 200, responseHeaders: [{ name: "Content-Type", value: TYPES[file.split(".").pop()] ?? "application/octet-stream" }], body: fs.readFileSync(file).toString("base64") });
});
const js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
const until = async (what, seconds = 25) => {
  for (let i = 0; i < seconds * 4; i++) if (await js(what)) return true; else await wait(250);
  console.log("never:", what);
};
// Build machines have the animations switched off.
await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
if (dist) {
  await send("Fetch.enable", { patterns: [{ urlPattern: "http://tauri.localhost/*" }] });
  await send("Page.reload", { ignoreCache: true });
  await wait(3000);
}
await until(`[...document.querySelectorAll(".home .cover img")].some((i) => i.naturalWidth)`);
if (!(await js(`!!document.querySelector(".playingnow")`))) {
  await js(`[...document.querySelectorAll("main button")].find((b) => b.textContent.trim() === "Play")?.click()`);
  await until(`!!document.querySelector(".playingnow img")`);
}
await js(`document.querySelector('.titlebar [aria-label="Maximise"]')?.click()`);
await wait(1500);
await js(`dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }))`);
await until(`!!document.querySelector(".now .enlarge")`);
await js(`document.querySelector('.now .nowbar [aria-label="Cover"]')?.click()`);
await wait(2500);
console.log(name, "page", await js(`JSON.stringify([innerWidth, innerHeight, screen.width, screen.height, devicePixelRatio])`));
await js(`window.seen = []; (function f(t) { const c = document.querySelector(".wholecover .cover")?.getBoundingClientRect(), v = document.querySelector(".traveller")?.getBoundingClientRect(), s = [innerWidth, innerHeight, document.documentElement.dataset.whole ?? "", v ? [v.x, v.y, v.width].map(Math.round).join() : "", c ? [c.x, c.y, c.width].map(Math.round).join() : ""].join(" | "); if (window.seen.at(-1)?.[1] !== s) window.seen.push([Math.round(performance.now()), s]); requestAnimationFrame(f); })()`);
const film = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "gdigrab", "-draw_mouse", "0", "-framerate", "60", "-t", "7", "-i", "desktop", "-c:v", "libx264rgb", "-preset", "ultrafast", "-crf", "8", `${out}/${name}.mkv`], { stdio: "inherit" });
await wait(2000);
await js(`(document.querySelector(".now .enlarge").dispatchEvent(new PointerEvent("pointerenter")), document.querySelector(".now .enlarge").click(), window.at = performance.now(), 1)`);
await wait(2500);
await js(`(document.querySelector(".wholescreen")?.click(), 1)`);
await new Promise((r) => film.on("exit", r));
console.log(name, "timeline", (await js(`JSON.stringify(window.seen.map(([t, s]) => [Math.round(t - window.at), s]))`)).replaceAll("],[", "]\n["));
process.exit(0);
