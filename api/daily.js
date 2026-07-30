// api/daily.js — Collectable of the Day.
// Once per UTC day, Claude picks one iconic collectible (random category,
// avoiding the last 30 picks) and the result is cached in Redis, so every
// visitor sees the same item and generation costs run at most once a day.

import { redis, redisConfigured } from "../lib/upstash.js";

const MODEL = "claude-sonnet-5";

const CATEGORIES = [
  "vintage Pokémon cards", "Magic: The Gathering cards", "vintage baseball cards",
  "basketball rookie cards", "vintage football cards", "Yu-Gi-Oh! cards",
  "vintage action figures", "Funko Pop figures", "retired LEGO sets",
  "vintage Star Wars toys", "sealed retro video games", "vintage board games",
  "rare United States coins", "rare world coins", "rare paper currency",
  "rare postage stamps", "wartime militaria", "ancient artifacts and antiquities",
  "key issue comic books", "collectible vinyl records", "vintage movie posters",
  "celebrity autographs", "rare first edition books", "rare sneakers",
  "vintage wristwatches", "designer handbags", "antique jewelry",
  "vintage film cameras", "collectible pottery and ceramics", "rare whiskey bottles",
  "minerals and fossils", "limited edition art prints", "vintage lunchboxes",
  "antique typewriters", "vintage concert posters", "sports game-worn memorabilia"
];

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET") return res.status(405).json({ error: "GET only" });

  const date = new Date().toISOString().slice(0, 10);
  const key = "cotd:" + date;

  try {
    if (redisConfigured()) {
      const cached = await redis("GET", key);
      if (cached) return res.status(200).json({ date, item: JSON.parse(cached) });
    }

    const category = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
    let recent = [];
    if (redisConfigured()) {
      try { recent = (await redis("LRANGE", "cotd:recent", 0, 29)) || []; } catch (e) {}
    }

    const prompt = `You are choosing today's "Collectable of the Day" (${date}) for a collector-focused website.

Category to choose from (picked at random today): ${category}.

Pick ONE specific, iconic, real collectible item in that category — something with a great story that makes people say "I didn't know that existed." Prefer famous, verifiable items over obscure ones.${recent.length ? `\n\nDo NOT pick any of these recently featured items: ${JSON.stringify(recent)}.` : ""}

Use web search to confirm the item's current market price range and find a live place to buy or bid on one.

Respond with ONLY a JSON object, no markdown fences, no preamble, in exactly this shape:
{
  "name": "the item's common name",
  "category": "${category}",
  "story": "2-3 sentences on what it is and why it's legendary among collectors",
  "rarity": "Common | Uncommon | Rare | Grail",
  "estPrice": "$X–$Y",
  "buyUrl": "https://... live listing or marketplace search URL for this exact item",
  "buySite": "marketplace name",
  "searchTopic": "a search phrase a collector would use to build a checklist of the collection this item belongs to"
}`;

    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1500,
        tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }],
        messages: [{ role: "user", content: prompt }],
      }),
    });

    const data = await response.json();
    const text = (data.content || [])
      .filter((b) => b.type === "text")
      .map((b) => b.text)
      .join("\n");
    const clean = text.replace(/```json|```/g, "").trim();
    let item = JSON.parse(clean.slice(clean.indexOf("{"), clean.lastIndexOf("}") + 1));
    if (!item || !item.name) throw new Error("empty pick");
    if (!item.buyUrl) {
      item.buyUrl = "https://www.ebay.com/sch/i.html?_nkw=" + encodeURIComponent(item.name);
      item.buySite = "eBay";
    }

    if (redisConfigured()) {
      // NX so concurrent first visitors converge on a single winner
      await redis("SET", key, JSON.stringify(item), "NX", "EX", 172800);
      const winner = await redis("GET", key);
      if (winner) item = JSON.parse(winner);
      await redis("LPUSH", "cotd:recent", item.name);
      await redis("LTRIM", "cotd:recent", 0, 29);
    }

    return res.status(200).json({ date, item });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Couldn't fetch today's pick." });
  }
}
