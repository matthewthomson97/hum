// Waits for the running app (its WebView2 listening on port 9222) to offer the version given, and
// presses the button.
import WebSocket from "ws";

const want = process.argv[2], wait = (ms) => new Promise((r) => setTimeout(r, ms));
let page;
for (let i = 0; i < 60 && !page; i++) {
  await wait(1000);
  page = await fetch("http://127.0.0.1:9222/json").then((r) => r.json()).then((l) => l.find((p) => p.type === "page"), () => null);
}
if (!page) throw new Error("Hum's window never opened");
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.on("open", r));
let id = 0;
const js = (expression) => new Promise((ok) => {
  const n = ++id;
  const t = setTimeout(() => ok(undefined), 5000);
  ws.on("message", function hear(m) {
    const d = JSON.parse(m);
    if (d.id === n) (clearTimeout(t), ws.off("message", hear), ok(d.result.result?.value));
  });
  ws.send(JSON.stringify({ id: n, method: "Runtime.evaluate", params: { expression, returnByValue: true } }));
});
let text;
for (let i = 0; i < 60 && !(text = await js(`document.querySelector(".update")?.textContent`)); i++) await wait(1000);
console.log("The app offers:", text);
if (!text?.includes(want)) process.exit(1);
// The app closes under us as it updates, so don't wait for the answer.
js(`document.querySelector(".update").click()`);
await wait(2000);
process.exit(0);
