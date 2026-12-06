// Regression: a live Porto trip (6 Dec 2026, id 84c61d83...) showed the Colosseum
// as its Day 1 banner. getDayImage matched built-in city photos by substring
// against the day title, so "Arrival & Riverside Romance" hit the "roma" key.
// Rule now: a built-in city photo is used only when that city is one of the
// trip's own places (destination or map stops), matched as a whole word;
// otherwise the banner gets a neutral gradient, never another city's landmark.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const DP = require('../day-photos.js');
const html = readFileSync(new URL('../trip.html', import.meta.url), 'utf8');
const porto = JSON.parse(readFileSync(new URL('./fixtures/porto-trip-2026-12-06.json', import.meta.url), 'utf8'));

function fn(sig) {
  const start = html.indexOf(sig); assert.ok(start > 0, sig);
  let depth = 0;
  for (let i = html.indexOf('{', start); i < html.length; i++) {
    if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
}
const imgsStart = html.indexOf('window.CITY_IMGS = {');
const altsStart = html.indexOf('window.CITY_IMG_ALTS = {');
const imgsSrc = html.slice(imgsStart, html.indexOf('};', altsStart) + 2)
  .replace('window.CITY_IMGS = {', 'var CITY_IMGS = window.CITY_IMGS = {')
  .replace('window.CITY_IMG_ALTS = {', 'var CITY_IMG_ALTS = window.CITY_IMG_ALTS = {');

function load(plan) {
  const window = { TripvaDayPhotos: DP };
  const src = imgsSrc + '\n' + fn('function sameCityAlts(') + '\n' + fn('function getDayImage(') +
    '\nreturn { getDayImage, CITY_IMGS };';
  return new Function('window', 'plan', '_usedDayImgs', src)(window, plan, new Set());
}
const photoId = u => (String(u).match(/photo-[\w-]+|commons\/thumb\/\w\/\w+\/[^/?]+|demo-assets\/[^?]+/) || [u])[0];
const ROME = 'photo-1552832230-c0197dd311b5';
const isNeutral = u => /^data:image\/svg\+xml,/.test(u);
const day = (n, title, heroSeed, highlights = []) => ({ day: n, title, heroSeed, highlights, imageUrl: '' });
const trip = (destination, stops, days, name = '') => ({ trip: { name, destination }, mapStops: stops, days });
const stop = (name, d, lat = 0, lng = 0) => ({ name, day: d, lat, lng });

test('live Porto trip: no day banner is the Colosseum, Day 1 is Porto', () => {
  const { getDayImage, CITY_IMGS } = load(porto);
  const imgs = porto.days.map((d, i) => getDayImage(d, i));
  for (const u of imgs) assert.notEqual(photoId(u), ROME, 'Rome photo on a Porto day');
  assert.equal(imgs[0], CITY_IMGS.porto);
});

test('every day of a single-city trip uses that city or the neutral fallback', () => {
  for (const [dest, key] of [['Porto, Portugal', 'porto'], ['Lisbon, Portugal', 'lisbon'], ['Kyoto, Japan', 'kyoto']]) {
    const city = dest.split(',')[0];
    const p = trip(dest, [stop(city, 1)], [
      day(1, 'Arrival & Riverside Romance', 'riverside'), day(2, 'Nice and slow mornings', 'old town'),
      day(3, 'Rio views, Goa-style curry and a Bali-themed bar', 'market'), day(4, 'A day of rest', ''),
    ]);
    const { getDayImage, CITY_IMGS } = load(p);
    const own = new Set([CITY_IMGS[key]]);
    p.days.forEach((d, i) => {
      const u = getDayImage(d, i);
      assert.ok(own.has(u) || isNeutral(u), `${dest} day ${d.day} got ${photoId(u)}`);
    });
  }
});

test('attack: substrings of other cities never match', () => {
  const cases = [
    ['Lisbon, Portugal', 'Lisbon', day(1, 'Romance in Alfama', 'alfama'), 'lisbon'],
    ['Porto, Portugal', 'Porto', day(1, 'Rio Douro cruise', 'douro'), 'porto'],
    ['Kyoto, Japan', 'Kyoto', day(1, 'Gion at night', 'rome'), 'kyoto'], // model put another city in heroSeed
    ['Kyoto, Japan', 'Kyoto', day(1, 'Nice and slow in Arashiyama', 'arashiyama'), 'kyoto'],
  ];
  for (const [dest, s, d, key] of cases) {
    const { getDayImage, CITY_IMGS } = load(trip(dest, [stop(s, 1)], [d]));
    assert.equal(getDayImage(d, 0), CITY_IMGS[key], `${dest} / ${d.title}`);
  }
});

test('attack: no matching city gives a neutral banner, not a landmark', () => {
  const cases = [
    trip('Bucharest, Romania', [stop('Bucharest', 1)], [day(1, 'Old Town wander', 'lipscani')]), // "romania" contains "roma"
    trip('Ljubljana, Slovenia', [], [day(1, 'A slow morning', '')]),                             // first word "a"
    trip('', [], [day(1, '', '')]),                                                               // nothing at all
  ];
  for (const p of cases) {
    const { getDayImage } = load(p);
    const u = getDayImage(p.days[0], 0);
    assert.ok(isNeutral(u), `${p.trip.destination || 'empty'} got ${photoId(u)}`);
  }
});

test('multi-city trip: each day uses the city it is in', () => {
  const p = trip('Tokyo & Kyoto, Japan', [stop('Tokyo', 1), stop('Kyoto', 4)], [
    day(1, 'Arrival in Tokyo', 'shinjuku'), day(2, 'Temples & Anime', 'asakusa'),
    day(4, 'Tokyo to Kyoto Express', 'kyoto'), day(5, 'Temple Treasures', 'higashiyama'),
  ]);
  const { getDayImage, CITY_IMGS } = load(p);
  assert.equal(getDayImage(p.days[0], 0), CITY_IMGS.tokyo);
  assert.equal(getDayImage(p.days[1], 1), CITY_IMGS.tokyo);
  assert.equal(getDayImage(p.days[2], 2), CITY_IMGS.kyoto);
  assert.equal(getDayImage(p.days[3], 3), CITY_IMGS.kyoto);
});

test('a backend day photo still wins', () => {
  const d = { ...day(1, 'Arrival', 'ribeira'), imageUrl: 'https://upload.wikimedia.org/x.jpg' };
  const { getDayImage } = load(trip('Porto, Portugal', [], [d]));
  assert.equal(getDayImage(d, 0), 'https://upload.wikimedia.org/x.jpg');
});

test('built-in list: one photo is never filed under two different places', () => {
  const { CITY_IMGS } = load(porto);
  // Spellings or parts of one place. Anything else sharing a photo is another city's landmark.
  const samePlace = [
    ['riomaggiore', 'cinque terre'], ['venice', 'venezia'], ['rome', 'roma'], ['amalfi', 'positano'],
    ['lucerne', 'luzern'], ['grindelwald', 'interlaken'], ['kawaguchiko', 'mt fuji', 'fuji'],
    ['shibuya', 'shinjuku', 'akihabara'], ['uluwatu', 'denpasar', 'bali', 'ubud'], ['ho chi minh', 'saigon'],
    ['siem reap', 'angkor'], ['new york', 'nyc'], ['rio de janeiro', 'rio'], ['milford sound', 'milford'],
  ];
  const groupOf = k => samePlace.findIndex(g => g.includes(k));
  const byPhoto = {};
  for (const [k, u] of Object.entries(CITY_IMGS)) if (!k.includes('-')) (byPhoto[photoId(u)] ||= []).push(k);
  for (const keys of Object.values(byPhoto)) {
    if (keys.length < 2) continue;
    const g = groupOf(keys[0]);
    assert.ok(g >= 0 && keys.every(k => groupOf(k) === g), `one photo filed under different places: ${keys.join(', ')}`);
  }
});

test('neutral fallback is safe inside url(\'...\') and carries no place', () => {
  assert.ok(isNeutral(DP.NEUTRAL_DAY_BG));
  assert.doesNotMatch(DP.NEUTRAL_DAY_BG, /['"()\s]/);
});

test('a checked photo that arrives later repaints every banner showing that day', () => {
  const els = {};
  const mk = (id, dayIdx) => (els[id] = { id, dataset: dayIdx == null ? {} : { dayIdx: String(dayIdx) }, style: { backgroundImage: "url('old')" } });
  mk('card0'); mk('sheetHero'); mk('deskHero'); mk('nowFocusImg', 0); mk('liveHero', 1);
  const document = {
    getElementById: id => els[id] || null,
    querySelector: sel => (sel === '#dc-0 .day-big-hero' ? els.card0 : null),
  };
  const paint = new Function('document', 'curSheetDay', fn('function paintDayPhoto(') + '; return paintDayPhoto;')(document, 0);
  paint(0, 'https://upload.wikimedia.org/porto.jpg');
  for (const id of ['card0', 'sheetHero', 'deskHero', 'nowFocusImg']) assert.equal(els[id].style.backgroundImage, "url('https://upload.wikimedia.org/porto.jpg')", id);
  assert.equal(els.liveHero.style.backgroundImage, "url('old')", 'banner of another day untouched');
  const paint2 = new Function('document', 'curSheetDay', fn('function paintDayPhoto(') + '; return paintDayPhoto;')(document, 2);
  els.sheetHero.style.backgroundImage = "url('old')";
  paint2(0, 'https://upload.wikimedia.org/porto.jpg');
  assert.equal(els.sheetHero.style.backgroundImage, "url('old')", 'sheet open on another day untouched');
});

test('upgradeTripImages and the live banners use the shared painter and matcher', () => {
  assert.match(fn('async function upgradeTripImages('), /paintDayPhoto\(i, img\)/);
  assert.match(html, /focusImg\.dataset\.dayIdx\s*=/);
  assert.match(html, /el\('liveHero'\)\.dataset\.dayIdx\s*=/);
  assert.doesNotMatch(html, /_tripSeed\.includes\(c\)/, 'trip header no longer substring-matches city keys');
});

test('attack: on a multi-city trip a day never borrows another city of the same trip', () => {
  const p = trip('Trang, Krabi, Phuket and Hat Yai, Thailand',
    [stop('Rua Rasada Hotel, Trang', 1), stop('Phuket Old Town', 3), stop('Regency Hotel Hat Yai', 5)], [
      day(1, 'Trang Arrival and Group Dinner', 'trang-town-evening'),
      day(3, 'Phuket Old Town Food Walk', 'phuket-old-town'),
      day(5, 'Hat Yai Break and Return to Malaysia', 'hat-yai-morning-market'),
    ]);
  const { getDayImage, CITY_IMGS } = load(p);
  assert.ok(isNeutral(getDayImage(p.days[0], 0)), 'Trang day must not show Phuket');
  assert.equal(getDayImage(p.days[1], 1), CITY_IMGS.phuket);
  assert.ok(isNeutral(getDayImage(p.days[2], 2)), 'Hat Yai day must not show Phuket');
  const jp = trip('Osaka & Nara, Japan', [stop('Osaka', 1), stop('Nara', 3)], [day(3, 'Deer park and temples', 'todaiji')]);
  const J = load(jp);
  assert.equal(J.getDayImage(jp.days[0], 0), J.CITY_IMGS.japan, 'no Nara photo: the country, not Osaka');
});

// ── Refute-review cases (codex, 6 Dec 2026) ──
test('attack: a map-stop name never authorises another city ("Rio Douro" is not Rio)', () => {
  for (const label of ['Rio Douro', 'Rio (Douro river)', 'Rio Douro - Ribeira']) {
    const p = trip('Porto, Portugal', [stop(label, 1, 41.14, -8.61)], [day(1, 'Douro river cruise', 'douro')]);
    const { getDayImage, CITY_IMGS } = load(p);
    assert.equal(getDayImage(p.days[0], 0), CITY_IMGS.porto, label);
  }
  const k = trip('', [stop('Tokyo', 1), stop('Kawagoe, Saitama', 3)], [day(3, 'Kawagoe Day Trip', 'kawagoe-street')], 'Tokyo Company Trip');
  const K = load(k);
  assert.equal(K.getDayImage(k.days[0], 0), K.CITY_IMGS.kawagoe, '"City, Region" stop still names its city');
});

test('attack: "Tokyo, Kyoto" with no country is two cities, so an unplaced Kyoto day is neutral', () => {
  const p = trip('Tokyo, Kyoto', [], [day(4, 'Geisha district evening', 'gion')]);
  const { getDayImage } = load(p);
  assert.ok(isNeutral(getDayImage(p.days[0], 0)), 'must not borrow Tokyo');
  const one = trip('Porto, Portugal', [], [day(2, 'Slow lunch', 'bolhao')]);
  const O = load(one);
  assert.equal(O.getDayImage(one.days[0], 0), O.CITY_IMGS.porto, 'country after a comma still means one city');
});

test('a photo found for an earlier trip never paints the trip now open', async () => {
  const src = fn('async function upgradeTripImages(');
  const painted = [];
  const tripA = { trip: { destination: 'Rome, Italy' }, days: [{ day: 1, title: 'Rome', heroSeed: 'rome', imageUrl: '' }] };
  const tripB = { trip: { destination: 'Porto, Portugal' }, days: [{ day: 1, title: 'Porto', heroSeed: 'porto', imageUrl: '' }] };
  const env = { plan: tripA };
  const DPstub = {
    stopForDay: () => null,
    pickDayPhoto: async () => { env.plan = tripB; return { url: 'https://upload.wikimedia.org/colosseum.jpg' }; },
  };
  const run = new Function('env', 'TripvaDayPhotos', 'paintDayPhoto', 'paintDayFallback', 'paintAllDayFallbacks', 'localStorage', 'Image', 'window',
    `let _wikiUpgradeRunning=false; const _DAY_PHOTO_CACHE_KEY='k', _DAY_PHOTO_MISS_TTL_MS=1, _WIKI_TTL_MS=1;
     const setTimeout=(f)=>f(); const upgradeTripImages=()=>{ env.reran=true; };
     return (async () => { with (env) { ${src.replace('async function upgradeTripImages(){', 'await (async function(){')}) (); } })();`);
  class Img { set src(v) { this.naturalWidth = 1; this.onload(); } }
  await run(env, DPstub, (i, img) => painted.push(img), () => {}, () => {}, { getItem: () => '{}', setItem() {} }, Img, { TripvaDayPhotos: DPstub });
  assert.deepEqual(painted, [], 'Rome photo landed after Porto opened');
  assert.equal(tripB.days[0].heroImg, undefined);
  assert.equal(env.reran, true, 'the trip now open gets its own photo search');
});

test('a stale Focus swap never paints over a newer render (other trip, same day index)', () => {
  const a = html.indexOf('  const focusImg = document.getElementById("nowFocusImg");');
  const b = html.indexOf('\n  // ── Countdown helper', a);
  assert.ok(a > 0 && b > a, 'focus block found');
  const timers = [];
  const focus = { dataset: {}, style: { backgroundImage: '' }, classList: { add() {}, remove() {} } };
  const render = new Function('document', 'setTimeout', 'return function(plan, imgDay, heroImgIdx, heroImg){' + html.slice(a, b) + '}')(
    { getElementById: () => focus }, cb => timers.push(cb));
  render({}, { heroImg: 'rome' }, 0, 'rome');           // trip A schedules its swap
  focus.style.backgroundImage = "url('porto')";
  render({}, { heroImg: 'porto' }, 0, 'porto');         // trip B already shows its photo: no new swap
  timers.forEach(cb => cb());
  assert.equal(focus.style.backgroundImage, "url('porto')");
});
