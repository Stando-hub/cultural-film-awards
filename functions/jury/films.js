// 2026 Japan release list (Jan 1 – Nov 30) for the jury, built from eiga.com's public release list.
// Only registered jurors can read it. Each list page is fetched once and kept in D1 for a day.
import { auth, isJuror } from './api.js';
import { parseTokens } from '../_lib/filmparse.js';

// Award year: 1 Dec 2025 – 30 Nov 2026. Month 12 means December 2025; months 1–11 are 2026.
const MONTH_FROM = 1, MONTH_TO = 11, PREV_DEC = 12;
const MONTHS = [PREV_DEC, ...Array.from({ length: MONTH_TO - MONTH_FROM + 1 }, (_, i) => MONTH_FROM + i)];
const TTL = 24 * 3600 * 1000;
// eiga.com stops paging after 1,000 results, so each month is fetched on its own. Key = month * 100 + page.
const listUrl = (m, p) => { const y = m === PREV_DEC ? 2025 : 2026; return `https://eiga.com/release/q/?month=${m}&month_to=${m}&page=${p}&sort=old&year=${y}&year_to=${y}`; };

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
});

async function ensureTable(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_pages (page INTEGER PRIMARY KEY, json TEXT NOT NULL, total INTEGER, fetched_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_orig (id INTEGER PRIMARY KEY, orig TEXT, checked_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_zh_en (id INTEGER PRIMARY KEY, checked_at INTEGER NOT NULL)').run();
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_zh (title TEXT PRIMARY KEY, tw TEXT, hk TEXT, cn TEXT, en TEXT, checked_at INTEGER NOT NULL)').run();
}

const zhClean = v => { if (!v) return null; v = v.replace(/\s*[（(][^）)]*(電影|电影|映画|film|動畫|动画)[^）)]*[）)]\s*$/i, '').trim(); return /[\u3400-\u9fff]/.test(v) ? v : null; };
// Second pass: match on the English / original title (as English or multilingual label), keeping only items whose
// first release year is within a year of the production year, so titles like "Shelter" don't pick the wrong film.
async function lookupZhByEn(titles) {
  const lit = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
  const q = `SELECT ?q ?item (MIN(?yr) AS ?Y) (SAMPLE(?tw) AS ?TW) (SAMPLE(?hk) AS ?HK) (SAMPLE(?cn) AS ?CN) (SAMPLE(?zt) AS ?ZT) (SAMPLE(?zs) AS ?ZS) (SAMPLE(?zh) AS ?ZH) WHERE {
    VALUES ?q { ${titles.map(t => lit(t) + '@en ' + lit(t) + '@mul').join(' ')} }
    ?item rdfs:label ?q . ?item wdt:P31/wdt:P279* wd:Q11424 .
    OPTIONAL { ?item wdt:P577 ?d . BIND(YEAR(?d) AS ?yr) }
    OPTIONAL { ?item rdfs:label ?tw FILTER(LANG(?tw) = "zh-tw") } OPTIONAL { ?item rdfs:label ?hk FILTER(LANG(?hk) = "zh-hk") }
    OPTIONAL { ?item rdfs:label ?cn FILTER(LANG(?cn) = "zh-cn") } OPTIONAL { ?item rdfs:label ?zt FILTER(LANG(?zt) = "zh-hant") }
    OPTIONAL { ?item rdfs:label ?zs FILTER(LANG(?zs) = "zh-hans") } OPTIONAL { ?item rdfs:label ?zh FILTER(LANG(?zh) = "zh") }
  } GROUP BY ?q ?item`;
  const res = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': 'CFA-jury/1.0 (https://cultural-film-awards.pages.dev; film award jury reference)' },
    body: 'query=' + encodeURIComponent(q),
  });
  if (!res.ok) throw new Error('wikidata ' + res.status);
  const j = await res.json(), out = {};
  for (const b of j.results.bindings) {
    const v = k => b[k] ? b[k].value : null;
    const tw = zhClean(v('TW')) || zhClean(v('ZT')), hk = zhClean(v('HK')), cn = zhClean(v('CN')) || zhClean(v('ZS')), zh = zhClean(v('ZH'));
    if (!tw && !hk && !cn && !zh) continue;
    (out[b.q.value] = out[b.q.value] || []).push({ item: b.item.value, year: v('Y') ? +v('Y') : null, tw: tw || (!cn ? zh : null), hk, cn: cn || (!tw ? zh : null) });
  }
  return out;
}

// Original / English title from a film's 映画.com page (「原題または英題：…」). The page is read only until that line.
async function fetchOrig(id) {
  const res = await fetch(`https://eiga.com/movie/${id}/`, { headers: { 'User-Agent': 'Mozilla/5.0 (CFA jury reference list)', 'Accept-Language': 'ja' } });
  if (!res.ok) return { id, orig: null, ok: res.status === 404 };
  const reader = res.body.getReader(), dec = new TextDecoder();
  let buf = '', found = null;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    const i = buf.indexOf('原題または英題');
    if (i >= 0 && buf.indexOf('<', i) > 0) { found = buf.slice(i, buf.indexOf('<', i)); break; }
    if (buf.indexOf('スタッフ・') > 0 || buf.length > 400000) break;
    buf = buf.slice(-2000);
  }
  try { await reader.cancel(); } catch (e) {}
  const m = found && found.match(/原題または英題[：:]\s*(.+)/);
  const orig = m ? m[1].replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim().slice(0, 200) : null;
  return { id, orig, ok: true };
}

// Official Chinese titles (Taiwan / Hong Kong / mainland) and English titles from Wikidata, matched on the Japanese title.
const ZH_TTL = 7 * 24 * 3600 * 1000;
const sparqlStr = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"@ja';
async function lookupZh(titles) {
  const q = `SELECT ?ja (SAMPLE(?tw) AS ?TW) (SAMPLE(?hk) AS ?HK) (SAMPLE(?cn) AS ?CN) (SAMPLE(?zt) AS ?ZT) (SAMPLE(?zs) AS ?ZS) (SAMPLE(?zh) AS ?ZH) (SAMPLE(?en) AS ?EN) WHERE {
    VALUES ?ja { ${titles.map(sparqlStr).join(' ')} }
    { ?item rdfs:label ?ja } UNION { ?item skos:altLabel ?ja }
    ?item wdt:P31/wdt:P279* wd:Q11424 .
    OPTIONAL { ?item rdfs:label ?tw FILTER(LANG(?tw) = "zh-tw") } OPTIONAL { ?item rdfs:label ?hk FILTER(LANG(?hk) = "zh-hk") }
    OPTIONAL { ?item rdfs:label ?cn FILTER(LANG(?cn) = "zh-cn") } OPTIONAL { ?item rdfs:label ?zt FILTER(LANG(?zt) = "zh-hant") }
    OPTIONAL { ?item rdfs:label ?zs FILTER(LANG(?zs) = "zh-hans") } OPTIONAL { ?item rdfs:label ?zh FILTER(LANG(?zh) = "zh") }
    OPTIONAL { ?item rdfs:label ?en FILTER(LANG(?en) = "en") }
  } GROUP BY ?ja`;
  const res = await fetch('https://query.wikidata.org/sparql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/sparql-results+json', 'User-Agent': 'CFA-jury/1.0 (https://cultural-film-awards.pages.dev; film award jury reference)' },
    body: 'query=' + encodeURIComponent(q),
  });
  if (!res.ok) throw new Error('wikidata ' + res.status);
  const j = await res.json(), out = {};
  for (const b of j.results.bindings) {
    const v = k => b[k] ? b[k].value : null;
    const tw = zhClean(v('TW')) || zhClean(v('ZT')), hk = zhClean(v('HK')), cn = zhClean(v('CN')) || zhClean(v('ZS')), zh = zhClean(v('ZH')), en = v('EN');
    out[b.ja.value] = { tw: tw || (!cn ? zh : null), hk, cn: cn || (!tw ? zh : null), en };
  }
  return out;
}

async function fetchPage(key) {
  const res = await fetch(listUrl(Math.floor(key / 100), key % 100), { headers: { 'User-Agent': 'Mozilla/5.0 (CFA jury reference list)', 'Accept-Language': 'ja' } });
  if (!res.ok) throw new Error('eiga ' + res.status);
  const tokens = [];
  let total = null, started = false, tail = '';
  const rw = new HTMLRewriter()
    .on('*', {
      element(e) {
        if (!started) return;
        tokens.push('\n');
        if (e.tagName === 'a') {
          const m = (e.getAttribute('href') || '').match(/^(?:https:\/\/eiga\.com)?\/movie\/(\d+)\/$/);
          if (m) tokens.push({ id: m[1] });
        }
        if (e.tagName === 'img') {
          const src = ['data-src', 'data-original', 'src'].map(a => e.getAttribute(a)).find(v => v && /^(https?:)?\/\//.test(v) && /\.(jpe?g|png|webp)(\?|$)/i.test(v) && !/noimage|blank|spacer|logo|icon|banner/i.test(v));
          if (src) tokens.push({ img: src.startsWith('//') ? 'https:' + src : src });
        }
      },
      text(t) {
        if (!started) {
          tail = (tail + t.text).slice(-200);
          const m = tail.match(/全(\d+)件中/);
          if (m && /件目を表示/.test(tail)) { total = +m[1]; started = true; }
          return;
        }
        tokens.push(t.text);
      },
    });
  await rw.transform(res).arrayBuffer();
  const films = parseTokens(tokens.map(t => typeof t === 'string' ? t.replace(/&amp;/g, '&').replace(/&#39;|&#039;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : t));
  return { films, total };
}

export async function onRequestGet({ request, env }) {
  const user = await auth(request, env);
  if (!user) return json({ error: 'unauthorized' }, 401);
  if (!(await isJuror(env, user))) return json({ error: 'not_registered' }, 403);
  await ensureTable(env);
  const url = new URL(request.url);
  const refresh = url.searchParams.get('refresh');
  const now = Date.now();

  if (url.searchParams.get('orig')) {
    const rows = ((await env.DB.prepare('SELECT page, json FROM film_pages WHERE page >= 100').all()).results) || [];
    const films = new Map(); for (const r of rows) for (const f of JSON.parse(r.json)) if (!films.has(f.id)) films.set(f.id, f);
    const done = new Set(((await env.DB.prepare('SELECT id FROM film_orig').all()).results || []).map(r => r.id));
    const todo = [...films.values()].filter(f => !done.has(f.id)).sort((a, b) => (a.c.includes('日本') ? 1 : 0) - (b.c.includes('日本') ? 1 : 0));
    const batch = todo.slice(0, 12);
    if (!batch.length) return json({ ok: true, left: 0 });
    const got = await Promise.all(batch.map(f => fetchOrig(f.id).catch(() => ({ id: f.id, orig: null, ok: false }))));
    const st = env.DB.prepare('INSERT INTO film_orig (id, orig, checked_at) VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET orig=excluded.orig, checked_at=excluded.checked_at');
    const ok = got.filter(g => g.ok);
    if (ok.length) await env.DB.batch(ok.map(g => st.bind(g.id, g.orig, now)));
    return json({ ok: true, done: ok.length, found: ok.filter(g => g.orig).length, left: todo.length - ok.length });
  }

  if (url.searchParams.get('zh2')) {
    const rows = ((await env.DB.prepare('SELECT page, json FROM film_pages WHERE page >= 100').all()).results) || [];
    const films = new Map(); for (const r of rows) for (const f of JSON.parse(r.json)) if (!films.has(f.id)) films.set(f.id, f);
    const orig = new Map((((await env.DB.prepare('SELECT id, orig FROM film_orig WHERE orig IS NOT NULL').all()).results) || []).map(r => [r.id, r.orig]));
    const hasZh = new Set((((await env.DB.prepare('SELECT title FROM film_zh WHERE tw IS NOT NULL OR hk IS NOT NULL OR cn IS NOT NULL').all()).results) || []).map(r => r.title));
    const done = new Set((((await env.DB.prepare('SELECT id FROM film_zh_en').all()).results) || []).map(r => r.id));
    const todo = [...films.values()].filter(f => orig.has(f.id) && !hasZh.has(f.t) && !done.has(f.id) && /[A-Za-z]/.test(orig.get(f.id)));
    const batch = todo.slice(0, 50);
    if (!batch.length) {
      await env.DB.prepare('INSERT INTO film_zh_en (id, checked_at) VALUES (-1, ?) ON CONFLICT(id) DO UPDATE SET checked_at = excluded.checked_at').bind(now).run();
      return json({ ok: true, left: 0 });
    }
    let found;
    try { found = await lookupZhByEn([...new Set(batch.map(f => orig.get(f.id)))]); } catch (e) { return json({ ok: false, error: String(e.message || e), left: todo.length }, 502); }
    const stmts = [], mark = env.DB.prepare('INSERT INTO film_zh_en (id, checked_at) VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET checked_at = excluded.checked_at');
    const up = env.DB.prepare('INSERT INTO film_zh (title, tw, hk, cn, en, checked_at) VALUES (?,?,?,?,?,?) ON CONFLICT(title) DO UPDATE SET tw = COALESCE(film_zh.tw, excluded.tw), hk = COALESCE(film_zh.hk, excluded.hk), cn = COALESCE(film_zh.cn, excluded.cn), en = COALESCE(film_zh.en, excluded.en)');
    let matched = 0;
    for (const f of batch) {
      const cands = (found[orig.get(f.id)] || []);
      const uniq = [...new Map(cands.map(c => [c.item, c])).values()];
      const ok = uniq.filter(c => f.y && c.year && Math.abs(c.year - f.y) <= 1);
      const pick = ok.length === 1 ? ok[0] : (!f.y && uniq.length === 1 ? uniq[0] : null);
      if (pick) { matched++; stmts.push(up.bind(f.t, pick.tw, pick.hk, pick.cn, orig.get(f.id), now)); }
      stmts.push(mark.bind(f.id, now));
    }
    await env.DB.batch(stmts);
    return json({ ok: true, matched, left: todo.length - batch.length });
  }

  if (url.searchParams.get('zh')) {
    const rows = ((await env.DB.prepare('SELECT page, json FROM film_pages WHERE page >= 100').all()).results) || [];
    const titles = new Set(); for (const r of rows) for (const f of JSON.parse(r.json)) titles.add(f.t);
    const done = new Set(((await env.DB.prepare('SELECT title FROM film_zh WHERE checked_at > ?').bind(now - ZH_TTL).all()).results || []).map(r => r.title));
    const todo = [...titles].filter(x => !done.has(x));
    const batch = todo.slice(0, 120);
    if (!batch.length) return json({ ok: true, left: 0 });
    let found;
    try { found = await lookupZh(batch); } catch (e) { return json({ ok: false, error: String(e.message || e), left: todo.length }, 502); }
    const st = env.DB.prepare('INSERT INTO film_zh (title, tw, hk, cn, en, checked_at) VALUES (?,?,?,?,?,?) ON CONFLICT(title) DO UPDATE SET tw=excluded.tw, hk=excluded.hk, cn=excluded.cn, en=excluded.en, checked_at=excluded.checked_at');
    await env.DB.batch(batch.map(x => { const z = found[x] || {}; return st.bind(x, z.tw || null, z.hk || null, z.cn || null, z.en || null, now); }));
    return json({ ok: true, found: Object.keys(found).length, left: todo.length - batch.length });
  }

  if (refresh) {
    const p = parseInt(refresh, 10) || 0;
    const mm = Math.floor(p / 100), pp = p % 100;
    if (!MONTHS.includes(mm) || pp < 1 || pp > 9) return json({ error: 'bad_page' }, 400);
    try {
      const { films, total } = await fetchPage(p);
      await env.DB.prepare('INSERT INTO film_pages (page, json, total, fetched_at) VALUES (?,?,?,?) ON CONFLICT(page) DO UPDATE SET json=excluded.json, total=excluded.total, fetched_at=excluded.fetched_at')
        .bind(p, JSON.stringify(films), total, now).run();
      return json({ ok: true, page: p, count: films.length, total });
    } catch (e) {
      return json({ ok: false, page: p, error: String(e.message || e) }, 502);
    }
  }

  const rows = ((await env.DB.prepare('SELECT page, json, total, fetched_at FROM film_pages WHERE page >= 100 ORDER BY page').all()).results) || [];
  const have = new Map(rows.map(r => [r.page, r]));
  const stale = [], want = new Set();
  for (const m of MONTHS) {
    const first = have.get(m * 100 + 1);
    const n = first && first.total ? Math.ceil(first.total / 100) : 1;
    for (let p = 1; p <= n; p++) { const k = m * 100 + p; want.add(k); const r = have.get(k); if (!r || now - r.fetched_at > TTL) stale.push(k); }
  }
  const total = rows.filter(r => r.page % 100 === 1).reduce((a, r) => a + (r.total || 0), 0);
  const pages = want.size;
  // Light on CPU: the stored JSON arrays are joined as text; the browser de-duplicates and sorts.
  const parts = rows.filter(r => want.has(r.page)).map(r => r.json.trim().slice(1, -1)).filter(Boolean);
  const zhRows = ((await env.DB.prepare('SELECT title, tw, hk, cn, en, checked_at FROM film_zh').all()).results) || [];
  const zh = {}; let zhFresh = 0;
  for (const r of zhRows) { if (r.checked_at > now - ZH_TTL) zhFresh++; const tw = zhClean(r.tw), hk = zhClean(r.hk), cn = zhClean(r.cn); if (tw || hk || cn || r.en) zh[r.title] = [tw, hk, cn, r.en]; }
  const origRows = ((await env.DB.prepare('SELECT id, orig FROM film_orig').all()).results) || [];
  const orig = {}; for (const r of origRows) if (r.orig) orig[r.id] = r.orig;
  const z2 = await env.DB.prepare('SELECT checked_at FROM film_zh_en WHERE id = -1').first();
  const meta = JSON.stringify({ zh2Pending: !z2 || z2.checked_at < now - ZH_TTL, orig, origPending: origRows.length < total - 25, zh, zhPending: zhFresh < total - 25, total, pages, stale, updated: rows.length ? Math.min(...rows.map(r => r.fetched_at)) : null, source: 'eiga.com' });
  return new Response(meta.slice(0, -1) + ',"films":[' + parts.join(',') + ']}', {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
  });
}
