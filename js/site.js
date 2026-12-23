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
      // reload at the new address: some in-app browsers (LINE and others) share the address the page was opened with,
      // so only a real address change makes a shared link open in the chosen language
      try {
        var u = new URL(location.href); u.searchParams.set('lang', root.getAttribute('data-lang'));
        if (u.href !== location.href) { try { sessionStorage.setItem('cfa-y', String(window.scrollY)); } catch (e) {} location.replace(u.href); return; }
      } catch (e) {}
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
  try { var y = sessionStorage.getItem('cfa-y'); if (y !== null) { sessionStorage.removeItem('cfa-y'); window.addEventListener('load', function () { window.scrollTo(0, +y); }); } } catch (e) {}
  // a visitor who chose a language before gets it in the address too, ready to share
  try { var u0 = new URL(location.href); if (!u0.searchParams.get('lang') && localStorage.getItem('cfa-lang')) { u0.searchParams.set('lang', root.getAttribute('data-lang')); history.replaceState(history.state, '', u0); } } catch (e) {}
  // once the nominees are announced (12/26 0:00), the 2026 menu gains a link to them on every page
  try {
    var sub = document.querySelector('#menu2026 a[href$="2026/submissions.html"]');
    if (sub && !document.querySelector('#menu2026 a[href$="2026/nominees.html"]')) {
      var api = /github\.io$/.test(location.hostname) ? 'https://cultural-film-awards.pages.dev/api/shortlist' : '/api/shortlist';
      fetch(api, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
        if (!d || !d.cats) return;
        var a = document.createElement('a');
        a.href = sub.getAttribute('href').replace('submissions.html', 'nominees.html');
        a.innerHTML = '<span data-l="ja">ノミネート作品</span><span data-l="en">Official Nominees</span><span data-l="zh-Hant">入圍作品</span><span data-l="zh-Hans">入围作品</span>';
        sub.parentNode.insertBefore(a, sub);
      }).catch(function () {});
    }
  } catch (e) {}
})();
