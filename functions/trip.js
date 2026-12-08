// Pages Function for /trip — per-trip link previews for shared trips.
//
// Shared links are https://tripva.app/trip?id=<trip id>. trip.html is static,
// so every share used to show the same generic card ("My Trip · Tripva AI
// Planner" + a stock photo). For link-preview crawlers (WhatsApp, iMessage,
// Facebook, X, Slack, Telegram, Discord, LinkedIn…) this rewrites the title,
// description and og:image to the trip's own: the image is rendered by the
// backend at /api/og?id=<id> (1200x630, the destination's photo, dates, days).
//
// Real visitors get the static page untouched: the function returns
// context.next() before doing any work. Any error passes through to the
// static page as well (passThroughOnException). ?og=1 forces the rewrite from
// a browser for manual checks. Replaces cloudflare/og-worker.js (never
// deployed; a Worker route would have needed a separate deploy and token).

export const BACKEND = 'https://tripai-backend.vercel.app';
const SITE = 'https://tripva.app';
const TRIP_TIMEOUT_MS = 2500;

// Link-preview fetchers identify themselves in the User-Agent. iMessage sends
// "facebookexternalhit … Twitterbot"; WhatsApp sends "WhatsApp/2.x".
export const CRAWLER_RE = /bot\b|bot\/|crawler|spider|slurp|facebookexternalhit|facebookcatalog|meta-externalagent|twitterbot|linkedinbot|whatsapp|telegrambot|slackbot|slack-imgproxy|discordbot|googlebot|google-inspectiontool|bingbot|applebot|yandex|baiduspider|embedly|skypeuripreview|vkshare|pinterest|redditbot|iframely|mastodon|line\/|kakaotalk|viber|snapchat|tumblr|outbrain|quora link preview|bitlybot|nuzzel|w3c_validator|opengraph|metainspector|preview/i;

export function isCrawler(userAgent) {
  return CRAWLER_RE.test(String(userAgent || ''));
}

/** Trip id from ?id=, or null when missing or not a plausible id. */
export function tripIdFrom(url) {
  const id = new URL(url).searchParams.get('id') || '';
  return /^[A-Za-z0-9_-]{6,64}$/.test(id) ? id : null;
}

export function shouldRewrite(url, userAgent) {
  const id = tripIdFrom(url);
  if (!id) return false;
  return isCrawler(userAgent) || new URL(url).searchParams.get('og') === '1';
}

function fmtDate(ymd) {
  const m = String(ymd || '').match(/(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${months[+m[2] - 1]} ${+m[3]}`;
}

function clip(s, n) {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s;
}

/** The trip object out of a GET /api/trip body ({ rawPlan: plan } or a bare plan). */
export function planFrom(body) {
  if (!body || typeof body !== 'object') return null;
  let p = body.rawPlan || body.plan || body;
  if (p && p.rawPlan && p.rawPlan.trip) p = p.rawPlan;
  return p && p.trip ? p : null;
}

/** Meta values for a shared trip. plan may be null (unknown or failed lookup). */
export function buildMeta(plan, tripId) {
  const image = `${BACKEND}/api/og?id=${encodeURIComponent(tripId)}`;
  const url = `${SITE}/trip?id=${encodeURIComponent(tripId)}`;
  const t = (plan && plan.trip) || {};
  const name = clip(t.name || t.destination || '', 70);
  if (!name) {
    return {
      title: 'A trip planned with Tripva',
      description: 'A day-by-day itinerary with places, food and bookings. Plan your own trip free at tripva.app.',
      image, url, alt: 'Tripva shared trip',
    };
  }
  const dates = t.startDate && t.endDate ? `${fmtDate(t.startDate)} → ${fmtDate(t.endDate)}` : clip(t.dates, 30);
  const days = Array.isArray(plan.days) ? plan.days.length : 0;
  const people = Number(t.travelers || t.people) || 0;
  const where = clip(t.destination || '', 40);
  const lead = [
    days ? `${days}-day` : '',
    where ? `${where} itinerary` : 'itinerary',
    people ? `for ${people}` : '',
  ].filter(Boolean).join(' ');
  const description = `${lead[0].toUpperCase()}${lead.slice(1)}${dates ? ` · ${dates}` : ''}. Day-by-day plan with places, food and bookings. Plan your own free at tripva.app.`;
  return {
    title: `${name}${dates ? ` · ${dates}` : ''} | Tripva`,
    description,
    image,
    url,
    alt: `${name}${where && !name.includes(where) ? `, ${where}` : ''} — shared trip on Tripva`,
  };
}

function escAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function fetchPlan(tripId) {
  try {
    const r = await fetch(`${BACKEND}/api/trip?id=${encodeURIComponent(tripId)}`, {
      headers: { Accept: 'application/json' },
      cf: { cacheTtl: 300, cacheEverything: true },
      signal: AbortSignal.timeout(TRIP_TIMEOUT_MS),
    });
    if (!r.ok) return null;
    return planFrom(await r.json());
  } catch (_) {
    return null; // slow or down backend: still send the brand card
  }
}

export async function onRequest(context) {
  context.passThroughOnException();
  const { request } = context;
  const res = await context.next();
  if (request.method !== 'GET' && request.method !== 'HEAD') return res;
  if (!shouldRewrite(request.url, request.headers.get('user-agent'))) return res;
  if (!res.ok || !(res.headers.get('content-type') || '').includes('text/html')) return res;

  const tripId = tripIdFrom(request.url);
  const meta = buildMeta(await fetchPlan(tripId), tripId);
  const set = (value) => ({ element: (e) => e.setAttribute('content', value) });

  const rewritten = new HTMLRewriter()
    .on('title', { element: (e) => e.setInnerContent(meta.title) })
    .on('meta[name="description"]', set(meta.description))
    .on('meta[property="og:title"]', set(meta.title))
    .on('meta[property="og:description"]', set(meta.description))
    .on('meta[property="og:image"]', set(meta.image))
    .on('meta[property="og:image:alt"]', set(meta.alt))
    .on('meta[name="twitter:title"]', set(meta.title))
    .on('meta[name="twitter:description"]', set(meta.description))
    .on('meta[name="twitter:image"]', set(meta.image))
    .on('head', {
      element: (e) => e.append(
        // og:url only: no canonical, so search engines are not invited to index personal trips.
        `<meta property="og:url" content="${escAttr(meta.url)}">\n`,
        { html: true },
      ),
    })
    .transform(res);

  const out = new Response(rewritten.body, rewritten);
  out.headers.set('X-Tripva-OG', '1');
  out.headers.append('Vary', 'User-Agent');
  return out;
}
