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
    'イラン': ['Iran', '伊朗', '伊朗'], 'ウクライナ': ['Ukraine', '烏克蘭', '乌克兰'], 'ハンガリー': ['Hungary', '匈牙利', '匈牙利'], 'イスラエル': ['Israel', '以色列', '以色列'],
    'トルコ': ['Turkey', '土耳其', '土耳其'], 'ジョージア': ['Georgia', '喬治亞', '格鲁吉亚'], 'ポルトガル': ['Portugal', '葡萄牙', '葡萄牙'], 'カタール': ['Qatar', '卡達', '卡塔尔'],
    'ルクセンブルク': ['Luxembourg', '盧森堡', '卢森堡'], 'イラク': ['Iraq', '伊拉克', '伊拉克'], 'チェコ': ['Czech Republic', '捷克', '捷克'], 'スロバキア': ['Slovakia', '斯洛伐克', '斯洛伐克'],
    'ペルー': ['Peru', '秘魯', '秘鲁'], 'ドミニカ共和国': ['Dominican Republic', '多明尼加', '多米尼加'], 'ロシア': ['Russia', '俄羅斯', '俄罗斯'], 'ソ連': ['Soviet Union', '蘇聯', '苏联'],
    'オーストリア': ['Austria', '奧地利', '奥地利'], 'ギリシャ': ['Greece', '希臘', '希腊'], 'ルーマニア': ['Romania', '羅馬尼亞', '罗马尼亚'], 'クロアチア': ['Croatia', '克羅埃西亞', '克罗地亚'],
    'セルビア': ['Serbia', '塞爾維亞', '塞尔维亚'], 'アイスランド': ['Iceland', '冰島', '冰岛'], 'エストニア': ['Estonia', '愛沙尼亞', '爱沙尼亚'], 'ラトビア': ['Latvia', '拉脫維亞', '拉脱维亚'],
    'リトアニア': ['Lithuania', '立陶宛', '立陶宛'], 'ブルガリア': ['Bulgaria', '保加利亞', '保加利亚'], 'エジプト': ['Egypt', '埃及', '埃及'], 'モロッコ': ['Morocco', '摩洛哥', '摩洛哥'],
    'チュニジア': ['Tunisia', '突尼西亞', '突尼斯'], 'レバノン': ['Lebanon', '黎巴嫩', '黎巴嫩'], 'ヨルダン': ['Jordan', '約旦', '约旦'], 'サウジアラビア': ['Saudi Arabia', '沙烏地阿拉伯', '沙特阿拉伯'],
    'パレスチナ': ['Palestine', '巴勒斯坦', '巴勒斯坦'], 'アフガニスタン': ['Afghanistan', '阿富汗', '阿富汗'], 'パキスタン': ['Pakistan', '巴基斯坦', '巴基斯坦'], 'バングラデシュ': ['Bangladesh', '孟加拉', '孟加拉国'],
    'ネパール': ['Nepal', '尼泊爾', '尼泊尔'], 'スリランカ': ['Sri Lanka', '斯里蘭卡', '斯里兰卡'], 'ミャンマー': ['Myanmar', '緬甸', '缅甸'], 'カンボジア': ['Cambodia', '柬埔寨', '柬埔寨'],
    'モンゴル': ['Mongolia', '蒙古', '蒙古'], 'カザフスタン': ['Kazakhstan', '哈薩克', '哈萨克斯坦'], 'ニュージーランド': ['New Zealand', '紐西蘭', '新西兰'], 'チリ': ['Chile', '智利', '智利'],
    'コロンビア': ['Colombia', '哥倫比亞', '哥伦比亚'], 'ベネズエラ': ['Venezuela', '委內瑞拉', '委内瑞拉'], 'キューバ': ['Cuba', '古巴', '古巴'], 'ウルグアイ': ['Uruguay', '烏拉圭', '乌拉圭'],
    '南アフリカ': ['South Africa', '南非', '南非'], 'ナイジェリア': ['Nigeria', '奈及利亞', '尼日利亚'], 'ケニア': ['Kenya', '肯亞', '肯尼亚'], 'セネガル': ['Senegal', '塞內加爾', '塞内加尔'],
    'エチオピア': ['Ethiopia', '衣索比亞', '埃塞俄比亚'], 'スロベニア': ['Slovenia', '斯洛維尼亞', '斯洛文尼亚'], 'ボスニア・ヘルツェゴビナ': ['Bosnia and Herzegovina', '波士尼亞與赫塞哥維納', '波黑'],
    '北マケドニア': ['North Macedonia', '北馬其頓', '北马其顿'], 'アルバニア': ['Albania', '阿爾巴尼亞', '阿尔巴尼亚'], 'キプロス': ['Cyprus', '賽普勒斯', '塞浦路斯'], 'ルクセンブルグ': ['Luxembourg', '盧森堡', '卢森堡'] };
  const ctry = cs => { const j = (cs || []).join('・') || '—'; const by = i => (cs || []).map(c => CT[c] ? CT[c][i] : c).join(i ? '、' : ', ') || '—'; return { ja: j, en: by(0), 'zh-Hant': by(1), 'zh-Hans': by(2) }; };
  const same = s => ({ ja: s, en: s, 'zh-Hant': s, 'zh-Hans': s });
  const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3"><rect width="2" height="3" fill="#d9d2c4"/></svg>');
  const JURY = { ja: '審査員推薦', en: 'Jury nomination', 'zh-Hant': '評審提名', 'zh-Hans': '评审提名' };
  // the line under each film: the letter that recommended it and/or 「評審提名 · date」 (never a juror's name)
  window.srcLine = srcLine = function (f, l) {
    const parts = [];
    for (const r of f.recs) {
      const p = r.web ? `${esc(JURY[l])} · ${r.date}` : (() => { const s = listOf(r.list); return esc(UI.rec[l]) + '：' + esc(s.by[l]) + ' · ' + s.date; })();
      if (!parts.includes(p)) parts.push(p);
    }
    if (f.web && !f.recs.some(r => r.web)) parts.push(`${esc(JURY[l])} · ${f.webDate}`);
    return parts.join(' / ');
  };
  const TR = window.REASON_I18N || {};
  const webRecs = it => (it.reasons || []).map(x => ({ web: true, date: (x.d || it.date || '').replace(/-/g, '.'),
    r: Object.assign({ ja: x.r, en: x.r, 'zh-Hant': x.r, 'zh-Hans': x.r }, x.t || {}, TR[x.r] || {}) })); // hand-checked > automatic > original
  const sameFilm = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));

  document.addEventListener('error', e => {
    const img = e.target;
    if (img instanceof HTMLImageElement && img.closest('#board, #m-img') && img.src !== PH) img.src = PH;
  }, true);

  fetch(API, { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => {
    if (!d || !Array.isArray(d.items)) return;
    let id = 1000, added = 0;
    for (const it of d.items) {
      const cat = KEYS[it.cat - 1]; if (!cat) continue;
      // already listed (e.g. in a recommendation letter): add the jury's reasons to that film instead of a second card
      const known = FILMS.find(f => f.cat === cat && sameFilm(nk(f.jp), nk(it.jp)));
      if (known) { for (const r of webRecs(it)) if (!known.recs.some(x => x.r && x.r.ja === r.r.ja)) known.recs.push(r); if (!known.web) known.webDate = (it.date || '').replace(/-/g, '.'); added++; continue; }
      const zh = it.zh || [];
      // hand-checked details (film-details.js) first, then those found automatically (TMDB / Wikidata), then 映画.com
      const a = it.x || {};
      const ac = a.countries ? { ja: a.countries.ja.join('・'), en: a.countries.en.join(', '), 'zh-Hant': a.countries['zh-Hant'].join('、'), 'zh-Hans': a.countries['zh-Hans'].join('、') } : null;
      const x = Object.assign({ orig: a.orig, year: a.year, dir: a.dir, country: ac, img: a.img }, (window.FILM_DETAILS || {})[it.jp] || {});
      for (const k in x) if (x[k] == null || x[k] === '') delete x[k];
      const f = { id: id++, web: true, webDate: (it.date || '').replace(/-/g, '.'), cat, jp: x.jp || it.jp, posterTitle: it.jp,
        orig: x.orig || it.orig || zh.filter(Boolean)[0] || '', year: x.year || it.year || '—', dir: x.dir || same(it.dir || '—'),
        country: x.country || ctry(it.countries), img: window.cfaPoster?.(it.jp, x.img) || PH,
        tr: x.tr || 'https://www.youtube.com/results?search_query=' + encodeURIComponent((x.jp || it.jp) + ' ' + (x.year || it.year || '') + ' 予告'), recs: webRecs(it) };
      if (x.tag) f.tag = x.tag;
      FILMS.push(f);
      added++;
    }
    // films finally marked "not eligible" by the jury: greyed out with the reason, numbering unchanged
    let marked = 0;
    for (const x of (d.dq || [])) for (const f of FILMS) if (sameFilm(nk(f.jp), nk(x.title)) || sameFilm(nk(f.jp), x.k)) { f.dq = x; marked++; }
    if (added || marked) render();
  }).catch(() => {});
})();
