// Jury records API. Runs only on Cloudflare Pages, behind Cloudflare Access (/jury).
// It also verifies the Access token itself, so the data is never served without a valid login.
// The records live in the private D1 database bound as DB — never in this public repository.

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

async function verifyAccess(request, env) {
  const cookie = request.headers.get('Cookie') || '';
  const m = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  const token = request.headers.get('Cf-Access-Jwt-Assertion') || (m && m[1]);
  if (!token) return null;
  const [h, p, s] = token.split('.');
  if (!s) return null;
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(h)));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(p)));
  const certs = await fetch(`https://${env.ACCESS_TEAM}/cdn-cgi/access/certs`, { cf: { cacheTtl: 3600 } }).then(r => r.json());
  const jwk = (certs.keys || []).find(k => k.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) return null;
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) return null;
  if (payload.exp && payload.exp * 1000 < Date.now()) return null;
  if (payload.iss && payload.iss !== `https://${env.ACCESS_TEAM}`) return null;
  return payload.email || payload.sub || 'judge';
}

const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' }
});

export async function onRequestGet({ request, env }) {
  let user = null;
  try { user = await verifyAccess(request, env); } catch (e) { user = null; }
  if (!user) return json({ error: 'unauthorized' }, 401);
  const all = sql => env.DB.prepare(sql).all().then(r => r.results);
  const [letters, nominations, pending, votes] = await Promise.all([
    all('SELECT * FROM letters ORDER BY submitted, id'),
    all('SELECT n.*, l.nominator, l.affiliation, l.submitted, l.round FROM nominations n JOIN letters l ON l.id = n.letter_id ORDER BY n.cat_no, n.id'),
    all('SELECT p.*, l.nominator, l.submitted FROM pending p JOIN letters l ON l.id = p.letter_id ORDER BY p.cat_no'),
    all('SELECT * FROM final_votes ORDER BY cat_no, id'),
  ]);
  return json({ user, letters, nominations, pending, votes, generated: new Date().toISOString() });
}
