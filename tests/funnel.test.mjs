// Acceptance tests for the sign-up funnel (assets/funnel.js + page wiring).
// Written from the done-when before the code:
//  - every step a visitor reaches is beaconed first-party with one anon id and
//    the first-touch UTM; nothing here may break a page
//  - no wall before value: the planner opens the finished trip directly
//  - the trip page asks "Save this trip" once, after the first finished trip,
//    Google first; email only when it can really deliver
//  - after sign-in the visitor is back on the same trip and it is saved
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const F = require('../assets/funnel.js');

const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), _m: m }; };
const ANON_RE = /^[A-Za-z0-9-]{16,64}$/; // same rule as the backend (lib/funnel.js)

test('anon id is created once, valid for the backend, and reused', () => {
  const s = mem();
  const a = F.anonId(s);
  assert.match(a, ANON_RE);
  assert.equal(F.anonId(s), a);
  s.setItem(F.ANON_KEY, '<bad>');
  const b = F.anonId(s);
  assert.match(b, ANON_RE);
  assert.notEqual(b, '<bad>');
  assert.equal(F.anonId(null), null);
});

test('event body carries step, anon id, path, trip, detail and first-touch UTM', () => {
  const s = mem();
  const body = F.eventBody('signup_started', { detail: 'google', trip_id: 'abc' }, {
    store: s, path: '/trip.html', utm: () => ({ utm_source: 'facebook', utm_medium: null, utm_campaign: null }),
  });
  assert.deepEqual(Object.keys(body).sort(), ['anon_id', 'detail', 'path', 'step', 'trip_id', 'utm']);
  assert.equal(body.step, 'signup_started');
  assert.match(body.anon_id, ANON_RE);
  assert.equal(body.path, '/trip.html');
  assert.equal(body.detail, 'google');
  assert.equal(body.trip_id, 'abc');
  assert.equal(body.utm.utm_source, 'facebook');
});

test('track beacons text/plain JSON to /api/track, falls back to fetch, never throws', async () => {
  const sent = [];
  const beacon = (url, blob) => { sent.push({ url, blob }); return true; };
  const ok = F.track('planner_opened', {}, { store: mem(), path: '/plan', beacon, backend: 'https://b.example' });
  assert.equal(ok, true);
  assert.equal(sent[0].url, 'https://b.example/api/track');
  assert.equal(sent[0].blob.type, 'text/plain');
  assert.equal(JSON.parse(await sent[0].blob.text()).step, 'planner_opened');

  const calls = [];
  const fetchFn = (url, init) => { calls.push({ url, init }); return Promise.resolve({ ok: true }); };
  F.track('landed', {}, { store: mem(), path: '/', beacon: () => false, fetch: fetchFn, backend: 'https://b.example' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.keepalive, true);
  assert.equal(JSON.parse(calls[0].init.body).step, 'landed');

  assert.equal(F.track('landed', {}, { store: mem(), beacon: () => { throw new Error('x'); }, fetch: () => { throw new Error('y'); } }), false);
  assert.equal(F.track('landed', {}, { store: null }), false); // no storage -> no anon id -> nothing sent
  assert.equal(F.track('not_a_step', {}, { store: mem(), beacon }), false);
});

test('trackOnce sends a step once per browser session', () => {
  const sent = [];
  const opts = { store: mem(), session: mem(), path: '/', beacon: u => { sent.push(u); return true; } };
  F.trackOnce('landed', {}, opts);
  F.trackOnce('landed', {}, opts);
  F.trackOnce('planner_opened', {}, opts);
  assert.equal(sent.length, 2);
});

test('the save ask shows only after a new trip, signed out, not dismissed', () => {
  assert.equal(F.shouldAskSave({ isNewTrip: true, signedIn: false, dismissed: false }), true);
  assert.equal(F.shouldAskSave({ isNewTrip: false, signedIn: false, dismissed: false }), false);
  assert.equal(F.shouldAskSave({ isNewTrip: true, signedIn: true, dismissed: false }), false);
  assert.equal(F.shouldAskSave({ isNewTrip: true, signedIn: false, dismissed: true }), false);
});

test('the ask belongs to the trip that was just generated, never a demo or someone else\'s trip', () => {
  assert.equal(F.newTripKey('https://tripva.app/trip?id=abc123'), 'abc123');
  assert.equal(F.newTripKey('/trip.html'), 'local');
  assert.equal(F.newTripKey(''), 'local');
  assert.equal(F.isThisNewTrip('abc123', 'abc123'), true);
  assert.equal(F.isThisNewTrip('abc123', 'other'), false, 'a friend\'s shared trip opened later in the tab');
  assert.equal(F.isThisNewTrip('local', null), true);
  assert.equal(F.isThisNewTrip(null, 'abc123'), false);
  assert.equal(F.isThisNewTrip('1733300000000', 'abc123'), false, 'old timestamp flags never match');
  assert.equal(F.shouldAskSave({ isNewTrip: true, signedIn: false, dismissed: false, isDemo: true }), false);
});

test('a sign-in that lands on the home page goes back to the trip it started from', () => {
  const now = 1_000_000_000;
  const o = 'https://tripva.app';
  const rec = url => JSON.stringify({ url, ts: now - 60_000 });
  assert.equal(F.returnTripUrl(rec(o + '/trip?id=abc'), now, o), o + '/trip?id=abc');
  assert.equal(F.returnTripUrl(rec(o + '/trip.html'), now, o), o + '/trip.html');
  assert.equal(F.returnTripUrl(JSON.stringify({ url: o + '/trip?id=abc', ts: now - 31 * 60_000 }), now, o), null, 'stale');
  assert.equal(F.returnTripUrl(rec('https://evil.example/trip?id=abc'), now, o), null, 'other origin');
  assert.equal(F.returnTripUrl(rec(o + '/mytrips'), now, o), null, 'not a trip page');
  assert.equal(F.returnTripUrl('not json', now, o), null);
  assert.equal(F.returnTripUrl(null, now, o), null);
});

test('email sign-in stays off until custom SMTP can deliver to real visitors', () => {
  assert.equal(F.EMAIL_SIGNIN, false);
});

test('every page with analytics loads the funnel tracker, and the SEO generator does too', () => {
  const pages = ['.', 'blog', 'itineraries', 'plans'].flatMap(d => readdirSync(d).filter(f => f.endsWith('.html')).map(f => d + '/' + f));
  const withAnalytics = pages.filter(p => readFileSync(p, 'utf8').includes('plausible.io/js/script.js'));
  assert.ok(withAnalytics.length >= 40);
  for (const p of withAnalytics) assert.ok(readFileSync(p, 'utf8').includes('<script defer src="/assets/funnel.js"></script>'), p);
  assert.ok(readFileSync('scripts/generate-seo-pages.mjs', 'utf8').includes('/assets/funnel.js'));
});

test('planner: no email wall before the trip; anon id and trip_started are sent', () => {
  const plan = readFileSync('plan.html', 'utf8');
  assert.match(plan, /api\/plan\?stream=true[\s\S]{0,600}anon_id: \(window\.TripvaFunnel && TripvaFunnel\.anonId\(\)\)/);
  assert.match(plan, /TripvaFunnel\.track\('trip_started'/);
  const open = plan.slice(plan.indexOf('async function openGeneratedTrip'), plan.indexOf('function sendMagicLink'));
  assert.ok(open.length > 100, 'openGeneratedTrip exists');
  assert.doesNotMatch(open, /authModalBg'\)\.classList\.add\('open'\)/, 'the email gate must not open before the trip');
  assert.match(open, /tripva_new_trip/);
});

test('trip page: one save sheet with Google first, every step tracked, link returns to the trip', () => {
  const trip = readFileSync('trip.html', 'utf8');
  assert.match(trip, /<script defer src="\/assets\/funnel\.js"><\/script>/);
  assert.match(trip, /id="saveSheet"/);
  assert.match(trip, /Save this trip/);
  for (const step of ['signup_prompt_shown', 'signup_started', 'signed_in', 'trip_saved']) {
    assert.match(trip, new RegExp(`TripvaFunnel\\.track\\('${step}'`), step);
  }
  assert.match(trip, /shouldAskSave\(/);
  // the sign-in return is handled on load and on a same-page hash change
  assert.match(trip, /handleAuthHash\(\);\s*window\.addEventListener\('hashchange', handleAuthHash\)/);
  // the magic link comes back to this exact trip, not the home page
  assert.match(trip, /user\/magic-link[\s\S]{0,400}redirectTo: location\.href/);
  // "sent" only when the server said so
  assert.match(trip, /if \(!r\.ok\)/);
});

test('home page forwards a sign-in link token to My Trips instead of dropping it', () => {
  const home = readFileSync('index.html', 'utf8');
  assert.match(home, /access_token=[\s\S]{0,1000}location\.replace\('\/mytrips\.html' \+ location\.hash\)/);
  // ...unless the sign-in started on a trip page: then back to that trip (Supabase falls back to site_url
  // when the trip URL is not in its redirect allowlist)
  assert.match(home, /tripva_return_trip[\s\S]{0,400}location\.replace\(/);
});

test('trip page: the ask is tied to this trip, waits for open modals, and the Google start remembers the trip', () => {
  const trip = readFileSync('trip.html', 'utf8');
  const plan = readFileSync('plan.html', 'utf8');
  assert.match(plan, /sessionStorage\.setItem\('tripva_new_trip', \(window\.TripvaFunnel && TripvaFunnel\.newTripKey\(_shareUrl\)\)/);
  assert.match(trip, /isThisNewTrip\(/);
  assert.match(trip, /isDemo: isDemo\(\)/);
  assert.match(trip, /function modalOpen\(/);
  assert.match(trip, /body\.fab-suppressed \.save-chip\{display:none\}/);
  assert.match(trip, /localStorage\.setItem\('tripva_return_trip'/);
  // the in-page planner counts too
  assert.match(trip, /api\/plan\?stream=true[\s\S]{0,800}anon_id:/);
  assert.match(trip, /tripva_new_trip', 'local'/);
  // Google unavailable must not point at the hidden email field
  assert.doesNotMatch(trip, /use magic link'\)\);\s*var em = document\.getElementById\('tripAuthEmail'\); if \(em\) em\.focus\(\);/);
});
