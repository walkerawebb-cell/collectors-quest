// api/scout.js — Vercel serverless function.
// Keeps your Anthropic API key SECRET on the server. Never put the key in
// your website's HTML/JS — anyone could steal it and run up your bill.
//
// HOW TO DEPLOY ON VERCEL (free tier works):
//   1. Push this project to GitHub, then import it at vercel.com/new
//      (or run `npx vercel` from this folder).
//   2. In the Vercel dashboard → your project → Settings → Environment Variables:
//        ANTHROPIC_API_KEY = your key from console.anthropic.com
//   3. Your endpoint is:  https://YOUR-PROJECT.vercel.app/api/scout
//   4. Paste that URL into API_ENDPOINT at the top of index.html's <script>.

const MODEL = "claude-sonnet-5";

export default async function handler(req, res) {
  // CORS so your website (any domain) can call this endpoint.
  // For production, replace "*" with your actual site domain.
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  const { topic, mode, itemNames } = req.body || {};
  if (!topic || typeof topic !== "string" || topic.length > 200) {
    return res.status(400).json({ error: "Missing or invalid topic" });
  }
  const isRefresh = mode === "refresh";
  if (isRefresh && (!Array.isArray(itemNames) || !itemNames.length || itemNames.length > 40)) {
    return res.status(400).json({ error: "Missing or invalid itemNames for refresh" });
  }

  // --- Simple rate limit: max 5 board builds per IP per hour ---
  // (In-memory, resets when the function cold-starts; good enough for launch.
  //  If you outgrow it, switch to Vercel KV or Upstash Redis.)
  globalThis.__hits = globalThis.__hits || {};
  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const windowMs = 60 * 60 * 1000;
  globalThis.__hits[ip] = (globalThis.__hits[ip] || []).filter((t) => now - t < windowMs);
  if (globalThis.__hits[ip].length >= 5) {
    return res.status(429).json({ error: "You've reached the hourly search limit (5). Please try again later." });
  }
  globalThis.__hits[ip].push(now);

  const prompt = isRefresh
    ? `You previously helped a collector build a checklist for this collection topic: "${topic}".

Here are the exact items already on their board: ${JSON.stringify(itemNames)}.

Use web search to find CURRENT market prices for each of these exact items (same names, same order). Do not add, remove, or rename items — just refresh the price estimate and buy link for each one.

Respond with ONLY a JSON object, no markdown fences, no preamble, in exactly this shape:
{
  "setName": "official name of the collection/set",
  "items": [
    {
      "id": "short-unique-slug",
      "name": "item name (must match the input list)",
      "detail": "one short line: year, number in set, or identifying detail",
      "rarity": "Common | Uncommon | Rare | Grail",
      "estPrice": "$X–$Y",
      "buyUrl": "https://... direct link to a listing or marketplace search for this exact item",
      "buySite": "name of the marketplace"
    }
  ]
}`
    : `You are helping a collector build a checklist for this collection topic: "${topic}".

Use web search to find the definitive list of items in this collection (up to 24 of the most essential/notable items if the full set is larger). For each item, also find a reputable, authorized place to buy it online (official store, eBay, TCGplayer, StockX, AbeBooks, Discogs, or similar established marketplace — never sketchy sites).

Respond with ONLY a JSON object, no markdown fences, no preamble, in exactly this shape:
{
  "setName": "official name of the collection/set",
  "items": [
    {
      "id": "short-unique-slug",
      "name": "item name",
      "detail": "one short line: year, number in set, or identifying detail",
      "rarity": "Common | Uncommon | Rare | Grail",
      "estPrice": "$X–$Y",
      "buyUrl": "https://... direct link to a listing or marketplace search for this exact item",
      "buySite": "name of the marketplace"
    }
  ]
}

If you can't find a direct listing URL for an item, set buyUrl to an eBay search URL of the form https://www.ebay.com/sch/i.html?_nkw=URL-ENCODED-ITEM-NAME so the collector still lands on live listings.`;

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 5 }],
        messages: [{ role: "user", content: prompt }],
      }),
    });

    const data = await response.json();
    const text = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    const clean = text.replace(/```json|```/g, "").trim();
    const start = clean.indexOf("{");
    const end = clean.lastIndexOf("}");

    let parsed;
    try {
      parsed = JSON.parse(clean.slice(start, end + 1));
    } catch (parseErr) {
      if (data.stop_reason === "max_tokens") {
        return res.status(502).json({ error: "That topic returned too much to process at once — try a more specific set or year." });
      }
      throw parseErr;
    }

    return res.status(200).json(parsed);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Search failed — please try again." });
  }
}
