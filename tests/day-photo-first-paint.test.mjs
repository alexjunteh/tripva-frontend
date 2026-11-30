// Regression: day cards showed the same city stock photo, then swapped to the
// day's own photo seconds later. Known picks must paint first; unknown days
// keep the shimmer instead of a stock photo that is about to be replaced.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../trip.html', import.meta.url), 'utf8');
function fn(sig) {
  const start = html.indexOf(sig); assert.ok(start > 0, sig);
  let depth = 0;
  for (let i = html.indexOf('{', start); i < html.length; i++) {
    if (html[i] === '{') depth++; else if (html[i] === '}' && --depth === 0) return html.slice(start, i + 1);
  }
}
const src = [fn('function _dayPhotoKey('), fn('function applyCachedDayPhotos('), fn('function dayPhotoPending(')].join('\n');
function load(store) {
  const window = { TripvaDayPhotos: { stopForDay: (p, n) => ({ name: 'Tokyo' }) } };
  const localStorage = { getItem: () => JSON.stringify(store) };
  return new Function('window', 'TripvaDayPhotos', 'localStorage', '_DAY_PHOTO_CACHE_KEY', '_WIKI_TTL_MS',
    src + '; return { applyCachedDayPhotos, dayPhotoPending, _dayPhotoKey };')(
    window, window.TripvaDayPhotos, localStorage, 'k', 30 * 864e5);
}
const plan = () => ({ trip: {}, days: [
  { day: 1, title: 'Asakusa', heroSeed: 'tokyo' },
  { day: 2, title: 'Shibuya', heroSeed: 'tokyo' },
  { day: 3, title: 'Odaiba', heroSeed: 'tokyo' },
] });
test('cached picks are set on the days before the cards render', () => {
  const now = Date.now();
  const { applyCachedDayPhotos, dayPhotoPending } = load({
    'tokyo|asakusa|tokyo': { url: 'https://upload.wikimedia.org/a.jpg', ts: now },
    'tokyo|shibuya|tokyo': { url: 'https://upload.wikimedia.org/b.jpg', ts: now },
  });
  const p = plan(); applyCachedDayPhotos(p);
  assert.equal(p.days[0].heroImg, 'https://upload.wikimedia.org/a.jpg');
  assert.equal(p.days[1].heroImg, 'https://upload.wikimedia.org/b.jpg');
  assert.equal(p.days[2].heroImg, undefined);
  assert.equal(dayPhotoPending(p, p.days[0]), false);
  assert.equal(dayPhotoPending(p, p.days[2]), true, 'uncached day waits on the shimmer, not a stock photo');
});
test('expired, missed and duplicate picks are not used', () => {
  const old = Date.now() - 31 * 864e5;
  const { applyCachedDayPhotos } = load({
    'tokyo|asakusa|tokyo': { url: 'https://upload.wikimedia.org/a.jpg', ts: old },
    'tokyo|shibuya|tokyo': { url: null, ts: Date.now() },
    'tokyo|odaiba|tokyo': { url: 'https://upload.wikimedia.org/x.jpg', ts: Date.now() },
  });
  const p = plan(); p.days[0].imageUrl = 'https://upload.wikimedia.org/x.jpg';
  applyCachedDayPhotos(p);
  assert.equal(p.days[1].heroImg, undefined);
  assert.equal(p.days[2].heroImg, undefined, 'same photo as day 1 is not reused');
});
test('demo trips are left alone', () => {
  const { applyCachedDayPhotos, dayPhotoPending } = load({ 'tokyo|asakusa|tokyo': { url: 'u', ts: Date.now() } });
  const p = plan(); p.trip.isDemo = true; applyCachedDayPhotos(p);
  assert.equal(p.days[0].heroImg, undefined);
  assert.equal(dayPhotoPending(p, p.days[0]), false);
});
test('card render paints a known photo at once and holds the stock photo for pending days', () => {
  assert.match(html, /applyCachedDayPhotos\(p\);\n\s+\(p\.days\|\|\[\]\)\.forEach/);
  assert.match(html, /if \(heroEl && realImg\) \{ heroEl\.style\.backgroundImage/);
  assert.match(html, /else if \(heroEl && !photoPending\) setTimeout/);
  assert.match(html, /paintAllDayFallbacks\(\); \/\/ days the loop never reached/);
});
