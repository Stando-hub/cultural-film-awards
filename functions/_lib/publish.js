// Builds the public list of films nominated through the jury page (no juror names, emails or reasons).
// It runs after every submission or withdrawal and is stored in D1, so the public page reads it instantly.
import { nk, ensureTable, nextPending, enrichOne } from './enrich.js';

export async function buildPublic(env, origin) {
  const out = await build(env);
  if (origin) await kick(env, origin, out.items);
  return out;
}

// start the automatic look-up of the next film that still needs details (runs as a separate request each time)
export async function kick(env, origin, items) {
  try { await ensureTable(env); if (await nextPending(env, items)) await fetch(origin + '/api/nominations?fill=' + Date.now(), { headers: { 'x-cfa-fill': '1' } }); } catch (e) {}
}

// one step: look up one film, rebuild the list, and hand on to the next step
export async function fillStep(env, origin) {
  await ensureTable(env);
  const items = (await build(env)).items; // always refresh the public list first (repairs a missed update)
  const it = await nextPending(env, items);
  if (!it) return;
  await enrichOne(env, it);
  const out = await build(env);
  await new Promise(r => setTimeout(r, 3000)); // pause before the next film
  await kick(env, origin, out.items);
}

async function build(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS pub_cache (id INTEGER PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)').run();
  const rows = (await env.DB.prepare('SELECT cat_no, film, film_orig, MIN(created_at) AS first FROM entries WHERE deleted_at IS NULL GROUP BY cat_no, film ORDER BY cat_no, first').all()).results || [];
  const seen = new Set(), items = [];
  for (const r of rows) {
    const k = r.cat_no + ':' + nk(r.film); if (seen.has(k)) continue; seen.add(k);
    items.push({ cat: r.cat_no, jp: r.film, orig: r.film_orig || '', date: (r.first || '').slice(0, 10) });
  }
  // enrich from the 映画.com film list (poster, year, country, director) and the stored original / Chinese titles
  const titles = [...new Set(items.map(i => i.jp))];
  const info = new Map();
  for (const t of titles) {
    let row = null;
    try { row = await env.DB.prepare('SELECT json FROM film_pages WHERE instr(json, ?) > 0 LIMIT 1').bind('"t":' + JSON.stringify(t)).first(); } catch (e) {}
    if (!row) continue;
    // parse only this film's record, not the whole page (keeps CPU low when many films are published at once)
    const j = row.json, at = j.indexOf('"t":' + JSON.stringify(t)), a = j.lastIndexOf('{"id":', at), b = j.indexOf('}', at);
    let f = null;
    try { f = a >= 0 && b > at ? JSON.parse(j.slice(a, b + 1)) : null; } catch (e) {}
    if (!f || f.t !== t) { try { f = JSON.parse(j).find(x => x.t === t); } catch (e) { f = null; } }
    if (f) info.set(t, f);
  }
  for (const i of items) {
    const f = info.get(i.jp);
    if (f) {
      Object.assign(i, { eid: f.id, year: f.y || null, countries: f.c || [], dir: f.dir || '', img: f.p || '', revival: !!f.re });
      if (!i.orig) { try { const o = await env.DB.prepare('SELECT orig FROM film_orig WHERE id = ?').bind(f.id).first(); if (o && o.orig) i.orig = o.orig; } catch (e) {} }
    }
    try { const z = await env.DB.prepare('SELECT tw, hk, cn, en FROM film_zh WHERE title = ?').bind(i.jp).first(); if (z) { i.zh = [z.tw, z.hk, z.cn]; if (!i.orig && z.en) i.orig = z.en; } } catch (e) {}
  }
  // details found automatically on TMDB / Wikidata
  try {
    await ensureTable(env);
    const ex = new Map(((await env.DB.prepare('SELECT k, json FROM film_extra WHERE json IS NOT NULL').all()).results || []).map(r => [r.k, r.json]));
    for (const i of items) { const j = ex.get(nk(i.jp)); if (j) { const x = JSON.parse(j); if (!x.none) i.x = x; } }
  } catch (e) {}
  const out = { updated: new Date().toISOString(), items };
  await env.DB.prepare('INSERT INTO pub_cache (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at')
    .bind(JSON.stringify(out), out.updated).run();
  return out;
}
