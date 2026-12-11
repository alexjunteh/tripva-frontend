import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Trip-page stop photos (Alex, 7 Dec 2026): a photo that names a place must be
// that exact place; no photo beats a wrong photo. Stops use Wikimedia Commons
// through stop-photos.js, never Unsplash/Pexels. Built 11 Dec 2026.
const require = createRequire(import.meta.url);
const S = require('../stop-photos.js');
const html = readFileSync(new URL('../trip.html', import.meta.url), 'utf8');

const file = (title, o = {}) => ({
  title: 'File:' + title, index: o.index || 1,
  imageinfo: [{ url: 'https://upload.wikimedia.org/x/' + title, thumburl: 'https://upload.wikimedia.org/thumb/' + title, width: o.w || 2000, height: o.h || 1300, mime: o.mime || 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:' + title, extmetadata: { Artist: { value: '<a href="x">Jane Doe</a>' }, LicenseShortName: { value: 'CC BY-SA 4.0' } } }],
  ...(o.coords ? { coordinates: [{ lat: o.coords[0], lon: o.coords[1] }] } : {}),
});
const resp = (...pages) => ({ query: { pages: Object.fromEntries(pages.map((p, i) => [String(i), { ...p, index: p.index || i + 1 }])) } });
const TOKYO = { lat: 35.68, lng: 139.76 };

test('the venue comes from the mapQuery first segment, else the cleaned title', () => {
  assert.equal(S.venueOf({ type: 'meal', title: 'Dinner at Izakaya Tsuruhashi', mapQuery: 'Izakaya Tsuruhashi, Shinjuku, Tokyo, Japan' }), 'Izakaya Tsuruhashi');
  assert.equal(S.venueOf({ type: 'activity', title: 'Senso-ji Temple & Nakamise Street Shopping', mapQuery: 'Senso-ji Temple, Asakusa, Taito, Tokyo, Japan' }), 'Senso-ji Temple');
  assert.equal(S.venueOf({ type: 'activity', title: 'Meiji Jingu Shrine Visit' }), 'Meiji Jingu Shrine');
  assert.equal(S.venueOf({ type: 'meal', title: 'Lunch at Café Mollien' }), 'Café Mollien');
  assert.equal(S.venueOf({ type: 'photospot', title: '📸 Photospot: Shibuya Crossing' }), 'Shibuya Crossing');
});

test('generic, hotel, station and airport stops get no photo', () => {
  const none = [
    { type: 'meal', title: 'Traditional Eel (Unagi) Lunch', mapQuery: 'Unagi restaurant, Asakusa, Tokyo, Japan' },
    { type: 'meal', title: 'Local bistro dinner experience', mapQuery: 'Montmartre bistros, Paris, France' },
    { type: 'meal', title: 'Breakfast at Hotel', mapQuery: 'Hotel Barcelona Sants, Barcelona, Spain' },
    { type: 'meal', title: 'Dinner in Shinjuku', mapQuery: 'Shinjuku Dining Area, Tokyo, Japan' },
    { type: 'meal', title: 'Lunch in Eixample District', mapQuery: 'Restaurants Eixample District, Barcelona, Spain' },
    { type: 'meal', title: 'Luggage Storage and Light Lunch', mapQuery: 'Shinjuku Station South Exit, Tokyo, Japan' },
    { type: 'meal', title: 'Airport lounge and lunch', mapQuery: 'Airport Dining Area, Narita or Haneda Airport, Tokyo, Japan' },
    { type: 'activity', title: 'Nightlife - Karaoke or Bar', mapQuery: 'Karaoke bar, Shinjuku, Tokyo, Japan' },
    { type: 'meal', title: 'Hotel breakfast and beach-day prep', mapQuery: 'The Kee Resort & Spa, Patong, Phuket, Thailand' },
    { type: 'transport', title: 'Train to Kyoto', mapQuery: 'Kyoto Station' },
    { type: 'hotel', title: 'Park Hyatt Tokyo', mapQuery: 'Park Hyatt Tokyo' },
  ];
  for (const tl of none) assert.equal(S.venueOf(tl), null, tl.title + ' should get no photo');
});

test('a file must name every distinctive word of the venue', () => {
  assert.ok(S.titleMatches('File:Sensō-ji 2012.jpg', 'Senso-ji Temple', 'Tokyo'));
  assert.ok(S.titleMatches('File:Shinjuku Gyoen National Garden in spring.jpg', 'Shinjuku Gyoen National Garden', 'Tokyo'));
  assert.ok(!S.titleMatches('File:Shinjuku at night.jpg', 'Shinjuku Gyoen National Garden', 'Tokyo'), 'missing "gyoen"');
  assert.ok(!S.titleMatches('File:Buffalo, New York skyline.jpg', 'New York Bar', 'Tokyo'), 'a bar must be a bar');
  assert.ok(S.titleMatches('File:New York Bar, Park Hyatt Tokyo.jpg', 'New York Bar', 'Tokyo'));
  assert.ok(S.titleMatches('File:Cafe Mollien Louvre.jpg', 'Café Mollien', 'Paris'));
  assert.ok(!S.titleMatches('File:Amsterdam Centraal.jpg', 'Amsterdam Canal Ring', 'Amsterdam'), 'city-only match');
  assert.ok(S.titleMatches('File:Amsterdam canal ring from above.jpg', 'Amsterdam Canal Ring', 'Amsterdam'));
});

test('a file that adds a different kind of place is rejected', () => {
  assert.ok(!S.titleMatches('File:Meiji Shrine station.jpg', 'Meiji Shrine', 'Tokyo'));
  assert.ok(!S.titleMatches('File:Emperor Meiji portrait.jpg', 'Meiji Shrine', 'Tokyo'));
  assert.ok(!S.titleMatches('File:Hotel Rijksmuseum view.jpg', 'Rijksmuseum', 'Amsterdam'));
});

test('pickFromResponse skips maps, small files, non-JPEGs and far-away geotags', () => {
  const r = resp(
    file('Senso-ji map.jpg'),
    file('Senso-ji.svg', { mime: 'image/svg+xml' }),
    file('Senso-ji small.jpg', { w: 300, h: 200 }),
    file('Sensoji Kyoto copy.jpg', { coords: [35.01, 135.77] }), // 370 km away
    file('Senso-ji main hall.jpg', { coords: [35.7148, 139.7967] }),
  );
  const pick = S.pickFromResponse(r, 'Senso-ji Temple', TOKYO, 'Tokyo');
  assert.equal(pick.file, 'Senso-ji main hall.jpg');
  assert.equal(pick.artist, 'Jane Doe');
  assert.equal(pick.license, 'CC BY-SA 4.0');
  assert.match(pick.page, /^https:\/\/commons\.wikimedia\.org\//);
});

test('paintings and other artworks of a place are not photos of it', () => {
  const art = file('Pierre-Auguste Renoir, Le Moulin de la Galette.jpg');
  art.imageinfo[0].extmetadata.Categories = { value: 'Bal du moulin de la Galette by Renoir|PD-Art (PD-old-auto-expired)|Artworks with Wikidata item' };
  const real = file('Moulin de la Galette, Montmartre 2019.jpg');
  real.imageinfo[0].extmetadata.Categories = { value: 'Moulin de la Galette|Montmartre' };
  assert.equal(S.pickFromResponse(resp(art, real), 'Le Moulin de la Galette', null, 'Paris').file, 'Moulin de la Galette, Montmartre 2019.jpg');
  assert.match(new URL(S.searchUrl('Moulin', 'Paris')).searchParams.get('iiextmetadatafilter'), /Categories/);
});

test('one photo is shown once per day, on its first stop', () => {
  const fn = html.slice(html.indexOf('function _showStopPhoto'), html.indexOf('function _fillStopPhotos'));
  assert.match(fn, /closest\('#sheetBody,#deskBody'\)/);
  assert.match(fn, /getAttribute\('src'\) === pick\.url\)\) return/);
});

test('nothing that passes means no photo, never a fallback', () => {
  assert.equal(S.pickFromResponse(resp(file('Tokyo street.jpg')), 'Senso-ji Temple', TOKYO, 'Tokyo'), null);
  assert.equal(S.pickFromResponse({}, 'Senso-ji Temple', TOKYO, 'Tokyo'), null);
  assert.equal(S.pickFromResponse(null, 'Senso-ji Temple', TOKYO, 'Tokyo'), null);
});

test('the search goes to Commons file namespace, with CORS and coordinates', () => {
  const u = new URL(S.searchUrl('Senso-ji Temple', 'Tokyo'));
  assert.equal(u.host, 'commons.wikimedia.org');
  assert.equal(u.searchParams.get('gsrnamespace'), '6');
  assert.equal(u.searchParams.get('origin'), '*');
  assert.match(u.searchParams.get('prop'), /coordinates/);
  assert.equal(u.searchParams.get('gsrsearch'), 'Senso-ji Temple Tokyo');
  assert.equal(new URL(S.searchUrl('Tokyo Skytree', 'Tokyo')).searchParams.get('gsrsearch'), 'Tokyo Skytree');
});

test('trip.html: stop cards get a hidden slot, filled only by the checked picker', () => {
  assert.match(html, /<script src="stop-photos\.js\?v=[\w-]+"><\/script>/);
  const fill = html.slice(html.indexOf('async function _populateWikiPhotos'), html.indexOf('function renderDaySheet'));
  assert.match(fill, /_fillStopPhotos\(\)/);
  assert.match(fill, /SP\.pickFromResponse\(/);
  assert.doesNotMatch(fill.replace(/^\s*\/\/.*$/gm, ''), /unsplash|pexels|proxyPhoto|flights\/photo/i, 'stops must never use Unsplash or Pexels');
  assert.match(fill, /data-stop-photo=.*hidden>/, 'the slot must start hidden (no grey box while loading or on a miss)');
  assert.match(fill, /if \(!r\.ok\) return null/, 'a rate-limited or failed lookup must not be cached as a miss');
  // Both containers: the desktop panel copies the sheet then fills its own slots.
  const sync = html.slice(html.indexOf('function _syncDesktopPanel'), html.indexOf('function openDaySheet'));
  assert.match(sync, /_clampDetails\(bodyDst\);_fillStopPhotos\(\)/, 'desktop panel photos are not filled (the 11 Dec desktop bug)');
  const filler = fill.slice(fill.indexOf('function _fillStopPhotos'));
  assert.match(filler, /document\.querySelectorAll\(`\[data-stop-photo=/, 'filler must update every copy of a slot, phone and desktop');
});

test('trip.html: the shared-trip box sits in the desktop sidebar, not over the plan', () => {
  const desk = html.slice(html.indexOf('@media(min-width:1024px)'), html.indexOf('/* ── Days tab: two-panel ── */'));
  const rule = desk.match(/\.viewer-banner\{[^}]+\}/)[0];
  assert.match(rule, /left:12px/);
  assert.match(rule, /width:208px/);
  assert.doesNotMatch(rule, /right:20px/);
  assert.doesNotMatch(html, /viewer-mode \.desk-day-panel \.desk-body\{padding-bottom:80px\}/);
});

test('trip.html: day headers are short and their labels readable', () => {
  assert.match(html, /\.desk-day-panel \.desk-hero\{height:116px;/);
  assert.match(html, /\.sheet-hero\{height:116px;/);
  assert.match(html, /\.sheet-handle-area\{position:absolute;/, 'close button folds into the photo');
  for (const cls of ['.day-big-badge', '.sheet-day-badge', '.desk-day-panel .desk-badge']) {
    const rule = html.match(new RegExp(cls.replace(/[.]/g, '\\.') + '\\{[^}]+\\}'))[0];
    assert.match(rule, /color:#fff/, cls + ' must be white');
    assert.match(rule, /background:rgba\(8,8,14,\.66\)/, cls + ' needs its dark pill');
  }
});

test('trip.html: long descriptions fold to 3 lines with a More toggle that does not open the editor', () => {
  assert.match(html, /\.tl-detail\.tl-clamp\{[^}]*-webkit-line-clamp:3/);
  const fn = html.slice(html.indexOf('function _clampDetails'), html.indexOf('function renderDaySheet'));
  assert.match(fn, /ev\.stopPropagation\(\)/);
  assert.match(fn, /scrollHeight > el\.clientHeight/, 'More only appears when the text overflows');
});
