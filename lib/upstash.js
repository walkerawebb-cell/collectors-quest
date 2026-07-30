// lib/upstash.js — tiny Upstash Redis REST client (no npm dependency).
// Works with env vars from either the Upstash marketplace integration
// (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) or Vercel KV naming
// (KV_REST_API_URL / KV_REST_API_TOKEN).

const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

export function redisConfigured() {
  return Boolean(URL_ && TOKEN);
}

// redis("SET", "key", "value", "EX", 60) → result
export async function redis(...command) {
  const res = await fetch(URL_, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(command),
  });
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data.result;
}
