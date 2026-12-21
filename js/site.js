/* CFA site behaviour: language choice, menus, menu bar on scroll, design note link. */
(function () {
  var LANGS = ['ja', 'en', 'zh-Hant', 'zh-Hans'];
  var root = document.documentElement;

  function setLang(l) {
    if (LANGS.indexOf(l) < 0) l = 'ja';
    root.setAttribute('data-lang', l);
    root.lang = l;
    try { localStorage.setItem('cfa-lang', l); } catch (e) {}
    document.querySelectorAll('[data-set-lang]').forEach(function (b) {
      b.setAttribute('aria-current', b.getAttribute('data-set-lang') === l ? 'true' : 'false');
    });
  }

  function closeMenus(except) {
    document.querySelectorAll('.nav-group.open, .lang-switch.open').forEach(function (m) {
      if (m !== except) m.classList.remove('open');
    });
  }

  document.addEventListener('click', function (e) {
    var t = e.target;
    var langBtn = t.closest('[data-set-lang]');
    if (langBtn) {
      setLang(langBtn.getAttribute('data-set-lang'));
      // put the language in the address, so a shared link opens in the same language
      try { var u = new URL(location.href); u.searchParams.set('lang', root.getAttribute('data-lang')); history.replaceState(history.state, '', u); } catch (e) {}
      closeMenus();
      var links = document.getElementById('navLinks');
      if (links) links.classList.remove('open');
      return;
    }
    var opener = t.closest('.nav-group-btn, .lang-btn');
    if (opener) {
      var box = opener.parentElement;
      closeMenus(box);
      box.classList.toggle('open');
      return;
    }
    if (t.closest('.nav-toggle')) {
      document.getElementById('navLinks').classList.toggle('open');
      return;
    }
    if (!t.closest('.nav-menu, .lang-menu')) closeMenus();

    var about = t.closest('.hero-about');
    if (about) {
      var d = document.querySelector('#design details');
      if (d) { e.preventDefault(); d.open = true; document.getElementById('design').scrollIntoView({ behavior: 'smooth' }); }
    }
  });

  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenus(); });

  // menu bar slims down and turns translucent once the page scrolls
  var nav = document.getElementById('siteNav');
  function onScroll() { if (nav) nav.classList.toggle('scrolled', window.scrollY > 12); }
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // opening the page at #design opens the note
  if (location.hash === '#design') {
    var d = document.querySelector('#design details');
    if (d) d.open = true;
  }

  setLang(root.getAttribute('data-lang'));
  // a visitor who chose a language before gets it in the address too, ready to share
  try { var u0 = new URL(location.href); if (!u0.searchParams.get('lang') && localStorage.getItem('cfa-lang')) { u0.searchParams.set('lang', root.getAttribute('data-lang')); history.replaceState(history.state, '', u0); } } catch (e) {}
})();
