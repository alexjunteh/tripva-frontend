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
import { apply, strip, pageSpec, listPages, bridgeHref, plannerDest, cleanFrom, TEMPLATE } from '../scripts/blog-bridge.mjs';

const require = createRequire(import.meta.url);
const F = require('../assets/funnel.js');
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
