#!/usr/bin/env node
// Stands in for the language model in tests (point HUM_LLAMA here): it follows the grammar and
// picks whatever comes first. Like the real one, it answers nobody without the key.
import http from "node:http";

const port = Number(process.argv[process.argv.indexOf("--port") + 1]);
function answer(text) {
  const count = (re) => [...text.matchAll(re)].length;
  if (text.startsWith("Rate how")) return Array.from({ length: count(/^\d+\. /gm) }, (_, i) => `${i + 1}: ${i % 10},5,2,9`).join("\n");
  if (text.includes("Write it as first,last")) return "2,5,5,1 voices fine best 1";
  if (text.includes("In at most 60 words")) return "Calm songs with few words. Anything loud would spoil it.";
  if (text.includes("title | artist")) return "Made Up | Nobody\nNew Moon | Strangers\n";
  // Every seventh song doesn't suit.
  if (text.includes("as number: energy,voice,fit")) return Array.from({ length: count(/^\d+\. /gm) }, (_, i) => `${i + 1}: ${i % 10},v,${i % 7 === 6 ? 2 : 8}`).join("\n");
  if (text.includes("Pick the")) return Array.from({ length: Number(/Pick the (\d+)/.exec(text)[1]) }, (_, i) => i + 1).join(",");
  return Array.from({ length: count(/^Album \d+: /gm) }, (_, i) => `${i + 1}: 1,2`).join("\n");
}
http.createServer((req, res) => {
  if (req.url === "/health") return res.end("{}");
  if (req.headers.authorization !== `Bearer ${process.env.LLAMA_API_KEY}`) return res.writeHead(401).end("{}");
  let b = "";
  req.on("data", (d) => (b += d)).on("end", () => res.end(JSON.stringify({ choices: [{ message: { content: answer(JSON.parse(b).messages[0].content) } }] })));
}).listen(port, "127.0.0.1");
