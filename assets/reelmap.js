/* Viral-reel map (/maps/<slug>, bet B10): the logic the page runs, kept pure so
   tests/reelmap.test.mjs can prove it.
   - The visitor's list (places ticked "Been there", places added to the trip)
     lives in localStorage under tripva_reelmap:<slug>: it works signed-out, and
     "Save to my account" only copies it to the backend.
   - planUrl() turns the added places into a planner link that reuses the blog
     bridge's prefill: ?destination=<cities joined with " + ">&days=N&from=reelmap-<slug>.
     The planner reads from= as the planner_opened detail, so opens from the map
     are counted without any UTM.
   Never throws. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TripvaReelMap = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var KEY_PREFIX = 'tripva_reelmap:';
  var ID_RE = /^[a-z0-9-]{2,60}$/;
  var SLUG_RE = /^[a-z0-9-]{2,40}$/;
  var MAX_CITIES = 5;
  var MIN_DAYS = 3;
  var MAX_DAYS = 14;

  function norm(s) {
    s = String(s == null ? '' : s);
    try { s = s.normalize('NFKD').replace(/[̀-ͯ]/g, ''); } catch (e) {}
    return s.toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function uniqIds(v) {
    var out = [];
    if (!Array.isArray(v)) return out;
    for (var i = 0; i < v.length; i++) {
      if (typeof v[i] === 'string' && ID_RE.test(v[i]) && out.indexOf(v[i]) === -1) out.push(v[i]);
    }
    return out;
  }

  /** The stored list for a map: { been: [ids], plan: [ids] } (empty when none or unreadable). */
  function loadList(slug, store) {
    var empty = { been: [], plan: [] };
    try {
      if (!store || !SLUG_RE.test(slug || '')) return empty;
      var o = JSON.parse(store.getItem(KEY_PREFIX + slug) || 'null');
      if (!o || typeof o !== 'object') return empty;
      return { been: uniqIds(o.been), plan: uniqIds(o.plan) };
    } catch (e) { return empty; }
  }

  function saveList(slug, list, store) {
    try {
      if (!store || !SLUG_RE.test(slug || '')) return false;
      store.setItem(KEY_PREFIX + slug, JSON.stringify({ been: uniqIds(list.been), plan: uniqIds(list.plan) }));
      return true;
    } catch (e) { return false; }
  }

  /** Add or remove one id; returns a new list object (the input is not changed). */
  function toggle(list, field, id) {
    var next = { been: uniqIds(list && list.been), plan: uniqIds(list && list.plan) };
    if (!ID_RE.test(id || '') || (field !== 'been' && field !== 'plan')) return next;
    var i = next[field].indexOf(id);
    if (i === -1) next[field].push(id); else next[field].splice(i, 1);
    return next;
  }

  /** Union of two lists (this device + the account), de-duplicated, bad ids dropped. */
  function mergeLists(a, b) {
    a = a || {}; b = b || {};
    return { been: uniqIds([].concat(a.been || [], b.been || [])), plan: uniqIds([].concat(a.plan || [], b.plan || [])) };
  }

  /** Does a place match the search box? Name, city, type, region label, creator and the quote. */
  function matches(place, q, regionLabel) {
    var n = norm(q);
    if (!n) return true;
    var hay = norm([place.name, place.city, place.typeLabel, regionLabel || '', place.reel && place.reel.username, place.quote].join(' '));
    return n.split(' ').every(function (w) { return hay.indexOf(w) !== -1; });
  }

  /** Places to show for the current tab, search and "only not visited" switch. */
  function filterPlaces(places, opts) {
    opts = opts || {};
    var been = opts.been || [];
    var labels = opts.regionLabels || {};
    return (places || []).filter(function (p) {
      if (opts.region && opts.region !== 'all' && p.region !== opts.region) return false;
      if (opts.unvisitedOnly && been.indexOf(p.id) !== -1) return false;
      return matches(p, opts.q, labels[p.region]);
    });
  }

  /** Progress "X/N": ticks that still match a place on the map. */
  function progress(been, places) {
    var ids = (places || []).map(function (p) { return p.id; });
    var done = uniqIds(been).filter(function (id) { return ids.indexOf(id) !== -1; }).length;
    return { done: done, total: ids.length, pct: ids.length ? Math.round((done / ids.length) * 100) : 0 };
  }

  /** The cities of the added places, in the order they were added, at most 5. */
  function tripCities(planIds, places) {
    var byId = {};
    (places || []).forEach(function (p) { byId[p.id] = p; });
    var out = [];
    uniqIds(planIds).forEach(function (id) {
      var c = byId[id] && byId[id].city;
      if (c && out.indexOf(c) === -1 && out.length < MAX_CITIES) out.push(c);
    });
    return out;
  }

  /** A trip length that fits the picks: 2 days per city plus 1 per 4 places, 3 to 14. */
  function suggestDays(nPlaces, nCities) {
    var d = 2 * (nCities || 0) + Math.floor((nPlaces || 0) / 4);
    return Math.max(MIN_DAYS, Math.min(MAX_DAYS, d));
  }

  /** "from" tag for planner opens: reelmap-<slug>, cleaned the way the funnel cleans detail. */
  function fromTag(slug) {
    return ('reelmap-' + String(slug || '')).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40);
  }

  /** Planner link for the added places, or null when nothing is added. */
  function planUrl(planIds, places, slug) {
    var cities = tripCities(planIds, places);
    if (!cities.length) return null;
    var n = uniqIds(planIds).filter(function (id) { return (places || []).some(function (p) { return p.id === id; }); }).length;
    return '/plan?destination=' + encodeURIComponent(cities.join(' + ')) +
      '&days=' + suggestDays(n, cities.length) +
      '&from=' + fromTag(slug);
  }

  /** Ask to save once per session, after the visitor has used the map (3 ticks or adds),
   *  never on arrival, never while signed in, never twice. */
  function shouldAskSave(state) {
    state = state || {};
    if (state.signedIn || state.askedThisSession || state.dismissed) return false;
    return (state.actions || 0) >= 3;
  }

  // Account copy of the list. Contract with GET/POST /api/user/maps/<slug>:
  // a GET that is not 200 (503 {retry:true} = the store could not be read)
  // means "unknown", not "empty". So nothing is POSTed until a GET has come
  // back 200 and been merged in; otherwise the device list would be saved
  // over an account list we failed to read.
  //   read()  -> Promise<{ status, body }>   the GET
  //   write() -> Promise<{ status }>         the POST of the merged list
  //   merge(body)                            fold the account list into the device list
  // Returns { read(), save() }; both reject with err.status on a non-200.
  function accountSync(io) {
    var done = null;
    function read() {
      if (done) return done;
      done = Promise.resolve().then(io.read).then(function (r) {
        if (!r || r.status !== 200) { var e = new Error('read ' + (r && r.status)); e.status = r && r.status; throw e; }
        io.merge(r.body);
        return true;
      });
      done.catch(function () { done = null; });
      return done;
    }
    function save() {
      return read().then(io.write).then(function (r) {
        if (!r || r.status !== 200) { var e = new Error('save ' + (r && r.status)); e.status = r && r.status; throw e; }
        return true;
      });
    }
    return { read: read, save: save };
  }

  function compactNumber(n) {
    n = Number(n) || 0;
    if (n >= 1e6) return (Math.round(n / 1e5) / 10).toString().replace(/\.0$/, '') + 'M';
    if (n >= 1e3) return Math.round(n / 1e3) + 'K';
    return String(n);
  }

  return {
    KEY_PREFIX: KEY_PREFIX, loadList: loadList, saveList: saveList, toggle: toggle, mergeLists: mergeLists, matches: matches,
    filterPlaces: filterPlaces, progress: progress, tripCities: tripCities, suggestDays: suggestDays,
    fromTag: fromTag, planUrl: planUrl, shouldAskSave: shouldAskSave, compactNumber: compactNumber, norm: norm,
    accountSync: accountSync
  };
});
