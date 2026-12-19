// Fish Audio helper for Render. Your key lives only in Render's Environment page.
const http = require("http");

// The free Fish model (Fish told us to use this one). Change it here if Fish renames it.
const FISH_MODEL = "s2.1-pro-free";

const KEY = (process.env.FISH_API_KEY || "").trim();
const ALLOWED = (process.env.ALLOWED_VOICES || "")
  .split(",").map((s) => s.trim()).filter(Boolean);
const PORT = process.env.PORT || 8090;

console.log("Starting helper. Model:", FISH_MODEL,
  "| Key set:", KEY ? "yes (" + KEY.length + " characters)" : "NO",
  "| Voices allowed:", ALLOWED.length);

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

// Safety limit so strangers cannot burn your free allowance: 20 voices per minute.
let windowStart = Date.now();
let used = 0;
function allowed() {
  if (Date.now() - windowStart > 60000) { windowStart = Date.now(); used = 0; }
  used += 1;
  return used <= 20;
}

// Asks Fish Audio for speech. Returns { ok, status, audio, reason }.
async function askFish(text, voice) {
  const fish = await fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: {
      "Authorization": "Bearer " + KEY,
      "Content-Type": "application/json",
      "model": FISH_MODEL,
    },
    body: JSON.stringify({
      text: String(text).slice(0, 300),
      reference_id: String(voice),
      format: "mp3",
    }),
  });

  if (!fish.ok) {
    const reason = (await fish.text()).slice(0, 300);
    console.log("Fish refused: status", fish.status, "| voice", voice, "| reason:", reason);
    return { ok: false, status: fish.status, reason };
  }
  return { ok: true, audio: Buffer.from(await fish.arrayBuffer()) };
}

// Plain-language meaning of Fish's answer.
function explain(status) {
  if (status === 401) return "Fish does not accept the API key. Make a new key and paste it into FISH_API_KEY on Render.";
  if (status === 402) return "Fish says there is not enough credit for this model. The helper uses the free model " + FISH_MODEL + ". If this keeps happening, Fish may have changed the free model, so read the reason above.";
  if (status === 429) return "Too many requests to Fish too quickly. Wait a minute.";
  if (status === 400 || status === 404 || status === 422) return "Fish does not like the request or this voice. Try another voice ID.";
  return "Fish had a problem. Check the reason above.";
}

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");

  if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }

  // Wake-up check: open your address in a browser, you should see "ok".
  if (req.method === "GET" && url.pathname === "/") {
    res.writeHead(200, { ...CORS, "Content-Type": "text/plain" });
    return res.end("ok");
  }

  // Test page: open  your-address/test  in a browser.
  // Optional: /test?voice=PASTE_A_VOICE_ID
  if (req.method === "GET" && url.pathname === "/test") {
    res.writeHead(200, { ...CORS, "Content-Type": "text/plain; charset=utf-8" });
    if (!KEY) return res.end("PROBLEM: FISH_API_KEY is not set on Render.");
    if (ALLOWED.length === 0) return res.end("PROBLEM: ALLOWED_VOICES is not set on Render.");

    const voice = url.searchParams.get("voice") || ALLOWED[0];
    if (!ALLOWED.includes(voice)) return res.end("PROBLEM: that voice is not in ALLOWED_VOICES.");

    try {
      const r = await askFish("This is a test.", voice);
      if (r.ok) return res.end("WORKING! Fish made audio for voice " + voice + " using model " + FISH_MODEL + ".");
      return res.end(
        "Fish refused the request.\nStatus: " + r.status +
        "\nVoice: " + voice +
        "\nReason from Fish: " + r.reason +
        "\n\nMeaning: " + explain(r.status)
      );
    } catch (e) {
      return res.end("Could not reach Fish Audio: " + e.message);
    }
  }

  if (req.method !== "POST" || url.pathname !== "/tts") { res.writeHead(404, CORS); return res.end(); }
  if (!KEY || ALLOWED.length === 0) { res.writeHead(500, CORS); return res.end(); }
  if (!allowed()) { res.writeHead(429, CORS); return res.end(); }

  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 5000) { res.writeHead(413, CORS); return res.end(); }
  }

  try {
    const { text, voice } = JSON.parse(body);
    if (!ALLOWED.includes(String(voice))) { res.writeHead(403, CORS); return res.end(); }

    const r = await askFish(text, voice);
    if (!r.ok) { res.writeHead(502, CORS); return res.end(); }

    res.writeHead(200, { ...CORS, "Content-Type": "audio/mpeg" });
    res.end(r.audio);
  } catch (e) {
    console.log("Request problem:", e.message);
    res.writeHead(400, CORS);
    res.end();
  }
}).listen(PORT, "0.0.0.0", () => console.log("Fish helper running on port " + PORT));
