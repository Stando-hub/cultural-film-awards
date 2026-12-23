// Builds the public list of films nominated through the jury page (no juror names, emails or reasons).
// It runs after every submission or withdrawal and is stored in D1, so the public page reads it instantly.
import { nk, ensureTable, nextPending, enrichOne } from './enrich.js';
import { trMap, nextUntranslated, translateOne, seedHand } from './translate.js';
import { disqualified } from './elig.js';

export async function buildPublic(env, origin) {
  const out = await build(env);
  if (origin) await kick(env, origin, out.items);
  return out;
}

// rebuild the public list right here (a Function cannot reliably call its own site, so this does not go through /api/nominations?fill)
export async function rebuildNow(env, origin) {
  const out = await build(env);
  if (origin) await catchUp(env, origin, out.items);
  return out;
}

// translate a few waiting reasons and look up one film right here (no call to our own site), then rebuild if anything changed
export async function catchUp(env, origin, items) {
  let changed = false;
  try {
    await ensureTable(env);
    const map = await trMap(env);
    if (origin && await seedHand(env, origin, items, map)) changed = true;
    for (let i = 0; i < 2; i++) {
      const t = nextUntranslated(items, map); if (!t) break;
      const r = await translateOne(env, t);
      map.set(t, { ja: t, json: r ? JSON.stringify(r) : (map.get(t) || {}).json, ok: r ? 1 : ((map.get(t) || {}).ok || 0), checked_at: new Date().toISOString() });
      if (r) changed = true;
    }
    if (changed) items = (await build(env)).items;           // publish the translations straight away
    const it = await nextPending(env, items);
    if (it) { await enrichOne(env, it); items = (await build(env)).items; changed = true; }
    if (origin) await kick(env, origin, items);   // anything still left: try the step-by-step look-up too
  } catch (e) {}
  return changed;
}

// start the automatic look-up of the next film that still needs details (runs as a separate request each time)
export async function kick(env, origin, items) {
  try {
    await ensureTable(env);
    const more = (await nextPending(env, items)) || nextUntranslated(items, await trMap(env));
    if (more) await fetch(origin + '/api/nominations?fill=' + Date.now(), { headers: { 'x-cfa-fill': '1' } });
  } catch (e) {}
}

// one step: look up one film, rebuild the list, and hand on to the next step
export async function fillStep(env, origin) {
  await ensureTable(env);
  const items = (await build(env)).items; // always refresh the public list first (repairs a missed update)
  // reasons first (readers see them), then film details
  const map = await trMap(env);
  const seeded = await seedHand(env, origin, items, map);
  const t = nextUntranslated(items, map);
  if (t) await translateOne(env, t);
  else {
    const it = await nextPending(env, items);
    if (!it) { if (seeded) await build(env); return; }
    await enrichOne(env, it);
  }
  const out = await build(env);
  await new Promise(r => setTimeout(r, 3000)); // pause before the next film
  await kick(env, origin, out.items);
}

async function build(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pub_cache (id INTEGER PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
  // one row per nomination; reasons are published without any name or email
  const rows = (await env.DB.prepare('SELECT cat_no, film, film_orig, reason, created_at FROM entries WHERE deleted_at IS NULL ORDER BY cat_no, created_at').all()).results || [];
  const byKey = new Map(), items = [];
  for (const r of rows) {
    const k = r.cat_no + ':' + nk(r.film);
    let it = byKey.get(k);
    if (!it) { it = { cat: r.cat_no, jp: r.film, orig: r.film_orig || '', date: (r.created_at || '').slice(0, 10), reasons: [] }; byKey.set(k, it); items.push(it); }
    const t = String(r.reason || '').trim();
    if (t && !it.reasons.some(x => x.r === t)) it.reasons.push({ r: t.slice(0, 1200), d: (r.created_at || '').slice(0, 10) });
  }
  // enrich from the 映画.com film list (poster, year, country, director) and the stored original / Chinese titles.
  // Letter titles are looked up too: finding a film in the list (Dec 2025 – Nov 2026) gives its Japan release date.
  let letterTitles = [];
  try { letterTitles = ((await env.DB.prepare('SELECT DISTINCT film_jp FROM nominations').all()).results || []).map(r => r.film_jp).filter(Boolean); } catch (e) {}
  const titles = [...new Set(items.map(i => i.jp).concat(letterTitles))];
  const info = new Map(), check = {};
  // find a film in the list: exact title first, then a title that starts the same way
  // (e.g. 「ペリカン・ブルー 自由への切符」 = 「ペリカン・ブルー 自由への切符（チケット）」, 「〇〇 4Kデジタルリマスター」 = 「〇〇」)
  const findFilm = async t => {
    const base = t.split(/[\s（(【\[]/)[0];
    const tries = [['eq', '"t":' + JSON.stringify(t)], ['pre', '"t":' + JSON.stringify(t).slice(0, -1)]];
    if (base !== t && [...base].length >= 5) tries.push(['base', '"t":' + JSON.stringify(base).slice(0, -1)]);
    for (const [kind, frag] of tries) {
      let row = null;
      try { row = await env.DB.prepare('SELECT page, json FROM film_pages WHERE instr(json, ?) > 0 ORDER BY page LIMIT 1').bind(frag).first(); } catch (e) {}
      if (!row) continue;
      let f = null;
      if (kind === 'eq') { // parse only this film's record, not the whole page (keeps CPU low)
        const j = row.json, at = j.indexOf(frag), a = j.lastIndexOf('{"id":', at), b = j.indexOf('}', at);
        try { f = a >= 0 && b > at ? JSON.parse(j.slice(a, b + 1)) : null; } catch (e) {}
        if (!f || f.t !== t) { try { f = JSON.parse(j).find(x => x.t === t); } catch (e) { f = null; } }
      } else {
        const want = kind === 'pre' ? t : base;
        try { f = JSON.parse(row.json).find(x => typeof x.t === 'string' && x.t.startsWith(want)); } catch (e) { f = null; }
      }
      if (f) return { f, page: row.page };
    }
    return null;
  };
  for (const t of titles) {
    check[nk(t)] = null;
    const hit = await findFilm(t);
    if (!hit) continue;
    const f = hit.f;
    if (f.t === t) info.set(t, f);   // posters and details only for an exact match
    const mo = Math.floor(hit.page / 100), yr = mo === 12 ? 2025 : 2026;
    if (f.m && f.d) check[nk(t)] = `${yr}-${String(f.m).padStart(2, '0')}-${String(f.d).padStart(2, '0')}`;
  }
  for (const i of items) {
    const f = info.get(i.jp);
    if (f) {
      Object.assign(i, { eid: f.id, year: f.y || null, countries: f.c || [], dir: f.dir || '', img: f.p || '', revival: !!f.re });
      if (!i.orig) { try { const o = await env.DB.prepare('SELECT orig FROM film_orig WHERE id = ?').bind(f.id).first(); if (o && o.orig) i.orig = o.orig; } catch (e) {} }
    }
    try { const z = await env.DB.prepare('SELECT tw, hk, cn, en FROM film_zh WHERE title = ?').bind(i.jp).first(); if (z) { i.zh = [z.tw, z.hk, z.cn]; if (!i.orig && z.en) i.orig = z.en; } } catch (e) {}
  }
  // translations of the reasons (Workers AI), shown when no hand-checked translation exists
  try {
    const tm = await trMap(env);
    for (const i of items) for (const x of i.reasons) { const r = tm.get(x.r); if (r && r.ok && r.json) x.t = JSON.parse(r.json); }
  } catch (e) {}
  // details found automatically on TMDB / Wikidata
  try {
    await ensureTable(env);
    const ex = new Map(((await env.DB.prepare('SELECT k, json FROM film_extra WHERE json IS NOT NULL').all()).results || []).map(r => [r.k, r.json]));
    for (const i of items) { const j = ex.get(nk(i.jp)); if (j) { const x = JSON.parse(j); if (!x.none) i.x = x; } }
  } catch (e) {}
  // counts for the home page (letters + jury page)
  const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));
  const keys = [];
  const addKey = (cat, title) => { const t = nk(title); if (t && !keys.some(([c, x]) => c === cat && same(x, t))) keys.push([cat, t]); };
  try { for (const r of ((await env.DB.prepare('SELECT cat_no, film_jp FROM nominations').all()).results || [])) addKey(r.cat_no, r.film_jp); } catch (e) {}
  for (const i of items) addKey(i.cat, i.jp);
  // films finally marked "not eligible" stay on the list (greyed out) but are not counted
  const dq = await disqualified(env);
  const isDq = t => dq.some(d => same(d.k, t));
  // total = different films; nominations = film-and-award pairs (a film nominated for two awards counts twice)
  const films = [];
  for (const [, t] of keys) if (!isDq(t) && !films.some(x => same(x, t))) films.push(t);
  const out = { updated: new Date().toISOString(), total: films.length, nominations: keys.filter(([, t]) => !isDq(t)).length, items, dq, check };
  await env.DB.prepare('INSERT INTO pub_cache (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at')
    .bind(JSON.stringify(out), out.updated).run();
  return out;
}
