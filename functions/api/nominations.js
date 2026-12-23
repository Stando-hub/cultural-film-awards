// Public feed of films nominated by the jury (film details only — no names, emails or reasons).
// ?fill=… runs one step of the automatic detail look-up (poster, director names, countries) and hands on to the next.
import { buildPublic, fillStep, catchUp, rebuildNow } from '../_lib/publish.js';
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' };
export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  if (url.searchParams.has('fill')) {
    waitUntil(fillStep(env, url.origin).catch(() => {}));
    return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  }
  let row = null;
  try { row = await env.DB.prepare('SELECT json FROM pub_cache WHERE id = 1').first(); } catch (e) {}
  if (!row) return new Response(JSON.stringify(await buildPublic(env, url.origin)), { headers });
  // a nomination, withdrawal or eligibility decision after the last rebuild → rebuild before answering, so the visitor sees it at once
  const cached = JSON.parse(row.json);
  let last = '';
  try {
    const m = await env.DB.prepare('SELECT MAX(MAX(created_at), COALESCE(MAX(deleted_at), \'\')) AS t FROM entries').first();
    let e = null; try { e = await env.DB.prepare('SELECT MAX(at) AS t FROM elig_log').first(); } catch (err) {}
    last = [m && m.t, e && e.t].filter(Boolean).sort().pop() || '';
  } catch (err) {}
  // also rebuild when the saved list was made by older code (it lacks a field the page now uses)
  if ((last && last > (cached.updated || '')) || !('nominations' in cached)) {
    try {
      const out = await rebuildNow(env, null);
      waitUntil(catchUp(env, url.origin, out.items).catch(() => {}));
      return new Response(JSON.stringify(out), { headers: { ...headers, 'Cache-Control': 'no-store' } });
    } catch (err) { /* fall back to the saved list; the next visit tries again */ }
  }
  // otherwise translate / look up whatever is still waiting
  waitUntil(catchUp(env, url.origin, cached.items).catch(() => {}));
  return new Response(row.json, { headers });
}
