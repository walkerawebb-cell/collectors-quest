// api/boards.js — per-account board storage.
// GET  → returns the signed-in user's boards object
// POST → replaces the signed-in user's boards object
// Auth: Authorization: Bearer <session token from /api/auth>

import { redis, redisConfigured } from "../lib/upstash.js";

const MAX_BYTES = 400_000; // ~400KB is plenty for dozens of boards

async function emailFromRequest(req) {
  const auth = req.headers.authorization || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : null;
  if (!token) return null;
  return await redis("GET", "session:" + token);
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (!redisConfigured()) {
    return res.status(503).json({ error: "Accounts aren't set up yet — the database add-on hasn't been connected." });
  }

  try {
    const email = await emailFromRequest(req);
    if (!email) return res.status(401).json({ error: "Please sign in." });

    const key = "boards:" + email;

    if (req.method === "GET") {
      const raw = await redis("GET", key);
      return res.status(200).json({ boards: raw ? JSON.parse(raw) : {} });
    }

    if (req.method === "POST") {
      const boards = (req.body || {}).boards;
      if (!boards || typeof boards !== "object" || Array.isArray(boards)) {
        return res.status(400).json({ error: "Invalid boards payload." });
      }
      const raw = JSON.stringify(boards);
      if (raw.length > MAX_BYTES) {
        return res.status(413).json({ error: "Collection data too large to sync." });
      }
      await redis("SET", key, raw);
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: "GET or POST only" });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong — please try again." });
  }
}
