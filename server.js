// Holds your Fish Audio key privately on Render. Never put the key in this file.
const http = require("http");

const KEY = process.env.FISH_API_KEY;
const ALLOWED = (process.env.ALLOWED_VOICES || "")
  .split(",").map((s) => s.trim()).filter(Boolean);
const PORT = process.env.PORT || 8090;

if (!KEY || ALLOWED.length === 0) {
  console.log("Set FISH_API_KEY and ALLOWED_VOICES in Render first.");
  process.exit(1);
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// Safety limit so strangers cannot burn your free credit: 20 voices per minute.
let windowStart = Date.now();
let used = 0;
function allowed() {
  if (Date.now() - windowStart > 60000) { windowStart = Date.now(); used = 0; }
  used += 1;
  return used <= 20;
}

http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }

  // Wake-up / health check
  if (req.method === "GET") { res.writeHead(200, CORS); return res.end("ok"); }

  if (req.method !== "POST" || req.url !== "/tts") { res.writeHead(404, CORS); return res.end(); }
  if (!allowed()) { res.writeHead(429, CORS); return res.end(); }

  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 5000) { res.writeHead(413, CORS); return res.end(); }
  }

  try {
    const { text, voice } = JSON.parse(body);
    if (!ALLOWED.includes(String(voice))) { res.writeHead(403, CORS); return res.end(); }

    const fish = await fetch("https://api.fish.audio/v1/tts", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + KEY,
        "Content-Type": "application/json",
        "model": "s2-pro",
      },
      body: JSON.stringify({
        text: String(text).slice(0, 300),
        reference_id: String(voice),
        format: "mp3",
      }),
    });
    if (!fish.ok) { res.writeHead(502, CORS); return res.end(); }

    res.writeHead(200, { ...CORS, "Content-Type": "audio/mpeg" });
    res.end(Buffer.from(await fish.arrayBuffer()));
  } catch (e) {
    res.writeHead(400, CORS);
    res.end();
  }
}).listen(PORT, "0.0.0.0", () => console.log("Fish helper running on port " + PORT));
