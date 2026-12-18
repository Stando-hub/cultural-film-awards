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
  // a visit also restarts the look-up if something is still waiting (e.g. a failed attempt from yesterday)
  waitUntil(kick(env, url.origin, JSON.parse(row.json).items).catch(() => {}));
  return new Response(row.json, { headers });
}
