// api/auth.js — account registration, login, session check, logout.
// Passwords are scrypt-hashed with a per-user salt; only the hash is stored.
// Sessions are random 256-bit tokens stored in Redis with a 30-day expiry.

import crypto from "node:crypto";
import { redis, redisConfigured } from "../lib/upstash.js";

const SESSION_TTL = 30 * 24 * 60 * 60; // 30 days in seconds

function hashPassword(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString("hex");
}

function normEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!redisConfigured()) {
    return res.status(503).json({ error: "Accounts aren't set up yet — the database add-on hasn't been connected." });
  }

  // Basic per-IP rate limit on auth attempts: 20 per hour
  globalThis.__authHits = globalThis.__authHits || {};
  const ip = (req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  globalThis.__authHits[ip] = (globalThis.__authHits[ip] || []).filter((t) => now - t < 3600000);
  if (globalThis.__authHits[ip].length >= 20) {
    return res.status(429).json({ error: "Too many attempts — please try again later." });
  }
  globalThis.__authHits[ip].push(now);

  const { action, email, password, token } = req.body || {};

  try {
    if (action === "register" || action === "login") {
      const em = normEmail(email);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em) || em.length > 120) {
        return res.status(400).json({ error: "Please enter a valid email address." });
      }
      if (typeof password !== "string" || password.length < 6 || password.length > 200) {
        return res.status(400).json({ error: "Password must be at least 6 characters." });
      }

      const userKey = "user:" + em;

      if (action === "register") {
        const existing = await redis("GET", userKey);
        if (existing) return res.status(409).json({ error: "An account with that email already exists — try signing in." });
        const salt = crypto.randomBytes(16).toString("hex");
        const record = { email: em, salt, hash: hashPassword(password, salt), createdAt: Date.now() };
        await redis("SET", userKey, JSON.stringify(record));
      } else {
        const raw = await redis("GET", userKey);
        if (!raw) return res.status(401).json({ error: "No account found with that email — try creating one." });
        const record = JSON.parse(raw);
        const attempt = hashPassword(password, record.salt);
        const ok = crypto.timingSafeEqual(Buffer.from(attempt, "hex"), Buffer.from(record.hash, "hex"));
        if (!ok) return res.status(401).json({ error: "Incorrect password." });
      }

      const session = crypto.randomBytes(32).toString("hex");
      await redis("SET", "session:" + session, em, "EX", SESSION_TTL);
      return res.status(200).json({ token: session, email: em });
    }

    if (action === "me") {
      if (!token) return res.status(401).json({ error: "No session." });
      const em = await redis("GET", "session:" + token);
      if (!em) return res.status(401).json({ error: "Session expired — please sign in again." });
      await redis("EXPIRE", "session:" + token, SESSION_TTL); // sliding expiry
      return res.status(200).json({ email: em });
    }

    if (action === "logout") {
      if (token) await redis("DEL", "session:" + token);
      return res.status(200).json({ ok: true });
    }

    return res.status(400).json({ error: "Unknown action." });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong — please try again." });
  }
}
