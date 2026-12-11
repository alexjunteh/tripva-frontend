// Viral-reel map (/maps/japan, bet B10). Written from the done-when:
//  - ticks and the trip list work signed-out, on the device (localStorage)
//  - "Plan my trip" opens the planner prefilled through the blog-bridge prefill:
//    ?destination=<cities, " + ">&days=N&from=reelmap-japan (no UTMs)
//  - the save ask comes after value (3 uses), once, never to a signed-in visitor
//  - a Google sign-in started on the map comes back to the map
//  - the page data cites a reel (creator, views, multiple) for every place and has no ratings
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const RM = require('../assets/reelmap.js');
const Prefill = require('../assets/plan-prefill.js');
const F = require('../assets/funnel.js');
const data = JSON.parse(readFileSync(new URL('../maps/japan.json', import.meta.url), 'utf8'));
const html = readFileSync(new URL('../maps/japan.html', import.meta.url), 'utf8');

function memStore() { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; }
const P = [
  { id: 'fushimi-inari', name: 'Fushimi Inari', city: 'Kyoto', region: 'kansai', typeLabel: 'Shrine & temple', quote: 'the torii gates', reel: { username: 'chen' } },
  { id: 'asakusa', name: 'Asakusa', city: 'Tokyo', region: 'tokyo', typeLabel: 'Neighbourhood', quote: 'old Tokyo', reel: { username: 'paolo' } },
  { id: 'tokyo-skytree', name: 'Tokyo Skytree', city: 'Tokyo', region: 'tokyo', typeLabel: 'View', quote: 'views', reel: { username: 'paolo' } },
  { id: 'zao-onsen', name: 'Zao Onsen', city: 'Yamagata', region: 'north', typeLabel: 'Hot spring', quote: 'snow monsters', reel: { username: 'mika' } },
];

test('the list is kept on the device, signed-out, per map', () => {
  const s = memStore();
  assert.deepEqual(RM.loadList('japan', s), { been: [], plan: [] });
  let l = RM.toggle({ been: [], plan: [] }, 'been', 'asakusa');
  l = RM.toggle(l, 'plan', 'fushimi-inari');
  assert.equal(RM.saveList('japan', l, s), true);
  assert.deepEqual(RM.loadList('japan', s), { been: ['asakusa'], plan: ['fushimi-inari'] });
  assert.ok(s.m.has('tripva_reelmap:japan'));
  // a second tap removes it; junk in storage never breaks the page
  assert.deepEqual(RM.toggle(l, 'been', 'asakusa').been, []);
  s.setItem('tripva_reelmap:japan', '{not json');
  assert.deepEqual(RM.loadList('japan', s), { been: [], plan: [] });
  assert.deepEqual(RM.loadList('japan', null), { been: [], plan: [] });
  assert.deepEqual(RM.mergeLists({ been: ['a-1'], plan: [] }, { been: ['a-1', 'b-2', '<x>'], plan: ['c-3'] }), { been: ['a-1', 'b-2'], plan: ['c-3'] });
});

test('area tab, search and "only not visited" filter the places; progress counts ticks', () => {
  assert.deepEqual(RM.filterPlaces(P, { region: 'tokyo' }).map(p => p.id), ['asakusa', 'tokyo-skytree']);
  assert.deepEqual(RM.filterPlaces(P, { q: 'onsen' }).map(p => p.id), ['zao-onsen']);
  assert.deepEqual(RM.filterPlaces(P, { q: 'kyoto torii' }).map(p => p.id), ['fushimi-inari']);
  assert.deepEqual(RM.filterPlaces(P, { q: 'paolo' }).length, 2);
  assert.deepEqual(RM.filterPlaces(P, { q: 'kansai', regionLabels: { kansai: 'Kansai' } }).map(p => p.id), ['fushimi-inari']);
  assert.deepEqual(RM.filterPlaces(P, { unvisitedOnly: true, been: ['asakusa', 'zao-onsen'] }).map(p => p.id), ['fushimi-inari', 'tokyo-skytree']);
  assert.deepEqual(RM.progress(['asakusa', 'gone-place'], P), { done: 1, total: 4, pct: 25 });
});

test('"Plan my trip" builds a planner link from the added places, tagged from=reelmap-japan, no UTMs', () => {
  assert.equal(RM.planUrl([], P, 'japan'), null);
  const url = RM.planUrl(['asakusa', 'fushimi-inari', 'tokyo-skytree'], P, 'japan');
  assert.equal(url, '/plan?destination=Tokyo%20%2B%20Kyoto&days=4&from=reelmap-japan');
  assert.doesNotMatch(url, /utm_/);
  assert.equal(RM.suggestDays(1, 1), 3);
  assert.equal(RM.suggestDays(40, 5), 14);
  assert.equal(RM.tripCities(data.places.map(p => p.id), data.places).length, 5, 'at most 5 cities');
});

test('the planner reads that link: destinations split on " + ", dates from days=, from= as the funnel detail', () => {
  const url = new URL(RM.planUrl(['asakusa', 'fushimi-inari', 'zao-onsen'], P, 'japan'), 'https://tripva.app');
  const p = url.searchParams;
  // plan.html: destParam.split(/\s*\+\s*/) -> _addDest(part)
  assert.deepEqual(p.get('destination').split(/\s*\+\s*/).filter(Boolean), ['Tokyo', 'Kyoto', 'Yamagata']);
  const start = { value: '' }, end = { value: '' };
  const today = new Date(2026, 11, 12, 9);
  assert.equal(Prefill.prefillDates(url.search, start, end, today), 'both');
  assert.equal(start.value, '2026-12-26');
  assert.equal(end.value, '2026-12-31', '6 days: 2 per city for 3 cities');
  assert.equal(F.fromParam(url.search), 'reelmap-japan');
});

test('the save ask comes after value, once, and never to a signed-in visitor', () => {
  assert.equal(RM.shouldAskSave({ actions: 0 }), false, 'never a wall on arrival');
  assert.equal(RM.shouldAskSave({ actions: 2 }), false);
  assert.equal(RM.shouldAskSave({ actions: 3 }), true);
  assert.equal(RM.shouldAskSave({ actions: 5, askedThisSession: true }), false);
  assert.equal(RM.shouldAskSave({ actions: 5, dismissed: true }), false);
  assert.equal(RM.shouldAskSave({ actions: 5, signedIn: true }), false);
});

test('a Google sign-in started on the map comes back to the map', () => {
  const o = 'https://tripva.app', now = Date.now();
  const rec = url => JSON.stringify({ url, ts: now });
  assert.equal(F.returnTripUrl(rec(o + '/maps/japan'), now, o), o + '/maps/japan');
  assert.equal(F.returnTripUrl(rec(o + '/maps/japan.html'), now, o), o + '/maps/japan.html');
  assert.equal(F.returnTripUrl(rec(o + '/maps/../admin'), now, o), null);
  assert.equal(F.returnTripUrl(rec(o + '/trip?id=x'), now, o), o + '/trip?id=x');
  assert.match(readFileSync(new URL('../index.html', import.meta.url), 'utf8'), /maps\\\/\[a-z0-9-\]\{2,40\}/);
});

test('the funnel accepts the three map events', () => {
  for (const step of ['map_viewed', 'map_place_added', 'map_saved']) {
    let sent = null;
    const ok = F.track(step, { detail: 'japan' }, { store: memStore(), utm: () => null, beacon: () => false, fetch: (u, o) => { sent = { u, body: JSON.parse(o.body) }; return Promise.resolve(); } });
    assert.equal(ok, true, step);
    assert.equal(sent.u, 'https://tripai-backend.vercel.app/api/track');
    assert.equal(sent.body.step, step);
    assert.equal(sent.body.detail, 'japan');
    assert.match(sent.body.anon_id, /^[A-Za-z0-9-]{16,64}$/);
  }
  assert.equal(F.track('map_hacked', {}, { store: memStore(), utm: () => null, fetch: () => Promise.resolve() }), false);
  assert.match(readFileSync(new URL('../assets/funnel.js', import.meta.url), 'utf8'), /'map_viewed', 'map_place_added', 'map_saved'/);
});

test('the account copy is never saved over a list that could not be read (503 = unknown, not empty)', async () => {
  const log = [];
  let getStatus = 503, account = { been: ['asakusa'], plan: [] };
  let device = { been: [], plan: ['fushimi-inari'] };
  const sync = RM.accountSync({
    read: async () => { log.push('GET'); return getStatus === 200 ? { status: 200, body: account } : { status: getStatus }; },
    write: async () => { log.push('POST'); account = device; return { status: 200 }; },
    merge: d => { device = RM.mergeLists(device, d); },
  });
  // backend outage: the save is refused, nothing is POSTed, the account list is untouched
  await assert.rejects(sync.save(), e => e.status === 503);
  await assert.rejects(sync.read(), e => e.status === 503);
  assert.deepEqual(log, ['GET', 'GET']);
  assert.deepEqual(account, { been: ['asakusa'], plan: [] });
  // the store is back: read, merge, then save the merged list
  getStatus = 200;
  assert.equal(await sync.save(), true);
  assert.deepEqual(log, ['GET', 'GET', 'GET', 'POST']);
  assert.deepEqual(account.been, ['asakusa']);
  assert.deepEqual(account.plan, ['fushimi-inari']);
  // one good read is enough for later saves
  await sync.save();
  assert.deepEqual(log.slice(-1), ['POST']);
  assert.equal(log.filter(x => x === 'GET').length, 3);
  // the page uses it for both the read and the save
  assert.match(html, /RM\.accountSync\(/);
  assert.match(html, /sync\.save\(\)/);
  assert.doesNotMatch(html, /function accountSave[\s\S]{0,200}method: 'POST'/);
});

test('page data: 40-60 places, each citing its reel, no ratings', () => {
  assert.ok(data.places.length >= 40 && data.places.length <= 60, String(data.places.length));
  assert.equal(data.stats.places, data.places.length);
  for (const p of data.places) {
    assert.match(p.reel.url, /^https:\/\/www\.instagram\.com\/(reel|p)\//, p.id);
    assert.ok(p.reel.username && p.reel.views > 0 && p.reel.multiple > 0, p.id);
    assert.match(p.maps, /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=/, p.id);
    assert.ok(p.lat > 24 && p.lat < 46 && p.lng > 122 && p.lng < 146, p.id);
  }
  assert.doesNotMatch(JSON.stringify(data), /"(rating|stars|reviews?|review_count|reviewCount)"\s*:/i);
});

test('page wiring: the controls, the save ask and the events are there', () => {
  for (const id of ['rmTabs', 'rmSearch', 'rmUnvisited', 'rmProgress', 'rmList', 'rmPlan', 'rmSave', 'saveSheet', 'saveSheetGoogleBtn']) assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /F\.trackOnce\('map_viewed'/);
  assert.match(html, /F\.track\('map_place_added'/);
  assert.match(html, /F\.track\('map_saved'/);
  assert.match(html, /\/api\/user\/maps\//);
  assert.match(html, /\/api\/user\/oauth/);
  assert.doesNotMatch(html, /utm_source=/);
});
