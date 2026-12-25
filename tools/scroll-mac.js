// For scroll-mac.swift. Home with one album to carry on with, so the page ends early and the rest waits below it. What the page
// itself knows is kept for every picture it draws: where it is, how long it is, and where the next part is.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const { get, set } = await import("/src/store.ts");
const find = () => get().lists.albums?.items.find((i) => i.t === "Broken Engines");
while (!find()) await wait(200);
const now = Math.floor(Date.now() / 1000), album = find();
set({ history: ["Gas Food Nothing", "Arcade Closing"].map((t, i) => ({ t, a: album.s, al: album.t, k: album.k, z: "z1", at: now - 600 + i * 200, s: 200 })) });
const nav = (name) => [...document.querySelectorAll(".side nav button")].find((b) => b.textContent === name).click();
nav(what === "list" || what === "flings" ? "Tracks" : "Home");
document.head.append(Object.assign(document.createElement("style"), { textContent: style }));
await wait(2000);
window.queue = () => document.querySelector('.player [aria-label="Queue"], .player [title="Queue"]').click();
window.whole = () => dispatchEvent(new KeyboardEvent("keydown", { key: "n", bubbles: true }));
window.afresh = () => {
  const list = document.querySelector("main .rows"), top = list.scrollTop;
  list.style.display = "none";
  void list.offsetHeight;
  list.style.display = "";
  list.scrollTop = top;
};
if (what === "queue") {
  nav("Albums");
  await wait(800);
  document.querySelector(".tile .go").click();
  await wait(2500);
}
if (what !== "home") return `${what}, ${innerWidth}x${innerHeight}`;
const el = document.querySelector(".home"), part = document.querySelector(".homemid"), seen = [];
const look = () => {
  seen.push(`${Math.round(el.scrollTop)}/${el.scrollHeight - el.clientHeight}/${Math.round(part.getBoundingClientRect().top)}`);
  requestAnimationFrame(look);
};
look();
window.told = () => {
  const n = seen.map((s) => s.split("/").map(Number)), turns = n.filter((x, i) => i > 1 && Math.sign(x[2] - n[i - 1][2]) * Math.sign(n[i - 1][2] - n[i - 2][2]) < 0).length;
  webkit.messageHandlers.log.postMessage(`${n.length} pictures, the next part changed direction ${turns} times`);
  webkit.messageHandlers.log.postMessage(seen.filter((s, i) => s !== seen[i - 1]).join(" "));
};
return `${innerWidth}x${innerHeight}, ${el.scrollHeight} in ${el.clientHeight}, ${JSON.stringify(el.dataset)}, ${navigator.userAgent}`;
