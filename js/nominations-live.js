/* 2026 提名影片 (needs js/film-details.js loaded first for hand-checked details): add films nominated by the jury on the jury page (published automatically, film details only). */
(function () {
  if (typeof FILMS === 'undefined' || typeof render !== 'function') return;
  const API = /github\.io$/.test(location.hostname) ? 'https://cultural-film-awards.pages.dev/api/nominations' : '/api/nominations';
  const KEYS = CATS.map(c => c.k);
  const nk = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・·:：\-–—_'"“”‘’!！?？.,、。()（）［］\[\]〜~]/g, '');
  const CT = { '日本': ['Japan', '日本', '日本'], 'アメリカ': ['USA', '美國', '美国'], 'イギリス': ['UK', '英國', '英国'], 'フランス': ['France', '法國', '法国'],
    'ドイツ': ['Germany', '德國', '德国'], 'イタリア': ['Italy', '義大利', '意大利'], 'スペイン': ['Spain', '西班牙', '西班牙'], '韓国': ['South Korea', '韓國', '韩国'],
    '中国': ['China', '中國', '中国'], '香港': ['Hong Kong', '香港', '香港'], '台湾': ['Taiwan', '台灣', '台湾'], 'インド': ['India', '印度', '印度'],
    'カナダ': ['Canada', '加拿大', '加拿大'], 'オーストラリア': ['Australia', '澳洲', '澳大利亚'], 'ベルギー': ['Belgium', '比利時', '比利时'], 'オランダ': ['Netherlands', '荷蘭', '荷兰'],
    'スウェーデン': ['Sweden', '瑞典', '瑞典'], 'デンマーク': ['Denmark', '丹麥', '丹麦'], 'ノルウェー': ['Norway', '挪威', '挪威'], 'フィンランド': ['Finland', '芬蘭', '芬兰'],
    'ポーランド': ['Poland', '波蘭', '波兰'], 'スイス': ['Switzerland', '瑞士', '瑞士'], 'アイルランド': ['Ireland', '愛爾蘭', '爱尔兰'], 'タイ': ['Thailand', '泰國', '泰国'],
    'フィリピン': ['Philippines', '菲律賓', '菲律宾'], 'インドネシア': ['Indonesia', '印尼', '印尼'], 'ベトナム': ['Vietnam', '越南', '越南'], 'シンガポール': ['Singapore', '新加坡', '新加坡'],
    'マレーシア': ['Malaysia', '馬來西亞', '马来西亚'], 'ブラジル': ['Brazil', '巴西', '巴西'], 'メキシコ': ['Mexico', '墨西哥', '墨西哥'], 'アルゼンチン': ['Argentina', '阿根廷', '阿根廷'],
    'イラン': ['Iran', '伊朗', '伊朗'], 'ウクライナ': ['Ukraine', '烏克蘭', '乌克兰'], 'ハンガリー': ['Hungary', '匈牙利', '匈牙利'], 'イスラエル': ['Israel', '以色列', '以色列'] };
  const ctry = cs => { const j = (cs || []).join('・') || '—'; const by = i => (cs || []).map(c => CT[c] ? CT[c][i] : c).join(i ? '、' : ', ') || '—'; return { ja: j, en: by(0), 'zh-Hant': by(1), 'zh-Hans': by(2) }; };
  const same = s => ({ ja: s, en: s, 'zh-Hant': s, 'zh-Hans': s });
  const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3"><rect width="2" height="3" fill="#2a2c31"/></svg>');
  const JURY = { ja: '審査員推薦', en: 'Jury nomination', 'zh-Hant': '評審提名', 'zh-Hans': '评审提名' };
  const origSrc = srcLine;
  window.srcLine = srcLine = function (f, l) { return f.web ? `${esc(JURY[l])} · ${f.webDate}` : origSrc(f, l); };

  fetch(API, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !Array.isArray(d.items)) return;
    const have = new Set(FILMS.map(f => f.cat + ':' + nk(f.jp)));
    let id = 1000, added = 0;
    for (const it of d.items) {
      const cat = KEYS[it.cat - 1]; if (!cat) continue;
      const k = cat + ':' + nk(it.jp); if (have.has(k)) continue; have.add(k);
      const zh = it.zh || [];
      // hand-checked details (film-details.js) first, then those found automatically (TMDB / Wikidata), then 映画.com
      const a = it.x || {};
      const ac = a.countries ? { ja: a.countries.ja.join('・'), en: a.countries.en.join(', '), 'zh-Hant': a.countries['zh-Hant'].join('、'), 'zh-Hans': a.countries['zh-Hans'].join('、') } : null;
      const x = Object.assign({ orig: a.orig, year: a.year, dir: a.dir, country: ac, img: a.img }, (window.FILM_DETAILS || {})[it.jp] || {});
      for (const k in x) if (x[k] == null || x[k] === '') delete x[k];
      const f = { id: id++, web: true, webDate: (it.date || '').replace(/-/g, '.'), cat, jp: x.jp || it.jp,
        orig: x.orig || it.orig || zh.filter(Boolean)[0] || '', year: x.year || it.year || '—', dir: x.dir || same(it.dir || '—'),
        country: x.country || ctry(it.countries), img: x.img || it.img || PH,
        tr: x.tr || 'https://www.youtube.com/results?search_query=' + encodeURIComponent((x.jp || it.jp) + ' ' + (x.year || it.year || '') + ' 予告'), recs: [] };
      if (x.tag) f.tag = x.tag;
      FILMS.push(f);
      added++;
    }
    if (added) render();
  }).catch(() => {});
})();
