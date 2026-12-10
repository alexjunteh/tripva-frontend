// The trip page's Share buttons copy the trip link with the trip_share tag
// (utm_source=trip_share&utm_medium=share&utm_campaign=trip_link), the same tag
// the backend returns as shareUrl, so a friend who signs up from a shared trip
// is attributed by assets/utm.js first-touch capture instead of counted untagged.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const U = require('../assets/utm.js');
const TAG = '&utm_source=trip_share&utm_medium=share&utm_campaign=trip_link';
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };

test('a trip page link becomes the /trip link with the three tags (same string the backend returns)', () => {
  assert.equal(U.shareLink('https://tripva.app/trip?id=02d6bcb19566ff1a41505697d38e5bbe'),
    'https://tripva.app/trip?id=02d6bcb19566ff1a41505697d38e5bbe' + TAG);
  assert.equal(U.shareLink('https://tripva.app/trip.html?id=abc123'), 'https://tripva.app/trip?id=abc123' + TAG);
});

test('a friend re-sharing an already tagged link, or a link with another tag, gets exactly one trip_share tag', () => {
  const out = new URL(U.shareLink('https://tripva.app/trip?id=abc&utm_source=meta&utm_medium=paid_social&utm_campaign=x&utm_source=dup'));
  assert.deepEqual([...out.searchParams.entries()], [['id', 'abc'], ['utm_source', 'trip_share'], ['utm_medium', 'share'], ['utm_campaign', 'trip_link']]);
  assert.equal(U.shareLink('https://tripva.app/trip?id=abc' + TAG), 'https://tripva.app/trip?id=abc' + TAG);
});

test('an invite token, a hash and other params are not copied into the shared link', () => {
  const out = U.shareLink('https://tripva.app/trip?id=abc&invite=SECRET123&x=1#day-3');
  assert.ok(!out.includes('SECRET123') && !out.includes('#') && !out.includes('x=1'), out);
});

test('an id carrying URL syntax stays one encoded value and cannot inject a tag', () => {
  const out = new URL(U.shareLink('https://tripva.app/trip?id=' + encodeURIComponent('a&utm_source=meta')));
  assert.equal(out.searchParams.get('id'), 'a&utm_source=meta');
  assert.equal(out.searchParams.getAll('utm_source').join(), 'trip_share');
});

test('no trip id (a trip kept only in this browser), a blank id or a bad address is shared as it is', () => {
  for (const href of ['https://tripva.app/trip.html#p=eyJ2IjozfQ', 'https://tripva.app/trip?id=', 'https://tripva.app/trip?id=%20', 'not a url', '']) {
    assert.equal(U.shareLink(href), href);
  }
});

test('the friend who opens the shared link has trip_share stored as first touch', () => {
  const s = mem();
  const shared = new URL(U.shareLink('https://tripva.app/trip?id=abc'));
  U.capture(shared.search, shared.pathname, s, 1000);
  assert.deepEqual(U.get(s, 2000), { utm_source: 'trip_share', utm_medium: 'share', utm_campaign: 'trip_link' });
});

test('trip.html: both Share buttons copy the tagged link, and utm.js is loaded on the page', () => {
  const html = readFileSync(new URL('../trip.html', import.meta.url), 'utf8');
  assert.match(html, /<script defer src="\/assets\/utm\.js"><\/script>/);
  const body = name => { const i = html.indexOf('function ' + name + '('); assert.ok(i >= 0, name); return html.slice(i, html.indexOf('\n}\n', i)); };
  assert.match(body('tripShareHref'), /TripvaUtm\.shareLink\(window\.location\.href\)/);
  for (const fn of ['shareTripLink', 'fabShare']) {
    const b = body(fn);
    assert.match(b, /const url = tripShareHref\(\);/, fn);
    assert.ok(!/writeText\(window\.location\.href\)/.test(b), fn + ' still copies the bare page address');
  }
});
