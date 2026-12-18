// Public feed of films nominated by the jury (film details only — no names, emails or reasons).
// ?fill=… runs one step of the automatic detail look-up (poster, director names, countries) and hands on to the next.
import { buildPublic, fillStep, kick } from '../_lib/publish.js';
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
  // a visit also restarts the look-up if something is still waiting, and repairs the list if a submission's update was missed
  const cached = JSON.parse(row.json);
  waitUntil((async () => {
    // any submission or withdrawal after the last rebuild → rebuild now
    const m = await env.DB.prepare('SELECT MAX(MAX(created_at), COALESCE(MAX(deleted_at), \'\')) AS t FROM entries').first();
    if (m && m.t && m.t > (cached.updated || '')) await fetch(url.origin + '/api/nominations?fill=' + Date.now());
    else await kick(env, url.origin, cached.items);
  })().catch(() => {}));
  return new Response(row.json, { headers });
}
