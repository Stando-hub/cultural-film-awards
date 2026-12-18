// Fills in details for jury-nominated films automatically: director names and countries in 4 languages, original title
// and year (Wikidata), plus the TMDB poster when a TMDB_KEY secret is set (TMDB's official API).
// One film per call, to stay inside the free plan's CPU limit; the caller chains calls until none are left.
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

async function wikidata(tmdbId, qid) {
  const L = (v, l) => `OPTIONAL { ${v} rdfs:label ?${v.slice(1)}_${l.replace('-', '')} FILTER(LANG(?${v.slice(1)}_${l.replace('-', '')}) = "${l}") }`;
  const langs = ['ja', 'en', 'zh-tw', 'zh-hant', 'zh-hk', 'zh-cn', 'zh-hans', 'zh', 'mul'];
  const sel = qid ? `VALUES ?f { wd:${qid} }` : `?f wdt:P4947 "${tmdbId}" .`;
  const q = `SELECT * WHERE { ${sel}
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

// find a film on Wikidata by its Japanese title (label or alias), or by its original title; year must fit when known
async function wdFind(it) {
  const lit = t => JSON.stringify(String(t));
  const jp = String(it.jp).replace(/[（(]\s*\d{4}\s*[)）]\s*$/, '').trim();
  const origQ = String(it.orig || '').replace(/[\u3000-\u9fff\uff00-\uffef]+/g, ' ').replace(/\s+/g, ' ').trim();
  const vals = [lit(jp) + '@ja', ...(origQ ? [lit(origQ) + '@en', lit(origQ) + '@mul', lit(origQ) + '@fr'] : [])].join(' ');
  const q = `SELECT DISTINCT ?f ?d WHERE { VALUES ?q { ${vals} } { ?f rdfs:label ?q } UNION { ?f skos:altLabel ?q }
    ?f wdt:P31/wdt:P279* wd:Q11424 . OPTIONAL { ?f wdt:P577 ?d } } LIMIT 30`;
  const r = await fetch('https://query.wikidata.org/sparql', { method: 'POST', body: 'query=' + encodeURIComponent(q),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': WD_UA } });
  if (!r.ok) throw new Error('wikidata ' + r.status);
  const by = new Map();
  for (const b of (await r.json()).results.bindings) {
    const id = b.f.value.split('/').pop(), y = b.d ? +b.d.value.slice(0, 4) : null;
    const o = by.get(id) || { id, years: [] }; if (y) o.years.push(y); by.set(id, o);
  }
  const all = [...by.values()];
  const yr = (it.revival && /[（(]\s*(\d{4})/.test(it.jp)) ? +it.jp.match(/[（(]\s*(\d{4})/)[1] : it.year;
  if (yr) { const m = all.filter(o => o.years.some(y => Math.abs(y - yr) <= 1)); if (m.length === 1) return m[0].id; if (m.length > 1) return null; }
  // a revival may carry its re-release year: accept a single match in that case
  return all.length === 1 && (!yr || it.revival || !all[0].years.length) ? all[0].id : null;
}

// TMDB's official API (only when a TMDB_KEY secret is set in Cloudflare)
async function tmdbApi(env, it) {
  const key = env.TMDB_KEY; if (!key) return null;
  const auth = key.length > 40 ? { headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' } } : { headers: { Accept: 'application/json' } };
  const k = key.length > 40 ? '' : '&api_key=' + encodeURIComponent(key);
  const get = async u => { const r = await fetch('https://api.themoviedb.org/3' + u + k, auth); if (!r.ok) throw new Error('tmdb api ' + r.status); return r.json(); };
  const want = nk(String(it.jp).replace(/[（(]\s*\d{4}\s*[)）]\s*$/, ''));
  const origQ = String(it.orig || '').replace(/[\u3000-\u9fff\uff00-\uffef]+/g, ' ').trim();
  for (const q of [String(it.jp).replace(/[（(]\s*\d{4}\s*[)）]\s*$/, ''), origQ]) {
    if (!q) continue;
    const res = (await get('/search/movie?language=ja-JP&query=' + encodeURIComponent(q))).results || [];
    const yrOf = m => m.release_date ? +m.release_date.slice(0, 4) : null;
    const pick = res.find(m => nk(m.title) === want && (!it.year || !yrOf(m) || it.revival || Math.abs(yrOf(m) - it.year) <= 1))
      || res.find(m => it.year && yrOf(m) && Math.abs(yrOf(m) - it.year) <= 1 && (nk(m.title).includes(want) || want.includes(nk(m.title)) || nk(m.original_title) === nk(origQ)));
    if (!pick) continue;
    const d = await get(`/movie/${pick.id}?language=ja-JP&append_to_response=credits`);
    return { id: String(pick.id), title: d.title, year: yrOf(d), img: d.poster_path ? 'https://image.tmdb.org/t/p/w500' + d.poster_path : '',
      orig: d.original_title, dirs: ((d.credits && d.credits.crew) || []).filter(c => c.job === 'Director').map(c => c.name || c.original_name) };
  }
  return null;
}

// it: { jp, orig, year, dir, countries, revival }
export async function lookup(it, env = {}) {
  let hit = null, wd = null;
  try { hit = await tmdbApi(env, it); } catch (e) {}
  if (hit) { try { wd = await wikidata(hit.id); } catch (e) {} }
  if (!wd) { const qid = await wdFind(it); if (qid) wd = await wikidata(null, qid); }
  if (!hit && !wd) return null;
  hit = hit || { dirs: [] };
  const out = {};
  if (hit.id) out.tmdb = +hit.id;
  if (hit.img) out.img = hit.img;
  if (it.revival || !it.year) out.year = hit.year || (wd && wd.year) || null;
  if (!out.year) delete out.year;
  if (wd && wd.orig) out.orig = wd.orig; else if (hit.orig && nk(hit.orig) !== nk(it.jp)) out.orig = hit.orig;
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
  try { x = await lookup(it, env); } catch (e) { err = String(e.message || e); }
  await env.DB.prepare('UPDATE film_extra SET json = ?, ok = ? WHERE k = ?').bind(x ? JSON.stringify(x) : JSON.stringify({ none: true, err }), x || !err ? 1 : 0, k).run();
  return x;
}
