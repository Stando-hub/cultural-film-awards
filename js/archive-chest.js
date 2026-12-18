/* Archive chest: the lid opens, a rolled scroll rises out, sheds its ribbon, unrolls, and the names are written in. */
(function () {
  var w = document.querySelector('.chest-wrap'); if (!w) return;
  var btn = w.querySelector('.chest-btn'), hint = w.querySelector('.chest-hint'), stage = w.querySelector('.chest-stage');
  var sc = w.querySelector('.scroll2'), sheet = sc.querySelector('.sheet'), roll = sc.querySelector('.roll-b'),
      rib = sc.querySelector('.ribbon'), links = [].slice.call(sc.querySelectorAll('.sheet a, .sheet i'));
  // the chest only moves when someone taps it, so the animation plays even with Reduce Motion on
  var reduce = !(document.documentElement.animate);
  var anims = [], timers = [], busy = false;
  var H = 154, sheetIn = sc.querySelector('.sheet-in');
  // the paper is exactly as long as its writing; its bottom roll comes to rest just above the open chest
  function fit() {
    H = Math.round(sheetIn.offsetHeight + 30);
    sheet.style.height = (H + 8) + 'px'; sc.style.height = (H + 26) + 'px'; sc.style.top = (60 - H - 6) + 'px';
  }
  function A(el, kf, o) { var a = el.animate(kf, Object.assign({ fill: 'both' }, o)); anims.push(a); return a; }
  function later(ms, f) { timers.push(setTimeout(f, ms)); }
  function stop() { anims.forEach(function (a) { a.cancel(); }); anims = []; timers.forEach(clearTimeout); timers = []; sc.classList.remove('idle'); }

  // the band grows upward to make room for the scroll; the page scrolls by the same amount so the chest stays put
  function room(on) {
    var t0 = stage.getBoundingClientRect().top; w.classList.toggle('room', on);
    var d = stage.getBoundingClientRect().top - t0; if (!d) return;
    var h = document.documentElement, sb = h.style.scrollBehavior; h.style.scrollBehavior = 'auto';
    try { window.scrollBy(0, d); } catch (e) {} h.style.scrollBehavior = sb;
  }
  function open() {
    stop(); fit(); sc.style.transform = 'translateY(220px) scale(.78)'; sc.style.opacity = 0; w.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); sc.style.visibility = 'visible';
    if (reduce) { sc.style.transform = 'none'; sc.style.opacity = 1; roll.style.transform = 'translateY(' + H + 'px) scaleY(.72)'; sheet.style.clipPath = 'inset(0)'; rib.style.opacity = 0; links.forEach(function (l) { l.style.clipPath = 'inset(0)'; l.style.opacity = 1; }); return; }
    // a little shiver before the lid gives way
    A(stage, [{ transform: 'rotate(0)' }, { transform: 'rotate(-1.6deg)' }, { transform: 'rotate(1.4deg)' }, { transform: 'rotate(-.8deg)' }, { transform: 'rotate(0)' }], { duration: 380, fill: 'none' });
    sheet.style.clipPath = 'inset(0 0 100% 0)'; links.forEach(function (l) { l.style.clipPath = 'inset(0 100% 0 0)'; l.style.opacity = 0; });
    roll.style.transform = 'none'; rib.style.opacity = 1;
    // 1 · the roll rises out of the chest, turning as it comes
    later(640, function () {
      A(sc, [{ transform: 'translateY(220px) scale(.78) rotate(-7deg)', opacity: 0 },
             { transform: 'translateY(150px) scale(.84) rotate(-5deg)', opacity: 1, offset: .18 },
             { transform: 'translateY(-16px) scale(1.04) rotate(3deg)', offset: .78 },
             { transform: 'translateY(4px) scale(.99) rotate(-1deg)', offset: .9 },
             { transform: 'none', opacity: 1 }], { duration: 1150, easing: 'cubic-bezier(.25,.8,.35,1)' });
      A(roll, [{ backgroundPosition: '0 0' }, { backgroundPosition: '0 -60px' }], { duration: 1150, fill: 'none' });
    });
    // 2 · the ribbon slips off and falls away
    later(1780, function () {
      A(rib, [{ transform: 'none', opacity: 1 }, { transform: 'translate(10px, -6px) rotate(12deg)', opacity: 1, offset: .25 },
              { transform: 'translate(34px, 70px) rotate(70deg)', opacity: 0 }], { duration: 650, easing: 'cubic-bezier(.4,0,.8,.6)' });
    });
    // 3 · it unrolls downward; the roll gets thinner as the paper leaves it
    later(2050, function () {
      var o = { duration: 1350, easing: 'cubic-bezier(.3,.75,.25,1)' };
      A(roll, [{ transform: 'translateY(0) scaleY(1)', backgroundPosition: '0 0' }, { transform: 'translateY(' + (H + 10) + 'px) scaleY(.68)', offset: .82, backgroundPosition: '0 150px' },
               { transform: 'translateY(' + H + 'px) scaleY(.72)', backgroundPosition: '0 160px' }], o);
      A(sheet, [{ clipPath: 'inset(0 0 100% 0)' }, { clipPath: 'inset(0 0 -4% 0)', offset: .82 }, { clipPath: 'inset(0 0 0 0)' }], o);
    });
    // 4 · the names are written in, one after another
    later(3050, function () {
      links.forEach(function (l, i) {
        var orn = l.tagName === 'I';
        A(l, orn ? [{ clipPath: 'inset(0)', opacity: 0, transform: 'scale(.2) rotate(-90deg)' }, { clipPath: 'inset(0)', opacity: 1, transform: 'scale(1.3) rotate(10deg)', offset: .7 }, { clipPath: 'inset(0)', opacity: 1, transform: 'none' }]
                 : [{ clipPath: 'inset(0 100% 0 0)', opacity: 1, filter: 'blur(1.5px)' }, { clipPath: 'inset(0 0 0 0)', opacity: 1, filter: 'blur(0)' }],
          { duration: orn ? 420 : 720, delay: i * 230, easing: 'cubic-bezier(.4,0,.2,1)' });
      });
      later(links.length * 230 + 700, function () { sc.classList.add('idle'); });
    });
  }

  function close() {
    stop(); sc.style.transform = 'none'; sc.style.opacity = 1; btn.setAttribute('aria-expanded', 'false');
    if (reduce) { w.classList.remove('open'); sc.style.visibility = 'hidden'; return; }
    links.forEach(function (l) { A(l, [{ opacity: 1, clipPath: 'inset(0)' }, { opacity: 0, clipPath: 'inset(0)' }], { duration: 200 }); });
    var o = { duration: 650, delay: 150, easing: 'cubic-bezier(.5,0,.6,1)' };
    A(roll, [{ transform: 'translateY(' + H + 'px) scaleY(.72)', backgroundPosition: '0 160px' }, { transform: 'none', backgroundPosition: '0 0' }], o);
    A(sheet, [{ clipPath: 'inset(0)' }, { clipPath: 'inset(0 0 100% 0)' }], o);
    A(rib, [{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 700 });
    A(sc, [{ transform: 'none', opacity: 1 }, { transform: 'translateY(-10px) rotate(2deg)', offset: .2 }, { transform: 'translateY(220px) scale(.8) rotate(-6deg)', opacity: 1 }],
      { duration: 700, delay: 800, easing: 'cubic-bezier(.5,0,.8,.5)' });
    later(1420, function () { w.classList.remove('open'); });
    later(1650, function () { stop(); sc.style.visibility = 'hidden'; });
  }

  function toggle() { if (busy) return; busy = true; setTimeout(function () { busy = false; }, 900); if (w.classList.contains('open')) close(); else open(); }
  btn.addEventListener('click', toggle); hint.addEventListener('click', toggle);
})();
