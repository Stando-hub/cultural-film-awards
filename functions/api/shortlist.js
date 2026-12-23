// Public: the shortlisted films per award (after the shortlist vote closes), with the film details the public
// nominations list already has (posters are chosen on the page). Never votes, viewers or juror names.
import { publicShortlist } from '../_lib/vote.js';

const nk = s => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s\u3000・·:：\-–—~〜～、,.!?！？「」『』()（）\[\]【】'"“”’]/g, '');
const same = (a, b) => a === b || (Math.min(a.length, b.length) >= 5 && (a.startsWith(b) || b.startsWith(a)));

export async function onRequestGet({ env }) {
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  try {
    const out = await publicShortlist(env);
    if (out.cats) {
      let items = [];
      try { const row = await env.DB.prepare('SELECT json FROM pub_cache WHERE id = 1').first(); if (row) items = JSON.parse(row.json).items || []; } catch (e) {}
      for (const [c, a] of Object.entries(out.cats)) a.films = a.films.map(f => {
        const k = nk(f.title), it = items.find(i => String(i.cat) === String(c) && same(nk(i.jp), k)) || items.find(i => same(nk(i.jp), k)) || {};
        const x = it.x || {};
        return { jp: f.title, orig: x.orig || it.orig || f.orig || '', year: it.year || null, dir: x.dir || it.dir || '', countries: it.countries || [], zh: it.zh || null, tmdb: x.poster || '' };
      });
    }
    return new Response(JSON.stringify(out), { headers });
  } catch (e) {
    return new Response(JSON.stringify({ error: 'unavailable' }), { status: 500, headers });
  }
}
