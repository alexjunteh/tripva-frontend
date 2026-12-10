/* Blog -> planner bridge: show the phone sticky bar only when no other "Plan this trip"
   link is on screen (the first-screen button, the post's closing call to action, the
   itinerary plan box), so the visitor never sees two at once. Never throws. */
(function () {
  try {
    var bar = document.querySelector('.bb-bar');
    if (!bar) return;
    var targets = [].slice.call(document.querySelectorAll('.bb-hero, .cta-block, .planbox'));
    if (!('IntersectionObserver' in window) || !targets.length) { bar.classList.remove('bb-hide'); return; }
    var shown = targets.map(function () { return false; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { shown[targets.indexOf(e.target)] = e.isIntersecting; });
      bar.classList.toggle('bb-hide', shown.some(Boolean));
    });
    targets.forEach(function (t) { io.observe(t); });
  } catch (e) {}
})();
