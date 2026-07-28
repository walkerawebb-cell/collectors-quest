# Collector's Quest

Track it. Complete it. Buy the rest.

A game-like checklist for any collectible — cards, comics, coins, vinyl, action figures, whatever you type in. Search a topic, get a scouted board of items with live buy links, mark what you own, and see your collection's value update in real time. Track duplicates as trade bait, and refresh prices on demand to keep values current.

## Project structure

```
index.html      the whole front end (single page, no build step)
api/scout.js    Vercel serverless function that calls Claude with web search
package.json    minimal metadata (Node 18+ runtime for the API function)
```

## Deploy to Vercel

1. Push this repo to GitHub (or run `vercel` from this folder directly).
2. Go to [vercel.com/new](https://vercel.com/new) and import the repo. No build settings needed — Vercel auto-detects the `api/` folder as serverless functions and serves `index.html` as-is.
3. In your Vercel project → **Settings → Environment Variables**, add:
   - `ANTHROPIC_API_KEY` — your key from [console.anthropic.com](https://console.anthropic.com)
4. Redeploy. Your API endpoint will be `https://YOUR-PROJECT.vercel.app/api/scout`.
5. Open `index.html`, find `const API_ENDPOINT = "PASTE_YOUR_PROXY_URL_HERE";` near the top of the `<script>` block, and paste your endpoint URL in.
6. Commit and redeploy (or just push — Vercel redeploys automatically on push).

Optional: set `EBAY_CAMPAIGN_ID` in the same script block if you have an eBay Partner Network campaign ID, so buy links earn affiliate commission.

## How it works

- Type any collection topic (or click a starter tile) and the app calls `/api/scout`, which asks Claude to web-search for the definitive item list and live buy links.
- Your board — ownership counts, duplicates, and set progress — is saved to `localStorage` per topic, so it persists across visits with no account needed.
- Hit **Refresh Prices** on a saved board to re-scout current market prices for the exact items you already have, without losing your ownership counts.
- Anything you own 2+ of automatically shows up under **Trade Bait**.

## Rate limiting

`api/scout.js` includes a simple in-memory rate limit (5 board builds per IP per hour) to keep API costs bounded. It resets on cold start; swap in Vercel KV or Upstash Redis if you need it to persist across instances.
