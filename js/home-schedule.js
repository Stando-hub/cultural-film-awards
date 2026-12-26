/* Home page schedule: open columns, hatched numerals, hourglass countdown. */
(function () {
  var T = { open: { ja: '受付中', en: 'Open now', 'zh-Hant': '進行中', 'zh-Hans': '进行中' },
            next: { ja: '次の段階', en: 'Next', 'zh-Hant': '即將到來', 'zh-Hans': '即将到来' },
            done: { ja: '終了', en: 'Closed', 'zh-Hant': '已結束', 'zh-Hans': '已结束' },
            // cards for an announcement count down to the moment it is published, then say so
            judging: { ja: '選考中', en: 'Judging now', 'zh-Hant': '評選中', 'zh-Hans': '评选中' },
            announced: { ja: '発表済み', en: 'Announced', 'zh-Hant': '已公布', 'zh-Hans': '已公布' } };
  var U = { ja: ['日', '時間', '分', '秒'], en: ['DAYS', 'HRS', 'MIN', 'SEC'], 'zh-Hant': ['天', '時', '分', '秒'], 'zh-Hans': ['天', '时', '分', '秒'] };
  var cs = [].slice.call(document.querySelectorAll('.tl-card'));
  if (!cs.length) return;
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  // dates → hatched numerals
  cs.forEach(function (c) {
    var d = c.querySelector('.tl-date'); if (!d || d.querySelector('.hgx')) return;
    var t = d.textContent.trim(); d.innerHTML = '<span class="hgx" data-g="' + t + '">' + t + '</span>';
  });

  var NS = 'http://www.w3.org/2000/svg';
  var GLASS = 'M34,28 C34,58 57,76 57.6,90 C57,104 34,122 34,152 L86,152 C86,122 63,104 62.4,90 C63,76 86,58 86,28 Z';
  function hourglass() {
    return '<svg class="hgl" viewBox="0 0 120 184" aria-hidden="true">' +
      '<defs>' +
        '<pattern id="hglH" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)"><line x1="0" y1="0" x2="0" y2="5" stroke="#111" stroke-width=".8"/></pattern>' +
        '<pattern id="hglS" width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(-32)"><line x1="0" y1="0" x2="0" y2="3.2" stroke="#6b5a3a" stroke-width=".7"/></pattern>' +
        '<linearGradient id="hglG" x1="0" x2="1"><stop offset="0" stop-color="#111" stop-opacity=".09"/><stop offset=".28" stop-color="#fff" stop-opacity="0"/><stop offset=".72" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#111" stop-opacity=".12"/></linearGradient>' +
        '<clipPath id="hglC"><path d="' + GLASS + '"/></clipPath>' +
      '</defs>' +
      '<ellipse cx="62" cy="176" rx="46" ry="5" fill="url(#hglH)" opacity=".25"/>' +
      '<g class="hgl-rot">' +
        // back post (seen through the glass)
        '<rect x="57.5" y="22" width="5" height="136" fill="none" stroke="#111" stroke-opacity=".18"/>' +
        // sand
        '<g clip-path="url(#hglC)">' +
          '<path class="s-top" fill="#e9dcc0"/><path class="s-top" fill="url(#hglS)"/>' +
          '<path class="s-bot" fill="#e9dcc0"/><path class="s-bot" fill="url(#hglS)"/>' +
          '<line class="s-str" x1="60" x2="60" y1="90" y2="150" stroke="#d9c69c" stroke-width="1.7" stroke-dasharray="2.6 1.2" stroke-linecap="round"/>' +
          '<g class="s-gr" fill="#d4bf92">' + Array.apply(null, Array(18)).map(function () { return '<circle cx="60" cy="90" r="1.15"/>'; }).join('') + '</g>' +
          '<g class="s-pf" fill="#d9c69c">' + Array.apply(null, Array(10)).map(function () { return '<circle cx="60" cy="150" r=".95"/>'; }).join('') + '</g>' +
        '</g>' +
        // glass
        '<path d="' + GLASS + '" fill="url(#hglG)" stroke="#111" stroke-opacity=".8" stroke-width="1.1"/>' +
        '<path d="' + GLASS + '" fill="none" stroke="#111" stroke-opacity=".14" stroke-width=".8" transform="translate(4 3)"/>' +
        '<path d="M39,34 C40,58 51,72 54.5,83 M39,146 C40,122 51,108 54.5,97" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" opacity=".95"/>' +
        // front posts
        '<g stroke="#111" stroke-opacity=".75" stroke-width=".9">' +
          '<rect x="15" y="24" width="7" height="132" fill="url(#hglH)" fill-opacity=".5"/><rect x="98" y="24" width="7" height="132" fill="url(#hglH)" fill-opacity=".5"/>' +
          '<ellipse cx="18.5" cy="30" rx="5" ry="2.2" fill="#fbf9f4"/><ellipse cx="18.5" cy="150" rx="5" ry="2.2" fill="#fbf9f4"/>' +
          '<ellipse cx="101.5" cy="30" rx="5" ry="2.2" fill="#fbf9f4"/><ellipse cx="101.5" cy="150" rx="5" ry="2.2" fill="#fbf9f4"/>' +
        '</g>' +
        // plates
        '<g stroke="#111" stroke-opacity=".8" stroke-width="1">' +
          '<path d="M10,14 L10,22 A50,8 0 0 0 110,22 L110,14" fill="url(#hglH)" fill-opacity=".55"/><ellipse cx="60" cy="14" rx="50" ry="8" fill="#fbf9f4"/>' +
          '<path d="M10,158 L10,166 A50,8 0 0 0 110,166 L110,158" fill="url(#hglH)" fill-opacity=".55"/><ellipse cx="60" cy="158" rx="50" ry="8" fill="#fbf9f4"/>' +
        '</g>' +
        '<g fill="none" stroke="#111" stroke-opacity=".14" stroke-width=".8" transform="translate(4 3)"><ellipse cx="60" cy="14" rx="50" ry="8"/><ellipse cx="60" cy="158" rx="50" ry="8"/></g>' +
      '</g></svg>';
  }
  function setSand(svg, rem, t) { // rem: share of sand still in the top bulb (0..1); t: time for the moving surfaces
    t = t || 0;
    var yT = 34 + (1 - rem) * 54;                      // top surface: 34 (full) → 88 (empty)
    var fd = 7 + Math.sin(t / 260) * 1.6, fw = 13 + Math.sin(t / 410) * 1.5;   // the funnel where sand drains, always shifting
    var top = rem > .002 ? 'M18,' + yT.toFixed(1) + ' L' + (60 - fw).toFixed(1) + ',' + yT.toFixed(1) + ' Q60,' + (yT + fd * 2).toFixed(1) + ' ' + (60 + fw).toFixed(1) + ',' + yT.toFixed(1) + ' L102,' + yT.toFixed(1) + ' L102,91 L18,91 Z' : '';
    var done = 1 - rem, yB = 152 - done * 42;           // bottom: 152 (empty) → 110 (full)
    var pk = yB - 9 + Math.sin(t / 180) * .7;            // the heap's tip trembles as grains land
    var bot = 'M18,153 L18,' + (yB + 10).toFixed(1) + ' Q60,' + pk.toFixed(1) + ' 102,' + (yB + 10).toFixed(1) + ' L102,153 Z';
    svg.querySelectorAll('.s-top').forEach(function (p) { p.setAttribute('d', top); });
    svg.querySelectorAll('.s-bot').forEach(function (p) { p.setAttribute('d', bot); });
    var on = rem > .002;
    var s = svg.querySelector('.s-str'); s.setAttribute('y2', (yB - 1).toFixed(1)); s.style.display = on ? '' : 'none';
    svg._yB = yB - 1; svg._on = on;
  }
  // falling grains, the moving stream and grains rolling down the heap: drawn every frame
  function grains(svg, t) {
    var on = svg._on && !flipping, y0 = 90, y1 = svg._yB || 150, len = Math.max(4, y1 - y0);
    var st = svg.querySelector('.s-str'); st.setAttribute('stroke-dashoffset', (-t * 0.12 % 38).toFixed(2));
    var gs = svg.querySelectorAll('.s-gr circle');
    for (var i = 0; i < gs.length; i++) {
      var ph = ((t / 430) + i / gs.length) % 1, y = y0 + ph * ph * len;          // accelerating fall
      gs[i].setAttribute('cy', y.toFixed(1)); gs[i].setAttribute('cx', (60 + Math.sin(i * 7.3 + t / 70) * (.4 + ph * 1.1)).toFixed(2));
      gs[i].style.opacity = on ? 1 : 0;
    }
    var ps = svg.querySelectorAll('.s-pf circle');
    for (var k = 0; k < ps.length; k++) {
      var q = ((t / 900) + k / ps.length) % 1, dir = k % 2 ? 1 : -1, reach = 10 + (k % 4) * 4;
      ps[k].setAttribute('cx', (60 + dir * q * reach).toFixed(2)); ps[k].setAttribute('cy', (y1 - 6 + q * (reach * .42) - Math.sin(q * Math.PI) * 1.5).toFixed(2));
      ps[k].style.opacity = on ? (1 - q * q) : 0;
    }
  }

  function digit(ch) { return '<b class="hgx" data-g="' + ch + '">' + ch + '</b>'; }
  function build(box, l) {
    box.innerHTML = hourglass() + '<div class="cd">' + U[l].map(function (u, i) {
      return (i ? '<span class="cd-c">:</span>' : '') + '<span class="cd-u"><span class="cd-n"><span class="cd-d"></span><span class="cd-d"></span></span><span class="cd-l">' + u + '</span></span>';
    }).join('') + '</div>';
  }
  function setDigit(d, ch) {
    var cur = d.lastElementChild;
    if (cur && cur.getAttribute('data-g') === ch) return;
    if (!cur || reduce) { d.innerHTML = digit(ch); return; }
    d.insertAdjacentHTML('beforeend', digit(ch));
    var n = d.lastElementChild; n.classList.add('in'); cur.classList.add('out');
    setTimeout(function () { if (cur.parentNode) cur.parentNode.removeChild(cur); n.classList.remove('in'); }, 560);
  }

  var built = -1, lastLang = null, svg = null, lastRem = null, flipping = false, act = -1, end = 0;
  function tick() {
    var l = document.documentElement.getAttribute('data-lang') || 'ja', now = Date.now();
    act = -1; cs.forEach(function (c, i) { if (act < 0 && now < Date.parse(c.dataset.end)) act = i; });
    cs.forEach(function (c, i) {
      var ms = Date.parse(c.dataset.end) - now, st = c.querySelector('.tl-status'), box = c.querySelector('.tl-count');
      c.classList.toggle('is-active', i === act); c.classList.toggle('is-done', ms <= 0);
      var ann = c.dataset.kind === 'announce';
      st.textContent = ms <= 0 ? (ann ? T.announced : T.done)[l] : (i === act ? (ann ? T.judging : T.open)[l] : T.next[l]);
      if (i === act) {
        end = Date.parse(c.dataset.end);
        if (built !== i || lastLang !== l) { build(box, l); built = i; lastLang = l; svg = box.querySelector('svg'); lastRem = null; }
        var s = Math.max(0, Math.floor(ms / 1000)), v = [Math.floor(s / 86400), Math.floor(s % 86400 / 3600), Math.floor(s % 3600 / 60), s % 60];
        var ds = box.querySelectorAll('.cd-d');
        v.forEach(function (x, k) { var t = (x < 10 ? '0' : '') + Math.min(x, 99); setDigit(ds[k * 2], t[0]); setDigit(ds[k * 2 + 1], t[1]); });
      } else if (box.innerHTML) box.innerHTML = '';
    });
    if (act < 0) svg = null;
  }

  // sand: the top bulb holds the time left in the current 5-minute block (aligned to :00, :05 … JST); at each new block the glass turns over
  function frame() {
    if (svg && !flipping) {
      var now = performance.now(), ms = Math.max(0, end - Date.now()), rem = (ms % 300000) / 300000;
      if (lastRem !== null && rem > lastRem + .5) {       // a new 5-minute block: show it empty, turn it over
        flipping = true; setSand(svg, 0);
        var g = svg.querySelector('.hgl-rot'); g.classList.add('flip');
        setTimeout(function () {
          g.style.transition = 'none'; g.classList.remove('flip'); setSand(svg, (Math.max(0, end - Date.now()) % 300000) / 300000);
          void g.getBoundingClientRect(); g.style.transition = ''; flipping = false; lastRem = null;
        }, 950);
      } else { setSand(svg, rem, now); lastRem = rem; }
    }
    if (svg) grains(svg, performance.now());   // the sand keeps falling even with reduced motion: it is the clock
    requestAnimationFrame(frame);
  }

  tick(); setInterval(tick, 1000); requestAnimationFrame(frame);
  new MutationObserver(tick).observe(document.documentElement, { attributes: true, attributeFilter: ['data-lang'] });
})();
