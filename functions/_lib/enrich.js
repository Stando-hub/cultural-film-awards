// Fills in details for jury-nominated films automatically: TMDB poster, director names in 4 languages,
// countries in 4 languages, original title and year (TMDB web pages + Wikidata via the film's TMDB id).
// One film per call, to stay inside the free plan's CPU limit; the caller chains calls until none are left.
const UA = { 'User-Agent': 'Mozilla/5.0 (CFA Cultural Film Awards nomination list; https://cultural-film-awards.pages.dev)', 'Accept-Language': 'ja,en;q=0.8' };
const WD_UA = 'CFA-jury/1.0 (https://cultural-film-awards.pages.dev; film award nomination list)';
export const nk = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s・·:：\-–—_'"“”‘’!！?？.,、。()（）［］\[\]〜~]/g, '');
const RETRY_MS = 15 * 60e3; // a failed look-up (e.g. TMDB busy) is tried again after 15 minutes
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function ensureTable(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_extra (k TEXT PRIMARY KEY, json TEXT, ok INTEGER NOT NULL DEFAULT 0, checked_at TEXT NOT NULL)').run();
}

// the next nominated film that still needs a lookup (never tried, or failed more than a day ago)
export async function nextPending(env, items) {
  const rows = (await env.DB.prepare('SELECT k, ok, checked_at FROM film_extra').all()).results || [];
  const m = new Map(rows.map(r => [r.k, r]));
  const now = Date.now();
  return items.find(i => { const r = m.get(nk(i.jp)); return !r || (!r.ok && now - Date.parse(r.checked_at) > RETRY_MS); }) || null;
}

const dec = s => String(s || '').replace(/&amp;/g, '&').replace(/&#39;|&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
async function page(url) {
  for (let i = 0; ; i++) {
    await sleep(1200); // keep a gentle pace on TMDB
    const r = await fetch(url, { headers: UA, redirect: 'follow' });
    if (r.ok) return r.text();
    if (r.status !== 429 || i >= 2) throw new Error('tmdb ' + r.status);
    await sleep(4000 * (i + 1));
  }
}
async function searchIds(q) {
  if (!q) return [];
  const h = await page('https://www.themoviedb.org/search/movie?language=ja-JP&query=' + encodeURIComponent(q));
  const ids = []; const re = /href="\/movie\/(\d+)/g; let m;
  while ((m = re.exec(h)) && ids.length < 3) if (!ids.includes(m[1])) ids.push(m[1]);
  return ids;
}
async function movie(id) {
  const h = await page(`https://www.themoviedb.org/movie/${id}?language=ja-JP`);
  const t = (h.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
  const tm = dec(t).match(/^(.*?)\s*\((\d{4})\)/);
  const og = (h.match(/property="og:image"\s+content="([^"]+)"/) || h.match(/content="([^"]+)"\s+property="og:image"/) || [])[1] || '';
  const file = (og.match(/\/([A-Za-z0-9_-]+\.(?:jpg|png|webp))$/) || [])[1];
  // directors as credited on the page (names on TMDB are usually in the original or English form)
  const dirs = []; const re = /<a href="\/person\/\d+[^"]*">([^<]+)<\/a><\/p>\s*<p class="character">([^<]*)<\/p>/g; let m;
  while ((m = re.exec(h))) if (/監督|Director/.test(m[2]) && !/Assistant|助監督|Photography|撮影/.test(m[2])) dirs.push(dec(m[1]));
  return { id, title: tm ? tm[1] : dec(t).replace(/\s*[—-]\s*The Movie Database.*$/, ''), year: tm ? +tm[2] : null, img: file ? 'https://image.tmdb.org/t/p/w500/' + file : '', dirs };
}
async function wikidata(tmdbId) {
  const L = (v, l) => `OPTIONAL { ${v} rdfs:label ?${v.slice(1)}_${l.replace('-', '')} FILTER(LANG(?${v.slice(1)}_${l.replace('-', '')}) = "${l}") }`;
  const langs = ['ja', 'en', 'zh-tw', 'zh-hant', 'zh-hk', 'zh-cn', 'zh-hans', 'zh', 'mul'];
  const q = `SELECT * WHERE { ?f wdt:P4947 "${tmdbId}" .
    OPTIONAL { ?f wdt:P1476 ?orig } OPTIONAL { ?f wdt:P577 ?date }
    OPTIONAL { ?f wdt:P57 ?d . ${langs.map(l => L('?d', l)).join(' ')} }
    OPTIONAL { ?f wdt:P495 ?c . ${['ja', 'en', 'zh-tw', 'zh-hant', 'zh-cn', 'zh-hans', 'zh'].map(l => L('?c', l)).join(' ')} } } LIMIT 60`;
  const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', body: 'query=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': WD_UA } });
  if (!r.ok) throw new Error('wikidata ' + r.status);
  const b = (await r.json()).results.bindings;
  if (!b.length) return null;
  const v = (x, k) => x[k] ? x[k].value : '';
  const cjk = s => /[\u3400-\u9fff]/.test(s) ? s : '';
  const dirs = new Map(), ctrs = new Map(); let orig = '', year = null;
  for (const x of b) {
    if (!orig && v(x, 'orig')) orig = v(x, 'orig');
    const y = v(x, 'date') ? +v(x, 'date').slice(0, 4) : null; if (y && (!year || y < year)) year = y;
    if (v(x, 'd') && !dirs.has(v(x, 'd'))) dirs.set(v(x, 'd'), { ja: v(x, 'd_ja'), en: v(x, 'd_en') || v(x, 'd_mul'),
      'zh-Hant': cjk(v(x, 'd_zhtw') || v(x, 'd_zhhant') || v(x, 'd_zhhk') || v(x, 'd_zh')), 'zh-Hans': cjk(v(x, 'd_zhcn') || v(x, 'd_zhhans') || v(x, 'd_zh')) });
    if (v(x, 'c') && !ctrs.has(v(x, 'c'))) ctrs.set(v(x, 'c'), { ja: v(x, 'c_ja'), en: v(x, 'c_en'),
      'zh-Hant': cjk(v(x, 'c_zhtw') || v(x, 'c_zhhant') || v(x, 'c_zh')), 'zh-Hans': cjk(v(x, 'c_zhcn') || v(x, 'c_zhhans') || v(x, 'c_zh')) });
  }
  return { orig, year, dirs: [...dirs.values()], ctrs: [...ctrs.values()] };
}

// it: { jp, orig, year, dir, countries, revival }
export async function lookup(it) {
  const want = nk(String(it.jp).replace(/[（(]\s*\d{4}\s*[)）]\s*$/, ''));
  const fits = m => m && (nk(m.title) === want || (it.year && m.year && Math.abs(m.year - it.year) <= 1) ||
    (want.length >= 4 && (nk(m.title).includes(want) || want.includes(nk(m.title))) && (!it.year || !m.year || Math.abs(m.year - it.year) <= 3)));
  let hit = null;
  const origQ = String(it.orig || '').replace(/[\u3000-\u9fff\uff00-\uffef]+/g, ' ').trim();
  for (const q of [it.jp, String(it.jp).replace(/[（(]\s*\d{4}\s*[)）]\s*$/, ''), origQ]) {
    if (!q || hit) continue;
    for (const id of await searchIds(q)) { const m = await movie(id); if (fits(m)) { hit = m; break; } }
  }
  if (!hit) return null;
  let wd = null; try { wd = await wikidata(hit.id); } catch (e) {}
  const out = { tmdb: +hit.id, img: hit.img };
  if (it.revival || !it.year) out.year = hit.year || (wd && wd.year) || null;
  if (wd && wd.orig) out.orig = wd.orig;
  // directors: Wikidata labels when it knows them; otherwise the 映画.com (Japanese) names, with TMDB's names
  // for English only when both sites list the same number of directors
  const N = t => String(t || '').normalize('NFKC').trim();
  const latin = t => /^[\p{Script=Latin}\s.'’-]+$/u.test(t);
  const jaDirs = N(it.dir).split(/[、,／/]/).map(N).filter(Boolean);
  const tDirs = hit.dirs.map(N);
  let per = [];
  if (wd && wd.dirs.length && (!jaDirs.length || jaDirs.length === wd.dirs.length)) {
    per = wd.dirs.map((w, i) => { const ja = jaDirs[i] || N(w.ja) || N(w.en), en = N(w.en) || (latin(tDirs[i]) ? tDirs[i] : ja);
      const kanji = /^[\u3400-\u9fff\s]+$/.test(ja) ? ja : '';
      return { ja, en, 'zh-Hant': N(w['zh-Hant']) || kanji || en, 'zh-Hans': N(w['zh-Hans']) || kanji || en }; });
  } else if (jaDirs.length || tDirs.length) {
    const base = jaDirs.length ? jaDirs : tDirs, same = tDirs.length === base.length;
    per = base.map((ja, i) => { const en = same && latin(tDirs[i]) ? tDirs[i] : ja, kanji = /^[\u3400-\u9fff\s]+$/.test(ja) ? ja : '';
      return { ja, en, 'zh-Hant': kanji || en, 'zh-Hans': kanji || en }; });
  }
  if (per.length) out.dir = { ja: per.map(p => p.ja).join('、'), en: per.map(p => p.en).join(', '), 'zh-Hant': per.map(p => p['zh-Hant']).join('、'), 'zh-Hans': per.map(p => p['zh-Hans']).join('、') };
  if (wd && wd.ctrs.length && !(it.countries || []).length) out.countries = { ja: wd.ctrs.map(c => c.ja || c.en), en: wd.ctrs.map(c => c.en), 'zh-Hant': wd.ctrs.map(c => c['zh-Hant'] || c.en), 'zh-Hans': wd.ctrs.map(c => c['zh-Hans'] || c.en) };
  return out;
}

export async function enrichOne(env, it) {
  const k = nk(it.jp), now = new Date().toISOString();
  // mark first, so a crash or time-out never makes the same film loop
  await env.DB.prepare('INSERT INTO film_extra (k, json, ok, checked_at) VALUES (?, NULL, 0, ?) ON CONFLICT(k) DO UPDATE SET checked_at = excluded.checked_at').bind(k, now).run();
  let x = null, err = '';
  try { x = await lookup(it); } catch (e) { err = String(e.message || e); }
  await env.DB.prepare('UPDATE film_extra SET json = ?, ok = ? WHERE k = ?').bind(x ? JSON.stringify(x) : JSON.stringify({ none: true, err }), x || !err ? 1 : 0, k).run();
  return x;
}
