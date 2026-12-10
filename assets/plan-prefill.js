/* Planner prefill from a link (blog bridge, bet B6). Blog and itinerary links send
   ?destination=...&days=N; this turns days=N (1-30, the backend's trip cap) into
   START = today + 14 days and END = START + N - 1, only when the visitor has no dates
   yet, so a link never overwrites dates they already have (from ?start=/?end= or the
   browser restoring the form). The fields stay ordinary date inputs, so it stays editable.
   Dates are local calendar days (YYYY-MM-DD), never UTC, so a visitor late at night
   does not get a start date one day off. Never throws. */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TripvaPrefill = api;
})(typeof self !== 'undefined' ? self : this, function () {
  var LEAD_DAYS = 14;
  var MAX_DAYS = 30;
  var ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

  /** days=N from a link -> integer 1..30, or null for anything else ("", "0", "31", "5.5", "5x"). */
  function tripDays(v) {
    var s = String(v == null ? '' : v).trim();
    if (!/^\d{1,2}$/.test(s)) return null;
    var n = Number(s);
    return n >= 1 && n <= MAX_DAYS ? n : null;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /** Local calendar date as YYYY-MM-DD. */
  function localISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  /** YYYY-MM-DD -> local Date at noon (noon keeps DST shifts from moving the day), or null. */
  function parseISO(s) {
    if (!ISO_RE.test(String(s || ''))) return null;
    var p = s.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2], 12);
    return d.getMonth() === p[1] - 1 && d.getDate() === p[2] ? d : null;
  }
  function addDays(d, n) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12); }

  /** Start and end for an N-day trip starting `lead` days after `today`. */
  function datesForDays(days, today, lead) {
    var n = tripDays(days);
    if (!n) return null;
    var base = today instanceof Date && !isNaN(today) ? today : new Date();
    var start = addDays(base, lead == null ? LEAD_DAYS : lead);
    return { start: localISO(start), end: localISO(addDays(start, n - 1)) };
  }

  /** Fill the date inputs from ?days= when they are empty. Returns what it did:
   *  'both' (start and end filled), 'end' (start was there, end follows it), or null. */
  function prefillDates(search, startEl, endEl, today) {
    try {
      if (!startEl || !endEl) return null;
      var p = new URLSearchParams(search || '');
      var n = tripDays(p.get('days'));
      if (!n) return null;
      var start = String(startEl.value || ''), end = String(endEl.value || '');
      if (!start && !end) {
        var d = datesForDays(n, today);
        startEl.value = d.start;
        endEl.value = d.end;
        return 'both';
      }
      var s = parseISO(start);
      if (s && !end) { endEl.value = localISO(addDays(s, n - 1)); return 'end'; }
      return null;
    } catch (e) { return null; }
  }

  return { tripDays: tripDays, datesForDays: datesForDays, prefillDates: prefillDates, localISO: localISO, LEAD_DAYS: LEAD_DAYS, MAX_DAYS: MAX_DAYS };
});
