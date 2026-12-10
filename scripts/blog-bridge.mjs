#!/usr/bin/env node
// Blog -> planner bridge (bet B6, step B6-1).
// Puts a destination-prefilled "Plan this trip" button on the first screen of every
// blog post, the blog index and every itinerary page, plus a slim sticky bar on
// phones, and tags every planner link on those pages with from=blog-<slug> (posts)
// or from=blog-itin-<slug> (itinerary pages; slugs collide with posts) so the
// funnel beacon can count planner opens from the blog without touching UTMs.
//
// The edit is idempotent and reversible: strip(apply(x)) === x for any page, so
// "post content unchanged" is provable by stripping and diffing against main.
//
//   node scripts/blog-bridge.mjs          rewrite all pages + the post template
//   node scripts/blog-bridge.mjs --check  exit 1 if any page is out of date
//   node scripts/blog-bridge.mjs --list   print the page list as JSON
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ASSET_VERSION = '20261211';
const HEAD = `<link rel="stylesheet" href="/assets/blog-bridge.css?v=${ASSET_VERSION}" data-bb>\n<script defer src="/assets/blog-bridge.js?v=${ASSET_VERSION}" data-bb></script>\n`;
const HEAD_RE = /<link rel="stylesheet" href="\/assets\/blog-bridge\.css[^"]*" data-bb>\n<script defer src="\/assets\/blog-bridge\.js[^"]*" data-bb><\/script>\n/g;
const BLOCK_RE = /[ \t]*<!-- bb:(hero|bar) -->[\s\S]*?<!-- \/bb:\1 -->\n/g;
// Header planner links that were bare (/plan): the bridge swaps in the page's prefilled href and
// keeps the original in data-bb-nav, so strip() can put it back byte for byte.
const NAV_RE = /href="[^"]*" data-bb-nav="([^"]*)"/g;
const BARE_PLAN_RE = /href="((?:https:\/\/tripva\.app\/|\.\.\/|\/)plan)"/g;
// The from tag added to the page's existing planner links (raw & or &amp;).
const FROM_RE = /(&amp;|&)from=blog-(?:[a-z0-9_-]+|\{\{SLUG\}\})(?=["'])/g;
// Same cleaning the backend applies to funnel detail (lib/funnel.js parseFunnelEvent).
export const cleanFrom = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Remove everything the bridge adds; returns the page as it was before. */
export function strip(html) {
  return html.replace(HEAD_RE, '').replace(BLOCK_RE, '').replace(NAV_RE, 'href="$1"').replace(FROM_RE, '');
}

/** What the bridge needs for one page: kind, slug, from tag, destination, days. */
export function pageSpec(file, html) {
  const base = String(file).split('/').pop().replace(/\.html$/, '');
  const src = strip(html);
  if (/blog-post-template\.html$/.test(file)) {
    return { file, kind: 'template', slug: '{{SLUG}}', from: 'blog-{{SLUG}}', destination: '{{destination}}', destEncoded: '{{destination_encoded}}', days: '{{days}}' };
  }
  const kind = /(^|\/)itineraries\//.test(file) ? 'itinerary' : (base === 'index' ? 'index' : 'post');
  const from = kind === 'itinerary' ? `blog-itin-${base}` : `blog-${base}`;
  if (kind === 'index') return { file, kind, slug: base, from, destination: null, days: null };
  const m = /plan\?destination=([^"&]+)(?:&(?:amp;)?days=(\d+))?/.exec(src);
  if (!m) throw new Error(`${file}: no existing planner link with a destination`);
  return { file, kind, slug: base, from, destination: decodeURIComponent(m[1]), days: m[2] ? Number(m[2]) : null };
}

/** Planner destination: 3+ comma parts are separate cities ("Tokyo, Kyoto, Osaka"), which
 *  the planner takes as chips when joined with " + "; "Santorini, Greece" stays one place. */
export function plannerDest(destination) {
  const parts = String(destination).split(/\s*,\s*/).filter(Boolean);
  return parts.length >= 3 ? parts.join(' + ') : String(destination);
}

export function bridgeHref(spec) {
  if (spec.kind === 'template') return `/plan?destination=${spec.destEncoded}&days=${spec.days}&from=${spec.from}`;
  const q = [];
  if (spec.destination) q.push(`destination=${encodeURIComponent(plannerDest(spec.destination))}`);
  if (spec.days) q.push(`days=${spec.days}`);
  q.push(`from=${spec.from}`);
  return `/plan?${q.join('&')}`;
}

function heroBlock(spec, indent) {
  const href = esc(bridgeHref(spec));
  const note = spec.kind === 'index'
    ? 'Pick any place. Tripva builds the day-by-day plan in under a minute.'
    : `${esc(spec.destination)} is filled in for you. ${spec.days ? `${spec.days}-day plan` : 'Day-by-day plan'} in under a minute.`;
  const label = spec.kind === 'index' ? 'Plan a trip' : 'Plan this trip';
  return `${indent}<!-- bb:hero -->\n${indent}<div class="bb-hero"><a class="bb-btn" href="${href}" data-bb-from="${spec.from}">${label} <span aria-hidden="true">✦</span></a><p class="bb-note">${note}</p></div>\n${indent}<!-- /bb:hero -->\n`;
}

function barBlock(spec) {
  const href = esc(bridgeHref(spec));
  const place = spec.kind === 'index' ? 'Your next trip' : esc(spec.destination);
  const sub = spec.kind === 'index' ? 'Day-by-day plan in under a minute' : (spec.days ? `${spec.days}-day plan in under a minute` : 'Day-by-day plan in under a minute');
  const label = spec.kind === 'index' ? 'Plan a trip' : 'Plan this trip';
  return `<!-- bb:bar -->\n<div class="bb-spacer" aria-hidden="true"></div>\n<div class="bb-bar bb-hide" role="region" aria-label="Plan this trip"><div class="bb-bar-text"><b>${place}</b><span>${sub}</span></div><a class="bb-bar-btn" href="${href}" data-bb-from="${spec.from}">${label} <span aria-hidden="true">✦</span></a></div>\n<!-- /bb:bar -->\n`;
}

function tagLinks(html, from) {
  // Existing planner links (bottom CTA, itinerary nav/planbox) keep their href and get the from tag.
  return html.replace(/href="((?:https:\/\/tripva\.app\/|\.\.\/|\/)plan\?destination=[^"]*)"/g, (all, href) => {
    const amp = href.includes('&amp;') ? '&amp;' : '&';
    return `href="${href}${amp}from=${from}"`;
  });
}

/** Bare planner links in the page header (<nav>) get the page's prefilled, tagged href. */
export function tagNav(html, spec) {
  const href = esc(bridgeHref(spec));
  return html.replace(/<nav[\s>][\s\S]*?<\/nav>/, (nav) => nav.replace(BARE_PLAN_RE, (all, orig) => `href="${href}" data-bb-nav="${orig}"`));
}

/** The page with the bridge (idempotent: apply(apply(x)) === apply(x)). */
export function apply(html, spec) {
  // Tag the existing links first, so the bridge's own links are not tagged twice.
  let out = tagNav(tagLinks(strip(html), spec.from), spec);
  out = out.replace('</head>', `${HEAD}</head>`);
  const hero = heroBlock(spec, spec.kind === 'itinerary' ? '    ' : (spec.kind === 'index' ? '  ' : '    '));
  let placed = false;
  if (spec.kind === 'post' || spec.kind === 'template') {
    // Inside the article header, right under the date / read-time line.
    out = out.replace(/(<header class="article-header">[\s\S]*?)(  <\/header>)/, (all, a, b) => { placed = true; return a + hero + b; });
  } else if (spec.kind === 'itinerary') {
    out = out.replace(/(<p class="lead">[\s\S]*?<\/p>\n)/, (all, a) => { placed = true; return a + hero; });
  } else {
    out = out.replace(/(<section class="blog-hero">[\s\S]*?)(<\/section>)/, (all, a, b) => { placed = true; return a + hero + b; });
  }
  if (!placed) throw new Error(`${spec.file}: no first-screen anchor for the button`);
  out = out.replace(/<\/body>/, `${barBlock(spec)}</body>`);
  return out;
}

export function listPages(root = '.') {
  const blog = readdirSync(`${root}/blog`).filter(f => f.endsWith('.html')).sort().map(f => `blog/${f}`);
  const itin = readdirSync(`${root}/itineraries`).filter(f => f.endsWith('.html')).sort().map(f => `itineraries/${f}`);
  return [...blog, ...itin];
}

export const TEMPLATE = 'docs/blog-post-template.html';

function main(argv) {
  const files = [...listPages(), TEMPLATE];
  if (argv.includes('--list')) {
    console.log(JSON.stringify(listPages().map(f => { const s = pageSpec(f, readFileSync(f, 'utf8')); return { file: f, kind: s.kind, from: s.from, destination: s.destination, href: bridgeHref(s) }; }), null, 1));
    return 0;
  }
  const stale = [];
  for (const f of files) {
    const html = readFileSync(f, 'utf8');
    const next = apply(html, pageSpec(f, html));
    if (next !== html) {
      stale.push(f);
      if (!argv.includes('--check')) writeFileSync(f, next);
    }
  }
  if (argv.includes('--check')) {
    if (stale.length) { console.error(`blog bridge out of date: ${stale.join(', ')}`); return 1; }
    console.log(`blog bridge up to date on ${files.length} files`);
    return 0;
  }
  console.log(`blog bridge written to ${stale.length} of ${files.length} files`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exit(main(process.argv.slice(2)));
