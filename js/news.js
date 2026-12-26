/* Announcements. Homepage (#news): a pinned one in full while its time lasts, then the latest three as single lines.
   news.html (#newsPage): all of them by year; the newest year is open, earlier years are folded away. */
(function () {
  var sp = function (a) { return ['ja', 'en', 'zh-Hant', 'zh-Hans'].map(function (l, i) { return '<span data-l="' + l + '">' + a[i] + '</span>'; }).join(''); };
  var CAT = { info: sp(['お知らせ', 'Notice', '公告', '公告']), result: sp(['結果', 'Results', '結果', '结果']), fix: sp(['訂正', 'Correction', '更正', '更正']) };
  var HEAD = sp(['お知らせ', 'News', '最新消息', '最新消息']), ALL = sp(['お知らせ一覧', 'All news', '所有消息', '所有消息']) + ' →';
  var now = Date.now();
  var list = (window.CFA_NEWS || []).filter(function (n) { return !n.from || Date.parse(n.from) <= now; })
    .map(function (n, i) { return [n, i]; }).sort(function (a, b) { return a[0].date < b[0].date ? 1 : a[0].date > b[0].date ? -1 : a[1] - b[1]; }).map(function (x) { return x[0]; });
  var dot = function (d) { return d.replace(/-/g, '.'); };
  var cells = function (n) { return '<time datetime="' + n.date + '">' + dot(n.date) + '</time><span class="nw-cat ' + n.cat + '">' + CAT[n.cat] + '</span><span class="nw-tt">' + n.title + '</span>'; };

  var home = document.getElementById('news');
  if (home) {
    var pinned = list.filter(function (n) { return n.body && n.pinUntil && now < Date.parse(n.pinUntil); })[0];
    var rest = list.filter(function (n) { return n !== pinned; }).slice(0, 3);
    // the first links sent out for the 2026 correction pointed to the homepage's #news: keep them opening it
    if (location.hash === '#news' && !(pinned && pinned.id === 'correction-2026') && !document.referrer.startsWith(location.origin)) { location.replace('news.html' + location.search + '#correction-2026'); return; }
    var h = pinned ? '<section class="cfa-news" aria-labelledby="newsH"><p class="cn-date">' + dot(pinned.date) + '</p><h2 class="cn-h" id="newsH">' + pinned.title + '</h2>' + pinned.body + '</section>' : '';
    if (rest.length) h += '<section class="nw-home"><div class="nw-bar"><h2>' + HEAD + '</h2><a class="nw-all" href="news.html">' + ALL + '</a></div>' +
      rest.map(function (n) { return '<a class="nw-row" href="' + (n.link || 'news.html#' + n.id) + '">' + cells(n) + '</a>'; }).join('') + '</section>';
    else if (pinned) h += '<p class="nw-more"><a class="nw-all" href="news.html">' + ALL + '</a></p>';
    home.innerHTML = h;
  }

  var page = document.getElementById('newsPage');
  if (page) {
    var years = []; list.forEach(function (n) { var y = n.date.slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });
    page.innerHTML = years.map(function (y, i) {
      var of = list.filter(function (n) { return n.date.slice(0, 4) === y; });
      return '<details class="nw-year"' + (i ? '' : ' open') + '><summary>' + y + '<small>' + of.length + '</small></summary>' + of.map(function (n) {
        return n.link ? '<a class="nw-row nw-item" id="' + n.id + '" href="' + n.link + '">' + cells(n) + '</a>'
          : '<details class="nw-item" id="' + n.id + '"><summary class="nw-row">' + cells(n) + '</summary><div class="cfa-news">' + n.body + '</div></details>';
      }).join('') + '</details>';
    }).join('');
    var show = function () {   // open the one the link points to, and its year
      var el = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1))); if (!el || !page.contains(el)) return;
      el.closest('.nw-year').open = true; if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView();
    };
    show(); addEventListener('hashchange', show); addEventListener('load', show);
  }
})();
