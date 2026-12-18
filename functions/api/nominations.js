// Public feed of films nominated by the jury (film details only — no names, emails or reasons).
import { buildPublic } from '../_lib/publish.js';
const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' };
export async function onRequestGet({ env }) {
  let row = null;
  try { row = await env.DB.prepare('SELECT json FROM pub_cache WHERE id = 1').first(); } catch (e) {}
  if (row) return new Response(row.json, { headers });
  const out = await buildPublic(env);
  return new Response(JSON.stringify(out), { headers });
}
