// Flight buttons: tracked Kiwi is the main link, tracked Aviasales the compare link (2 Dec 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const trip = readFileSync('trip.html', 'utf8');
const start = trip.indexOf('const _esc = s =>');
const end = trip.indexOf('function _fltBookRow');
const endBody = trip.indexOf('\n}\n', end) + 3;
const helpers = new Function(trip.slice(start, endBody) + '\nreturn { _fltPartner, _fltMainLink, _fltBookBtn, _fltBookRow };')();

const KIWI = 'https://tp.media/r?campaign_id=111&marker=729092&p=4136&sub_id=app-flight&trs=529721&u=https%3A%2F%2Fwww.kiwi.com%2Fen%2Fsearch%2Fresults%2F-%2Frome-italy';
const AVIA = 'https://tp.media/r?campaign_id=100&marker=729092&p=4114&sub_id=app-flight&trs=529721&u=https%3A%2F%2Fwww.aviasales.com%2Fsearch%2FLON2012ROM';

test('trip page prefers Kiwi, then Aviasales, then Jetradar', () => {
  assert.equal(helpers._fltMainLink({ kiwi: KIWI, aviasales: AVIA, jetradar: 'https://search.jetradar.com/' }), KIWI);
  assert.equal(helpers._fltMainLink({ aviasales: AVIA, jetradar: 'https://search.jetradar.com/' }), AVIA);
  assert.equal(helpers._fltPartner(KIWI), 'kiwi');
  assert.equal(helpers._fltPartner(AVIA), 'aviasales');
});

test('flight card row: Kiwi button counted as kiwi, Aviasales compare link counted as aviasales', () => {
  const html = helpers._fltBookRow(KIWI, 'Book on Kiwi.com →', AVIA);
  assert.match(html, /class="flt-book-btn"[^>]*onclick="trackAffiliateClick\('kiwi'\)">Book on Kiwi\.com →</);
  assert.match(html, /onclick="trackAffiliateClick\('aviasales'\)"[^>]*>Compare prices on Aviasales</);
  assert.ok(html.indexOf('campaign_id=111') < html.indexOf('campaign_id=100'), 'Kiwi comes first');
  assert.ok(!/Compare/.test(helpers._fltBookRow(AVIA, 'See flights →', AVIA)), 'no duplicate compare link');
});

test('trip and plan pages read kiwiLink first for search results and saved bookings', () => {
  assert.match(trip, /const bookUrl = f\.kiwiLink \|\| f\.jetradarLink/);
  const plan = readFileSync('plan.html', 'utf8');
  assert.match(plan, /const mainLink\s+= f\.kiwiLink \|\| f\.jetradarLink/);
  assert.match(plan, /bookingUrl:\s+f\.kiwiLink \|\|/);
  assert.ok(!/>\s*Jetradar\s*</.test(plan), 'plan page no longer shows a Jetradar button');
});
