/* Archive saucer: it hovers in the sky; tapped, it shines a beam down and the 2025 archive comes down in the light. */
(function () {
  var w = document.querySelector('.ufo-wrap'); if (!w || !document.documentElement.animate) return;
  var btn = w.querySelector('.ufo-btn'), hint = w.querySelector('.ufo-hint'), beam = w.querySelector('.ufo-beam'),
      inner = w.querySelector('.beam-in'), items = [].slice.call(w.querySelectorAll('.beam-in .it')), bob = w.querySelector('.ufo-bob');
  var anims = [], timers = [], busy = false;
  function A(el, kf, o) { var a = el.animate(kf, Object.assign({ fill: 'both' }, o)); anims.push(a); return a; }
  function later(ms, f) { timers.push(setTimeout(f, ms)); }
  function stop() { anims.forEach(function (a) { a.cancel(); }); anims = []; timers.forEach(clearTimeout); timers = []; }
  function H() { return inner.offsetHeight; }
  function open() {
    stop(); var h = H(); beam.style.setProperty('--bh', h + 'px');
    w.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    // a small shudder as the light switches on
    A(bob, [{ transform: 'translateY(0)' }, { transform: 'translateY(-6px) rotate(-2deg)' }, { transform: 'translateY(2px) rotate(1.5deg)' }, { transform: 'translateY(0)' }], { duration: 420, fill: 'none', composite: 'add' });
    items.forEach(function (it) { it.style.opacity = 0; });
    later(300, function () {
      // keep the growing beam in view: the page follows it down as it lengthens
      var t0 = performance.now();
      (function follow() {
        var need = w.getBoundingClientRect().bottom + 16 - window.innerHeight;
        if (need > 0) { var h0 = document.documentElement, sb = h0.style.scrollBehavior; h0.style.scrollBehavior = 'auto'; window.scrollBy(0, Math.min(need, 14)); h0.style.scrollBehavior = sb; }
        if (performance.now() - t0 < 1400 && w.classList.contains('open')) requestAnimationFrame(follow);
      })();
      A(beam, [{ height: '0px' }, { height: h + 'px' }], { duration: 650, easing: 'cubic-bezier(.3,.8,.3,1)' });
      later(650, function () { beam.style.height = h + 'px'; });
      // each line comes down the beam and settles into place
      items.forEach(function (it, i) {
        A(it, [{ opacity: 0, transform: 'translateY(' + (-40 - i * 18) + 'px) scale(.4)', filter: 'blur(3px)' },
               { opacity: 1, transform: 'translateY(4px) scale(1.04)', filter: 'blur(0)', offset: .75 },
               { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 700, delay: 350 + i * 200, easing: 'cubic-bezier(.3,.7,.3,1)' });
      });
      later(350 + items.length * 200 + 700, function () { items.forEach(function (it) { it.style.opacity = 1; }); stop(); beam.style.height = h + 'px'; });
    });
  }
  function close() {
    stop(); var h = beam.offsetHeight; btn.setAttribute('aria-expanded', 'false');
    // the lines are drawn back up into the saucer, then the light goes out
    items.slice().reverse().forEach(function (it, i) {
      A(it, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(' + (-50 - (items.length - i) * 16) + 'px) scale(.35)', filter: 'blur(3px)' }], { duration: 450, delay: i * 90, easing: 'cubic-bezier(.6,0,.8,.4)' });
    });
    later(items.length * 90 + 250, function () { A(beam, [{ height: h + 'px' }, { height: '0px' }], { duration: 450, easing: 'cubic-bezier(.6,0,.6,1)' }); });
    later(items.length * 90 + 720, function () { stop(); beam.style.height = '0px'; items.forEach(function (it) { it.style.opacity = 0; }); w.classList.remove('open'); });
  }
  function toggle() { if (busy) return; busy = true; setTimeout(function () { busy = false; }, 1000); if (w.classList.contains('open')) close(); else open(); }
  btn.addEventListener('click', toggle); hint.addEventListener('click', toggle);
})();
