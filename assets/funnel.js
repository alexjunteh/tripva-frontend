/* First-party sign-up funnel events.
   Every page sends the steps a visitor reaches to the backend (POST /api/track,
   stored in funnel_events), keyed by one anonymous browser id and the visitor's
   first-touch UTM (assets/utm.js), so the funnel can be read per traffic source:
     landed -> planner_opened -> trip_started -> (trip_finished, server)
       -> signup_prompt_shown -> signup_started -> signed_in -> trip_saved
   window.TripvaFunnel.track(step, { trip_id, detail }) sends one step;
   trackOnce sends it once per browser session. The beacon is fire-and-forget:
   nothing here may slow down or break a page. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TripvaFunnel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var ANON_KEY = 'tripva_anon_id';
  var ONCE_PREFIX = 'tripva_funnel_once:';
  var BACKEND = 'https://tripai-backend.vercel.app';
  var ANON_RE = /^[A-Za-z0-9-]{16,64}$/;
  var STEPS = ['landed', 'planner_opened', 'trip_started', 'signup_prompt_shown', 'signup_started', 'signed_in', 'trip_saved'];
  // Email sign-in needs custom SMTP: Supabase's built-in mailer only delivers
  // to team addresses (2 an hour). Turn this on once SMTP is set up.
  var EMAIL_SIGNIN = false;

  function local() {
    try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch (e) { return null; }
  }
  function sessionStore() {
    try { return typeof sessionStorage !== 'undefined' ? sessionStorage : null; } catch (e) { return null; }
  }

  function newId() {
    try { if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID(); } catch (e) {}
    var s = '';
    for (var i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
  }

  // The visitor's anonymous id (created on first use), or null without storage.
  function anonId(store) {
    if (store === undefined) store = local();
    if (!store) return null;
    try {
      var v = store.getItem(ANON_KEY);
      if (v && ANON_RE.test(v)) return v;
      v = newId();
      store.setItem(ANON_KEY, v);
      return v;
    } catch (e) { return null; }
  }

  function firstTouch() {
    try { return typeof TripvaUtm !== 'undefined' && TripvaUtm.get ? TripvaUtm.get() : null; } catch (e) { return null; }
  }

  function eventBody(step, extra, opts) {
    extra = extra || {};
    opts = opts || {};
    var store = opts.store === undefined ? local() : opts.store;
    var path = opts.path != null ? opts.path : (typeof location !== 'undefined' ? location.pathname : null);
    return {
      step: step,
      anon_id: anonId(store),
      path: path ? String(path).slice(0, 200) : null,
      trip_id: extra.trip_id ? String(extra.trip_id).slice(0, 120) : null,
      detail: extra.detail ? String(extra.detail).slice(0, 40) : null,
      utm: (opts.utm || firstTouch)()
    };
  }

  // Send one step. Returns true when the browser accepted the send.
  function track(step, extra, opts) {
    opts = opts || {};
    try {
      if (STEPS.indexOf(step) === -1) return false;
      var body = eventBody(step, extra, opts);
      if (!body.anon_id) return false;
      var url = (opts.backend || BACKEND) + '/api/track';
      var json = JSON.stringify(body);
      var beacon = opts.beacon || (typeof navigator !== 'undefined' && navigator.sendBeacon ? navigator.sendBeacon.bind(navigator) : null);
      // text/plain keeps the beacon a "simple" request: no CORS preflight.
      try { if (beacon && beacon(url, new Blob([json], { type: 'text/plain' }))) return true; } catch (e) {}
      var doFetch = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
      if (!doFetch) return false;
      var p = doFetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: json, keepalive: true });
      if (p && p.catch) p.catch(function () {});
      return true;
    } catch (e) { return false; }
  }

  // Send a step once per browser session (landed, planner_opened, the ask).
  function trackOnce(step, extra, opts) {
    opts = opts || {};
    var ss = opts.session === undefined ? sessionStore() : opts.session;
    var key = ONCE_PREFIX + step + (opts.onceKey ? ':' + opts.onceKey : '');
    try { if (ss && ss.getItem(key)) return false; } catch (e) {}
    var ok = track(step, extra, opts);
    if (ok) { try { if (ss) ss.setItem(key, '1'); } catch (e) {} }
    return ok;
  }

  // The "Save this trip" ask: after a freshly generated trip, signed out, not
  // dismissed. Never before the trip, never twice.
  function shouldAskSave(s) {
    return !!(s && s.isNewTrip && !s.signedIn && !s.dismissed);
  }

  var api = {
    ANON_KEY: ANON_KEY, STEPS: STEPS, EMAIL_SIGNIN: EMAIL_SIGNIN,
    anonId: anonId, eventBody: eventBody, track: track, trackOnce: trackOnce, shouldAskSave: shouldAskSave
  };

  // Browser: count the landing, and the planner when this is the planner.
  if (typeof window !== 'undefined' && typeof location !== 'undefined') {
    try {
      trackOnce('landed');
      if (/^\/plan(\.html)?$/.test(location.pathname)) trackOnce('planner_opened');
    } catch (e) {}
  }
  return api;
});
