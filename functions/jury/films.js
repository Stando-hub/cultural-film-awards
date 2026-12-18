// 2026 Japan release list (Jan 1 – Nov 30) for the jury, built from eiga.com's public release list.
// Only registered jurors can read it. Each list page is fetched once and kept in D1 for a day.
import { auth, isJuror } from './api.js';
import { parseTokens } from '../_lib/filmparse.js';

const MONTH_FROM = 1, MONTH_TO = 11;
const TTL = 24 * 3600 * 1000;
const listUrl = p => `https://eiga.com/release/q/?month=${MONTH_FROM}&month_to=${MONTH_TO}&page=${p}&sort=old&year=2026&year_to=2026`;

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
});

async function ensureTable(env) {
  await env.DB.prepare('CREATE TABLE IF NOT EXISTS film_pages (page INTEGER PRIMARY KEY, json TEXT NOT NULL, total INTEGER, fetched_at INTEGER NOT NULL)').run();
}

async function fetchPage(p) {
  const res = await fetch(listUrl(p), { headers: { 'User-Agent': 'Mozilla/5.0 (CFA jury reference list)', 'Accept-Language': 'ja' } });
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

  if (refresh) {
    const p = Math.max(1, Math.min(40, parseInt(refresh, 10) || 1));
    try {
      const { films, total } = await fetchPage(p);
      await env.DB.prepare('INSERT INTO film_pages (page, json, total, fetched_at) VALUES (?,?,?,?) ON CONFLICT(page) DO UPDATE SET json=excluded.json, total=excluded.total, fetched_at=excluded.fetched_at')
        .bind(p, JSON.stringify(films), total, now).run();
      return json({ ok: true, page: p, count: films.length, total });
    } catch (e) {
      return json({ ok: false, page: p, error: String(e.message || e) }, 502);
    }
  }

  const rows = (await env.DB.prepare('SELECT page, json, total, fetched_at FROM film_pages ORDER BY page').all()).results || [];
  const total = rows.reduce((a, r) => Math.max(a, r.total || 0), 0);
  const pages = total ? Math.ceil(total / 100) : 0;
  const have = new Map(rows.map(r => [r.page, r]));
  const stale = [];
  if (!pages) stale.push(1);
  for (let p = 1; p <= pages; p++) { const r = have.get(p); if (!r || now - r.fetched_at > TTL) stale.push(p); }
  const seen = new Set(), films = [];
  for (const r of rows) {
    if (pages && r.page > pages) continue;
    for (const f of JSON.parse(r.json)) { const key = f.id + ':' + f.k; if (!seen.has(key)) { seen.add(key); films.push(f); } }
  }
  films.sort((a, b) => a.m - b.m || a.d - b.d || a.t.localeCompare(b.t, 'ja'));
  return json({ films, total, pages, stale, updated: rows.length ? Math.min(...rows.map(r => r.fetched_at)) : null, source: 'eiga.com' });
}
