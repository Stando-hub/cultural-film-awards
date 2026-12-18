// Turns the token stream of one eiga.com release-list page into film records.
// Tokens: strings (text) and {id} objects (a link to /movie/{id}/). Element boundaries are '\n'.
const GENRES = [
  // animation: an anime word in the summary, unless the summary shows a live-action film (cast, 実写, a TV drama),
  // a making-of or a concert that only mentions the anime
  ['アニメ', { test: t => /アニメ|声優/.test(t) && !/メイキング/.test(t) &&
    (/をアニメ(ーション)?(映画)?化|をアニメーションで|アニメーション映画。|長編アニメーション映画/.test(t) ||
     !/実写(?!版も|映画化もされ|映像)|主演|共演|テレビドラマ|ウェブドラマ|ドラマ「/.test(t)) }],
  ['ドキュメンタリー', /ドキュメンタリー|記録映画/],
  ['ライブ・音楽', /ライブ|コンサート|LIVE|ツアー|ミュージシャン|バンド|音楽/],
  ['ホラー', /ホラー|恐怖|呪い|心霊|悪魔|ゾンビ/],
  ['アクション', /アクション|カンフー|格闘|銃撃|スパイ/],
  ['サスペンス・ミステリー', /サスペンス|ミステリー|スリラー|犯罪|殺人|事件|刑事|探偵/],
  ['SF・ファンタジー', /SF|ファンタジー|宇宙|異世界|未来|タイムループ|魔法/],
  ['コメディ', /コメディ|喜劇|笑い|爆笑|お笑い/],
  ['恋愛', /ラブストーリー|恋愛|ラブコメ|恋人|初恋|恋に/],
  ['青春', /青春|高校生|学園|部活/],
  ['戦争・歴史', /戦争|戦地|大戦|戦場|歴史|時代劇|史劇|実話/],
  ['家族', /家族|母親|父親|親子|姉妹|兄弟/],
  ['ミュージカル', /ミュージカル/],
  // 「〜を舞台に」 only means "set in": count stage works only by stage words
  ['舞台・中継', /歌舞伎|舞台(公演|版|作品|化|中継|上演|を収録|の映像)|オペラ|バレエ|上演|ライブビューイング|劇場中継|ステージ映像/],
];
// checked by hand (映画.com ids): live-action, documentary or concert films whose summaries mention anime
export const NOT_ANIME = new Set([104365, 104816, 105476, 105968, 105461, 105834, 104088, 104003, 106306, 105185, 106383, 106867, 104140, 104160, 105041, 98549, 105324, 106849, 106173, 106496]);
export function genresOf(text, id) {
  if (NOT_ANIME.has(+id)) { const g = GENRES.filter(([n, re]) => n !== 'アニメ' && re.test(text)).map(([n]) => n); return g.length ? g : ['ドラマ・その他']; }
  const g = GENRES.filter(([, re]) => re.test(text)).map(([n]) => n);
  return g.length ? g : ['ドラマ・その他'];
}

const SKIP = /^(劇場公開日|配信開始日|作品情報|映画館を探す|ALLTIME BEST|Check-in\d*|全\d+件|\d+\.\d+|[－-]+|i|Submit)$/; // star ratings (3.6) and dashes, but not titles made of digits like 「3670」

export function parseTokens(tokens) {
  // group into items: a new item starts at a movie link whose id differs from the current item's
  // the HTML reader can hand over one piece of text in several chunks: join neighbouring text before splitting into lines
  const merged = [];
  for (const t of tokens) {
    if (typeof t === 'string' && typeof merged[merged.length - 1] === 'string') merged[merged.length - 1] += t;
    else merged.push(t);
  }
  const items = [];
  let cur = null, pendingImg = null;
  for (const t of merged) {
    if (typeof t === 'object' && t.img) { if (cur && !cur.img) cur.img = t.img; else if (!cur) pendingImg = t.img; continue; }
    if (typeof t === 'object') {
      if (!cur || cur.id !== t.id) { cur = { id: t.id, lines: [], linkText: [], img: pendingImg }; pendingImg = null; items.push(cur); }
      cur.lines.push({ link: true });
    } else if (cur) {
      for (const raw of t.split('\n')) {
        const s = raw.replace(/\s+/g, ' ').trim();
        if (s) cur.lines.push(s);
      }
    }
  }
  const out = [];
  for (const it of items) {
    const L = it.lines;
    const iLab = L.findIndex(x => x === '劇場公開日' || x === '配信開始日');
    if (iLab < 0) continue;
    const kind = L[iLab] === '配信開始日' ? 'stream' : 'theater';
    const dm = L.slice(iLab + 1, iLab + 3).map(x => typeof x === 'string' && x.match(/^(?:\d{4}年)?(\d{1,2})月(\d{1,2})日$/)).find(Boolean);
    if (!dm) continue;
    let title = '', iTitle = -1;
    for (let i = 0; i < L.length - 1; i++) {
      if (L[i] && L[i].link && typeof L[i + 1] === 'string' && !SKIP.test(L[i + 1]) && !/^(?:\d{4}年)?\d{1,2}月\d{1,2}日$/.test(L[i + 1])) { title = L[i + 1]; iTitle = i + 1; break; }
    }
    if (!title) continue;
    const strs = L.filter(x => typeof x === 'string');
    let iSyn = iTitle + 1; while (typeof L[iSyn] === 'string' && SKIP.test(L[iSyn])) iSyn++;
    const syn = (typeof L[iSyn] === 'string' && !/監督$/.test(L[iSyn]) && L[iSyn] !== title && L[iSyn] !== '劇場公開日' && L[iSyn] !== '配信開始日' && !/^(?:\d{4}年)?\d{1,2}月\d{1,2}日$/.test(L[iSyn])) ? L[iSyn] : '';
    let dir = (strs.find(x => /.\s*監督$/.test(x)) || '').replace(/\s*監督$/, '');
    if (!dir) { const k = strs.indexOf('監督'); if (k > 0 && strs[k - 1] !== title) dir = strs[k - 1]; }
    let year = null, mins = null, countries = [];
    const meta = strs.find(x => /\d{4}年製作/.test(x));
    if (meta) {
      const m = meta.match(/(\d{4})年製作/); year = m && +m[1];
      const mm = meta.match(/／\s*(\d+)分/); mins = mm && +mm[1];
      const parts = meta.split('／').map(s => s.trim());
      const last = parts[parts.length - 1];
      if (last && !/年製作|分$/.test(last)) countries = last.split(/[,、]/).map(s => s.trim()).filter(Boolean);
    }
    const other = strs.find(x => x.startsWith('その他の公開日')) || '';
    const fm = other.match(/(\d{4})年[^、]*（日本初公開）/);
    const firstJP = fm ? +fm[1] : null;
    const month = +dm[1], day = +dm[2];
    out.push({
      id: +it.id, t: title, m: month, d: day, k: kind, y: year, min: mins, c: countries, dir,
      fj: firstJP, re: !!(firstJP && firstJP <= 2024) || !!(year && year <= 2016 && kind === 'theater'),
      g: genresOf(title + ' ' + syn, it.id), s: syn, p: it.img || '',
    });
  }
  return out;
}
