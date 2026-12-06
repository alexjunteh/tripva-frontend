// Planner leak (6 Dec 2026). Live walk at 390 px on tripva.app/plan found:
//  - plan.html :root had --purple:var(--purple), a self-reference, so every
//    var(--purple) on the page resolved to nothing: the progress fill had no
//    background and the bar never visibly moved during the ~35 s wait;
//  - progress jumped to 35% on the first server event, then back to 20-30%;
//  - "Designing your route..." was listed twice and nothing changed for ~13 s;
//  - budget was a required free-text field whose label sat under the fixed
//    Generate button, and a missing field only raised a toast.
// Written from the done-when before the wait-screen code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';

const require = createRequire(import.meta.url);
const root = new URL('../', import.meta.url);
const plan = readFileSync(new URL('plan.html', root), 'utf8');

test('no page defines a CSS custom property in terms of itself', () => {
  for (const f of readdirSync(root).filter(f => f.endsWith('.html'))) {
    const html = readFileSync(new URL(f, root), 'utf8');
    const cyc = [...html.matchAll(/--([\w-]+)\s*:\s*var\(\s*--([\w-]+)\s*[,)]/g)].filter(m => m[1] === m[2]);
    assert.deepEqual(cyc.map(m => m[0]), [], `${f} has a self-referencing custom property`);
  }
  assert.match(plan, /--purple:#7c6af7;--muted/);
});

function waitScreen({ now = () => 0 } = {}) {
  const s = plan.indexOf('// ── Wait screen');
  const e = plan.indexOf('// ── end wait screen');
  assert.ok(s > 0 && e > s, 'wait-screen block present');
  const els = { genFill: { style: {} }, genElapsed: { textContent: '' }, genPicks: { hidden: true, innerHTML: '' }, genStop: { hidden: true }, genScreen: { style: { display: 'flex' } }, planForm: { style: { display: 'none' } } };
  const tracked = []; const intervals = []; const listeners = {};
  const fakeWindow = { addEventListener: (t, fn) => { listeners[t] = fn; }, TripvaFunnel: { track: (step, x) => tracked.push([step, x]) } };
  const doc = { getElementById: id => els[id] || null };
  const fn = new Function('window', 'document', 'Date', 'setInterval', 'clearInterval', 'TripvaFunnel', 'esc', 'showToast', 'setTimeout',
    plan.slice(s, e) + '; return { setProgress, setProgressCap, _startGenTicker, _stopGenTicker, _genElapsedText, _abandonBucket, _renderGenPicks, _blockField, _stopGeneration, NO_BUDGET_TEXT, GEN_TYPICAL_S };');
  const api = fn(fakeWindow, doc, { now }, cb => { intervals.push(cb); return intervals.length; }, () => {}, fakeWindow.TripvaFunnel,
    v => String(v).replace(/</g, '&lt;'), () => {}, () => 0);
  return { api, els, tracked, intervals, listeners, fakeWindow };
}

test('progress only moves forward (no jump to 35% then back to 20%)', () => {
  const { api, els } = waitScreen();
  api.setProgress(3, { reset: true });
  api.setProgress(35); api.setProgress(20);
  assert.equal(els.genFill.style.width, '35.0%');
  api.setProgress(5, { reset: true });
  assert.equal(els.genFill.style.width, '5.0%');
});

test('between server events the bar creeps toward the milestone, never past it', () => {
  let t = 0; const { api, els, intervals } = waitScreen({ now: () => t });
  api.setProgress(3, { reset: true }); api.setProgressCap(27); api._startGenTicker();
  const tick = intervals.at(-1);
  const seen = [];
  for (let i = 0; i < 33; i++) { t += 400; tick(); seen.push(parseFloat(els.genFill.style.width)); } // ~13 s skeleton wait
  assert.ok(seen[0] > 3, 'moves within the first tick');
  for (let i = 1; i < seen.length; i++) assert.ok(seen[i] >= seen[i - 1]);
  assert.ok(seen.at(-1) > 15 && seen.at(-1) <= 27, `after 13 s it shows real movement but stays under the skeleton milestone (got ${seen.at(-1)})`);
  assert.match(els.genElapsed.textContent, /^13 s · usually ready in about 40 s$/);
});

test('elapsed line is honest when the wait runs long', () => {
  const { api } = waitScreen();
  assert.equal(api._genElapsedText(0), '0 s · usually ready in about 40 s');
  assert.equal(api._genElapsedText(73), '73 s · taking longer than usual, still working');
});

test('the visitor sees their own picks while the route is designed', () => {
  const { api, els } = waitScreen();
  api._renderGenPicks([{ name: 'Belém Tower' }, { name: '<b>x</b>' }], ['Views']);
  assert.equal(els.genPicks.hidden, false);
  assert.match(els.genPicks.innerHTML, /Building around your picks/);
  assert.match(els.genPicks.innerHTML, /Belém Tower/);
  assert.doesNotMatch(els.genPicks.innerHTML, /<b>/);
  api._renderGenPicks([], ['Restaurants', 'Views']);
  assert.match(els.genPicks.innerHTML, /Built for what you like.*Restaurants/);
});

test('leaving mid-wait sends trip_abandoned with a time bucket, once; not after the trip is done', () => {
  let t = 0; const { api, tracked, listeners, fakeWindow } = waitScreen({ now: () => t });
  api._startGenTicker(); t = 22000; listeners.pagehide(); listeners.pagehide();
  assert.deepEqual(tracked, [['trip_abandoned', { detail: '10-30s' }]]);
  api._startGenTicker(); fakeWindow._generationCompleted = true; listeners.pagehide();
  assert.equal(tracked.length, 1);
  assert.deepEqual([5, 15, 45, 90, 200].map(api._abandonBucket), ['0-10s', '10-30s', '30-60s', '60-120s', '120s-plus']);
});

test('a missing field is recorded by name (form_blocked)', () => {
  const { api, tracked } = waitScreen();
  assert.equal(api._blockField('f-start', 'Pick your travel dates', 'dates'), false);
  assert.deepEqual(tracked, [['form_blocked', { detail: 'dates' }]]);
});

test('budget is optional: blank sends a mid-range instruction the backend accepts', () => {
  const { api } = waitScreen();
  assert.ok(api.NO_BUDGET_TEXT.length > 0 && api.NO_BUDGET_TEXT.length <= 100, 'backend planInputSchema: budget min 1, max 100');
  const submit = plan.slice(plan.indexOf('async function submitTrip'), plan.indexOf('async function proceedToGeneration'));
  assert.doesNotMatch(submit, /Enter your budget/);
  assert.match(submit, /budget: budget \|\| NO_BUDGET_TEXT/);
  for (const d of ["'dest'", "'dates'", "'interests'"]) assert.ok(submit.includes(d), `submitTrip blocks with detail ${d}`);
  assert.match(plan, /Budget \(total trip, optional\)/);
});

test('the route step is listed once, and the start event does not add a second line', () => {
  const start = plan.slice(plan.indexOf("case 'start':"), plan.indexOf("case 'skeleton':"));
  assert.doesNotMatch(start, /addLog/);
  assert.doesNotMatch(start, /setProgress/);
});

test('funnel.js accepts the two client side events and sends their detail', () => {
  const F = require('../assets/funnel.js');
  assert.ok(F.STEPS.includes('form_blocked') && F.STEPS.includes('trip_abandoned'));
  const sent = [];
  const m = new Map(); const store = { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) };
  const ok = F.track('trip_abandoned', { detail: '30-60s' }, { store, path: '/plan', backend: 'https://b.example', beacon: (u, b) => { sent.push([u, b]); return true; } });
  assert.equal(ok, true);
  assert.equal(sent.length, 1);
});

// NN/g (progress-indicators): waits over 10 s need a clearly marked way to stop.
test('a visible stop returns to the filled form, aborts the request and records it', () => {
  let t = 0; const { api, els, tracked, fakeWindow, listeners } = waitScreen({ now: () => t });
  let aborted = 0; fakeWindow._genController = { abort: () => { aborted++; } };
  api._startGenTicker();
  assert.equal(els.genStop.hidden, false, 'stop shows while generating');
  t = 14000; api._stopGeneration();
  assert.equal(aborted, 1);
  assert.equal(fakeWindow._genUserStopped, true, 'the catch block can tell a user stop from a network error');
  assert.equal(els.genScreen.style.display, 'none');
  assert.equal(els.planForm.style.display, '');
  assert.equal(els.genStop.hidden, true);
  assert.deepEqual(tracked, [['trip_abandoned', { detail: 'stopped-10-30s' }]]);
  listeners.pagehide(); assert.equal(tracked.length, 1, 'leaving afterwards does not count twice');
  api._stopGeneration(); assert.equal(aborted, 1, 'no-op once stopped');
});

test('the stop control is a 44 px target and the generator honours it', () => {
  assert.match(plan, /<button[^>]*id="genStop"[^>]*>Change trip details<\/button>/);
  assert.match(plan, /\.gen-stop\{[^}]*min-height:44px/);
  const gen = plan.slice(plan.indexOf('async function proceedToGeneration'), plan.indexOf('// ── SSE event handler'));
  assert.match(gen, /window\._genController = generationController/);
  assert.match(gen, /window\._genUserStopped = false/);
  assert.match(gen, /if \(window\._genUserStopped\) return;/);
});

// Review 6 Dec: a stop that lands while a chunk is in flight must not fall through
// to "Connection ended early" over the form the visitor just went back to.
test('after a stop, the stream loop leaves quietly before any interrupted screen', () => {
  const gen = plan.slice(plan.indexOf('async function proceedToGeneration'), plan.indexOf('// ── SSE event handler'));
  const loop = gen.slice(gen.indexOf('await reader.read()'));
  const guard = loop.indexOf('if (window._genUserStopped) return;');
  assert.ok(guard > 0, 'stop guard right after each read');
  assert.ok(guard < loop.indexOf('buffer += decoder.decode'), 'guard runs before the chunk is handled');
  assert.ok(guard < loop.indexOf("_showGenerationInterrupted('Connection ended early"), 'guard runs before the ended-early screen');
});

// Live preview 6 Dec: a 3-day trip read "2/10 days planned": [id^="gday-"] also
// matched each card's gday-stat-N, gday-tl-N and gday-tl-load-N children.
test('the day counter counts day cards, not every gday-* element', () => {
  const day = plan.slice(plan.indexOf("case 'day':"), plan.indexOf("days planned"));
  assert.doesNotMatch(day, /\[id\^="gday-"\]/);
  assert.match(day, /const totalDays = document\.querySelectorAll\('\.gen-day-card'\)\.length/);
});

// Preview probe 6 Dec: an empty Generate tap only toasted, because f-dest is a
// borderless .dest-text-input inside .dest-builder (the visible box), so the
// .form-input-only branch skipped both the red mark and the focus.
function fakeEl(tag, classes, extra = {}) {
  const cls = new Set(classes);
  return Object.assign({ tagName: tag, focused: 0, scrolled: 0,
    classList: { contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c), has: c => cls.has(c) },
    scrollIntoView() { this.scrolled++; }, focus() { this.focused++; }, closest: () => null }, extra);
}
test('a missing destination marks the visible box and focuses the input', () => {
  const { api, els, tracked } = waitScreen();
  const builder = fakeEl('DIV', ['dest-builder']);
  els['f-dest'] = fakeEl('INPUT', ['dest-text-input'], { closest: sel => (sel.includes('.dest-builder') ? builder : null) });
  assert.equal(api._blockField('f-dest', 'Where are you going?', 'dest'), false);
  assert.ok(builder.classList.has('field-blocked'), 'the bordered box turns red');
  assert.equal(els['f-dest'].focused, 1, 'the cursor lands in the field');
  assert.equal(els['f-dest'].scrolled, 1);
  assert.deepEqual(tracked, [['form_blocked', { detail: 'dest' }]]);
});
test('a missing interest marks the chip row; date inputs still get marked and focused', () => {
  const { api, els } = waitScreen();
  els['f-interests'] = fakeEl('DIV', ['interests']);
  api._blockField('f-interests', 'Pick at least one interest', 'interests');
  assert.ok(els['f-interests'].classList.has('field-blocked'));
  assert.equal(els['f-interests'].focused, 0, 'a chip row is not focusable');
  els['f-start'] = fakeEl('INPUT', ['form-input']);
  api._blockField('f-start', 'Pick your travel dates', 'dates');
  assert.ok(els['f-start'].classList.has('field-blocked'));
  assert.equal(els['f-start'].focused, 1);
  assert.match(plan, /\.dest-builder\.field-blocked:focus-within[,{]/, 'red must beat the purple :focus-within ring');
  assert.match(plan, /\.interests\.field-blocked/);
});
