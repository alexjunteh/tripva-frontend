# Tripva — shared-trip link previews

Shared links (`https://tripva.app/trip?id=<trip id>`) get their own preview
card in WhatsApp, iMessage, Facebook, X, Slack, Telegram, Discord and LinkedIn.

This used to be a standalone Worker here (`og-worker.js` + `wrangler.toml`).
It was never deployed and was replaced on 9 Dec 2026 by a **Pages Function**,
`functions/trip.js`, which ships with the site on the normal push to `main`
(no separate deploy, no extra Cloudflare token, Pages rollback covers it).

## How it works

```
Crawler → tripva.app/trip?id=X
  └─ functions/_middleware.js (private-path block) → functions/trip.js
     └─ crawler UA (or ?og=1) → GET backend /api/trip?id=X (2.5 s cap)
        → HTMLRewriter sets <title>, description, og:title/description/
          image/image:alt, twitter:*, adds og:url
        └─ og:image = https://tripai-backend.vercel.app/api/og?id=X
           (1200x630 JPEG, ~110–175 KB: destination photo, name, days, dates)

Person → tripva.app/trip?id=X
  └─ functions/trip.js returns the static trip.html untouched
```

`_routes.json` includes `/trip`, so the function runs only there.
Any exception falls through to the static page (`passThroughOnException`).

## Check it

```bash
# Unit tests (Node 22)
node --test tests/og-function.test.mjs

# Local, real workerd runtime
npx wrangler pages dev . --port 8791
curl -sA "WhatsApp/2.23" "http://127.0.0.1:8791/trip?id=<id>" | grep -E 'og:(title|image|url)'

# Live (after release)
curl -sA "facebookexternalhit/1.1" "https://tripva.app/trip?id=<id>" | grep -E 'og:(title|image|url)'
curl -sI "https://tripva.app/trip?id=<id>" -A "WhatsApp/2.23" | grep -i x-tripva-og   # → 1
```

Then paste a trip link into https://developers.facebook.com/tools/debug/
(also refreshes WhatsApp/Facebook's cached card for that URL).

## Roll back

Cloudflare Pages → tripva-frontend → Deployments → roll back to the previous
production deployment, or revert the commit and push. Removing `/trip` from
`_routes.json` alone also turns it off.
