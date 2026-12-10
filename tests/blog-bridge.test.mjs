// Acceptance tests for the blog -> planner bridge (bet B6, step B6-1), written from the done-when:
//  - every blog post, the blog index and every itinerary page (42 pages) has a "Plan this trip"
//    button in the first-screen block, prefilled with the page's own destination
//  - a slim sticky bar on phones carries the same link and never covers the last text
//  - every planner link on those pages carries from=blog-<slug> (itineraries: blog-itin-<slug>),
//    not a UTM, and survives the backend's detail cleaning unchanged
//  - the planner fills the destination from ?destination= and the beacon sends from as detail
//  - post content is unchanged: stripping the bridge gives the page back byte for byte
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { apply, strip, pageSpec, listPages, bridgeHref, plannerDest, cleanFrom, tagNav, TEMPLATE } from '../scripts/blog-bridge.mjs';

const require = createRequire(import.meta.url);
const F = require('../assets/funnel.js');
const P = require('../assets/plan-prefill.js');
const pages = listPages();
const read = (f) => readFileSync(f, 'utf8');
const unamp = (s) => s.replace(/&amp;/g, '&');
const planLinks = (html) => [...html.matchAll(/href="([^"]*\/plan\?[^"]*)"/g)].map(m => unamp(m[1]));

test('42 pages: 22 posts, the blog index and 19 itinerary pages', () => {
  const kinds = pages.map(f => pageSpec(f, read(f)).kind);
  assert.equal(pages.length, 42);
  assert.equal(kinds.filter(k => k === 'post').length, 22);
  assert.equal(kinds.filter(k => k === 'index').length, 1);
  assert.equal(kinds.filter(k => k === 'itinerary').length, 19);
});

test('every page is up to date with the generator (run node scripts/blog-bridge.mjs)', () => {
  for (const f of [...pages, TEMPLATE]) {
    const html = read(f);
    assert.equal(apply(html, pageSpec(f, html)), html, `${f} is stale`);
  }
});

for (const f of pages) {
  test(`${f}: first-screen button, sticky bar and tagged links`, () => {
    const html = read(f);
    const spec = pageSpec(f, html);
    const want = bridgeHref(spec);
    // One button, in the first-screen block: before the cover image / hero photo / post grid.
    const hero = /<div class="bb-hero"><a class="bb-btn" href="([^"]+)"/.exec(html);
    assert.ok(hero, 'no first-screen button');
    assert.equal(unamp(hero[1]), want);
    const firstScreenEnd = spec.kind === 'post' ? html.indexOf('class="cover-img"')
      : spec.kind === 'itinerary' ? html.indexOf('<figure class="hero">') : html.indexOf('<main class="blog-grid">');
    assert.ok(firstScreenEnd > 0 && hero.index < firstScreenEnd, 'button is below the cover/hero');
    assert.equal((html.match(/class="bb-btn"/g) || []).length, 1);
    // The sticky bar carries the same link, after a spacer that keeps the last text clear of it.
    const bar = /<div class="bb-spacer" aria-hidden="true"><\/div>\n<div class="bb-bar bb-hide"[^>]*>[\s\S]*?<a class="bb-bar-btn" href="([^"]+)"/.exec(html);
    assert.ok(bar, 'no sticky bar');
    assert.equal(unamp(bar[1]), want);
    assert.match(html, /<link rel="stylesheet" href="\/assets\/blog-bridge\.css\?v=\d+" data-bb>/);
    assert.match(html, /<script defer src="\/assets\/blog-bridge\.js\?v=\d+" data-bb><\/script>/);
    // Every planner link with a destination carries this page's from tag, and no UTM.
    for (const l of planLinks(html)) {
      const u = new URL(l, 'https://tripva.app/');
      if (!u.searchParams.get('destination') && spec.kind !== 'index') continue;
      assert.equal(u.searchParams.get('from'), spec.from, l);
      assert.ok(![...u.searchParams.keys()].some(k => k.startsWith('utm_')), `UTM on ${l}`);
    }
    // The from tag reaches the backend unchanged (lowercase [a-z0-9_-], <= 40 chars).
    assert.equal(cleanFrom(spec.from), spec.from);
    assert.equal(F.fromParam(`?from=${spec.from}`), spec.from);
    // Prefilled with the page's own destination.
    if (spec.kind !== 'index') assert.equal(new URL(want, 'https://tripva.app/').searchParams.get('destination'), plannerDest(spec.destination));
  });
}

test('itinerary slugs that match a post slug get a distinct from tag', () => {
  const tags = pages.map(f => pageSpec(f, read(f)).from);
  assert.equal(new Set(tags).size, tags.length);
  assert.equal(pageSpec('itineraries/morocco-10-day-itinerary.html', read('itineraries/morocco-10-day-itinerary.html')).from, 'blog-itin-morocco-10-day-itinerary');
  assert.equal(pageSpec('blog/morocco-10-day-itinerary.html', read('blog/morocco-10-day-itinerary.html')).from, 'blog-morocco-10-day-itinerary');
});

test('content unchanged: strip() gives back the original page, apply() is idempotent', () => {
  const orig = '<html><head>\n</head><body>\n<header class="article-header">\n  <h1>T</h1>\n  </header>\n<p>Text & more</p>\n<a href="https://tripva.app/plan?destination=Rome%2C%20Italy&days=4" class="cta-btn">Go</a>\n</body></html>';
  const spec = pageSpec('blog/rome.html', orig);
  const once = apply(orig, spec);
  assert.notEqual(once, orig);
  assert.equal(apply(once, spec), once);
  assert.equal(strip(once), orig);
  for (const f of [...pages, TEMPLATE]) {
    const html = read(f);
    assert.equal(apply(strip(html), pageSpec(f, html)), html, f);
  }
});

test('multi-city itineraries become separate planner destinations; one place stays one', () => {
  assert.equal(plannerDest('Santorini, Greece'), 'Santorini, Greece');
  assert.equal(plannerDest('Tokyo, Kyoto, Osaka'), 'Tokyo + Kyoto + Osaka');
  assert.equal(plannerDest('Singapore'), 'Singapore');
});

test('a page without a destination link fails loudly instead of shipping an empty button', () => {
  assert.throws(() => pageSpec('blog/x.html', '<html><body><a href="/plan">Go</a></body></html>'), /no existing planner link/);
  assert.throws(() => apply('<html><head></head><body></body></html>', { file: 'blog/x.html', kind: 'post', from: 'blog-x', destination: 'X', days: 3 }), /no first-screen anchor/);
});

test('post template carries the bridge with placeholders so new posts get it', () => {
  const t = read(TEMPLATE);
  assert.match(t, /class="bb-btn" href="\/plan\?destination=\{\{destination_encoded\}\}&amp;days=\{\{days\}\}&amp;from=blog-\{\{SLUG\}\}"/);
  assert.match(t, /class="bb-bar-btn"/);
});

test('funnel fromParam: cleaned like the backend, null when missing or empty', () => {
  assert.equal(F.fromParam('?destination=Bali&from=blog-where-to-stay-bali'), 'blog-where-to-stay-bali');
  assert.equal(F.fromParam('?from=Blog-Kyoto%20Guide!'), 'blog-kyotoguide');
  assert.equal(F.fromParam('?from=' + 'x'.repeat(80)).length, 40);
  assert.equal(F.fromParam('?from=%%%'), null);
  assert.equal(F.fromParam('?destination=Bali'), null);
  assert.equal(F.fromParam(''), null);
  assert.equal(F.fromParam(undefined), null);
});

test('planner reads ?destination= the same way as ?dest= (the blog links used it and got an empty form)', () => {
  const plan = read('plan.html');
  assert.match(plan, /const destParam = p\.get\('dest'\) \|\| p\.get\('destination'\);/);
});

test('funnel sends planner_opened with the from tag as detail', () => {
  const src = read('assets/funnel.js');
  assert.match(src, /trackOnce\('planner_opened', \{ detail: fromParam\(location\.search\) \}\)/);
});

// ── Finish round (11 Dec): the planner reads days=N, the header link is prefilled, honest time copy ──

const el = (value = '') => ({ value });
const DEC11 = new Date(2026, 11, 11, 9, 0);

test('days=N: only whole numbers 1-30 count (the backend caps a trip at 30 days)', () => {
  assert.equal(P.tripDays('5'), 5);
  assert.equal(P.tripDays(' 14 '), 14);
  assert.equal(P.tripDays('1'), 1);
  assert.equal(P.tripDays('30'), 30);
  for (const bad of ['0', '31', '99', '5.5', '5x', '-3', '', null, undefined, '1e1', '05a', '100']) assert.equal(P.tripDays(bad), null, String(bad));
});

test('days=N: START = today + 14, END = START + N - 1, in local calendar days', () => {
  assert.deepEqual(P.datesForDays(5, DEC11), { start: '2026-12-25', end: '2026-12-29' });
  assert.deepEqual(P.datesForDays(1, DEC11), { start: '2026-12-25', end: '2026-12-25' });
  // Month and year roll over.
  assert.deepEqual(P.datesForDays(10, new Date(2026, 11, 20)), { start: '2027-01-03', end: '2027-01-12' });
  // Leap day.
  assert.deepEqual(P.datesForDays(3, new Date(2028, 1, 14)), { start: '2028-02-28', end: '2028-03-01' });
  // Late at night the date is still today's local date, not tomorrow's in UTC.
  assert.equal(P.datesForDays(2, new Date(2026, 11, 11, 23, 59)).start, '2026-12-25');
  assert.equal(P.datesForDays('31', DEC11), null);
});

test('days=N fills empty dates and never overwrites dates the visitor already has', () => {
  let s = el(), e = el();
  assert.equal(P.prefillDates('?destination=Santorini%2C%20Greece&days=5&from=blog-santorini-complete-guide', s, e, DEC11), 'both');
  assert.deepEqual([s.value, e.value], ['2026-12-25', '2026-12-29']);
  // Both dates already there (from ?start=/?end= or the browser): untouched.
  s = el('2027-06-01'); e = el('2027-06-03');
  assert.equal(P.prefillDates('?days=5', s, e, DEC11), null);
  assert.deepEqual([s.value, e.value], ['2027-06-01', '2027-06-03']);
  // Only a start: the end follows it for N days.
  s = el('2027-06-01'); e = el();
  assert.equal(P.prefillDates('?days=5', s, e, DEC11), 'end');
  assert.equal(e.value, '2027-06-05');
  // Only an end, or a start that is not a date: left alone.
  s = el(); e = el('2027-06-03');
  assert.equal(P.prefillDates('?days=5', s, e, DEC11), null);
  assert.equal(s.value, '');
  s = el('2027-02-30'); e = el();
  assert.equal(P.prefillDates('?days=5', s, e, DEC11), null);
  assert.equal(e.value, '');
  // No days, bad days, missing inputs, odd input: nothing happens, nothing throws.
  s = el(); e = el();
  assert.equal(P.prefillDates('?destination=Bali', s, e, DEC11), null);
  assert.equal(P.prefillDates('?days=45', s, e, DEC11), null);
  assert.equal(P.prefillDates('?days=abc', s, e, DEC11), null);
  assert.deepEqual([s.value, e.value], ['', '']);
  assert.equal(P.prefillDates('?days=5', null, e, DEC11), null);
  assert.equal(P.prefillDates(undefined, s, e, DEC11), null);
  assert.equal(P.prefillDates('?days=5', { get value() { throw new Error('x'); } }, e, DEC11), null);
});

test('every blog page link with days=N gives a trip of exactly N days', () => {
  for (const f of pages) {
    const spec = pageSpec(f, read(f));
    if (!spec.days) continue;
    const s = el(), e = el();
    P.prefillDates(new URL(bridgeHref(spec), 'https://tripva.app/').search, s, e, DEC11);
    const n = Math.round((Date.parse(e.value) - Date.parse(s.value)) / 864e5) + 1;
    assert.equal(n, spec.days, f);
  }
});

test('plan.html loads the prefill before its setup runs and calls it after ?start=/?end=', () => {
  const plan = read('plan.html');
  const tag = plan.indexOf('<script defer src="/assets/plan-prefill.js');
  const setup = plan.indexOf("document.addEventListener('DOMContentLoaded'");
  assert.ok(tag > 0 && tag < setup, 'prefill script must load (defer) before the setup handler');
  const endParam = plan.indexOf("if (p.get('end')) document.getElementById('f-end').value");
  const call = plan.indexOf('TripvaPrefill.prefillDates(location.search');
  assert.ok(endParam > 0 && call > endParam, 'prefill must run after the URL dates are applied');
  assert.match(plan, /<p id="f-dates-note" hidden[^>]*>Filled in for a <span id="f-dates-days"><\/span>-day trip\. Change them to your dates\.<\/p>/);
});

for (const f of pages) {
  test(`${f}: header "Plan a Trip" links carry the page's prefilled link and from tag`, () => {
    const html = read(f);
    const spec = pageSpec(f, html);
    const nav = /<nav[\s>][\s\S]*?<\/nav>/.exec(html)[0];
    const links = [...nav.matchAll(/href="([^"]*plan[^"]*)"/g)].map(m => unamp(m[1]));
    assert.ok(links.length >= 1, 'no planner link in the header');
    for (const l of links) {
      const u = new URL(l, 'https://tripva.app/');
      assert.notEqual(u.search, '', `bare planner link in the header: ${l}`);
      assert.equal(u.searchParams.get('from'), spec.from, l);
      if (spec.kind !== 'index') assert.equal(u.searchParams.get('destination'), spec.kind === 'post' ? plannerDest(spec.destination) : spec.destination, l);
    }
  });
}

test('header rewrite only touches the header and round-trips byte for byte', () => {
  const orig = '<html><head>\n</head><body>\n<nav>\n  <div class="nav-links">\n    <a href="/plan">Plan a Trip</a>\n  </div>\n  <a href="/plan" class="nav-cta">Plan a Trip</a>\n</nav>\n<header class="article-header">\n  <h1>T</h1>\n  </header>\n<a href="https://tripva.app/plan?destination=Rome%2C%20Italy&days=4" class="cta-btn">Go</a>\n<footer><a href="/plan">Plan a Trip</a></footer>\n</body></html>';
  const spec = pageSpec('blog/rome.html', orig);
  const once = apply(orig, spec);
  assert.equal((once.match(/data-bb-nav="\/plan"/g) || []).length, 2);
  assert.match(once, /<a href="\/plan\?destination=Rome%2C%20Italy&amp;days=4&amp;from=blog-rome" data-bb-nav="\/plan" class="nav-cta">/);
  assert.match(once, /<footer><a href="\/plan">Plan a Trip<\/a><\/footer>/, 'footer link is outside the header and stays as it was');
  assert.equal(apply(once, spec), once);
  assert.equal(strip(once), orig);
  // A page with no <nav> is left alone.
  assert.equal(tagNav('<p><a href="/plan">x</a></p>', spec), '<p><a href="/plan">x</a></p>');
});

test('bridge copy says "under a minute", not 30 seconds (live runs took 42 s and 50 s on 11 Dec)', () => {
  for (const f of [...pages, TEMPLATE]) {
    const html = read(f);
    const blocks = (html.match(/<!-- bb:(hero|bar) -->[\s\S]*?<!-- \/bb:\1 -->/g) || []).join('\n');
    assert.ok(blocks.includes('under a minute'), f);
    assert.doesNotMatch(blocks, /30 s(econds)?\b/, f);
  }
});
