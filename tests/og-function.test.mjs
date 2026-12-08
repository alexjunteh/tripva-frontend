import assert from 'node:assert/strict';
import test from 'node:test';
import { isCrawler, tripIdFrom, shouldRewrite, buildMeta, planFrom, BACKEND } from '../functions/trip.js';

// User-Agents as sent by the link-preview fetchers.
const CRAWLERS = [
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'WhatsApp/2.23.20.0 A',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0', // iMessage
  'TelegramBot (like TwitterBot)',
  'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  'Twitterbot/1.0',
];
const PEOPLE = [
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  '',
];
const ID = '168e791217f265c4234fc191c5031633';

test('link-preview crawlers are detected', () => {
  for (const ua of CRAWLERS) assert.equal(isCrawler(ua), true, ua);
});

test('real browsers are left alone', () => {
  for (const ua of PEOPLE) assert.equal(isCrawler(ua), false, ua);
});

test('only a plausible ?id= triggers a rewrite', () => {
  assert.equal(tripIdFrom(`https://tripva.app/trip?id=${ID}`), ID);
  assert.equal(tripIdFrom('https://tripva.app/trip'), null);
  assert.equal(tripIdFrom('https://tripva.app/trip?id=%3Cscript%3E'), null);
  assert.equal(shouldRewrite(`https://tripva.app/trip?id=${ID}`, CRAWLERS[0]), true);
  assert.equal(shouldRewrite(`https://tripva.app/trip?id=${ID}`, PEOPLE[0]), false);
  assert.equal(shouldRewrite(`https://tripva.app/trip?id=${ID}&og=1`, PEOPLE[0]), true);
  assert.equal(shouldRewrite('https://tripva.app/trip', CRAWLERS[0]), false);
});

test('planFrom reads the /api/trip body shapes', () => {
  const plan = { trip: { name: 'x' }, days: [] };
  assert.equal(planFrom({ rawPlan: plan }), plan);
  assert.equal(planFrom({ rawPlan: { rawPlan: plan } }), plan);
  assert.equal(planFrom(plan), plan);
  assert.equal(planFrom({ error: 'not found' }), null);
});

test('buildMeta: the Tokyo trip as stored (9 Dec 2026)', () => {
  const plan = { trip: { name: 'Tokyo Romance & Views', destination: 'Tokyo, Japan', startDate: '2026-11-27', endDate: '2026-12-05', travelers: 2 }, days: new Array(9).fill({}) };
  const m = buildMeta(plan, ID);
  assert.equal(m.title, 'Tokyo Romance & Views · Nov 27 → Dec 5 | Tripva');
  assert.equal(m.description, '9-day Tokyo, Japan itinerary for 2 · Nov 27 → Dec 5. Day-by-day plan with places, food and bookings. Plan your own free at tripva.app.');
  assert.equal(m.image, `${BACKEND}/api/og?id=${ID}`);
  assert.equal(m.url, `https://tripva.app/trip?id=${ID}`);
  assert.equal(m.alt, 'Tokyo Romance & Views, Tokyo, Japan — shared trip on Tripva');
});

test('buildMeta: a trip without a destination uses its name', () => {
  const m = buildMeta({ trip: { name: 'Romantic Getaway in Paris', startDate: '2026-06-15', endDate: '2026-06-18' }, days: [{}, {}, {}, {}] }, ID);
  assert.equal(m.title, 'Romantic Getaway in Paris · Jun 15 → Jun 18 | Tripva');
  assert.match(m.description, /^4-day itinerary · Jun 15 → Jun 18\./);
});

test('buildMeta: an unknown trip still gets the brand card image', () => {
  const m = buildMeta(null, ID);
  assert.equal(m.title, 'A trip planned with Tripva');
  assert.equal(m.image, `${BACKEND}/api/og?id=${ID}`);
});

test('buildMeta: long names are clipped for preview cards', () => {
  const m = buildMeta({ trip: { name: 'A'.repeat(200) }, days: [] }, ID);
  assert.ok(m.title.length < 90, m.title);
});
