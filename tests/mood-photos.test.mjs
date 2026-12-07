// Photo rules (Alex, 7 Dec 2026):
// 1. A photo that names a place must be that place: stop cards show only the
//    place's own photo (Google Places / Commons / Wikipedia article), else none.
//    Never a stock (Unsplash/Pexels) search hit.
// 3-4. Unsplash/Pexels only fill mood slots (trip cover, wait screen, day banners
//    without their own photo), from a checked set per city, each with a credit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const MP = require('../mood-photos.js');
const DP = require('../day-photos.js');
const html = readFileSync(new URL('../trip.html', import.meta.url), 'utf8');
const planHtml = readFileSync(new URL('../plan.html', import.meta.url), 'utf8');

function fn(src, sig) {
  const start = src.indexOf(sig); assert.ok(start > 0, sig);
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) return src.slice(start, i + 1);
  }
}

test('every mood photo has a https url, a photographer credit, its page and its location check', () => {
  const keys = Object.keys(MP.SETS);
  assert.ok(keys.length >= 20, `only ${keys.length} cities`);
  for (const k of keys) {
    assert.ok(MP.SETS[k].length >= 6, `${k} has ${MP.SETS[k].length} photos`);
    for (const p of MP.SETS[k]) {
      assert.match(p.u, /^https:\/\/(images\.pexels\.com|images\.unsplash\.com)\//, k);
      assert.ok(p.c && p.c.trim(), `${k} photo without photographer`);
      assert.match(p.p, /^https:\/\/(www\.pexels\.com|unsplash\.com)\//, k);
      assert.ok(['pexels', 'unsplash'].includes(p.s), k);
      assert.ok(p.k && p.k.trim(), `${k} photo without location check`);
      assert.match(MP.credit(p), /^Photo: .+ \/ (Pexels|Unsplash)$/);
    }
    assert.equal(new Set(MP.SETS[k].map(p => p.u)).size, MP.SETS[k].length, `${k} repeats a photo`);
  }
});

test('destination text picks its own city as a whole word, never a look-alike', () => {
  const cases = {
    'Tokyo, Japan': 'tokyo', '5 days in New York City': 'new york', 'MEXICO CITY': 'mexico city',
    'Bali, Indonesia': 'bali', 'Porto, Portugal': 'porto', 'Lisboa / Lisbon': 'lisbon',
    'Kyoto then Tokyo': 'kyoto', 'Tokyo and Kyoto': 'tokyo', 'İstanbul, Türkiye': 'istanbul',
    'Romania road trip': null, 'Porto Alegre, Brazil': null, 'Porto Seguro': null,
    'London, Ontario': null, 'New London, CT': null, 'Paris, Texas': null, 'Rome, Georgia': null,
    'London, ON': null, 'Paris, Arkansas': null, 'Barcelona, Venezuela': null, 'Rome, GA': null,
    'London, UK': 'london', 'Tokyo, Kyoto': 'tokyo', 'New York, NY': 'new york', 'Bali, Ubud': 'bali',
    'Tokyo, 5 days': 'tokyo', 'Mexico City, CDMX': 'mexico city',
    'Balikpapan': null, 'Osakan cuisine tour': null, 'Parisian cafés in Montreal': null,
    'São Paulo': null, '': null, undefined: null,
  };
  for (const [text, want] of Object.entries(cases)) {
    assert.equal(MP.keyForText(text === 'undefined' ? undefined : text), want, String(text));
  }
});

test('photo() cycles through the set and returns null for unknown cities', () => {
  const n = MP.SETS.tokyo.length;
  assert.equal(MP.photo('tokyo', 0), MP.SETS.tokyo[0]);
  assert.equal(MP.photo('tokyo', n), MP.SETS.tokyo[0]);
  assert.equal(MP.photo('tokyo', -1), MP.SETS.tokyo[n - 1]);
  assert.equal(MP.photo('atlantis', 0), null);
  assert.equal(MP.photo(null, 0), null);
});

test('stop cards never search stock photos', () => {
  // The spots grid uses only the place's own Wikipedia photo.
  const grid = html.slice(html.indexOf('const url = c.wikiImg'), html.indexOf('const url = c.wikiImg') + 400);
  assert.ok(grid.length > 0);
  assert.doesNotMatch(grid, /_fetchUnsplashPhoto|_fetchPexelsPhoto/);
  for (const sig of ['function _populateSpotsPhotos(', 'async function _populateWikiPhotos(']) {
    const code = fn(html, sig).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(code, /_fetchUnsplashPhoto|_fetchPexelsPhoto|unsplash|pexels/i, sig);
  }
  // No path anywhere still calls the stock search helpers or random placeholders.
  assert.equal((html.match(/_fetchUnsplashPhoto\(/g) || []).length, 1, 'only the unused definition may remain');
  assert.equal((html.match(/_fetchPexelsPhoto\(/g) || []).length, 1, 'only the unused definition may remain');
  assert.doesNotMatch(html, /picsum\.photos/);
});

test('day banner without its own photo uses the trip city mood set when it is loaded', () => {
  const imgsStart = html.indexOf('window.CITY_IMGS = {');
  const altsStart = html.indexOf('window.CITY_IMG_ALTS = {');
  const imgsSrc = html.slice(imgsStart, html.indexOf('};', altsStart) + 2)
    .replace('window.CITY_IMGS = {', 'var CITY_IMGS = window.CITY_IMGS = {')
    .replace('window.CITY_IMG_ALTS = {', 'var CITY_IMG_ALTS = window.CITY_IMG_ALTS = {');
  const src = imgsSrc + '\n' + fn(html, 'function sameCityAlts(') + '\n' + fn(html, 'function getDayImage(') +
    '\nreturn { getDayImage };';
  const plan = { trip: { destination: 'Tokyo, Japan' }, mapStops: [{ name: 'Tokyo', day: 1 }],
    days: [1, 2, 3].map(n => ({ day: n, title: 'Day ' + n, heroSeed: '', highlights: [], imageUrl: '' })) };
  const { getDayImage } = new Function('window', 'plan', '_usedDayImgs', src)(
    { TripvaDayPhotos: DP, TripvaMoodPhotos: MP }, plan, new Set());
  const tokyo = new Set(MP.SETS.tokyo.map(p => p.u));
  const got = plan.days.map((d, i) => getDayImage(d, i));
  for (const u of got) assert.ok(tokyo.has(u), u);
  assert.equal(new Set(got).size, 3, 'three days repeat a photo');

  // A trip to a city without a mood set still falls back as before (never another city).
  const other = { trip: { destination: 'Reykjavik, Iceland' }, mapStops: [], days: [plan.days[0]] };
  const r = new Function('window', 'plan', '_usedDayImgs', src)(
    { TripvaDayPhotos: DP, TripvaMoodPhotos: MP }, other, new Set()).getDayImage(other.days[0], 0);
  for (const k of Object.keys(MP.SETS)) assert.ok(!MP.SETS[k].some(p => p.u === r), `Reykjavik got ${k}`);
});

test('trip cover and planner wait screen show the credit with the mood photo', () => {
  assert.match(html, /<script src="mood-photos\.js[^"]*"><\/script>/);
  assert.match(html, /id="tripHeroCredit"/);
  assert.match(html, /_cr\.textContent=_MP\.credit\(_mood\)/);
  assert.match(planHtml, /<script src="mood-photos\.js[^"]*"><\/script>/);
  const paint = fn(planHtml, 'function _paintGenHero(');
  assert.match(paint, /MP\.credit\(p\)/);
  assert.match(paint, /keyForText\(dest\)/);
  assert.match(planHtml, /_paintGenHero\(dest\);/);
});

// Behaviour of the real getDayImage with the real day-photos.js + mood-photos.js.
function loadDayImage(plan) {
  const imgsStart = html.indexOf('window.CITY_IMGS = {');
  const altsStart = html.indexOf('window.CITY_IMG_ALTS = {');
  const imgsSrc = html.slice(imgsStart, html.indexOf('};', altsStart) + 2)
    .replace('window.CITY_IMGS = {', 'var CITY_IMGS = window.CITY_IMGS = {')
    .replace('window.CITY_IMG_ALTS = {', 'var CITY_IMG_ALTS = window.CITY_IMG_ALTS = {');
  const src = imgsSrc + '\n' + fn(html, 'function sameCityAlts(') + '\n' + fn(html, 'function getDayImage(') +
    '\nreturn { getDayImage, CITY_IMGS, CITY_IMG_ALTS };';
  return new Function('window', 'plan', '_usedDayImgs', src)({ TripvaDayPhotos: DP, TripvaMoodPhotos: MP }, plan, new Set());
}
const d = (n, title = 'Day ' + n) => ({ day: n, title, heroSeed: '', highlights: [], imageUrl: '' });
const isNeutral = u => /^data:image\/svg\+xml,/.test(u);

test('look-alike destinations get neither the mood set nor the built-in photo of the other city', () => {
  for (const [dest, stop, key] of [['Porto Alegre, Brazil', 'Porto Alegre', 'porto'], ['Rome, Georgia', 'Rome', 'rome'],
    ['London, ON', 'London', 'london'], ['Paris, Texas', 'Paris', 'paris'], ['Barcelona, Venezuela', 'Barcelona', 'barcelona']]) {
    const plan = { trip: { destination: dest }, mapStops: [{ name: stop, day: 1 }], days: [d(1), d(2)] };
    const { getDayImage, CITY_IMGS, CITY_IMG_ALTS } = loadDayImage(plan);
    const wrong = new Set([...(MP.SETS[key] || []).map(p => p.u), CITY_IMGS[key], ...((CITY_IMG_ALTS || {})[key] || [])].filter(Boolean));
    plan.days.forEach((x, i) => {
      const u = getDayImage(x, i);
      assert.ok(!wrong.has(u), `${dest} day ${x.day} got a ${key} photo`);
      assert.ok(isNeutral(u), `${dest} day ${x.day} should be neutral, got ${u.slice(0, 60)}`);
    });
  }
});

test('a multi-city trip shows each day its own city', () => {
  const plan = { trip: { destination: 'Tokyo, Kyoto' },
    mapStops: [{ name: 'Tokyo', day: 1 }, { name: 'Tokyo', day: 2 }, { name: 'Kyoto', day: 3 }, { name: 'Kyoto', day: 4 }],
    days: [d(1, 'Arrive in Tokyo'), d(2, 'Tokyo neon'), d(3, 'Train to Kyoto'), d(4, 'Kyoto temples')] };
  const { getDayImage } = loadDayImage(plan);
  const tokyo = new Set(MP.SETS.tokyo.map(p => p.u)), kyoto = new Set(MP.SETS.kyoto.map(p => p.u));
  const got = plan.days.map((x, i) => getDayImage(x, i));
  assert.ok(tokyo.has(got[0]) && tokyo.has(got[1]), 'Tokyo days');
  assert.ok(kyoto.has(got[2]) && kyoto.has(got[3]), 'Kyoto days');
});

test('a day with its own photo keeps it; the day sheet reuses the per-day logic for placeholders', () => {
  const plan = { trip: { destination: 'Tokyo, Japan' }, mapStops: [], days: [Object.assign(d(1), { imageUrl: 'https://upload.wikimedia.org/x.jpg' })] };
  assert.equal(loadDayImage(plan).getDayImage(plan.days[0], 0), 'https://upload.wikimedia.org/x.jpg');
  const sheet = fn(html, 'function renderDaySheet(');
  assert.match(sheet, /getDayImage\(Object\.assign\(\{\}, d, \{ imageUrl: '' \}\), idx\)/);
  assert.doesNotMatch(sheet, /keyForText|_fetchUnsplashPhoto/);
});

test('every city lookup in trip.html drops look-alike keys (cover, banners)', () => {
  // Live probe 7 Dec 2026: a Porto Alegre trip's cover showed the built-in Porto photo
  // because one cityPhotoKeys call skipped the look-alike guard.
  const calls = [...html.matchAll(/cityPhotoKeys\([^;]*?\)(\.filter\([^;]*?\))?\[0\]/g)];
  assert.ok(calls.length >= 4, `found ${calls.length} lookups`);
  for (const c of calls) assert.ok(c[1] && /blocked|notBlocked/.test(c[1]), 'unguarded: ' + c[0].slice(0, 120));
});
