// QA p2 (6 Dec 2026, live 390 px): tapping Generate with no destination showed
// "Where are you going?" in a toast fixed at bottom:30px, painted on top of the
// fixed Generate button for its whole ~3 s. A toast must lift above any visible
// fixed bottom action button (Material snackbar rule: lift above FABs / bottom
// bars), and fall back to its normal spot when no such button is on screen.
// Written from the done-when before the code.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const plan = readFileSync(new URL('../plan.html', import.meta.url), 'utf8');

function toastBlock({ innerHeight = 844, buttons = [] } = {}) {
  const s = plan.indexOf('// ── Toast');
  const e = plan.indexOf('// ── end toast');
  assert.ok(s > 0 && e > s, 'toast block present');
  const toast = { innerHTML: '', style: {}, classList: { set: new Set(), add(c) { this.set.add(c); }, remove(c) { this.set.delete(c); } } };
  const doc = {
    getElementById: id => (id === 'toast' ? toast : null),
    querySelectorAll: () => buttons.map(r => ({ getBoundingClientRect: () => r })),
  };
  const timers = [];
  const fn = new Function('window', 'document', 'setTimeout', plan.slice(s, e) + '; return { showToast, _toastBottom };');
  const api = fn({ innerHeight }, doc, (cb, ms) => { timers.push([cb, ms]); return timers.length; });
  return { api, toast, timers };
}

test('390 px form: toast sits fully above the sticky Generate button', () => {
  // Real geometry from the live 390x844 page: button top 762, height 52.
  const btn = { top: 762, bottom: 814, height: 52, width: 350 };
  const { api, toast } = toastBlock({ innerHeight: 844, buttons: [btn] });
  api.showToast('&#9888; Where are you going?');
  const bottom = parseFloat(toast.style.bottom);
  assert.ok(844 - bottom <= btn.top - 8, `toast bottom edge ${844 - bottom}px must clear the button top ${btn.top}px by 8px`);
  assert.ok(toast.classList.set.has('show'));
});

test('no visible bottom button (wait screen, hidden form): toast keeps its normal 30 px spot', () => {
  const { api, toast } = toastBlock({ buttons: [{ top: 0, bottom: 0, height: 0, width: 0 }] });
  api.showToast('x');
  assert.equal(toast.style.bottom, '30px');
});

test('a button scrolled off screen or not fixed near the bottom does not move the toast', () => {
  // A button in the upper half (e.g. inline submit mid-page) must not push the toast to mid-screen.
  const { api, toast } = toastBlock({ innerHeight: 844, buttons: [{ top: 300, bottom: 352, height: 52, width: 350 }, { top: 900, bottom: 952, height: 52, width: 350 }] });
  api.showToast('x');
  assert.equal(toast.style.bottom, '30px');
});

test('two bottom buttons: clears the higher one', () => {
  const { api } = toastBlock();
  assert.equal(api._toastBottom(844, [{ top: 762, bottom: 814, height: 52, width: 350 }, { top: 700, bottom: 752, height: 52, width: 350 }]), 844 - 700 + 12);
});

test('empty or broken input never throws and falls back to 30', () => {
  const { api } = toastBlock();
  assert.equal(api._toastBottom(844, []), 30);
  assert.equal(api._toastBottom(undefined, [{ top: 762, height: 52, width: 350 }]), 30);
  assert.equal(api._toastBottom(844, [null, { top: NaN, height: 52, width: 350 }]), 30);
});

test('the toast still hides after its duration', () => {
  const { api, toast, timers } = toastBlock();
  api.showToast('x', 1200);
  assert.equal(timers.at(-1)[1], 1200);
  timers.at(-1)[0]();
  assert.ok(!toast.classList.set.has('show'));
});

// Review round (Codex refute, 6 Dec): the spots screen has its own fixed
// "Plan my trip" button; its toasts ("Already added", "10 custom spots max")
// must lift above it too. Every selector part must match real markup.
test('selector covers every fixed bottom action button in the page markup', () => {
  const sel = plan.match(/const TOAST_BTN_SEL = '([^']+)'/);
  assert.ok(sel, 'TOAST_BTN_SEL present');
  assert.match(sel[1], /\.spot-footer \.spot-go-btn/, 'spots-screen Plan my trip button covered');
  assert.match(sel[1], /\.sticky-btn-wrap \.form-submit-btn/, 'sticky Generate covered');
  for (const cls of sel[1].match(/\.[a-z][\w-]*/g)) {
    if (cls === '.show') continue;
    assert.ok(plan.includes('class="' + cls.slice(1)) || new RegExp('class="[^"]*\\b' + cls.slice(1) + '\\b').test(plan), `${cls} exists in markup`);
  }
});

test('phone turned sideways (844x390): Generate at the bottom is still cleared', () => {
  const { api } = toastBlock();
  const b = api._toastBottom(390, [{ top: 308, bottom: 360, height: 52, width: 760 }]);
  assert.ok(390 - b <= 308 - 8, `toast bottom edge ${390 - b} clears button top 308`);
});
