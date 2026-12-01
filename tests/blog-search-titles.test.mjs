// Search titles for the two blog posts Google shows most (Search Console 3-30 Nov 2026).
// Guards the done-when: <title> under 60 chars, meta description 140-155, og tags match,
// canonical / og:url / JSON-LD @id stay on the extensionless address, and no false
// "Under 2 Hours" claim (Stratford is 2h 10m in the post's own table).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(root, p), 'utf8');
const attr = (html, re) => { const m = html.match(re); return m ? m[1] : null; };
const decode = (s) => s.replace(/&amp;/g, '&');

const POSTS = {
  'london-day-trips': { title: '12 Best Day Trips from London by Train', mustSay: ['day trips from London by train', 'under 2 hours'] },
  'queenstown-adventure-guide': { title: 'Queenstown Travel Tips & Things to Do', mustSay: ['Queenstown travel guide', 'things to do'] },
};

for (const [slug, want] of Object.entries(POSTS)) {
  const html = read(`blog/${slug}.html`);
  const url = `https://tripva.app/blog/${slug}`;
  const title = attr(html, /<title>([^<]*)<\/title>/);
  const desc = attr(html, /<meta name="description" content="([^"]*)"/);

  test(`${slug}: title is the new one and under 60 characters`, () => {
    assert.ok(title, 'no <title>');
    assert.equal(decode(title), `${want.title} — Tripva`);
    assert.ok(decode(title).length < 60, `title is ${decode(title).length} chars`);
  });

  test(`${slug}: description is 140-155 characters and uses the target query wording`, () => {
    assert.ok(desc, 'no meta description');
    assert.ok(desc.length >= 140 && desc.length <= 155, `description is ${desc.length} chars`);
    for (const phrase of want.mustSay) assert.ok(desc.toLowerCase().includes(phrase.toLowerCase()), `missing "${phrase}"`);
  });

  test(`${slug}: og and twitter tags and JSON-LD match the new title and description`, () => {
    assert.equal(attr(html, /property="og:title" content="([^"]*)"/), want.title);
    assert.equal(attr(html, /name="twitter:title" content="([^"]*)"/), want.title);
    assert.equal(attr(html, /property="og:description" content="([^"]*)"/), desc);
    const ld = JSON.parse(attr(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
    const article = [].concat(ld['@graph'] || ld).find((n) => n.description) || ld;
    assert.equal(article.description, desc);
  });

  test(`${slug}: JSON-LD headline matches the visible H1 (the search title may differ)`, () => {
    const ld = JSON.parse(attr(html, /<script type="application\/ld\+json">([\s\S]*?)<\/script>/));
    const article = [].concat(ld['@graph'] || ld).find((n) => n.headline) || ld;
    const h1 = attr(html, /<h1[^>]*>([^<]*)<\/h1>/);
    assert.ok(h1, 'no H1');
    assert.equal(article.headline, decode(h1));
  });

  test(`${slug}: canonical, og:url and @id stay on the extensionless address`, () => {
    assert.equal(attr(html, /rel="canonical" href="([^"]*)"/), url);
    assert.equal(attr(html, /property="og:url" content="([^"]*)"/), url);
    assert.ok(html.includes(`"@id": "${url}"`), 'JSON-LD @id changed');
    assert.ok(!html.includes(`${url}.html`), 'a .html self-reference crept back');
  });
}

test('no blog page claims all 12 London trips are under 2 hours', () => {
  const files = readdirSync(join(root, 'blog')).filter((f) => f.endsWith('.html'));
  assert.ok(files.length > 20, `only ${files.length} blog files found`);
  // '(Under 2 Hours)' or 'all under 2 hours' claims every trip; '11 of them under 2 hours' is true
  const hits = files.filter((f) => /\(under 2 hours\)|all under 2 hours/i.test(read(`blog/${f}`)));
  assert.deepEqual(hits, []);
});
